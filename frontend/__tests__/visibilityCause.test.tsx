/** LOW_VISIBILITY 원인 가르기 — 화면 밖이면 «물러나», 안인데 흐릿하면 «밝게·가림 치우기» (#596). */
import { lowVisibilityCause } from '@/lib/visibilityCause';
import { deriveReadiness } from '@/components/exercise/ReadinessBanner';

const tuples = (ankleY: number) => {
  const lm: Array<[number, number, number, number]> = Array.from({ length: 33 }, () => [0.5, 0.5, 0, 0.9]);
  lm[23] = [0.45, 0.55, 0, 0.3]; lm[24] = [0.55, 0.55, 0, 0.3];
  lm[25] = [0.45, 0.75, 0, 0.2]; lm[26] = [0.55, 0.75, 0, 0.2];
  lm[27] = [0.45, ankleY, 0, 0.1]; lm[28] = [0.55, ankleY, 0, 0.1];
  return lm;
};

describe('lowVisibilityCause', () => {
  it('발목이 화면 아래 밖이면 OUT_OF_FRAME', () => {
    expect(lowVisibilityCause(tuples(1.12))).toBe('OUT_OF_FRAME');
  });
  it('하체가 모두 화면 안이면 UNCLEAR(어두움·가림)', () => {
    expect(lowVisibilityCause(tuples(0.93))).toBe('UNCLEAR');
  });
  it('서버 응답 모양({index,x,y,…})도 받는다', () => {
    const lm = tuples(1.2).map(([x, y, z, visibility], index) => ({ index, x, y, z, visibility }));
    expect(lowVisibilityCause(lm)).toBe('OUT_OF_FRAME');
    const inside = tuples(0.9).map(([x, y, z, visibility], index) => ({ index, x, y, z, visibility }));
    expect(lowVisibilityCause(inside)).toBe('UNCLEAR');
  });
  it('좌표가 없으면 판단하지 않는다', () => {
    expect(lowVisibilityCause(null)).toBeNull();
    expect(lowVisibilityCause([])).toBeNull();
  });
});

describe('deriveReadiness — LOW_VISIBILITY 원인별 문구', () => {
  const base = { isRecording: true, kind: 'squat' as const, gotResponse: true, aiError: false, squat: null, lunge: null };
  it('흐릿함이면 조명·가림 안내', () => {
    expect(deriveReadiness({ ...base, lastSkip: 'LOW_VISIBILITY', visibilityCause: 'UNCLEAR' }).title).toBe('무릎·발목이 흐릿하게 보여요');
  });
  it('화면 밖이거나 원인을 모르면 예전 문구(뒤로 물러나기)', () => {
    expect(deriveReadiness({ ...base, lastSkip: 'LOW_VISIBILITY', visibilityCause: 'OUT_OF_FRAME' }).title).toBe('무릎·발목이 잘 안 보여요');
    expect(deriveReadiness({ ...base, lastSkip: 'LOW_VISIBILITY' }).title).toBe('무릎·발목이 잘 안 보여요');
  });
});
