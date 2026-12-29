/**
 * 토큰 재발급·경합 (services/api.ts, 이슈 #135·#170·#171·#848). 문서 38 F1 «인증 경합 로직에 테스트 없음».
 *
 * 네트워크는 axios 기본 어댑터를 가짜로 바꿔 가로챈다 — api 와 재발급 전용 클라이언트가 둘 다 axios.create 로
 * 만들어지므로, import 전에 axios.defaults.adapter 를 바꾸면 둘 다 이 어댑터를 쓴다.
 * 저장소(secureStorage)·라우터·authStore 는 가짜로 둔다. 여기서 보는 것은 «요청이 몇 번, 어떤 순서로 나가고
 * 언제 로그아웃하는가» 다.
 */
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';

// ── 가짜 저장소 ───────────────────────────────────────────────────────────
const mockStore = new Map<string, string>();
const mockWrites: string[] = [];
jest.mock('@/services/secureStorage', () => ({
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => {
    mockWrites.push(k);
    mockStore.set(k, v);
  }),
  deleteItemAsync: jest.fn(async (k: string) => {
    mockStore.delete(k);
  }),
}));

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ router: { replace: (...a: unknown[]) => mockReplace(...a) } }));

const mockAlert = jest.fn();
jest.mock('@/utils/alert', () => ({ Alert: { alert: (...a: unknown[]) => mockAlert(...a) } }));

const mockForceLogout = jest.fn(async () => {});
const mockApplyReissued = jest.fn();
jest.mock('@/stores/authStore', () => ({
  useAuthStore: { getState: () => ({ forceLogout: mockForceLogout, applyReissuedTokens: mockApplyReissued }) },
}));

// ── 가짜 서버 ─────────────────────────────────────────────────────────────
type Handler = (config: InternalAxiosRequestConfig) => Promise<{ status: number; data?: unknown; headers?: Record<string, string> }>;
let mockServer: Handler = async () => ({ status: 200, data: {} });
const calls: { url?: string; auth?: string }[] = [];

function respond(config: InternalAxiosRequestConfig, status: number, data: unknown = {}, headers: Record<string, string> = {}) {
  const response = { status, data, headers, config, statusText: String(status) };
  if (status >= 200 && status < 300) return response;
  throw new AxiosError(`status ${status}`, 'ERR_BAD_RESPONSE', config, {}, response as any);
}

axios.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
  calls.push({ url: config.url, auth: config.headers?.Authorization as string | undefined });
  const r = await mockServer(config);
  return respond(config, r.status, r.data, r.headers);
}) as any;

/** 네트워크가 끊긴 실패 — 응답이 없고 요청은 나갔다(isTransientFailure 가 «일시적» 으로 본다). */
function networkDown(config: InternalAxiosRequestConfig): never {
  throw new AxiosError('Network Error', 'ERR_NETWORK', config, {});
}

// import 는 파일 본문보다 먼저 실행되므로(끌어올림) 위 어댑터를 넣은 **뒤에** require 로 불러야 한다 —
// 그래야 api 와 재발급 클라이언트가 axios.create 될 때 가짜 어댑터를 물려받는다.
const api: typeof import('@/services/api').default = require('@/services/api').default;
const { bumpSessionVersion }: typeof import('@/services/sessionVersion') = require('@/services/sessionVersion');

/** 약속 하나를 미리 만들어 두고 나중에 푼다 — «재발급이 도는 동안» 을 만들 때 쓴다. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const isReissue = (c: InternalAxiosRequestConfig) => c.url === '/member/reissue';

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.clear();
  mockWrites.length = 0;
  calls.length = 0;
  mockStore.set('accessToken', 'old-access');
  mockStore.set('refreshToken', 'old-refresh');
});

describe('문의 번호(#1506)', () => {
  const fail = (status: number, headers: Record<string, string> = { 'x-request-id': 'abc123def456' }) => {
    mockServer = async () => ({ status, data: { message: '문제가 생겼어요' }, headers });
    return api.get('/x').catch((e) => e.response.data.message);
  };

  it('5xx 면 안내 문구 뒤에 번호를 붙인다', async () => {
    expect(await fail(500)).toBe('문제가 생겼어요\n문의 번호: abc123def456');
  });

  it('사용자가 고칠 수 있는 4xx 에는 붙이지 않는다', async () => {
    expect(await fail(400)).toBe('문제가 생겼어요');
  });

  it('번호가 없는 응답(앞단 프록시의 502 등)은 그대로 둔다', async () => {
    expect(await fail(502, {})).toBe('문제가 생겼어요');
  });
});

describe('401 → 재발급 → 재시도', () => {
  it('재발급한 토큰으로 한 번 다시 보내고 성공한다. refresh 를 access 보다 먼저 저장한다(#171)', async () => {
    mockServer = async (c) => {
      if (isReissue(c)) return { status: 200, data: { accessToken: 'new-access', refreshToken: 'new-refresh' } };
      return c.headers.Authorization === 'Bearer new-access' ? { status: 200, data: { ok: true } } : { status: 401 };
    };

    const res = await api.get('/reports/1');

    expect(res.data).toEqual({ ok: true });
    expect(calls.map((c) => c.url)).toEqual(['/reports/1', '/member/reissue', '/reports/1']);
    expect(mockStore.get('accessToken')).toBe('new-access');
    expect(mockStore.get('refreshToken')).toBe('new-refresh');
    expect(mockWrites).toEqual(['refreshToken', 'accessToken']);
    expect(mockApplyReissued).toHaveBeenCalledWith('new-access', 'new-refresh');
    expect(mockForceLogout).not.toHaveBeenCalled();
  });

  it('재발급 요청에는 만료된 access 를 싣지 않는다', async () => {
    mockServer = async (c) =>
      isReissue(c) ? { status: 200, data: { accessToken: 'a2', refreshToken: 'r2' } }
        : c.headers.Authorization === 'Bearer a2' ? { status: 200 } : { status: 401 };

    await api.get('/x');

    expect(calls.find((c) => c.url === '/member/reissue')?.auth).toBeUndefined();
  });

  it('동시에 401 이 셋 터져도 재발급은 한 번만 돈다(#135)', async () => {
    const gate = deferred<void>();
    mockServer = async (c) => {
      if (isReissue(c)) {
        await gate.promise;
        return { status: 200, data: { accessToken: 'new-access', refreshToken: 'new-refresh' } };
      }
      return c.headers.Authorization === 'Bearer new-access' ? { status: 200 } : { status: 401 };
    };

    const all = Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);
    await new Promise((r) => setTimeout(r, 0));
    gate.resolve();
    await all;

    expect(calls.filter((c) => c.url === '/member/reissue')).toHaveLength(1);
  });

  it('새 토큰으로도 401 이면 그건 권한 문제다 — 재시도는 한 번뿐, 로그아웃은 한 번', async () => {
    mockServer = async (c) => (isReissue(c) ? { status: 200, data: { accessToken: 'a2', refreshToken: 'r2' } } : { status: 401 });

    await expect(api.get('/admin')).rejects.toBeTruthy();

    expect(calls.filter((c) => c.url === '/admin')).toHaveLength(2);
    expect(mockForceLogout).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });
});

describe('재발급 실패의 종류를 가른다(#848)', () => {
  it('서버가 «이 토큰은 안 된다»(401) 고 하면 세션이 끝났다 — 로그아웃', async () => {
    mockServer = async () => ({ status: 401 });

    await expect(api.get('/x')).rejects.toBeTruthy();

    expect(mockForceLogout).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });

  it('서버가 잠시 못 받으면(503) 로그아웃하지 않는다 — 이 요청만 실패', async () => {
    mockServer = async (c) => (isReissue(c) ? { status: 503 } : { status: 401 });

    await expect(api.get('/x')).rejects.toBeTruthy();

    expect(mockForceLogout).not.toHaveBeenCalled();
    expect(mockStore.get('refreshToken')).toBe('old-refresh'); // 토큰도 그대로
  });

  it('네트워크가 끊겨도 로그아웃하지 않는다', async () => {
    mockServer = async (c) => (isReissue(c) ? networkDown(c) : { status: 401 });

    await expect(api.get('/x')).rejects.toBeTruthy();

    expect(mockForceLogout).not.toHaveBeenCalled();
  });

  it('refresh 가 아예 없으면 실패 — 로그아웃', async () => {
    mockStore.delete('refreshToken');
    mockServer = async () => ({ status: 401 });

    await expect(api.get('/x')).rejects.toBeTruthy();

    expect(calls.some((c) => c.url === '/member/reissue')).toBe(false);
    expect(mockForceLogout).toHaveBeenCalledTimes(1);
  });
});

describe('세션이 바뀐 뒤의 늦은 응답(#170)', () => {
  it('재발급이 도는 사이 로그아웃·계정 전환이 있으면 그 결과를 저장하지 않고, 새 세션을 로그아웃시키지 않는다', async () => {
    const gate = deferred<void>();
    mockServer = async (c) => {
      if (isReissue(c)) {
        await gate.promise;
        return { status: 200, data: { accessToken: 'A-new', refreshToken: 'A-refresh' } };
      }
      return { status: 401 };
    };

    const req = api.get('/x');
    await new Promise((r) => setTimeout(r, 0));
    // 재발급이 기다리는 동안 B 가 로그인했다
    bumpSessionVersion();
    mockStore.set('accessToken', 'B-access');
    mockStore.set('refreshToken', 'B-refresh');
    gate.resolve();

    await expect(req).rejects.toBeTruthy();
    expect(mockStore.get('accessToken')).toBe('B-access');
    expect(mockStore.get('refreshToken')).toBe('B-refresh');
    expect(mockApplyReissued).not.toHaveBeenCalled();
    expect(mockForceLogout).not.toHaveBeenCalled();
  });

  it('옛 세션에서 나간 요청의 401 은 재발급도 로그아웃도 하지 않는다', async () => {
    const gate = deferred<void>();
    mockServer = async () => {
      await gate.promise;
      return { status: 401 };
    };

    const req = api.get('/x');
    await new Promise((r) => setTimeout(r, 0));
    bumpSessionVersion(); // 응답이 오기 전에 세션이 바뀌었다
    gate.resolve();

    await expect(req).rejects.toBeTruthy();
    expect(calls.some((c) => c.url === '/member/reissue')).toBe(false);
    expect(mockForceLogout).not.toHaveBeenCalled();
  });
});

describe('인증 헤더가 없던 요청', () => {
  it('로그인 실패(401)는 재발급·로그아웃을 하지 않는다 — 잘못된 비밀번호를 알려야 한다', async () => {
    mockStore.clear(); // 로그인 전 — 토큰 없음
    mockServer = async () => ({ status: 401 });

    await expect(api.post('/member/login', { email: 'a', password: 'b' })).rejects.toBeTruthy();

    expect(calls.map((c) => c.url)).toEqual(['/member/login']);
    expect(mockForceLogout).not.toHaveBeenCalled();
  });
});

describe('정지된 계정(403 A009, 문서 40 R4)', () => {
  const SUSPENDED = { status: 403, data: { code: 'A009', message: '이용이 정지된 계정입니다. 2027년 1월 1일 09:00까지 이용할 수 없습니다.' } };

  /** 실제 forceLogout 처럼 세션 버전을 올린다 — 안내가 한 번만 뜨는 근거라 가짜도 같게 둔다. */
  beforeEach(() => mockForceLogout.mockImplementation(async () => { bumpSessionVersion(); }));
  afterEach(() => mockForceLogout.mockImplementation(async () => {}));

  it('동시에 여러 요청이 막혀도 재발급 없이 한 번만 로그아웃하고 이유를 알린다', async () => {
    mockServer = async () => SUSPENDED;

    await Promise.allSettled([api.get('/a'), api.get('/b')]);

    expect(calls.some((c) => c.url === '/member/reissue')).toBe(false);
    expect(mockForceLogout).toHaveBeenCalledTimes(1);
    expect(mockAlert).toHaveBeenCalledTimes(1);
    expect(mockAlert).toHaveBeenCalledWith('이용이 정지된 계정이에요', SUSPENDED.data.message);
  });

  it('access 가 만료된 뒤 재발급에서 정지를 알게 돼도 똑같이 한 번 알린다', async () => {
    mockServer = async (c) => (isReissue(c) ? SUSPENDED : { status: 401 });

    await Promise.allSettled([api.get('/a'), api.get('/b')]);

    expect(mockForceLogout).toHaveBeenCalledTimes(1);
    expect(mockAlert).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });

  it('다른 403 은 로그아웃이 아니다', async () => {
    mockServer = async () => ({ status: 403, data: { code: 'G002', message: '그룹 멤버만' } });
    await expect(api.get('/x')).rejects.toBeTruthy();
    expect(mockForceLogout).not.toHaveBeenCalled();
  });
});
