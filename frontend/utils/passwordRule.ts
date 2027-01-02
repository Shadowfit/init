// 서버의 MemberRequestDto·PasswordResetConfirmDto 와 같은 조건 — 6자 이상, UTF-8 72바이트 이하(BCrypt 가 그 뒤를 버린다).
export const PASSWORD_HINT = '6자 이상 · 최대 72자(한글은 24자)';

/** 조건에 안 맞으면 입력창 아래에 보일 한 줄, 맞으면 undefined */
export function passwordError(password: string): string | undefined {
  if (!password) return '비밀번호를 입력해주세요';
  if (password.length < 6) return '6자 이상 입력해주세요';
  // UTF-8 바이트 수 — %XX 하나가 1바이트다
  if (encodeURIComponent(password).replace(/%[0-9A-F]{2}/g, 'x').length > 72) return '비밀번호가 너무 길어요 (한글은 24자까지)';
  return undefined;
}
