/**
 * 정지된 계정 응답(백엔드 ErrorCode.ACCOUNT_SUSPENDED, 문서 40 R4)이면 보여 줄 문구를, 아니면 null 을 준다.
 * 로그인·재발급·일반 API 가 모두 403 + A009 로 온다. 문구에 풀리는 날이 들어 있어 서버 것을 그대로 쓴다.
 */
export function suspendedMessage(error: unknown): string | null {
  const data = (error as { response?: { data?: { code?: string; message?: string } } } | null)?.response?.data;
  return data?.code === 'A009' ? data.message ?? '이용이 정지된 계정입니다.' : null;
}
