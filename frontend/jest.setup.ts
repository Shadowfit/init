// 네이티브 모듈이 없는 jest 환경용 전역 목. 화면이 import 하기만 해도 네이티브 호출이 일어나는 모듈만 여기 둔다.

// NetInfo — utils/network 의 useIsOffline 이 쓴다(운동 화면 F2, 오프라인 배너 #926).
// 라이브러리가 제공하는 공식 목: 기본 상태는 «연결됨».
jest.mock('@react-native-community/netinfo', () => require('@react-native-community/netinfo/jest/netinfo-mock.js'));

// AsyncStorage — 라이브러리 공식 메모리 목.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// 카메라 위치 확인(lib/cameraCheckStore) — 운동 화면 시험들은 «이미 확인함» 상태에서 시작한다.
// 확인 단계는 __tests__/cameraCheck.test.tsx 가 jest.unmock 으로 시험한다.
jest.mock('@/lib/cameraCheckStore', () => ({
  needsCameraCheck: jest.fn(() => Promise.resolve(false)),
  markCameraChecked: jest.fn(() => Promise.resolve()),
}));

// 건강 관련 안내(lib/healthNotice) — 운동 시작 전 확인창. 운동 화면 시험들은 «이미 확인함» 상태에서 시작한다.
// 안내 자체는 __tests__/healthNotice.test.tsx 가 jest.unmock 으로 실제 모듈을 시험한다.
jest.mock('@/lib/healthNotice', () => ({
  ...jest.requireActual('@/lib/healthNotice'),
  ensureHealthNoticeAcknowledged: jest.fn(() => Promise.resolve(true)),
}));

// 안전 영역 — 화면을 SafeAreaProvider 없이 그리는 시험이 useSafeAreaInsets 를 쓸 수 있게(라이브러리 공식 목, 여백 0).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
