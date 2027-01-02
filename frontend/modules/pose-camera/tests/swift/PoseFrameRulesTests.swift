import Foundation
import XCTest
@testable import PoseCameraRules

/// 기대값은 Kotlin 시험과 같은 파일(`tests/fixtures/frame-rules.json`)이다.
final class PoseFrameRulesTests: XCTestCase {
  private struct Fixtures: Decodable {
    struct Gate: Decodable { let name: String; let fps: Int; let tsNs: [Int]; let accepted: [Bool] }
    struct Clock: Decodable { let name: String; let tsNs: [Int]; let tMs: [Int] }
    struct Errors: Decodable { let name: String; let steps: [String?]; let emitted: [Bool?] }
    struct Fallback: Decodable { let name: String; let failures: [String]; let rebuild: [Bool]; let candidatesAfter: [String] }
    struct Props: Decodable { let facing: [[String]]; let modelPath: [[String?]]; let maxPoses: [[Int]] }
    let frameGate: [Gate]
    let frameClock: [Clock]
    let errorOnce: [Errors]
    let delegateFallback: [Fallback]
    let props: Props
    let iosInterruption: [[InterruptionValue]]
  }

  /// [원시값, 이유] 한 줄 — 숫자와 문자열·null 이 섞여 있다.
  private enum InterruptionValue: Decodable {
    case number(Int), text(String), none
    init(from decoder: Decoder) throws {
      let c = try decoder.singleValueContainer()
      if c.decodeNil() { self = .none } else if let n = try? c.decode(Int.self) { self = .number(n) } else { self = .text(try c.decode(String.self)) }
    }
  }

  private func fixtures() throws -> Fixtures {
    let url = URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("fixtures/frame-rules.json")
    return try JSONDecoder().decode(Fixtures.self, from: Data(contentsOf: url))
  }

  private func seconds(_ ns: Int) -> Double { Double(ns) / 1_000_000_000 }

  func testFrameGate() throws {
    for c in try fixtures().frameGate {
      var gate = FrameGate()
      gate.setFps(c.fps)
      let actual = c.tsNs.map { gate.accept(seconds($0)) }
      XCTAssertEqual(actual, c.accepted, c.name)
    }
  }

  func testFrameClock() throws {
    for c in try fixtures().frameClock {
      var clock = FrameClock()
      let actual = c.tsNs.map { clock.next(seconds($0)) }
      XCTAssertEqual(actual, c.tMs, c.name)
    }
  }

  func testFrameClockReset() {
    var clock = FrameClock()
    _ = clock.next(5.0005)
    clock.reset()
    XCTAssertEqual(clock.next(1.0005), 1000)
  }

  func testErrorOnce() throws {
    for c in try fixtures().errorOnce {
      var errors = ErrorOnce()
      let actual: [Bool?] = c.steps.map { code in
        guard let code = code else { errors.clear(); return nil }
        return errors.shouldEmit(code)
      }
      XCTAssertEqual(actual, c.emitted, c.name)
    }
  }

  func testDelegateFallback() throws {
    for c in try fixtures().delegateFallback {
      var fallback = DelegateFallback()
      XCTAssertEqual(fallback.candidates(), ["GPU", "CPU"], c.name)
      let actual = c.failures.map { fallback.shouldRebuildOnCpu(activeDelegate: $0) }
      XCTAssertEqual(actual, c.rebuild, c.name)
      XCTAssertEqual(fallback.candidates(), c.candidatesAfter, c.name)
    }
  }

  func testInterruptionReason() throws {
    for p in try fixtures().iosInterruption {
      guard case let .number(raw) = p[0] else { return XCTFail("원시값이 숫자가 아니다") }
      var expected: String?
      if case let .text(reason) = p[1] { expected = reason }
      XCTAssertEqual(CameraStateRules.interruptionReason(raw), expected, "raw \(raw)")
    }
  }

  func testProps() throws {
    let props = try fixtures().props
    for p in props.facing { XCTAssertEqual(PoseFrameRules.facing(p[0]), p[1], "facing \(p[0])") }
    for p in props.modelPath { XCTAssertEqual(PoseFrameRules.modelPath(p[0]), p[1], "modelPath \(String(describing: p[0]))") }
    for p in props.maxPoses { XCTAssertEqual(PoseFrameRules.clampPoses(p[0]), p[1], "maxPoses \(p[0])") }
  }
}
