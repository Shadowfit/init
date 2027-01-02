package expo.modules.posecamera

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.SystemClock
import android.util.Log
import android.util.Size
import android.view.View
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LiveData
import androidx.lifecycle.Observer
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.io.FileInputStream
import java.nio.channels.FileChannel
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

private const val TAG = "PoseCamera"

/**
 * 카메라 미리보기 + 프레임마다 관절 찾기.
 *
 * 좌표 규칙(서버 `DeviceFrame` 과 같다):
 * - **위가 위인 원본 이미지** 기준 0~1. 센서 회전은 풀고, 전면 카메라 **좌우 반전은 하지 않는다** — 분석 프레임은
 *   원래 반전되지 않은 영상이다(미리보기만 거울처럼 보인다). 사진 경로(takePictureAsync)도 반전 안 된 사진을 보냈다.
 * - `tMs` 는 센서 촬영 시각(단조 시계, ms). 기준점은 아무거나 — 서버가 세션 첫 프레임을 0 으로 옮긴다.
 *
 * 스레드: 카메라 바인딩은 메인, 모델 만들기·추론은 [analysisExecutor] 한 줄. GPU 위임은 만든 스레드에서 돌려야 해서
 * 둘을 같은 스레드에 둔다.
 */
class PoseCameraView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onPose by EventDispatcher()
  private val onReady by EventDispatcher()
  private val onPoseError by EventDispatcher()
  private val onCameraState by EventDispatcher()

  private val previewView = PreviewView(context).apply {
    scaleType = PreviewView.ScaleType.FILL_CENTER
    // TextureView 로 그린다 — SurfaceView 는 위에 겹친 RN 오버레이(격자·관절선)와 합성이 어긋나는 기기가 있다.
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
  }
  private val analysisExecutor: ExecutorService = Executors.newSingleThreadExecutor()

  // ── props (메인 스레드) ──
  private var active = false
  private var facing = "front"
  private var modelPath: String? = null
  private var maxPoses = 2

  // ── 적용된 상태 ──
  private var cameraProvider: ProcessCameraProvider? = null
  private var boundFacing: String? = null
  private var useCases: Array<androidx.camera.core.UseCase> = emptyArray()
  private var builtModelKey: String? = null
  private var restartKey = 0
  private var cameraStates: LiveData<CameraState>? = null
  private var wasOpen = false
  private var lastReport: CameraReport? = null
  private val stateObserver = Observer<CameraState> { onState(it) }

  // 분석 스레드에서 읽는다
  @Volatile private var landmarker: PoseLandmarker? = null
  // 분석 스레드 전용 — 실행 중 GPU 가 실패하면 같은 모델을 CPU 로 다시 만든다.
  private var landmarkerPath: String? = null
  private var landmarkerPoses = 2
  private var landmarkerDelegate = "GPU"
  private val fallback = DelegateFallback()
  private val gate = FrameGate()
  private val clock = FrameClock()
  @Volatile private var released = false
  private val errors = ErrorOnce()

  init {
    addView(previewView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    measureChild(previewView, widthMeasureSpec, heightMeasureSpec)
    setMeasuredDimension(
      resolveSize(previewView.measuredWidth, widthMeasureSpec),
      resolveSize(previewView.measuredHeight, heightMeasureSpec),
    )
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    previewView.layout(0, 0, right - left, bottom - top)
  }

  // 미리보기 안쪽 TextureView 가 붙을 때 requestLayout 을 부르는데, RN 은 그걸 다시 배치해 주지 않는다 —
  // 직접 재고 배치하지 않으면 미리보기가 0×0 으로 남는다. ExpoView 가 이 값이 true 면 그 일을 해 준다.
  override val shouldUseAndroidLayout = true

  fun setActive(value: Boolean) { active = value }
  fun setFacing(value: String) { facing = PoseFrameRules.facing(value) }
  fun setModelPath(value: String?) { modelPath = PoseFrameRules.modelPath(value) }
  fun setTargetFps(value: Int) { gate.setFps(value) }
  fun setMaxPoses(value: Int) { maxPoses = PoseFrameRules.clampPoses(value) }
  /** 값이 바뀌면 카메라를 풀고 다시 묶는다(«다시 시도»). 묶는 일은 이어지는 applyProps 가 한다. */
  fun setRestartKey(value: Int) {
    if (value == restartKey) return
    restartKey = value
    unbindCamera()
  }

  fun applyProps() {
    if (released) return
    val path = modelPath
    val key = path?.let { "$it|$maxPoses" }
    if (key != null && key != builtModelKey) {
      builtModelKey = key
      val poses = maxPoses
      analysisExecutor.execute { buildLandmarker(path, poses) }
    } else if (key == null && builtModelKey != null) {
      // 경로를 비우면 모델을 닫는다 — 미리보기만 남는다. 열어 둔 채면 다른 모델을 받는 동안 옛 모델 결과가 계속 나간다.
      builtModelKey = null
      analysisExecutor.execute {
        closeQuietly(landmarker)
        landmarker = null
      }
    }
    if (active && boundFacing != facing) {
      bindCamera()
    } else if (!active && boundFacing != null) {
      unbindCamera()
    }
  }

  fun release() {
    released = true
    unbindCamera()
    analysisExecutor.execute {
      closeQuietly(landmarker)
      landmarker = null
    }
    analysisExecutor.shutdown()
  }

  // ── 모델 ──

  private fun buildLandmarker(path: String, poses: Int, runFailure: String? = null) {
    if (released) return
    val file = File(path)
    if (!file.isFile) {
      emitError("MODEL_LOAD_FAILED", "모델 파일이 없습니다: ${file.name}")
      return
    }
    val buffer = FileInputStream(file).use { it.channel.map(FileChannel.MapMode.READ_ONLY, 0, file.length()) }
    var created: PoseLandmarker? = null
    var delegateUsed = "GPU"
    // GPU 를 두고 CPU 로 간 까닭 — 앱의 개발 로그에 남긴다(#1501).
    var fallbackReason = runFailure
    // GPU 가 안 되는 기기(에뮬레이터·일부 저가폰)는 CPU 로 내려간다.
    // 실행 중 GPU 가 한 번 실패한 기기는 다시 GPU 를 시도하지 않는다.
    for (name in fallback.candidates()) {
      val delegate = if (name == "GPU") Delegate.GPU else Delegate.CPU
      try {
        val options = PoseLandmarker.PoseLandmarkerOptions.builder()
          .setBaseOptions(BaseOptions.builder().setModelAssetBuffer(buffer).setDelegate(delegate).build())
          .setRunningMode(RunningMode.VIDEO)
          .setNumPoses(poses)
          // 서버 MediaPipe 설정과 같은 값(ai-server config POSE_MIN_*_CONFIDENCE).
          .setMinPoseDetectionConfidence(0.5f)
          .setMinPosePresenceConfidence(0.5f)
          .setMinTrackingConfidence(0.5f)
          .build()
        created = PoseLandmarker.createFromOptions(context, options)
        delegateUsed = name
        break
      } catch (e: Exception) {
        Log.w(TAG, "PoseLandmarker($delegate) 생성 실패: ${e.message}")
        if (name == "GPU") fallbackReason = "생성 실패: ${e.message}"
      }
    }
    if (created == null) {
      emitError("MODEL_LOAD_FAILED", "관절 모델을 불러오지 못했습니다")
      return
    }
    closeQuietly(landmarker)
    landmarker = created
    landmarkerPath = path
    landmarkerPoses = poses
    landmarkerDelegate = delegateUsed
    clock.reset()
    val ready = mutableMapOf("delegate" to delegateUsed)
    if (delegateUsed == "CPU") ready["fallbackReason"] = fallbackReason ?: "앞서 GPU 추론 실패"
    post { if (!released) onReady(ready) }
  }

  // ── 카메라 ──

  private fun bindCamera() {
    val owner = appContext.currentActivity as? LifecycleOwner
    if (owner == null) {
      emitError("CAMERA_FAILED", "화면이 준비되지 않았습니다")
      return
    }
    val wanted = facing
    val future = ProcessCameraProvider.getInstance(context)
    future.addListener({
      if (released || !active) return@addListener
      try {
        val provider = future.get()
        cameraProvider = provider
        if (useCases.isNotEmpty()) provider.unbind(*useCases)
        // 4:3, 640×480 근처 — MediaPipe 는 어차피 256px 로 줄여 넣는다. 크면 변환·복사만 느려진다.
        val selector = ResolutionSelector.Builder()
          .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
          .setResolutionStrategy(ResolutionStrategy(Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
          .build()
        val preview = Preview.Builder().setResolutionSelector(selector).build()
        preview.setSurfaceProvider(previewView.surfaceProvider)
        val analysis = ImageAnalysis.Builder()
          .setResolutionSelector(selector)
          .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
          .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
          .build()
        analysis.setAnalyzer(analysisExecutor) { image -> analyze(image) }
        val cameraSelector = if (wanted == "back") CameraSelector.DEFAULT_BACK_CAMERA else CameraSelector.DEFAULT_FRONT_CAMERA
        val camera = provider.bindToLifecycle(owner, cameraSelector, preview, analysis)
        useCases = arrayOf(preview, analysis)
        cameraStates?.removeObserver(stateObserver)
        cameraStates = camera.cameraInfo.cameraState.also { it.observe(owner, stateObserver) }
        boundFacing = wanted
      } catch (e: Exception) {
        boundFacing = null
        emitError("CAMERA_FAILED", e.message ?: "카메라 연결에 실패했습니다")
      }
    }, ContextCompat.getMainExecutor(context))
  }

  private fun onState(state: CameraState) {
    if (released) return
    val code = state.error?.code
    val reason = when (code) {
      null -> null
      CameraState.ERROR_CAMERA_IN_USE, CameraState.ERROR_MAX_CAMERAS_IN_USE -> "IN_USE"
      CameraState.ERROR_CAMERA_DISABLED, CameraState.ERROR_DO_NOT_DISTURB_MODE_ENABLED -> "BLOCKED"
      else -> "ERROR"
    }
    val critical = state.error?.type == CameraState.ErrorType.CRITICAL
    val report = CameraStateRules.report(state.type.name, reason, critical, wasOpen)
    if (state.type == CameraState.Type.OPEN) wasOpen = true
    if (report == null || report == lastReport) return
    lastReport = report
    if (report.state != "running") Log.w(TAG, "카메라 ${report.state}: ${report.reason} (code=$code)")
    onCameraState(mapOf("state" to report.state, "reason" to (report.reason ?: "")))
  }

  private fun unbindCamera() {
    boundFacing = null
    // 우리가 닫는 것은 «빼앗김» 이 아니다 — 먼저 지켜보기를 그만둔다.
    cameraStates?.removeObserver(stateObserver)
    cameraStates = null
    wasOpen = false
    lastReport = null
    val provider = cameraProvider ?: return
    if (useCases.isNotEmpty()) {
      try {
        provider.unbind(*useCases)
      } catch (e: Exception) {
        Log.w(TAG, "unbind 실패: ${e.message}")
      }
    }
    useCases = emptyArray()
  }

  // ── 분석 (analysisExecutor) ──

  private fun analyze(image: ImageProxy) {
    try {
      val lm = landmarker ?: return
      if (released) return
      val tsNs = image.imageInfo.timestamp
      if (!gate.accept(tsNs)) return

      val bitmap = uprightBitmap(image)
      // detectForVideo 는 시각이 엄격히 늘어나야 한다.
      val tMs = clock.next(tsNs)

      val started = SystemClock.elapsedRealtimeNanos()
      val result = lm.detectForVideo(BitmapImageBuilder(bitmap).build(), tMs)
      val inferMs = (SystemClock.elapsedRealtimeNanos() - started) / 1_000_000.0

      val poses = result.landmarks().map { pose ->
        pose.map { p ->
          listOf(p.x().toDouble(), p.y().toDouble(), p.z().toDouble(), p.visibility().orElse(0f).toDouble())
        }
      }
      val payload = mapOf(
        "tMs" to tMs.toDouble(),
        "aspect" to bitmap.width.toDouble() / bitmap.height.toDouble(),
        "poses" to poses,
        "inferMs" to inferMs,
      )
      errors.clear()
      post { if (!released) onPose(payload) }
    } catch (e: Exception) {
      // GPU 위임은 만들 때는 되고 돌릴 때 실패하는 기기가 있다(2026-12-10 에뮬레이터: GL_INVALID_ENUM).
      // 그러면 CPU 로 다시 만들어 이어 간다 — 다음 프레임부터 정상으로 돈다.
      val path = landmarkerPath
      if (path != null && fallback.shouldRebuildOnCpu(landmarkerDelegate)) {
        Log.w(TAG, "GPU 추론 실패 — CPU 로 다시 만든다: ${e.message}")
        val broken = landmarker
        landmarker = null
        closeQuietly(broken)
        buildLandmarker(path, landmarkerPoses, "추론 실패: ${e.message}")
      } else {
        emitError("INFERENCE_FAILED", e.message ?: "관절 찾기에 실패했습니다")
      }
    } finally {
      image.close()
    }
  }

  /** 센서 방향을 풀어 «위가 위» 인 비트맵. 좌우 반전은 하지 않는다(클래스 주석). */
  private fun uprightBitmap(image: ImageProxy): Bitmap {
    val raw = image.toBitmap()
    val rotation = image.imageInfo.rotationDegrees
    if (rotation == 0) return raw
    val matrix = Matrix().apply { postRotate(rotation.toFloat()) }
    return Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, matrix, true)
  }

  /** 그래프가 실패한 모델은 close() 가 그 실패를 다시 던진다(2026-12-10 에뮬레이터에서 앱이 죽었다) — 닫기 실패는 삼킨다. */
  private fun closeQuietly(lm: PoseLandmarker?) {
    if (lm == null) return
    try {
      lm.close()
    } catch (e: Exception) {
      Log.w(TAG, "PoseLandmarker 닫기 실패(무시): ${e.message?.take(120)}")
    }
  }

  private fun emitError(code: String, message: String) {
    if (!errors.shouldEmit(code)) return
    Log.w(TAG, "$code: $message")
    post { if (!released) onPoseError(mapOf("code" to code, "message" to message)) }
  }

  override fun onViewAdded(child: View?) {
    super.onViewAdded(child)
    // 미리보기는 늘 맨 아래에 둔다(앱은 자식을 넣지 않지만, 넣더라도 가려지지 않게).
    if (child != null && child != previewView) {
      removeView(previewView)
      addView(previewView, 0)
    }
  }
}
