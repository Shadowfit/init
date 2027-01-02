/**
 * AI 워커가 죽었을 때 앱이 이어서 세는 데 걸리는 시간 (#1539). 앱의 전송·재연결 규칙은 app-session.ts 가 그대로 불러온다.
 *
 *   python loadtest/fault/run.py up
 *   node loadtest/ai-worker-kill-app/drive.ts <결과 폴더> [조합마다 되풀이=10]
 *   python loadtest/fault/run.py down
 */
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { AppSession, call, FAULT_STACK, FPS, hip, LEAD_S, openSession, poseAt, repsDone, signup, sleep, type Note, type Opened } from './app-session.ts';

const OUT = process.argv[2];
const ROUNDS = Number(process.argv[3] ?? 10);
if (!OUT) throw new Error('결과 폴더를 적는다');
const WATCH_MS = 45_000; // 재연결 없는 세션을 지켜보는 시간
const KILL_GAP_MS = 12_000;
const PHASES = ['앉는 도중', '일어선 뒤', '세트 끝'] as const;
type Phase = (typeof PHASES)[number];

// 3회차가 내려가는 중간(골반이 선 높이와 앉은 높이의 중간을 지나는 때) — 좌표에서 구한다
const DESCENT_3 = (() => {
  let crossings = 0;
  for (let s = LEAD_S; s < LEAD_S + 12; s += 0.01) {
    if (hip(poseAt(s)) < 0.66 && hip(poseAt(s + 0.01)) >= 0.66 && ++crossings === 3) return s;
  }
  throw new Error('3회차를 좌표에서 못 찾았다');
})();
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
const open = async () => openSession(FAULT_STACK, await signup(FAULT_STACK), 5);
// 워커는 세션 번호로 정해진다 — 원하는 워커의 세션이 나올 때까지 열고, 남는 것은 다른 레인이 쓴다.
const pool: Opened[][] = [[], [], []];
let openGate: Promise<unknown> = Promise.resolve();
function take(worker: number): Promise<Opened> {
  const next = openGate.then(async () => {
    while (pool[worker].length === 0) { const s = await open(); pool[s.worker].push(s); }
    return pool[worker].shift()!;
  });
  openGate = next.catch(() => undefined);
  return next;
}

const sql = (q: string) => execFileSync('docker', ['exec', '-e', 'MYSQL_PWD=fault-root-only', 'shadowfit-fault-mysql', 'mysql', '-uroot', '-N', 'shadowfit', '-e', q], { encoding: 'utf8' })
  .split('\n').filter(Boolean).map((l) => l.split('\t'));

const rows: Record<string, unknown>[] = [];
async function once(worker: number, phase: Phase, round: number) {
  const [off, on] = [new AppSession(FAULT_STACK, await take(worker), false), new AppSession(FAULT_STACK, await take(worker), true)];
  const both = [off, on];
  // 시작 직후 경쟁은 이 실험의 대상이 아니다 — 배정된 것을 보고 시작한다
  for (const a of both) for (let i = 0; ; i++) {
    const r = await (await fetch(FAULT_STACK.ai, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AI-Worker': String(worker) },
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
  for (const a of both) await call(FAULT_STACK, 'PATCH', `/sessions/${a.s.id}/end`, undefined, a.s.auth).catch((e) => a.note(`종료 실패 ${String(e).slice(0, 120)}`));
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
