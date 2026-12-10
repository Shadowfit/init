Pod::Spec.new do |s|
  s.name           = 'PoseCamera'
  s.version        = '0.1.0'
  s.summary        = '폰에서 관절을 찾는 카메라 뷰 (MediaPipe Pose Landmarker)'
  s.description    = '카메라 미리보기를 그리고 프레임마다 관절 좌표만 JS 로 올린다. 사진은 내보내지 않는다.'
  s.license        = { :type => 'Proprietary' }
  s.author         = 'ShadowFit'
  s.homepage       = 'https://github.com/Shadowfit/init'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :git => 'https://github.com/Shadowfit/init.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  # 안드로이드(tasks-vision 0.10.35)와 같은 판 — 두 플랫폼 좌표가 같은 모델·후처리에서 나오게.
  s.dependency 'MediaPipeTasksVision', '0.10.35'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,swift}"
end
