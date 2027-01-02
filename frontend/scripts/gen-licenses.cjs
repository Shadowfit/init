// 앱에 들어간 오픈소스의 이름과 라이선스 원문을 constants/licenses.json 으로 만든다(화면: app/licenses.tsx).
// MIT·BSD·Apache 등은 배포할 때 저작권 표시와 원문을 함께 보여 줄 것을 요구한다.
//   npx expo export --platform android --platform web --no-bytecode --source-maps --output-dir <폴더>
//   node scripts/gen-licenses.cjs <폴더>
// 무엇이 들어갔는지는 번들의 소스맵에서 읽는다 — package-lock 에는 빌드에만 쓰는 것이 수백 개 섞여 있다.
// 직접 쓰는 패키지를 새로 넣고 다시 만들지 않으면 utils/licenses.test.cjs 가 잡는다.
// 못 담는 것: 안드로이드(Gradle)·iOS 라이브러리가 다시 끌어오는 네이티브 라이브러리. 직접 적은 것만 NATIVE 에 있다.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'constants', 'licenses.json');

/** npm 패키지가 아닌데 앱에 들어가거나 앱이 받아 쓰는 것. text: false 면 원문 없이 출처만 */
const NATIVE = [
  { name: 'three.js', license: 'MIT', copyright: 'Copyright © 2010-2023 three.js authors' },
  { name: 'MediaPipe Tasks Vision · Pose Landmarker', license: 'Apache-2.0', copyright: 'Copyright The MediaPipe Authors' },
  { name: 'AndroidX CameraX', license: 'Apache-2.0', copyright: 'Copyright The Android Open Source Project' },
  { name: 'MakeHuman / MPFB 2 (3D 사람 모형)', license: 'CC0-1.0', copyright: 'https://static.makehumancommunity.org/about/license.html', text: false },
];

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const directDependencies = () => Object.keys(readJson(path.join(ROOT, 'package.json')).dependencies);

function* mapFiles(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* mapFiles(full); else if (e.name.endsWith('.map')) yield full;
  }
}

/** 소스맵에 나온 패키지 폴더(node_modules/a/node_modules/b 포함) */
function bundledDirs(dist) {
  const dirs = new Set();
  for (const file of mapFiles(dist)) {
    for (const source of readJson(file).sources) {
      const m = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(source.replaceAll('\\', '/'));
      if (m) dirs.add(m[0].slice(m[0].indexOf('node_modules/')));
    }
  }
  return dirs;
}

const readAll = (dir, re) => fs.readdirSync(dir).filter((f) => re.test(f)).sort()
  .map((f) => fs.readFileSync(path.join(dir, f), 'utf8').replaceAll('\r\n', '\n').trim()).join('\n\n');
const licenseText = (dir) => readAll(dir, /^(licen[sc]e|copying)(?!.*\.[jt]s$)/i);
const noticeText = (dir) => readAll(dir, /^notice(\.|$)/i);

/** 저작권 줄을 본문에서 떼어 낸다 — 본문이 같은 수백 개를 한 벌로 줄인다. Apache 원문은 예시에 «Copyright» 가 있어 그대로 둔다. */
function split(text) {
  if (/Apache License/.test(text)) return { copyright: [], body: text };
  const isCopyright = (l) => /^\s*(copyright\b|\(c\)|©)/i.test(l) && !/copyright (notice|holder|owner)/i.test(l);
  const lines = text.split('\n');
  return {
    copyright: lines.filter(isCopyright).map((l) => l.trim()),
    body: lines.filter((l) => !isCopyright(l)).join('\n').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n'),
  };
}

function generate(dist) {
  const texts = [];
  const add = (body) => { const i = texts.indexOf(body); return i >= 0 ? i : texts.push(body) - 1; };
  // 원문 파일 없이 올라온 패키지에는 같은 라이선스의 표준 원문을 붙인다. 빌려 온 곳의 저작권 줄은 떼고 쓴다.
  const standard = (license) => {
    const from = Object.entries({ MIT: 'react', 'Apache-2.0': 'long', ISC: '@ungap/structured-clone' }).find(([id]) => license.includes(id))?.[1];
    if (!from) throw new Error(`원문이 없는 라이선스: ${license}`);
    return split(licenseText(path.join(ROOT, 'node_modules', from))).body;
  };

  const found = new Map();
  for (const dir of [...bundledDirs(dist), ...directDependencies().map((d) => `node_modules/${d}`)].sort()) {
    const pkg = readJson(path.join(ROOT, dir, 'package.json'));
    const license = pkg.license ?? pkg.licenses?.[0]?.type;
    if (!license) throw new Error(`라이선스를 모르는 패키지: ${dir}`);
    const own = licenseText(path.join(ROOT, dir));
    const { copyright, body } = own ? split(own) : { copyright: [], body: standard(license) };
    const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name;
    // 원문 파일을 빼고 올린 패키지는 만든 이라도 적는다.
    if (!own) copyright.push(author ? `Copyright (c) ${author.replace(/\s*[<(].*$/, '')}` : `${pkg.name} contributors`);
    const notice = noticeText(path.join(ROOT, dir));
    const item = { name: pkg.name, license, copyright: [...copyright, ...(notice ? [notice] : [])].join('\n'), text: add(body) };
    found.set(`${item.name}|${item.copyright}|${item.text}`, item);
  }
  for (const n of NATIVE) found.set(n.name, { ...n, text: n.text === false ? null : add(standard(n.license)) });

  const packages = [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return `${JSON.stringify({ packages, texts }, null, 1)}\n`;
}

module.exports = { OUT, NATIVE, directDependencies };
if (require.main === module) {
  if (!process.argv[2]) throw new Error('쓰는 법: node scripts/gen-licenses.cjs <expo export --source-maps 폴더>');
  fs.writeFileSync(OUT, generate(process.argv[2]));
}
