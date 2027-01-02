package expo.modules.posecamera

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * 폰에서 관절을 찾는 카메라 뷰(온디바이스 설계 2단계).
 *
 * 화면에는 카메라 미리보기를 그리고, 프레임마다 MediaPipe Pose Landmarker 를 돌려 관절 좌표만 JS 로 올린다.
 * 사진은 어디로도 나가지 않는다. 어느 사람을 볼지·언제 서버에 묶어 보낼지는 JS 가 정한다(lib/devicePose).
 */
class PoseCameraModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PoseCamera")

    View(PoseCameraView::class) {
      Events("onPose", "onReady", "onPoseError", "onCameraState")

      Prop("active") { view: PoseCameraView, value: Boolean -> view.setActive(value) }
      Prop("facing") { view: PoseCameraView, value: String -> view.setFacing(value) }
      Prop("modelPath") { view: PoseCameraView, value: String? -> view.setModelPath(value) }
      Prop("targetFps") { view: PoseCameraView, value: Int -> view.setTargetFps(value) }
      Prop("maxPoses") { view: PoseCameraView, value: Int -> view.setMaxPoses(value) }

      Prop("restartKey") { view: PoseCameraView, value: Int -> view.setRestartKey(value) }

      OnViewDidUpdateProps { view: PoseCameraView -> view.applyProps() }
      OnViewDestroys { view: PoseCameraView -> view.release() }
    }
  }
}
