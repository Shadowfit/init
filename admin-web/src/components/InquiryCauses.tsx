import { useState } from 'react';
import { api } from '../api';
import { CAUSE, howLong } from '../inquiryReplies';
import type { InquiryCauseStats } from '../types';
import { ErrorBox, Spinner, useLoad } from '../ui';

const ISSUES = 'https://github.com/Shadowfit/init/issues/';

function thisMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** 한 달 동안 온 문의가 무엇 때문이었나 (#1472). 가장 많은 원인을 앱 안내나 버그 수정으로 없앤다. */
export default function InquiryCauses({ version }: { version: number }) {
  const [month, setMonth] = useState(thisMonth);
  const { data, error } = useLoad(() => api<InquiryCauseStats>('/admin/inquiries/causes', { query: { month } }), [month, version]);
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <h2>무엇 때문에 문의했나</h2>
        <label className="field"><span>문의가 온 달</span>
          <input id="inquiry-month" className="input" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </label>
      </div>
      {error ? <ErrorBox message={error} /> : !data ? <Spinner /> : data.total === 0 ? <p className="empty">이 달에 온 문의가 없어요.</p> : (
        <>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data">
              <thead><tr><th>원인</th><th className="num">문의</th><th className="num">해결 안 됨</th><th className="num">첫 답변까지</th><th className="num">해결까지</th></tr></thead>
              <tbody>
                {data.causes.map((c) => (
                  <tr key={c.cause ?? 'none'}>
                    <td className="cell-main">{c.cause ? CAUSE[c.cause] : '아직 안 고름'}</td>
                    <td className="num">{c.count}</td>
                    <td className="num">{c.unresolved}</td>
                    <td className="num">{howLong(c.firstAnswerMinutes)}</td>
                    <td className="num">{howLong(c.resolveMinutes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="cell-sub">
            걸린 시간은 가운데 값이에요. 문의가 적을 때는 전체 사용자의 경향으로 보지 마세요.
            {data.issues.length > 0 && <> 이어진 이슈: {data.issues.map((i, n) => (
              <span key={i.issueNumber}>{n > 0 && ', '}<a href={ISSUES + i.issueNumber} target="_blank" rel="noreferrer">#{i.issueNumber}</a> {i.count}건</span>
            ))}</>}
          </p>
        </>
      )}
    </div>
  );
}
