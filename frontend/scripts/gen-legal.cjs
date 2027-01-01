// docs/legal 의 약관·처리방침 초안을 앱이 읽는 constants/legalDocs.ts 로 만든다.
// 문서를 고쳤으면 `node scripts/gen-legal.cjs` 를 다시 돌려 함께 커밋한다(utils/legalDocs.test.cjs 가 어긋남을 잡는다).
const fs = require('node:fs');
const path = require('node:path');

const DOCS = { terms: 'terms-of-service.md', privacy: 'privacy-policy.md' };
const OUT = path.join(__dirname, '..', 'constants', 'legalDocs.ts');

/** 화면에서 쓸 수 없는 마크다운 표시를 걷는다. [확인 필요] 같은 미정 표시는 초안이라 그대로 둔다. */
const plain = (s) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*|`/g, '').trim();
const cells = (line) => line.split('|').slice(1, -1).map(plain);

function parse(markdown) {
  const blocks = [];
  let header = null; // 표의 머리 줄
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith('|')) {
      if (/^\|[\s:|-]+\|$/.test(line)) continue;
      if (!header) header = cells(line);
      else blocks.push({ type: 'row', text: cells(line).map((c, i) => `${header[i]}: ${c}`).join('\n') });
      continue;
    }
    header = null;
    // 인용 블록(>)은 저장소를 보는 팀에게 하는 말이라 앱에 싣지 않는다. 초안 안내는 화면이 따로 보여 준다.
    if (!line.trim() || line.startsWith('>') || line.startsWith('# ')) continue;
    const heading = /^#{2,3} (.*)$/.exec(line);
    const item = /^- (.*)$/.exec(line);
    if (heading) blocks.push({ type: 'heading', text: plain(heading[1]) });
    else if (item) blocks.push({ type: 'item', text: plain(item[1]) });
    else blocks.push({ type: 'text', text: plain(line) });
  }
  return blocks;
}

function generate() {
  const dir = path.join(__dirname, '..', '..', 'docs', 'legal');
  const data = Object.fromEntries(
    Object.entries(DOCS).map(([key, file]) => [key, parse(fs.readFileSync(path.join(dir, file), 'utf8'))]),
  );
  return [
    '// 자동 생성 — 고치지 않는다. 원본은 docs/legal, 만드는 법은 scripts/gen-legal.cjs.',
    "import type { LegalDocument } from './consent';",
    '',
    "export type LegalBlock = { type: 'heading' | 'item' | 'text' | 'row'; text: string };",
    '',
    `export const LEGAL_DRAFTS: Record<LegalDocument, LegalBlock[]> = ${JSON.stringify(data, null, 2)};`,
    '',
  ].join('\n');
}

module.exports = { generate, OUT };
if (require.main === module) fs.writeFileSync(OUT, generate());
