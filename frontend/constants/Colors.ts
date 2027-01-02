// ShadowFit 앱 컬러 팔레트
/** 원래 색 값. 화면에서는 직접 쓰지 않고 아래 COLORS 의 «어디에 쓰는가» 이름으로 쓴다(docs/29-app-colors.md). */
const PALETTE = {
  lime: '#CAFF00',
  limeFaint: 'rgba(202, 255, 0, 0.15)',
  ink: '#000000',
  kakao: '#FEE500', // 카카오 로그인 버튼 — 카카오가 정한 색
};

export const COLORS = {
  // 라임색을 쓰는 용도. 한 용도의 색만 바꾸려면 그 줄만 고친다.
  action: PALETTE.lime,               // 누르는 것: 버튼·글자 링크
  onAction: PALETTE.ink,              // action 위의 글자·아이콘
  selected: PALETTE.lime,             // 고른 것: 선택지·탭·체크·칩
  selectedSurface: PALETTE.limeFaint, // 고른 것의 옅은 바탕
  onSelected: PALETTE.ink,            // selected 위의 글자·아이콘
  emphasis: PALETTE.lime,             // 강조하는 숫자·짧은 제목
  good: PALETTE.lime,                 // 좋은 결과: 점수·오름·완료
  progress: PALETTE.lime,             // 진행·기다림: 막대·슬라이더·도는 표시
  onProgress: PALETTE.ink,            // progress 로 채운 것 위의 글자
  record: PALETTE.lime,               // 기록이 있다는 표시(점수가 없는 날의 달력 점)
  highlight: PALETTE.lime,            // 눈에 띄어야 하는 카드 테두리·새 알림·배지
  onHighlight: PALETTE.ink,           // highlight 위의 글자·아이콘
  decor: '#999999',                // 꾸밈 아이콘 — 라임을 쓰지 않는다
  decorSurface: '#2A2A2A',    // 꾸밈 바탕
  brand: PALETTE.lime,                // 앱 이름·로고
  kakao: PALETTE.kakao,               // 카카오 로그인 버튼 바탕
  onKakao: PALETTE.ink,               // 그 위의 글자

  // Background
  background: '#0D0D0D',
  surface: '#1A1A1A',
  surfaceLight: '#2A2A2A',
  card: '#1E1E1E',
  cardBorder: '#333333',

  // Text — 읽는 글자는 네 배경(background·surface·surfaceLight·card) 어디서나 명암비 4.5 이상(utils/colorContrast.test.cjs, #1550)
  text: '#FFFFFF',
  textSecondary: '#B3B3B3',
  textMuted: '#949494',
  textPlaceholder: '#949494',

  // Status
  success: '#4CAF50',
  warning: '#FF9800',
  error: '#FF4444',
  errorFill: '#D32F2F', // 흰 글자를 얹는 빨간 바탕(알림 숫자)
  info: '#2196F3',

  // Sync rate colors — 낮음은 오류(error)의 빨강과 다르게 둔다. 점수가 낮은 것은 위험이나 고장이 아니다(#1549)
  syncHigh: '#CAFF00',
  syncMid: '#FF9800',
  syncLow: '#E57373',

  // Misc
  border: '#333333',
  divider: '#2A2A2A',
  overlay: 'rgba(0, 0, 0, 0.5)',
  transparent: 'transparent',
  white: '#FFFFFF',
  black: '#000000',
};

export const FONT_SIZE = {
  xs: 11,
  sm: 13,
  md: 15,
  lg: 17,
  xl: 20,
  xxl: 24,
  title: 28,
  hero: 36,
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

export const RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 9999,
};

// react-navigation 호환용 (기존 코드 호환)
export default {
  light: {
    text: COLORS.black,
    background: COLORS.white,
    tint: COLORS.action,
    tabIconDefault: '#ccc',
    tabIconSelected: COLORS.selected,
  },
  dark: {
    text: COLORS.text,
    background: COLORS.background,
    tint: COLORS.action,
    tabIconDefault: COLORS.textMuted,
    tabIconSelected: COLORS.selected,
  },
};
