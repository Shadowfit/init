/**
 * 가입 화면의 생년월일 8자리(예: 20000131)를 서버가 받는 날짜(2000-01-31)로 바꾼다. 없는 날짜면 null.
 * 만 14세 판단은 서버가 한다(SignupAgePolicy) — 휴대폰 날짜는 바꿀 수 있고, 규칙을 두 곳에 두지 않으려고.
 */
export function parseBirthDate(input: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(input.replace(/[\s.\-/]/g, ''));
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const date = new Date(`${iso}T00:00:00Z`);
  // 2월 30일은 엔진에 따라 3월로 넘어가거나 Invalid Date 가 된다 — 되돌려 같을 때만 있는 날짜다
  return Number(m[1]) >= 1900 && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}
