import AVFoundation
import ExpoModulesCore
import MediaPipeTasksVision

/// 카메라 미리보기 + 프레임마다 관절 찾기. 좌표 규칙은 안드로이드 PoseCameraView.kt 와 같다:
/// - **위가 위인 원본 이미지** 기준 0~1. 세로로 돌려 받고, 전면 카메라 **좌우 반전은 하지 않는다**(미리보기만 거울).
/// - `tMs` 는 촬영 시각(호스트 단조 시계, ms). 서버가 세션 첫 프레임을 0 으로 옮긴다.
///
/// 큐: 세션 구성·시작은 sessionQueue, 모델 만들기·추론은 analysisQueue 한 줄.
final class PoseCameraView: ExpoView, AVCaptureVideoDataOutputSampleBufferDelegate {
  let onPose = EventDispatcher()
  let onReady = EventDispatcher()
  let onPoseError = EventDispatcher()
  let onCameraState = EventDispatcher()

  // ── props (메인) ──
  var active = false
  var facing: AVCaptureDevice.Position = .front
  var modelPath: String?
  var targetFps = PoseFrameRules.defaultFps {
    didSet {
      let fps = targetFps
      analysisQueue.async { [weak self] in self?.gate.setFps(fps) }
    }
  }
  var maxPoses = 2

  private let session = AVCaptureSession()
  private let previewLayer: AVCaptureVideoPreviewLayer
  private let sessionQueue = DispatchQueue(label: "shadowfit.posecamera.session")
  private let analysisQueue = DispatchQueue(label: "shadowfit.posecamera.analysis")
  private var builtModelKey: String?
  // 값이 바뀌면 세션을 멈췄다 다시 켠다(«다시 시도»)
  var restartKey = 0
  private var appliedRestartKey = 0
  private var observers: [NSObjectProtocol] = []

  // sessionQueue 전용
  private var configuredPosition: AVCaptureDevice.Position?
  private let videoOutput = AVCaptureVideoDataOutput()

  // analysisQueue 전용
  private var landmarker: PoseLandmarker?
  // 실행 중 GPU 가 실패하면 같은 모델을 CPU 로 다시 만든다(안드로이드와 같다).
  private var landmarkerPath: String?
  private var landmarkerPoses = 2
  private var landmarkerDelegate = "GPU"
  private var fallback = DelegateFallback()
  private var gate = FrameGate()
  private var clock = FrameClock()
  private var errors = ErrorOnce()

  required init(appContext: AppContext? = nil) {
    previewLayer = AVCaptureVideoPreviewLayer(session: session)
    super.init(appContext: appContext)
    previewLayer.videoGravity = .resizeAspectFill
    layer.addSublayer(previewLayer)
    clipsToBounds = true
    observeSession()
  }

  deinit {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    if session.isRunning { session.stopRunning() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    previewLayer.frame = bounds
  }

  override func willMove(toWindow newWindow: UIWindow?) {
    super.willMove(toWindow: newWindow)
    if newWindow == nil {
      sessionQueue.async { [weak self] in self?.session.stopRunning() }
    }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil { applyProps() }
  }

  func applyProps() {
    if let path = modelPath {
      let key = "\(path)|\(maxPoses)"
      if key != builtModelKey {
        builtModelKey = key
        let poses = maxPoses
        analysisQueue.async { [weak self] in self?.buildLandmarker(path: path, poses: poses) }
      }
    } else if builtModelKey != nil {
      // 경로를 비우면 모델을 닫는다 — 미리보기만 남는다(안드로이드와 같다).
      builtModelKey = nil
      analysisQueue.async { [weak self] in
        self?.landmarker = nil
        self?.landmarkerPath = nil
      }
    }
    let shouldRun = active && window != nil
    let position = facing
    let restart = restartKey != appliedRestartKey
    appliedRestartKey = restartKey
    sessionQueue.async { [weak self] in
      guard let self = self else { return }
      if restart && self.session.isRunning { self.session.stopRunning() }
      if shouldRun {
        self.startSession(position: position)
      } else if self.session.isRunning {
        self.session.stopRunning()
      }
    }
  }

  // ── 중단·오류 알림 (메인) ──

  private func observeSession() {
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: session, queue: .main) { [weak self] note in
        let raw = (note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? NSNumber)?.intValue ?? 0
        guard let reason = CameraStateRules.interruptionReason(raw) else { return }
        self?.reportCamera("interrupted", reason)
      },
      center.addObserver(forName: AVCaptureSession.interruptionEndedNotification, object: session, queue: .main) { [weak self] _ in
        self?.reportCamera("running", nil)
        self?.applyProps()
      },
      center.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: .main) { [weak self] note in
        // 미디어 서비스가 다시 시작된 것은 세션을 다시 켜면 이어진다. 나머지는 «다시 시도» 를 보여 준다.
        if (note.userInfo?[AVCaptureSessionErrorKey] as? AVError)?.code == .mediaServicesWereReset {
          self?.reportCamera("interrupted", "ERROR")
          self?.applyProps()
        } else {
          self?.reportCamera("failed", "ERROR")
        }
      },
    ]
  }

  private func reportCamera(_ state: String, _ reason: String?) {
    onCameraState(["state": state, "reason": reason as Any])
  }

  // ── 모델 (analysisQueue) ──

  private func buildLandmarker(path: String, poses: Int, runFailure: String? = nil) {
    guard FileManager.default.fileExists(atPath: path) else {
      emitError("MODEL_LOAD_FAILED", "모델 파일이 없습니다: \((path as NSString).lastPathComponent)")
      return
    }
    var created: PoseLandmarker?
    var delegateUsed = "GPU"
    // GPU 를 두고 CPU 로 간 까닭 — 앱의 개발 로그에 남긴다(#1501).
    var fallbackReason = runFailure
    // GPU 가 안 되면 CPU 로 내려간다.
    for name in fallback.candidates() {
      let delegate: Delegate = name == "GPU" ? .GPU : .CPU
      let options = PoseLandmarkerOptions()
      options.baseOptions.modelAssetPath = path
      options.baseOptions.delegate = delegate
      options.runningMode = .video
      options.numPoses = poses
      // 서버 MediaPipe 설정과 같은 값(ai-server config POSE_MIN_*_CONFIDENCE).
      options.minPoseDetectionConfidence = 0.5
      options.minPosePresenceConfidence = 0.5
      options.minTrackingConfidence = 0.5
      do {
        created = try PoseLandmarker(options: options)
        delegateUsed = name
        break
      } catch {
        if name == "GPU" { fallbackReason = "생성 실패: \(error.localizedDescription)" }
      }
    }
    guard let lm = created else {
      emitError("MODEL_LOAD_FAILED", "관절 모델을 불러오지 못했습니다")
      return
    }
    landmarker = lm
    landmarkerPath = path
    landmarkerPoses = poses
    landmarkerDelegate = delegateUsed
    clock.reset()
    var ready = ["delegate": delegateUsed]
    if delegateUsed == "CPU" { ready["fallbackReason"] = fallbackReason ?? "앞서 GPU 추론 실패" }
    let payload = ready
    DispatchQueue.main.async { [weak self] in self?.onReady(payload) }
  }

  // ── 카메라 (sessionQueue) ──

  private func startSession(position: AVCaptureDevice.Position) {
    if configuredPosition != position {
      session.beginConfiguration()
      session.inputs.forEach { session.removeInput($0) }
      session.outputs.forEach { session.removeOutput($0) }
      // 4:3 640×480 — MediaPipe 는 어차피 256px 로 줄여 넣는다.
      if session.canSetSessionPreset(.vga640x480) { session.sessionPreset = .vga640x480 }
      guard
        let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position),
        let input = try? AVCaptureDeviceInput(device: device),
        session.canAddInput(input)
      else {
        session.commitConfiguration()
        emitError("CAMERA_FAILED", "카메라 연결에 실패했습니다")
        return
      }
      session.addInput(input)
      videoOutput.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
      videoOutput.alwaysDiscardsLateVideoFrames = true
      videoOutput.setSampleBufferDelegate(self, queue: analysisQueue)
      if session.canAddOutput(videoOutput) { session.addOutput(videoOutput) }
      if let connection = videoOutput.connection(with: .video) {
        // 분석 프레임은 세로로 세우고 반전하지 않는다.
        if #available(iOS 17.0, *) {
          if connection.isVideoRotationAngleSupported(90) { connection.videoRotationAngle = 90 }
        } else if connection.isVideoOrientationSupported {
          connection.videoOrientation = .portrait
        }
        if connection.isVideoMirroringSupported {
          connection.automaticallyAdjustsVideoMirroring = false
          connection.isVideoMirrored = false
        }
      }
      session.commitConfiguration()
      configuredPosition = position
    }
    if !session.isRunning { session.startRunning() }
  }

  // ── 분석 (analysisQueue) ──

  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    guard let landmarker = landmarker else { return }
    let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
    if !gate.accept(pts) { return }
    // detect(videoFrame:) 는 시각이 엄격히 늘어나야 한다.
    let tMs = clock.next(pts)
    guard let pixel = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    let width = Double(CVPixelBufferGetWidth(pixel))
    let height = Double(CVPixelBufferGetHeight(pixel))
    do {
      let image = try MPImage(sampleBuffer: sampleBuffer, orientation: .up)
      let started = CACurrentMediaTime()
      let result = try landmarker.detect(videoFrame: image, timestampInMilliseconds: tMs)
      let inferMs = (CACurrentMediaTime() - started) * 1000
      let poses: [[[Double]]] = result.landmarks.map { pose in
        pose.map { p in [Double(p.x), Double(p.y), Double(p.z), p.visibility?.doubleValue ?? 0] }
      }
      errors.clear()
      let payload: [String: Any] = ["tMs": Double(tMs), "aspect": width / height, "poses": poses, "inferMs": inferMs]
      DispatchQueue.main.async { [weak self] in self?.onPose(payload) }
    } catch {
      // GPU 위임은 만들 때는 되고 돌릴 때 실패하는 기기가 있다 — CPU 로 다시 만들어 이어 간다.
      if let path = landmarkerPath, fallback.shouldRebuildOnCpu(activeDelegate: landmarkerDelegate) {
        buildLandmarker(path: path, poses: landmarkerPoses, runFailure: "추론 실패: \(error.localizedDescription)")
      } else {
        emitError("INFERENCE_FAILED", error.localizedDescription)
      }
    }
  }

  private func emitError(_ code: String, _ message: String) {
    analysisQueue.async { [weak self] in
      guard let self = self, self.errors.shouldEmit(code) else { return }
      DispatchQueue.main.async { [weak self] in self?.onPoseError(["code": code, "message": message]) }
    }
  }
}
