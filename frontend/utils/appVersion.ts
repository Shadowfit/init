/**
 * 최소 앱 버전 판정 (docs/decisions/minimum-app-version.md). React Native 를 import 하지 않는 순수 함수다.
 * 파일은 운영자가 infra/host/maintenance/app_version.py 로 쓴다.
 */
const VERSION = /^\d+(\.\d+){0,2}$/;

/** 서버가 준 값에서 이 플랫폼의 최소 버전을 꺼낸다. 형식이 틀리면 null — 오타 하나로 전원이 막히면 안 된다. */
export function parseMinVersion(body: unknown, platform: string): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const value = (body as Record<string, unknown>)[platform];
  return typeof value === 'string' && VERSION.test(value) ? value : null;
}

/** 점으로 나눠 숫자로 비교한다(1.10.0 > 1.9.0). 앱 버전을 못 읽으면 막지 않는다. */
export function isOutdated(current: string | undefined, minimum: string | null): boolean {
  if (!current || !minimum || !VERSION.test(current)) return false;
  const a = current.split('.').map(Number);
  const b = minimum.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff < 0;
  }
  return false;
}
