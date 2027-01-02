package expo.modules.posecamera

import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals

/** 기대값은 Swift 시험과 같은 파일(`tests/fixtures/frame-rules.json`)이다. */
class PoseFrameRulesTest {
  private val fixtures = JsonParser.parseString(File(System.getProperty("fixtures")).readText()).asJsonObject

  private fun cases(key: String) = fixtures.getAsJsonArray(key).map { it.asJsonObject }
  private fun JsonObject.name() = get("name").asString
  private fun JsonElement.stringOrNull() = if (isJsonNull) null else asString
  private fun JsonArray.booleans() = map { if (it.isJsonNull) null else it.asBoolean }

  @Test fun frameGate() = cases("frameGate").forEach { c ->
    val gate = FrameGate()
    gate.setFps(c.get("fps").asInt)
    val actual = c.getAsJsonArray("tsNs").map { gate.accept(it.asLong) }
    assertEquals(c.getAsJsonArray("accepted").booleans(), actual, c.name())
  }

  @Test fun frameClock() = cases("frameClock").forEach { c ->
    val clock = FrameClock()
    val actual = c.getAsJsonArray("tsNs").map { clock.next(it.asLong) }
    assertEquals(c.getAsJsonArray("tMs").map { it.asLong }, actual, c.name())
  }

  @Test fun frameClockReset() {
    val clock = FrameClock()
    clock.next(5_000_500_000L)
    clock.reset()
    assertEquals(1000L, clock.next(1_000_500_000L))
  }

  @Test fun errorOnce() = cases("errorOnce").forEach { c ->
    val errors = ErrorOnce()
    val actual = c.getAsJsonArray("steps").map { step ->
      val code = step.stringOrNull()
      if (code == null) { errors.clear(); null } else errors.shouldEmit(code)
    }
    assertEquals(c.getAsJsonArray("emitted").booleans(), actual, c.name())
  }

  @Test fun delegateFallback() = cases("delegateFallback").forEach { c ->
    val fallback = DelegateFallback()
    assertEquals(listOf("GPU", "CPU"), fallback.candidates(), c.name())
    val actual = c.getAsJsonArray("failures").map { fallback.shouldRebuildOnCpu(it.asString) }
    assertEquals(c.getAsJsonArray("rebuild").booleans(), actual, c.name())
    assertEquals(c.getAsJsonArray("candidatesAfter").map { it.asString }, fallback.candidates(), c.name())
  }

  @Test fun cameraState() = cases("cameraState").forEach { c ->
    val actual = CameraStateRules.report(
      c.get("type").asString, c.get("errorReason").stringOrNull(), c.get("critical").asBoolean, c.get("wasOpen").asBoolean,
    )
    val expected = c.get("state").stringOrNull()?.let { CameraReport(it, c.get("reason").stringOrNull()) }
    assertEquals(expected, actual, c.name())
  }

  @Test fun props() {
    val props = fixtures.getAsJsonObject("props")
    fun pairs(key: String) = props.getAsJsonArray(key).map { it.asJsonArray[0] to it.asJsonArray[1] }
    pairs("facing").forEach { (i, o) -> assertEquals(o.asString, PoseFrameRules.facing(i.asString), "facing $i") }
    pairs("modelPath").forEach { (i, o) ->
      assertEquals(o.stringOrNull(), PoseFrameRules.modelPath(i.stringOrNull()), "modelPath $i")
    }
    pairs("maxPoses").forEach { (i, o) -> assertEquals(o.asInt, PoseFrameRules.clampPoses(i.asInt), "maxPoses $i") }
  }
}
