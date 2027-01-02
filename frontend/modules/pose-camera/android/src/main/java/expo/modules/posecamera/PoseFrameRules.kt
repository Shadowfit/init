package expo.modules.posecamera

/**
 * 카메라 없이 판단할 수 있는 규칙(#1505). **안드로이드·MediaPipe 클래스를 쓰지 않는다** — JVM 시험(`tests/kotlin`)이
 * 이 파일만 컴파일한다.
 *
 * iOS `PoseFrameRules.swift` 와 같은 일을 한다. 고치면 `tests/fixtures/frame-rules.json` 을 두 언어 시험이 함께 본다.
 */
internal object PoseFrameRules {
  const val DEFAULT_FPS = 15

  fun clampFps(fps: Int): Int = fps.coerceIn(1, 30)

  fun clampPoses(poses: Int): Int = poses.coerceIn(1, 4)

  /** "back" 만 후면, 나머지는 전면. */
  fun facing(value: String): String = if (value == "back") "back" else "front"

  /** `file://` 를 떼고, 비었으면 null. */
  fun modelPath(value: String?): String? = value?.removePrefix("file://")?.takeIf { it.isNotEmpty() }
}

/** 목표 fps 보다 촘촘한 프레임을 버린다. 80% 여유 — 카메라 간격이 조금씩 흔들려도 목표치를 지키게. */
internal class FrameGate(fps: Int = PoseFrameRules.DEFAULT_FPS) {
  @Volatile private var minGapNs = gapNs(fps)
  private var lastAcceptedNs: Long? = null

  fun setFps(fps: Int) {
    minGapNs = gapNs(fps)
  }

  fun accept(tsNs: Long): Boolean {
    val last = lastAcceptedNs
    if (last != null && tsNs - last < minGapNs * 8 / 10) return false
    lastAcceptedNs = tsNs
    return true
  }

  private fun gapNs(fps: Int) = 1_000_000_000L / PoseFrameRules.clampFps(fps)
}

/** MediaPipe 에 넘기는 시각(ms)은 엄격히 늘어나야 한다 — 같거나 거꾸로 가면 1ms 늘린다. */
internal class FrameClock {
  private var lastTsMs = -1L

  fun next(tsNs: Long): Long {
    val tMs = maxOf(tsNs / 1_000_000L, lastTsMs + 1)
    lastTsMs = tMs
    return tMs
  }

  /** 모델을 새로 만들면 기준을 지운다. */
  fun reset() {
    lastTsMs = -1L
  }
}

/** GPU 가 안 되면 CPU 로. 실행 중 GPU 가 한 번 실패하면 다시 GPU 를 시도하지 않는다(#1501 에서 다시 본다). */
internal class DelegateFallback {
  private var gpuBroken = false

  fun candidates(): List<String> = if (gpuBroken) listOf("CPU") else listOf("GPU", "CPU")

  /** 추론이 실패했을 때 — true 면 CPU 로 다시 만든다. false 면 오류를 올린다. */
  fun shouldRebuildOnCpu(activeDelegate: String): Boolean {
    if (activeDelegate != "GPU" || gpuBroken) return false
    gpuBroken = true
    return true
  }
}

/** 앱에 올리는 카메라 상태 — `onCameraState`. state 는 interrupted(저절로 돌아올 수 있음)·failed·running. */
internal data class CameraReport(val state: String, val reason: String?)

/**
 * CameraX 의 상태 → 앱에 올릴 것. 올릴 게 없으면 null.
 *
 * 앱이 뒤로 가서 닫히는 것(오류 없는 CLOSING·CLOSED)은 올리지 않는다. PENDING_OPEN 은 한 번 열린 뒤에만 «빼앗겼다» 로 본다.
 */
internal object CameraStateRules {
  fun report(type: String, errorReason: String?, critical: Boolean, wasOpen: Boolean): CameraReport? = when {
    errorReason != null -> CameraReport(if (critical) "failed" else "interrupted", errorReason)
    type == "OPEN" -> CameraReport("running", null)
    type == "PENDING_OPEN" && wasOpen -> CameraReport("interrupted", "IN_USE")
    else -> null
  }
}

/** 같은 오류가 프레임마다 쏟아지지 않게, 코드가 바뀔 때만 올린다. */
internal class ErrorOnce {
  private var lastCode: String? = null

  fun shouldEmit(code: String): Boolean {
    if (lastCode == code) return false
    lastCode = code
    return true
  }

  /** 프레임 하나가 성공하면 지운다 — 다음 오류는 같은 코드라도 다시 올린다. */
  fun clear() {
    lastCode = null
  }
}
