import ExpoModulesCore

/// 폰에서 관절을 찾는 카메라 뷰(온디바이스 설계 2단계). 안드로이드 PoseCameraModule.kt 와 같은 모양이다.
public class PoseCameraModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PoseCamera")

    View(PoseCameraView.self) {
      Events("onPose", "onReady", "onPoseError", "onCameraState")

      Prop("active") { (view: PoseCameraView, value: Bool) in view.active = value }
      Prop("facing") { (view: PoseCameraView, value: String) in
        view.facing = PoseFrameRules.facing(value) == "back" ? .back : .front
      }
      Prop("modelPath") { (view: PoseCameraView, value: String?) in
        view.modelPath = PoseFrameRules.modelPath(value)
      }
      Prop("targetFps") { (view: PoseCameraView, value: Int) in view.targetFps = value }
      Prop("maxPoses") { (view: PoseCameraView, value: Int) in view.maxPoses = PoseFrameRules.clampPoses(value) }

      Prop("restartKey") { (view: PoseCameraView, value: Int) in view.restartKey = value }

      OnViewDidUpdateProps { (view: PoseCameraView) in view.applyProps() }
    }
  }
}
