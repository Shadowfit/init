import { LocaleConfig } from 'react-native-calendars';

// 달력의 달·요일 이름을 한국어로 바꾼다. 설정하지 않으면 영어로 나온다.
// app/_layout.tsx 가 한 번 읽어 앱의 모든 달력에 적용한다. 머리글 순서(«2026년 12월»)는 화면의 monthFormat 이 정한다.
const months = Array.from({ length: 12 }, (_, i) => `${i + 1}월`);

LocaleConfig.locales.ko = {
  monthNames: months,
  monthNamesShort: months,
  dayNames: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'],
  dayNamesShort: ['일', '월', '화', '수', '목', '금', '토'],
  today: '오늘',
  // 화면 읽기가 날짜를 읽는 순서. 없으면 «수요일 30 12월 2026» 으로 읽는다
  formatAccessibilityLabel: 'yyyy년 M월 d일 dddd',
};
LocaleConfig.defaultLocale = 'ko';
