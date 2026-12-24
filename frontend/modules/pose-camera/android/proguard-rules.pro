# MediaPipe tasks-vision 0.10.35 는 R8 보존 규칙을 싣지 않는다(aar 에 proguard.txt 가 없다). 네이티브 코드(JNI)가 자바 클래스·메서드를
# 이름으로 찾고 protobuf lite 는 필드를 이름으로 읽으므로, 이름이 바뀌거나 지워지면 출시 빌드에서만 관절 찾기가 죽는다.
# Claude 선택(사용자 미확정): 필요한 것만 고르지 않고 패키지를 통째로 남긴다 — 빠뜨린 규칙은 실행해 봐야 드러나서다.
-keep class com.google.mediapipe.** { *; }
-keepclassmembers class * extends com.google.protobuf.GeneratedMessageLite { <fields>; }

# aar 에 들어 있지 않은 클래스 둘을 MediaPipe 자신이 참조해 R8 이 멈춘다. 성능 측정(GraphProfiler)과 그래프 템플릿 읽기에서만 쓰고
# 우리는 둘 다 부르지 않는다. 다른 누락은 계속 빌드에서 걸리게 이 둘만 적는다(-dontwarn com.google.mediapipe.** 로 넓히지 않는다).
-dontwarn com.google.mediapipe.proto.CalculatorProfileProto$CalculatorProfile
-dontwarn com.google.mediapipe.proto.GraphTemplateProto$CalculatorGraphTemplate
