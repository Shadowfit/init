/**
 * catch 로 받은 값(unknown)에서 화면이 읽는 것만 타입으로 꺼낸다 (#1418).
 * 객체면 같은 객체를 그대로 돌려주고, 문자열·undefined 처럼 객체가 아니면 빈 객체다.
 */
export type ErrorShape = {
  message?: string;
  response?: { status?: number; data?: { message?: string; code?: string } };
};

export function errorShape(e: unknown): ErrorShape {
  return typeof e === 'object' && e !== null ? (e as ErrorShape) : {};
}
