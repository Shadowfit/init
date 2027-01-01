/**
 * Firebase 네이티브 모듈(GA4)은 켠 빌드에만 넣는다 — docs/decisions/app-usage-events.md 9절.
 * 끈 빌드에 넣으면 쓰지 않는 코드가 앱에 들어가고, 광고 번호 권한도 따라온다.
 * iOS 는 늘 뺀다: Firebase 27 은 앱 전체를 dynamic framework 로 바꿔야 한다. iOS 출시를 준비할 때 다시 본다.
 */
const android = process.env.GOOGLE_SERVICES_JSON?.trim() ? {} : { android: null };

module.exports = {
  dependencies: {
    '@react-native-firebase/app': { platforms: { ios: null, ...android } },
    '@react-native-firebase/analytics': { platforms: { ios: null, ...android } },
  },
};
