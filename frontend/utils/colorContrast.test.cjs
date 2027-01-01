/* 읽는 글자의 명암비 검사(#1550) — 기준은 docs/29-app-colors.md:  node utils/colorContrast.test.cjs
 * WCAG 2.x 상대 휘도 식. 작은 글자의 권장값 4.5 를 네 배경 모두에서 지킨다. 반투명 바탕(카메라 위)은 뒤가 무엇인지 몰라 재지 않는다. */
const fs = require('fs');
const path = require('path');

const MIN = 4.5;
const BACKGROUNDS = ['background', 'surface', 'surfaceLight', 'card'];
const TEXTS = ['text', 'textSecondary', 'textMuted', 'textPlaceholder'];

const source = fs.readFileSync(path.join(__dirname, '..', 'constants', 'Colors.ts'), 'utf8');
const value = (name) => source.match(new RegExp(`^\\s*${name}:\\s*'(#[0-9a-fA-F]{6})'`, 'm'))?.[1];

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

let failed = 0;
const check = (ok, message) => { if (!ok) { failed++; console.log(`  ✗ ${message}`); } };

check(Math.abs(contrast('#FFFFFF', '#000000') - 21) < 0.01, '명암비 계산이 틀렸다(흰색과 검은색은 21)');
check(contrast('#666666', '#1E1E1E') < MIN, '고치기 전 값(#666666)을 통과시킨다 — 검사가 아무것도 못 잡는다');

// 글자로도 쓰는 뜻 있는 색. 카드와 화면 바탕 위에서만 쓴다.
for (const t of ['syncHigh', 'syncMid', 'syncLow', 'warning', 'error', 'success', 'decor']) {
  for (const b of ['background', 'surface', 'card']) check(contrast(value(t), value(b)) >= MIN, `${t} ${value(t)} / ${b}: ${contrast(value(t), value(b)).toFixed(2)}`);
}
check(contrast(value('white'), value('errorFill')) >= MIN, 'errorFill 위의 흰 글자가 안 읽힌다');
for (const t of TEXTS) {
  for (const b of BACKGROUNDS) {
    const [fg, bg] = [value(t), value(b)];
    check(fg && bg, `색 값을 못 찾았다: ${t} ${fg}, ${b} ${bg}`);
    if (fg && bg) check(contrast(fg, bg) >= MIN, `${t} ${fg} / ${b} ${bg}: ${contrast(fg, bg).toFixed(2)} — ${MIN} 이상이어야 한다`);
  }
}
// 보조 글자와 흐린 글자가 같은 회색으로 보이면 단계를 나눈 뜻이 없다. 1.3 은 고른 두 값(1.45)이 붙는 것을 막는 하한이다.
check(contrast(value('textSecondary'), value('textMuted')) >= 1.3, 'textSecondary 와 textMuted 의 차이가 너무 작다');

// 예시 글자와 입력한 글자가 헷갈리지 않게 — 입력한 글자가 예시보다 3 배 넘게 밝다.
check(contrast(value('text'), value('textPlaceholder')) >= 3, '예시 글자가 입력한 글자와 비슷하다');

console.log(failed ? `${failed}건 어김` : '글자 명암비 통과');
process.exit(failed ? 1 : 0);
