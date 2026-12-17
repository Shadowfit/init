import { POSE_MODELS, type PoseModelVariant } from './modelSpec';

/**
 * 웹(브라우저)에서 쓸 관절 모델(.task) 받기 — 앱은 model.ts.
 *
 * 앱과 같은 파일(같은 URL·같은 판)을 받아 SHA-256 으로 확인한 뒤 blob: 주소로 돌려준다. PoseCameraView.web 이 그 주소로
 * 모델을 만든다. 브라우저 Web Crypto 에는 MD5 가 없어 SHA-256 을 쓴다(modelSpec.ts 에 둘 다 있다).
 *
 * 파일 저장소가 없으니 탭을 새로 열면 다시 받는다 — 다만 모델 서버가 `Cache-Control: public, max-age=3600` 을 주므로
 * 한 시간 안에는 브라우저 HTTP 캐시에서 온다. 같은 탭에서는 한 번 받은 blob 을 계속 쓴다.
 */
export { POSE_MODELS, type PoseModelVariant } from './modelSpec';

const ready = new Map<PoseModelVariant, Promise<string>>();

/** 모델의 blob: 주소. 같은 모델을 동시에 두 번 받지 않고, 실패하면 다음 호출이 다시 받는다. */
export function ensurePoseModel(variant: PoseModelVariant): Promise<string> {
  const known = ready.get(variant);
  if (known) return known;
  const task = download(variant).catch((e: unknown) => {
    ready.delete(variant);
    throw e;
  });
  ready.set(variant, task);
  return task;
}

async function download(variant: PoseModelVariant): Promise<string> {
  const spec = POSE_MODELS[variant];
  const res = await fetch(spec.url);
  if (!res.ok) throw new Error(`관절 모델을 받지 못했어요(${variant}, HTTP ${res.status})`);
  const bytes = await res.arrayBuffer();
  if ((await sha256Hex(bytes)) !== spec.sha256) throw new Error(`관절 모델 파일이 맞지 않아요(${variant})`);
  return URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
