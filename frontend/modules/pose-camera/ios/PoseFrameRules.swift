/// 카메라 없이 판단할 수 있는 규칙(#1505). **AVFoundation·MediaPipe·Expo 를 import 하지 않는다** —
/// Swift 패키지 시험(`Package.swift`)이 이 파일만 컴파일한다.
///
/// 안드로이드 `PoseFrameRules.kt` 와 같은 일을 한다. 고치면 `tests/fixtures/frame-rules.json` 을 두 언어 시험이 함께 본다.
enum PoseFrameRules {
  static let defaultFps = 15

  static func clampFps(_ fps: Int) -> Int { min(30, max(1, fps)) }

  static func clampPoses(_ poses: Int) -> Int { min(4, max(1, poses)) }

  /// "back" 만 후면, 나머지는 전면.
  static func facing(_ value: String) -> String { value == "back" ? "back" : "front" }

  /// `file://` 를 떼고, 비었으면 nil.
  static func modelPath(_ value: String?) -> String? {
    guard var path = value else { return nil }
    if path.hasPrefix("file://") { path = String(path.dropFirst("file://".count)) }
    return path.isEmpty ? nil : path
  }
}

/// 목표 fps 보다 촘촘한 프레임을 버린다. 80% 여유 — 카메라 간격이 조금씩 흔들려도 목표치를 지키게.
struct FrameGate {
  private var minGapSec: Double
  private var lastAcceptedSec: Double?

  init(fps: Int = PoseFrameRules.defaultFps) {
    minGapSec = 1.0 / Double(PoseFrameRules.clampFps(fps))
  }

  mutating func setFps(_ fps: Int) {
    minGapSec = 1.0 / Double(PoseFrameRules.clampFps(fps))
  }

  mutating func accept(_ ptsSec: Double) -> Bool {
    if let last = lastAcceptedSec, ptsSec - last < minGapSec * 0.8 { return false }
    lastAcceptedSec = ptsSec
    return true
  }
}

/// MediaPipe 에 넘기는 시각(ms)은 엄격히 늘어나야 한다 — 같거나 거꾸로 가면 1ms 늘린다.
struct FrameClock {
  private var lastTsMs = -1

  mutating func next(_ ptsSec: Double) -> Int {
    let tMs = max(Int((ptsSec * 1000).rounded(.down)), lastTsMs + 1)
    lastTsMs = tMs
    return tMs
  }

  /// 모델을 새로 만들면 기준을 지운다.
  mutating func reset() { lastTsMs = -1 }
}

/// AVCaptureSession.InterruptionReason 의 원시값 → 앱에 올릴 이유. nil 이면 올리지 않는다.
enum CameraStateRules {
  static func interruptionReason(_ raw: Int) -> String? {
    switch raw {
    case 1: return nil  // 앱이 뒤로 감 — 앱이 이미 알고 카메라를 멈춘다
    case 2, 3: return "IN_USE"  // 다른 앱·전화가 마이크나 카메라를 씀
    case 4: return "SPLIT_VIEW"  // 여러 앱이 화면을 나눠 씀
    case 5: return "HOT"  // 시스템 부하(발열)
    default: return "ERROR"
    }
  }
}

/// GPU 가 안 되면 CPU 로. 실행 중 GPU 가 한 번 실패하면 다시 GPU 를 시도하지 않는다(#1501 에서 다시 본다).
struct DelegateFallback {
  private var gpuBroken = false

  func candidates() -> [String] { gpuBroken ? ["CPU"] : ["GPU", "CPU"] }

  /// 추론이 실패했을 때 — true 면 CPU 로 다시 만든다. false 면 오류를 올린다.
  mutating func shouldRebuildOnCpu(activeDelegate: String) -> Bool {
    if activeDelegate != "GPU" || gpuBroken { return false }
    gpuBroken = true
    return true
  }
}

/// 같은 오류가 프레임마다 쏟아지지 않게, 코드가 바뀔 때만 올린다.
struct ErrorOnce {
  private var lastCode: String?

  mutating func shouldEmit(_ code: String) -> Bool {
    if lastCode == code { return false }
    lastCode = code
    return true
  }

  /// 프레임 하나가 성공하면 지운다 — 다음 오류는 같은 코드라도 다시 올린다.
  mutating func clear() { lastCode = nil }
}
