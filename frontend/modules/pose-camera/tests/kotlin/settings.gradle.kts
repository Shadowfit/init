// 카메라 규칙 JVM 시험(#1505) — Expo·안드로이드 SDK 없이 PoseFrameRules.kt 만 컴파일한다.
// 래퍼는 백엔드 것을 쓴다: backend/gradlew -p frontend/modules/pose-camera/tests/kotlin test
pluginManagement {
  repositories {
    gradlePluginPortal()
    mavenCentral()
  }
}

dependencyResolutionManagement {
  repositories { mavenCentral() }
}

rootProject.name = "pose-camera-rules-test"
