// 예시 값 — 날짜별 활성 회원을 주는 API 가 아직 없다. 개발 서버에서만 보이고 운영 빌드에는 나오지 않는다.
// 백엔드 집계가 생기면 이 파일을 지우고 실제 값을 쓴다.
const OFFSETS = [-9, -6, -7, -4, -5, -2, 0];

export function mockActiveMembers(now: number) {
  const week = OFFSETS.map((o) => Math.max(0, now + o));
  return { week, weekAgo: week[0] };
}
