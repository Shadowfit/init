/** catch 로 받은 값에서 화면에 보여 줄 문장을 꺼낸다. 던져진 값은 Error 가 아닐 수도 있다. */
export function errorMessage(error: unknown, fallback = '요청을 처리하지 못했어요.'): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
