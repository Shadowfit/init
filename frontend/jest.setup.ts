// 네이티브 모듈이 없는 jest 환경용 전역 목. 화면이 import 하기만 해도 네이티브 호출이 일어나는 모듈만 여기 둔다.

// NetInfo — utils/network 의 useIsOffline 이 쓴다(운동 화면 F2, 오프라인 배너 #926).
// 라이브러리가 제공하는 공식 목: 기본 상태는 «연결됨».
jest.mock('@react-native-community/netinfo', () => require('@react-native-community/netinfo/jest/netinfo-mock.js'));
