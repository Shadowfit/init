// swift-tools-version:5.9
// 카메라 규칙 Swift 시험(#1505) — Expo·CocoaPods 없이 ios/PoseFrameRules.swift 만 컴파일한다.
// 앱 빌드는 ios/PoseCamera.podspec 을 쓰고 이 파일을 보지 않는다. 실행: swift test
import PackageDescription

let package = Package(
  name: "PoseCameraRules",
  targets: [
    .target(name: "PoseCameraRules", path: "ios", sources: ["PoseFrameRules.swift"]),
    .testTarget(name: "PoseCameraRulesTests", dependencies: ["PoseCameraRules"], path: "tests/swift"),
  ]
)
