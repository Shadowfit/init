plugins {
  kotlin("jvm") version "2.3.0"
}

kotlin {
  jvmToolchain(17)
}

sourceSets {
  main {
    kotlin {
      srcDir("../../android/src/main/java")
      // 안드로이드 클래스를 쓰는 파일은 뺀다 — 규칙 파일만.
      include("**/PoseFrameRules.kt")
    }
  }
}

dependencies {
  testImplementation(kotlin("test-junit5"))
  testImplementation("org.junit.jupiter:junit-jupiter:5.13.4")
  testRuntimeOnly("org.junit.platform:junit-platform-launcher")
  testImplementation("com.google.code.gson:gson:2.13.2")
}

tasks.test {
  useJUnitPlatform()
  val fixtures = file("../fixtures/frame-rules.json")
  inputs.file(fixtures)
  systemProperty("fixtures", fixtures.absolutePath)
  testLogging { events("passed", "failed", "skipped") }
}
