/**
 * Firebase 네이티브 모듈(GA4)은 켠 빌드에만 넣는다 — docs/decisions/app-usage-events.md 9절.
 * 끈 빌드에 넣으면 쓰지 않는 코드가 앱에 들어가고, 광고 번호 권한도 따라온다.
 * iOS 는 늘 뺀다: Firebase 27 은 앱 전체를 dynamic framework 로 바꿔야 한다. iOS 출시를 준비할 때 다시 본다.
 *
 * 구글·카카오 로그인은 안드로이드만 쓴다(lib/socialSdk.android.ts). 구글 쪽은 iOS 에서 pod 설치도 막아서 iOS 에는 넣지 않는다.
 */
const android = process.env.GOOGLE_SERVICES_JSON?.trim() ? {} : { android: null };

module.exports = {
  dependencies: {
    '@react-native-firebase/app': { platforms: { ios: null, ...android } },
    '@react-native-firebase/analytics': { platforms: { ios: null, ...android } },
    'react-native-nitro-google-signin': { platforms: { ios: null } },
    'react-native-nitro-modules': { platforms: { ios: null } },
    '@react-native-kakao/core': { platforms: { ios: null } },
    '@react-native-kakao/user': { platforms: { ios: null } },
  },
};
