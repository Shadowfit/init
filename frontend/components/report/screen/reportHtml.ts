// 리포트 상세 화면의 글자 만들기 — 날짜, 미인정 요약 한 줄, PDF 로 저장할 HTML.
import type { SessionFeedbackSummary } from '@/types/feedback';
import { FEEDBACK_TYPE_LABEL } from '@/types/feedback';
import type { SessionReportResponse } from '@/types/report';
import { DEPTH_GRADE_LABEL, isCounted } from '@/types/report';
import { REJECT_REASON_LABEL, type RejectReason } from '@/types/pose';
import { SYNC_RATE_HELP } from '../../../constants/terms';

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

// "2026-10-06T11:40:33" → "2026년 10월 6일 월요일"
export function formatDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAY[d.getDay()]}요일`;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

// PDF 로 저장할 HTML — 화면과 같은 수치를 인쇄용 흰 배경으로
export function reportHtml(r: SessionReportResponse, fb: SessionFeedbackSummary | null): string {
  const rows = r.syncRateDetails
    .map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.setInfo)}</td><td class="n">${Math.round(x.syncRate)}%</td></tr>`)
    .join('');
  const sets = r.sets.length
    ? `<h2>세트별</h2><table><tr><th>세트</th><th>횟수</th><th>평균 싱크로율</th></tr>${r.sets
        .map((s) => `<tr><td>${s.setNo}세트</td><td>${s.reps}회</td><td class="n">${s.avgSyncRate == null ? "—" : s.avgSyncRate.toFixed(1) + "%"}</td></tr>`)
        .join('')}</table>`
    : '';
  const reps = r.repTrend.length
    ? `<h2>회차별 싱크로율</h2><table><tr><th>회차</th><th>시점</th><th>싱크로율</th></tr>${r.repTrend
        .map((p) => isCounted(p)
          ? `<tr${p.repNumber === r.worstSection?.repNumber ? ' class="worst"' : ''}><td>${p.repNumber}회</td><td>${esc(p.timeStamp)}</td><td class="n">${p.syncRate.toFixed(1)}%</td></tr>`
          : `<tr class="rejected"><td>횟수 제외 ${p.attemptNumber ?? ''} (${esc(p.rejectReason ? REJECT_REASON_LABEL[p.rejectReason] ?? p.rejectReason : '사유 없음')})</td><td>${esc(p.timeStamp)}</td><td class="n">${p.syncRate.toFixed(1)}%</td></tr>`)
        .join('')}</table>`
    : '';
  // 자세 채점 축(깊이·보폭) — 있는 것만. 체간(상체)은 2026-10-21 사용자 요청으로 리포트에서 뺐다
  const axes: Array<[string, number, string, string[]]> = [];
  if (r.squatDepthAnalysis) axes.push(['스쿼트 깊이 정확도', r.squatDepthAnalysis.depthScore, DEPTH_GRADE_LABEL[r.squatDepthAnalysis.depthGrade], r.squatDepthAnalysis.narrative]);
  if (r.lungeDepthAnalysis) axes.push(['런지 깊이 정확도', r.lungeDepthAnalysis.depthScore, DEPTH_GRADE_LABEL[r.lungeDepthAnalysis.depthGrade], r.lungeDepthAnalysis.narrative]);
  if (r.lungeStepLengthAnalysis) axes.push(['보폭 정확도', r.lungeStepLengthAnalysis.stepScore, DEPTH_GRADE_LABEL[r.lungeStepLengthAnalysis.stepGrade], r.lungeStepLengthAnalysis.narrative]);
  const analysis = axes.length
    ? axes.map(([title, score, grade, lines]) => `<h2>${esc(title)}</h2><p><b>${score}점 · ${esc(grade)}</b></p>${
        title === '스쿼트 깊이 정확도' && r.squatDepthAnalysis?.targetKneeDeg != null
          ? `<p>목표: 무릎 ${Math.round(r.squatDepthAnalysis.targetKneeDeg)}° 이하까지 앉기 (시범 동작 깊이 기준, 1° 얕을 때마다 4점 감점)</p>` : ''
      }${lines.map((l) => `<p>${esc(l)}</p>`).join('')}`).join('')
    : '';
  const feedback = fb && fb.totalCount > 0
    ? `<h2>자세 교정 알림 · 총 ${fb.totalCount}회</h2><table><tr><th>종류</th><th>횟수</th><th>알림 순간 평균 · 최저 싱크로율</th></tr>${fb.byType
        .map((b) => `<tr><td>${esc(FEEDBACK_TYPE_LABEL[b.feedbackType] ?? b.feedbackType)}</td><td>${b.count}회</td><td class="n">${Number(b.avgSyncRate).toFixed(1)}% · ${Number(b.minSyncRate).toFixed(1)}%</td></tr>`)
        .join('')}</table>`
    : '';
  const worst = r.worstSection
    ? `<h2>가장 낮았던 구간</h2><p><b>${esc(r.worstSection.exerciseName)} — ${esc(r.worstSection.timeStamp)}</b><br>${esc(r.worstSection.reason)}</p>`
    : '';
  const ai = r.aiSafetyReport ? `<h2>AI 안전 리포트</h2><p>${esc(r.aiSafetyReport)}</p>` : '';
  const sync = r.scoreAvailable === false ? '—' : `${r.avgSyncRate}%`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,'Malgun Gothic','Apple SD Gothic Neo',sans-serif;color:#1b1f17;padding:28px;font-size:13px}
h1{font-size:22px;margin:0}.date{color:#5a6152;margin:4px 0 20px}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:8px}
.card{border:1px solid #dadfd1;border-radius:8px;padding:12px;text-align:center}.card b{display:block;font-size:20px}.card span{color:#5a6152;font-size:11px}
h2{font-size:15px;margin:22px 0 8px;border-bottom:2px solid #1b1f17;padding-bottom:4px}
table{width:100%;border-collapse:collapse}td,th{padding:6px 4px;border-bottom:1px solid #e3e6dc;text-align:left}th{color:#5a6152;font-size:11px}
.n{text-align:right;font-variant-numeric:tabular-nums}tr.worst td{background:#fbe9e9}tr.rejected td{color:#8a9081}
.foot{margin-top:28px;color:#8a9081;font-size:10px}
</style></head><body>
<h1>Shadowpose 운동 보고서</h1><div class="date">${esc(formatDate(r.startTime))}</div>
<div class="grid">
<div class="card"><b>${sync}</b><span>평균 싱크로율</span></div>
<div class="card"><b>${r.totalReps}</b><span>${(r.rejectedReps ?? 0) > 0 ? `센 횟수 · 횟수 제외 ${r.rejectedReps}` : '총 운동 횟수'}</span></div>
<div class="card"><b>${r.workoutMinutes}분</b><span>운동 시간</span></div>
<div class="card"><b>${r.caloriesBurned != null ? Math.round(r.caloriesBurned) : '—'}</b><span>${r.caloriesBurned != null ? '소모 칼로리(kcal, 추정)' : '칼로리 · 체중 필요'}</span></div>
</div>
<p>${SYNC_RATE_HELP}.</p>
${rejectedSummary(r) ? `<p>${esc(rejectedSummary(r)!)}</p>` : ''}
<h2>종목별 싱크로율</h2><table><tr><th>종목</th><th>세트</th><th>싱크로율</th></tr>${rows}</table>
${sets}${analysis}${reps}${feedback}${worst}${ai}
<div class="foot">세션 #${r.sessionId} · AI 서버가 분석한 rep 기록(pose_data)에서 백엔드가 집계한 값</div>
</body></html>`;
}

/**
 * «미인정 2회 — 바닥 자세 미확인 2회. …» 한 줄. 미인정이 없으면 null.
 * 인정 기준(무릎 115° 이하 + 바닥 자세가 두 번 연속 찍힘)을 같이 알려줘서 «왜 안 셌지?» 에 답한다.
 */
export function rejectedSummary(r: SessionReportResponse): string | null {
  const n = r.rejectedReps ?? 0;
  if (n <= 0) return null;
  const parts = Object.entries(r.rejectedRepsByReason ?? {})
    .filter(([, c]) => (c ?? 0) > 0)
    .map(([k, c]) => `${REJECT_REASON_LABEL[k as RejectReason] ?? k} ${c}회`);
  const why = r.rejectedRepsByReason?.SPLIT_STANCE
    ? '두 발을 나란히 두고, 충분히 앉아 바닥에서 잠깐 멈췄다 일어나야 1회로 세요.'
    : '충분히 앉아 바닥에서 잠깐 멈췄다 일어나야 1회로 세요.';
  return `횟수 제외 ${n}회${parts.length ? ` — ${parts.join(' · ')}` : ''}. 횟수에는 넣지 않았지만 점수에는 반영했어요. ${why}`;
}
