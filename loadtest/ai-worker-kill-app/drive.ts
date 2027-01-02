/**
 * AI 워커가 죽었을 때 앱이 이어서 세는 데 걸리는 시간 (#1539). 앱의 전송·재연결 규칙 파일을 그대로 불러와 쓴다.
 *
 *   python loadtest/fault/run.py up
 *   node loadtest/ai-worker-kill-app/drive.ts <결과 폴더> [조합마다 되풀이=10]
 *   python loadtest/fault/run.py down
 *
 * 보내는 순서와 응답 처리는 frontend/components/exercise/screen/usePoseFrameStream.ts 의 pump·sendBatch·apply 와 같다(React 상태만 뺐다).
 */
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { FrameBatcher } from '../../frontend/lib/devicePose/batcher.ts';
import { sendWithResend } from '../../frontend/lib/devicePose/resend.ts';
import { SessionLinkGrace } from '../../frontend/lib/sessionLinkGrace.ts';

const SPRING = 'http://localhost:18180';
const AI = 'http://localhost:18100/api/v1/pose/frames';
const OUT = process.argv[2];
const ROUNDS = Number(process.argv[3] ?? 10);
if (!OUT) throw new Error('결과 폴더를 적는다');
const FPS = 15;
const WATCH_MS = 45_000; // 재연결 없는 세션을 지켜보는 시간
const KILL_GAP_MS = 12_000;
const PHASES = ['앉는 도중', '일어선 뒤', '세트 끝'] as const;
type Phase = (typeof PHASES)[number];
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));

// ── 좌표: 앞뒤로 서 있기만 하는 구간을 잘라 5회를 쉬지 않고 되풀이한다 ──
type Lm = number[][];
const rec = JSON.parse(readFileSync(new URL('../../frontend/lib/motion/fixtures/squat_normal_01.json', import.meta.url), 'utf8'));
const src = (rec.frames as { t: number; lm: Lm | null }[]).filter((f): f is { t: number; lm: Lm } => f.lm != null);
function at(t: number): Lm {
  const i = Math.max(1, src.findIndex((f) => f.t >= t));
  const [a, b] = [src[i - 1], src[i]];
  const w = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
  return a.lm.map((p, j) => p.map((v, k) => Number((v + (b.lm[j][k] - v) * w).toFixed(4))));
}
const LEAD_S = 2.2; // 선 자세
const LOOP_FROM = 2.2, LOOP_TO = 12.1, REPS_PER_LOOP = 5;
const poseAt = (s: number) => at(s < LEAD_S ? s : LOOP_FROM + ((s - LEAD_S) % (LOOP_TO - LOOP_FROM)));
const hip = (lm: Lm) => (lm[23][1] + lm[24][1]) / 2;
// 3회차가 내려가는 중간(골반이 선 높이와 앉은 높이의 중간을 지나는 때) — 좌표에서 구한다
const DESCENT_3 = (() => {
  let crossings = 0;
  for (let s = LEAD_S; s < LEAD_S + 12; s += 0.01) {
    if (hip(poseAt(s)) < 0.66 && hip(poseAt(s + 0.01)) >= 0.66 && ++crossings === 3) return s;
  }
  throw new Error('3회차를 좌표에서 못 찾았다');
})();
const repsDone = (s: number) => { // 입력에서 바닥을 지나 다시 일어선 횟수 — 놓친 회차를 셀 때 쓴다
  let n = 0;
  for (let t = 0; t < s; t += 0.02) if (hip(poseAt(t)) >= 0.62 && hip(poseAt(t + 0.02)) < 0.62) n++;
  return n;
};

// ── 워커 종료: docker exec 를 미리 띄워 두어 신호가 늦지 않게 한다 ──
const KILLER = `
import os, signal, sys
for line in sys.stdin:
    for pid in filter(str.isdigit, os.listdir('/proc')):
        try: args = open(f'/proc/{pid}/cmdline', 'rb').read().split(b'\\0')
        except OSError: continue
        if b'--port' in args and args[args.index(b'--port') + 1] == line.strip().encode():
            os.kill(int(pid), signal.SIGKILL); print('killed', line.strip(), flush=True)
`;
const killer = spawn('docker', ['exec', '-i', 'shadowfit-fault-ai', 'python', '-u', '-c', KILLER], { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting: ((line: string) => void)[] = [];
killer.stdout.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => waiting.shift()?.(l)));
let killGate: Promise<void> = Promise.resolve();
let lastKill = 0;
/** 종료 차례를 얻는다 — 앞 종료와 12초 이상 떨어진 뒤에 운동을 그 시점까지 진행시키려고 미리 부른다. */
function reserveKill(leadMs: number): Promise<void> {
  const turn = killGate.then(async () => {
    await sleep(lastKill + KILL_GAP_MS - (Date.now() + leadMs));
    lastKill = Date.now() + leadMs;
  });
  killGate = turn;
  return turn;
}
async function kill(worker: number): Promise<number> {
  const done = new Promise<string>((r) => waiting.push(r));
  killer.stdin.write(`${8000 + worker}\n`);
  if (!(await done).startsWith('killed')) throw new Error('워커를 못 죽였다');
  return Date.now();
}

// ── 세션 ──
async function call(method: string, path: string, body?: unknown, auth?: string) {
  const r = await fetch(SPRING + path, {
    method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
type Opened = { id: number; nonce: string; worker: number; auth: string };
let seq = 0;
async function open(target: number): Promise<Opened> {
  const tag = `k${Date.now() % 1e8}${seq++}`;
  const email = `${tag}@test.local`, password = 'Capass0rd!';
  await call('POST', '/member/signup', { username: tag, email, password, sex: 'MALE', birthDate: '2000-01-01' });
  const auth = `Bearer ${(await call('POST', '/member/login', { email, password })).accessToken}`;
  await call('PATCH', `/member/onboarding/${email}`, { selectedPersona: 'BEGINNER', workoutLevel: 'BEGINNER', height: 175, weight: 70, preferredUrl: 'https://example.com/squat' }, auth);
  const b = await call('POST', '/exercises/sessions', { exerciseId: 1, depthMode: 'FULL', targetRepsPerSet: target }, auth);
  return { id: b.sessionId, nonce: b.sessionNonce, worker: b.aiWorkerIndex, auth };
}
// 워커는 세션 번호로 정해진다 — 원하는 워커의 세션이 나올 때까지 열고, 남는 것은 다른 레인이 쓴다.
const pool: Opened[][] = [[], [], []];
let openGate: Promise<unknown> = Promise.resolve();
function take(worker: number): Promise<Opened> {
  const next = openGate.then(async () => {
    while (pool[worker].length === 0) { const s = await open(5); pool[s.worker].push(s); }
    return pool[worker].shift()!;
  });
  openGate = next.catch(() => undefined);
  return next;
}

type Note = { at: number; what: string; rep?: number };
class AppSession {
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
  constructor(s: Opened, relinkOn: boolean) { this.s = s; this.relinkOn = relinkOn; }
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
      const r = await fetch(AI, { method: 'POST', body, signal: AbortSignal.timeout(8000),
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
    call('POST', `/sessions/${this.s.id}/reattach`, undefined, this.s.auth)
      .then((re) => { this.s.nonce = re.sessionNonce ?? this.s.nonce; this.s.worker = re.aiWorkerIndex ?? this.s.worker; this.rep = re.restoredRepCount; this.note('재연결 응답', re.restoredRepCount); })
      .catch((e) => this.note(`재연결 실패 ${String(e).slice(0, 80)}`))
      .finally(() => { this.relinking = false; });
  }
}

const sql = (q: string) => execFileSync('docker', ['exec', '-e', 'MYSQL_PWD=fault-root-only', 'shadowfit-fault-mysql', 'mysql', '-uroot', '-N', 'shadowfit', '-e', q], { encoding: 'utf8' })
  .split('\n').filter(Boolean).map((l) => l.split('\t'));

const rows: Record<string, unknown>[] = [];
async function once(worker: number, phase: Phase, round: number) {
  const [off, on] = [new AppSession(await take(worker), false), new AppSession(await take(worker), true)];
  const both = [off, on];
  // 시작 직후 경쟁은 이 실험의 대상이 아니다 — 배정된 것을 보고 시작한다
  for (const a of both) for (let i = 0; ; i++) {
    const r = await (await fetch(AI, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AI-Worker': String(worker) },
      body: JSON.stringify({ session_id: a.s.id, session_nonce: a.s.nonce, source: 'device', pose_model: 'blazepose_lite', image_aspect_ratio: 0.5625, frames: [{ t_ms: 0, lm: poseAt(0) }] }) })).json();
    if (r.success) break;
    if (i > 30) throw new Error(`세션 ${a.s.id} 배정 안 됨: ${JSON.stringify(r).slice(0, 200)}`);
    await sleep(500);
  }
  const killAtS = phase === '앉는 도중' ? DESCENT_3 : phase === '일어선 뒤' ? 8 : 12.5;
  await reserveKill(killAtS * 1000);
  const t0 = Date.now();
  const wantRep = phase === '일어선 뒤' ? 3 : 5;
  const trigger = phase === '앉는 도중'
    ? sleep(DESCENT_3 * 1000)
    : Promise.all(both.map((a) => new Promise<void>((r) => { a.onRep = (n) => { if (n === wantRep) r(); }; }))).then(() => undefined);
  let feeding = true;
  const feed = (async () => {
    for (let k = 1; feeding; k++) {
      const s = k / FPS;
      await sleep(t0 + s * 1000 - Date.now());
      const lm = poseAt(s);
      for (const a of both) a.push(Math.round(s * 1000), lm);
    }
  })();
  const timers = both.map((a) => setInterval(() => void a.pump(), 100));
  const late = setTimeout(() => { console.error(`워커 ${worker} ${phase}: 30초 안에 죽일 시점이 오지 않았다`, off.announced, on.announced); process.exit(1); }, 30_000);
  await trigger;
  clearTimeout(late);
  const before = both.map((a) => [...a.announced]);
  const killed = await kill(worker);
  await sleep(WATCH_MS);
  feeding = false;
  await feed;
  const performed = repsDone((Date.now() - t0) / 1000);
  await sleep(1500); // 마지막 묶음의 응답까지
  timers.forEach(clearInterval);
  for (const a of both) a.running = false;
  for (const a of both) await call('PATCH', `/sessions/${a.s.id}/end`, undefined, a.s.auth).catch((e) => a.note(`종료 실패 ${String(e).slice(0, 120)}`));
  both.forEach((a, i) => {
    const after = (pred: (n: Note) => boolean) => { const n = a.notes.find((x) => x.at >= killed && pred(x)); return n ? (n.at - killed) / 1000 : null; };
    const missing = after((n) => n.what === 'SESSION_NOT_FOUND' || n.what === 'NO_LEASE');
    const ok = missing == null ? null : after((n) => n.what === '정상' && (n.at - killed) / 1000 > missing);
    const row = {
      session: a.s.id, worker, phase, relink: a.relinkOn, round, announcedBefore: before[i],
      first502: after((n) => n.what === 'HTTP 502'), firstMissing: missing, relinkAt: a.notes.filter((n) => n.what === '재연결 요청').map((n) => (n.at - killed) / 1000),
      restored: a.notes.filter((n) => n.what === '재연결 응답').map((n) => n.rep), firstOk: ok,
      nextRep: ok == null ? null : after((n) => n.what === '회차' && (n.at - killed) / 1000 >= ok),
      noticeOn: after((n) => n.what === '안내 켜짐'), noticeOff: after((n) => n.what === '안내 꺼짐'),
      missingCount: a.notes.filter((n) => n.at >= killed && (n.what === 'SESSION_NOT_FOUND' || n.what === 'NO_LEASE')).length,
      stopped: a.stopped == null ? null : (a.stopped - killed) / 1000, announced: a.announced, appReps: a.rep, performed, lostFrames: a.lost,
      errors: a.notes.filter((n) => n.what.includes('실패')).map((n) => n.what),
    };
    rows.push(row);
    console.log(JSON.stringify({ phase, relink: row.relink, round, '502': row.first502, 없음: missing, 요청: row.relinkAt, 정상: ok, 다음회차: row.nextRep, 앱: a.announced.join(',') }));
  });
}

mkdirSync(OUT, { recursive: true });
await Promise.all([0, 1, 2].map(async (worker) => {
  for (let round = 1; round <= ROUNDS; round++) await once(worker, PHASES[(worker + round) % 3], round);
}));
// 세션 정리(늦은 저장·시간 초과)가 끝날 때까지 기다린 뒤 DB 를 본다. 재연결 없는 세션은 시간 초과가 닫는다.
const ids = rows.map((r) => r.session).join(',');
for (const t0 = Date.now(); Date.now() - t0 < 14 * 60_000; await sleep(5000)) {
  if (sql(`SELECT 1 FROM exercise_sessions WHERE id IN (${ids}) AND status = 'IN_PROGRESS' LIMIT 1`).length === 0) break;
}
await sleep(3000);
const sessions = new Map(sql(`SELECT id, status, total_reps FROM exercise_sessions WHERE id IN (${ids})`).map((r) => [Number(r[0]), r]));
const reps = new Map<number, number[]>();
for (const r of sql(`SELECT session_id, rep_number FROM pose_data WHERE session_id IN (${ids}) GROUP BY session_id, rep_number ORDER BY session_id, rep_number`)) reps.set(Number(r[0]), [...(reps.get(Number(r[0])) ?? []), Number(r[1])]);
const dup = new Map(sql(`SELECT session_id, COUNT(*) FROM (SELECT session_id FROM pose_data WHERE session_id IN (${ids}) GROUP BY session_id, timestamp_sec HAVING COUNT(*) > 1) d GROUP BY session_id`).map((r) => [Number(r[0]), Number(r[1])]));
const file = `${OUT}/runs.jsonl`;
writeFileSync(file, '');
for (const r of rows) {
  const id = r.session as number, stored = reps.get(id) ?? [], [, status, total] = sessions.get(id)!;
  const announced = r.announced as number[];
  const exact = status === 'COMPLETED' && Number(total) === r.appReps && announced.every((n, i) => n === i + 1)
    && stored.length === announced.length && stored.every((n, i) => n === i + 1) && !dup.has(id);
  appendFileSync(file, JSON.stringify({ ...r, status, totalReps: total === 'NULL' ? null : Number(total), stored, duplicateFrames: dup.get(id) ?? 0, exact }) + '\n');
}
const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const done = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
for (const phase of PHASES) for (const relink of [false, true]) {
  const g = done.filter((r) => r.phase === phase && r.relink === relink);
  const f = (k: string) => { const xs = g.map((r) => r[k]).filter((x) => x != null); return xs.length ? `${med(xs).toFixed(1)}/${Math.max(...xs).toFixed(1)}(${xs.length})` : '-'; };
  console.log(phase, relink ? '있음' : '없음', `n=${g.length} 세션없음 ${f('firstMissing')} 정상 ${f('firstOk')} 다음회차 ${f('nextRep')} 빠짐없음 ${g.filter((r) => r.exact).length}`, g.map((r) => r.status).join(','));
}
killer.kill();
process.exit(0);
