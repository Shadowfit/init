// 가입 실패를 «어느 칸이 틀렸는지» 로 바꾼다. 여기서 못 바꾸는 것(네트워크·서버 오류)은 팝업으로 알린다.
export type SignupField = 'username' | 'email' | 'password' | 'birthDate' | 'consent';

/** 가입은 됐는데 이어서 한 로그인이 실패한 경우 — «가입 실패» 로 보이면 다시 가입하다 «이미 가입» 을 만난다. */
export class SignedUpButLoginFailed extends Error {}

const BY_CODE: Record<string, { field: SignupField; message?: string }> = {
  U003: { field: 'email', message: '이미 가입한 이메일이에요' },
  // 서버 문구는 «닉네임» 인데 이 화면의 칸 이름은 «아이디» 다
  U004: { field: 'username', message: '이미 사용 중인 아이디예요' },
  U005: { field: 'consent' },
  U006: { field: 'consent' },
  U012: { field: 'birthDate' },
  M001: { field: 'username' },
};

export function signupFieldErrors(code?: string, message?: string): Partial<Record<SignupField, string>> {
  const known = code ? BY_CODE[code] : undefined;
  if (known) return { [known.field]: known.message ?? message };
  const errors: Partial<Record<SignupField, string>> = {};
  if (code !== 'C001' || !message) return errors;
  // 검증 실패는 «칸: 문구, 칸: 문구» 로 온다. 문구 안에도 쉼표가 있어 «, 칸이름:» 앞에서만 자른다.
  for (const part of message.split(/, (?=[A-Za-z][\w.[\]<>]*: )/)) {
    const [, name, text] = part.match(/^([A-Za-z]+)[^:]*: (.+)$/) ?? [];
    const field = name === 'consents' ? 'consent' : name;
    if (field === 'username' || field === 'email' || field === 'password' || field === 'birthDate' || field === 'consent') {
      errors[field] ??= text;
    }
  }
  return errors;
}
