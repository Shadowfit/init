/**
 * 앱이 좌표를 보내고 세션을 되찾는 규칙 — 화면만 빼고 앱의 파일을 그대로 불러와 쓴다. 실험 도구가 앱 대신 쓴다(#1539, #1560).
 * 보내는 순서와 응답 처리는 frontend/components/exercise/screen/usePoseFrameStream.ts 의 pump·sendBatch·apply 와 같다(React 상태만 뺐다).
 */
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { FrameBatcher } from '../../frontend/lib/devicePose/batcher.ts';
import { sendWithResend } from '../../frontend/lib/devicePose/resend.ts';
import { SessionLinkGrace } from '../../frontend/lib/sessionLinkGrace.ts';

/** 백엔드 주소와 AI 좌표 주소. 기본은 loadtest/fault 스택이다. */
export type Target = { spring: string; ai: string };
export const FAULT_STACK: Target = { spring: 'http://localhost:18180', ai: 'http://localhost:18100/api/v1/pose/frames' };
export const FPS = 15;
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));

// ── 좌표: 앞뒤로 서 있기만 하는 구간을 잘라 5회를 쉬지 않고 되풀이한다 ──
export type Lm = number[][];
const rec = JSON.parse(readFileSync(new URL('../../frontend/lib/motion/fixtures/squat_normal_01.json', import.meta.url), 'utf8'));
const src = (rec.frames as { t: number; lm: Lm | null }[]).filter((f): f is { t: number; lm: Lm } => f.lm != null);
function at(t: number): Lm {
  const i = Math.max(1, src.findIndex((f) => f.t >= t));
  const [a, b] = [src[i - 1], src[i]];
  const w = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
  return a.lm.map((p, j) => p.map((v, k) => Number((v + (b.lm[j][k] - v) * w).toFixed(4))));
}
export const LEAD_S = 2.2; // 선 자세
const LOOP_FROM = 2.2, LOOP_TO = 12.1;
export const poseAt = (s: number) => at(s < LEAD_S ? s : LOOP_FROM + ((s - LEAD_S) % (LOOP_TO - LOOP_FROM)));
export const hip = (lm: Lm) => (lm[23][1] + lm[24][1]) / 2;
export const repsDone = (s: number) => { // 입력에서 바닥을 지나 다시 일어선 횟수 — 놓친 회차를 셀 때 쓴다
  let n = 0;
  for (let t = 0; t < s; t += 0.02) if (hip(poseAt(t)) >= 0.62 && hip(poseAt(t + 0.02)) < 0.62) n++;
  return n;
};


export async function call(target: Target, method: string, path: string, body?: unknown, auth?: string) {
  const r = await fetch(target.spring + path, {
    method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
export type Member = { auth: string };
export type Opened = { id: number; nonce: string; worker: number; auth: string };
let seq = 0;
export async function signup(target: Target): Promise<Member> {
  const tag = `k${Date.now() % 1e8}${seq++}`;
  const email = `${tag}@test.local`, password = 'Capass0rd!';
  await call(target, 'POST', '/member/signup', { username: tag, email, password, sex: 'MALE', birthDate: '2000-01-01' });
  const auth = `Bearer ${(await call(target, 'POST', '/member/login', { email, password })).accessToken}`;
  await call(target, 'PATCH', `/member/onboarding/${email}`, { selectedPersona: 'BEGINNER', workoutLevel: 'BEGINNER', height: 175, weight: 70, preferredUrl: 'https://example.com/squat' }, auth);
  return { auth };
}
export async function openSession(target: Target, m: Member, repsPerSet: number): Promise<Opened> {
  const b = await call(target, 'POST', '/exercises/sessions', { exerciseId: 1, depthMode: 'FULL', targetRepsPerSet: repsPerSet }, m.auth);
  return { id: b.sessionId, nonce: b.sessionNonce, worker: b.aiWorkerIndex, auth: m.auth };
}

export type Note = { at: number; what: string; rep?: number };
export class AppSession {
  target: Target;
  s: Opened;
  relinkOn: boolean;
  notes: Note[] = [];
  announced: number[] = []; // 앱이 «N회» 라고 알린 회차
  rep = 0;
  running = true;
  stopped: number | null = null;
  lost = 0;
  private aiError = false;
  private grace = new SessionLinkGrace();
  private batcher = new FrameBatcher();
  private inFlight = false;
  private relinking = false;
  onRep: (n: number) => void = () => {};
  constructor(target: Target, s: Opened, relinkOn: boolean) { this.target = target; this.s = s; this.relinkOn = relinkOn; }
  note(what: string, rep?: number) { this.notes.push({ at: Date.now(), what, rep }); }

  push(tMs: number, lm: Lm) {
    if (!this.running) return;
    this.batcher.push({ t_ms: tMs, lm } as never, rec.aspect ?? 0.5625, Date.now());
    void this.pump();
  }
  async pump() {
    if (this.inFlight) return;
    this.inFlight = true;
    try {
      while (this.running) {
        const batch = this.batcher.take(Date.now());
        if (!batch) return;
        await this.send(batch);
      }
    } finally { this.inFlight = false; }
  }
  private async send(batch: { aspect: number; frames: unknown[] }) {
    const body = gzipSync(JSON.stringify({ session_id: this.s.id, session_nonce: this.s.nonce, source: 'device', pose_model: 'blazepose_lite', image_aspect_ratio: batch.aspect, frames: batch.frames }));
    const result = await sendWithResend(async () => {
      const r = await fetch(this.target.ai, { method: 'POST', body, signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'X-AI-Worker': String(this.s.worker) } });
      if (!r.ok) { this.note(`HTTP ${r.status}`); throw Object.assign(new Error(), { response: { status: r.status } }); }
      return await r.json();
    }, { now: Date.now, sleep, stillWanted: () => this.running });
    if (!this.running) return;
    if (result.ok) return this.apply(result.value);
    if (!this.aiError) { this.aiError = true; this.note('안내 켜짐'); }
    this.lost += batch.frames.length;
    if (this.grace.onSendFailed((result.error as { response?: { status?: number } })?.response?.status, Date.now())) this.relink();
  }
  private apply(r: { success: boolean; skip_reason?: string; rep_count?: number; events?: { type: string; rep_count: number }[] }) {
    if (!r.success) {
      this.note(r.skip_reason ?? 'success=false');
      const verdict = this.grace.onSkip(r.skip_reason, Date.now());
      if (verdict === 'relink') this.relink();
      if (verdict === 'stop' && this.relinkOn) { this.running = false; this.stopped = Date.now(); this.note('운동 멈춤'); }
      return;
    }
    this.grace.onOk();
    this.note('정상');
    if (this.aiError) { this.aiError = false; this.note('안내 꺼짐'); }
    for (const e of r.events ?? []) if (e.type === 'REP_COMPLETED') {
      this.announced.push(e.rep_count);
      this.note('회차', e.rep_count);
      this.onRep(e.rep_count);
    }
    if (r.rep_count != null) this.rep = r.rep_count;
  }
  private relink() {
    if (!this.relinkOn || this.relinking) return;
    this.relinking = true;
    this.note('재연결 요청');
    call(this.target, 'POST', `/sessions/${this.s.id}/reattach`, undefined, this.s.auth)
      .then((re) => { this.s.nonce = re.sessionNonce ?? this.s.nonce; this.s.worker = re.aiWorkerIndex ?? this.s.worker; this.rep = re.restoredRepCount; this.note('재연결 응답', re.restoredRepCount); })
      .catch((e) => this.note(`재연결 실패 ${String(e).slice(0, 80)}`))
      .finally(() => { this.relinking = false; });
  }
}
