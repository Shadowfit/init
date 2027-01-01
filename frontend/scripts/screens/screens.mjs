// 화면 캡처와 비교(#1500, #1493). 서버와 휴대폰 없이 웹 번들에 가짜 응답을 붙여 찍는다. 쓰는 법은 docs/38-screen-compare.md.
//   node scripts/screens/screens.mjs shoot   <웹 번들 폴더> <저장할 폴더> [--only 이름조각] [--contrast]
//   node scripts/screens/screens.mjs compare <이전 폴더> <지금 폴더> <결과 폴더>
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import puppeteer from 'puppeteer-core';
import { EMAIL, NOW, answer } from './fixtures.mjs';

const NORMAL = { width: 390, height: 844 };
const SMALL = { width: 320, height: 568 }; // 지금 쓰이는 가장 작은 축(iPhone SE 1세대 크기)
const BIG_TEXT = 1.5;
const TABS = { home: '/(tabs)', exercise: '/exercise', groups: '/groups', activity: '/activity', mypage: '/mypage' };
const CORE = { login: '/login', home: '/(tabs)', activity: '/activity', report: '/report/7', mypage: '/mypage' };

/** 찍을 것 전부 — 핵심 화면 5개 × (보통·작은 폰·큰 글씨), 탭 5개 × (빈 화면·실패·받는 중·끊김). */
const SHOTS = [
  ...Object.entries({ ...CORE, ...TABS }).map(([name, path]) => ({ name: `${name}-normal`, path })),
  ...Object.entries(CORE).flatMap(([name, path]) => [
    { name: `${name}-small`, path, viewport: SMALL },
    { name: `${name}-bigtext`, path, bigText: true },
  ]),
  // 운동 탭은 서버에서 받는 목록이 없어 끊김만 다르다.
  ...Object.entries(TABS).flatMap(([name, path]) =>
    (name === 'exercise' ? ['offline'] : ['empty', 'error', 'loading', 'offline']).map((state) => ({ name: `${name}-${state}`, path, state }))),
];

const browserPath = [
  process.env.BROWSER,
  '/usr/bin/google-chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p));
const launch = () => {
  if (!browserPath) throw new Error('Chrome/Edge 를 찾지 못했다 — BROWSER=실행 파일 경로');
  return puppeteer.launch({ executablePath: browserPath, headless: true, args: ['--font-render-hinting=none', '--force-color-profile=srgb'] });
};

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };

/** 정적으로 내보낸 번들을 준다 — `/activity` → `(tabs)/activity.html`, `/report/7` → `report/[id].html`. */
function serve(dist) {
  const isFile = (p) => existsSync(p) && statSync(p).isFile();
  const pages = (path) => [path, `${path}.html`, `(tabs)${path}.html`, `(auth)${path}.html`, `${path}/index.html`, path.replace(/\/\d+$/, '/[id].html')];
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replaceAll('\\', '/');
    const file = path.includes('..') ? undefined : pages(path).filter(Boolean).map((p) => join(dist, p)).find(isFile);
    if (!file) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/**
 * 그려진 화면에서 글자마다 실제 바탕과의 명암비를 잰다(#1550). 작은 글자 4.5, 큰 글자(24px, 굵으면 18.66px) 3.
 * 못 누르는 상태의 글자는 뺀다(WCAG 1.4.3 의 예외). 그림·카메라 위의 글자는 바탕색을 알 수 없어 재지 못한다.
 */
function lowContrast() {
  const parse = (c) => { const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return [m[0], m[1], m[2], m[3] ?? 1]; };
  const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
  const lum = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const hex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const found = new Map();
  let measured = 0;
  const measure = (el, color, text) => {
    const box = el.getBoundingClientRect(), s = getComputedStyle(el);
    if (!box.width || !box.height || s.visibility === 'hidden' || el.closest('[aria-disabled="true"],[disabled]')) return;
    const chain = [];
    let alpha = 1;
    for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e); chain.push(parse(c.backgroundColor)); alpha *= Number(c.opacity); }
    const bg = chain.reverse().reduce((under, top) => over(top, under), [255, 255, 255]);
    const ink = parse(color);
    const fg = over([ink[0], ink[1], ink[2], ink[3] * alpha], bg);
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05), px = parseFloat(s.fontSize);
    const min = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    measured++;
    if (ratio < min) found.set(`${hex(fg)}/${hex(bg)}/${text}`, { text: text.slice(0, 30), fg: hex(fg), bg: hex(bg), ratio: Number(ratio.toFixed(2)), min });
  };
  for (const el of document.querySelectorAll('body *')) {
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
    if (text) measure(el, getComputedStyle(el).color, text);
    if (el.placeholder && !el.value) measure(el, getComputedStyle(el, '::placeholder').color, el.placeholder);
  }
  return { measured, low: [...found.values()] };
}

async function shootOne(browser, origin, shot, missing, contrast, asked) {
  const { path, state = 'normal', viewport = NORMAL, bigText = false } = shot;
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
    await page.emulateTimezone('Asia/Seoul');
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.evaluateOnNewDocument((now, email, signedIn, offline) => {
      // 시계를 정한 때부터 흐르게 한다 — 멈추면 타이머가 끝나지 않는 화면이 생긴다.
      const Real = Date;
      const shift = new Real(now).getTime() - Real.now();
      globalThis.Date = class extends Real {
        constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); }
        static now() { return Real.now() + shift; }
      };
      Math.random = () => 0.5;
      if (offline) Object.defineProperty(navigator, 'onLine', { get: () => false });
      if (signedIn) {
        localStorage.setItem('accessToken', 'capture');
        localStorage.setItem('refreshToken', 'capture');
        localStorage.setItem('userEmail', email);
        localStorage.setItem('onboardedMember', JSON.stringify({ email, memberId: 1, username: '지호' }));
      }
    }, NOW, EMAIL, path !== '/login', state === 'offline');

    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:') return req.continue();
      if (url.hostname !== 'api.test') return req.abort(); // 바깥으로 나가는 요청은 없다
      const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': '*, Authorization, Content-Type', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Credentials': 'true' };
      if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors });
      asked.add(url.pathname);
      const a = answer(decodeURIComponent(url.pathname), state);
      if (a === 'hang') return undefined;
      if (a === 'abort') return req.abort('internetdisconnected');
      if (a.missing) missing.add(url.pathname);
      return req.respond({ status: a.status ?? 200, contentType: 'application/json', headers: cors, body: a.body === undefined ? undefined : JSON.stringify(a.body) });
    });

    await page.goto(origin + path, { waitUntil: 'load', timeout: 30000 });
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' });
    await page.evaluate(() => document.fonts.ready);
    let png = await settle(page);
    contrast.set(shot.name, await page.evaluate(lowContrast));
    if (bigText) {
      // 웹에는 휴대폰의 글자 크기 설정이 없다 — 다 그려진 뒤 글자만 키워 어림한다.
      await page.evaluate((k) => {
        const texts = [...document.querySelectorAll('body *')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
        const sizes = texts.map((el) => { const s = getComputedStyle(el); return [parseFloat(s.fontSize), parseFloat(s.lineHeight)]; });
        texts.forEach((el, i) => {
          el.style.setProperty('font-size', `${sizes[i][0] * k}px`, 'important');
          if (Number.isFinite(sizes[i][1])) el.style.setProperty('line-height', `${sizes[i][1] * k}px`, 'important');
        });
      }, BIG_TEXT);
      png = await settle(page);
    }
    return png;
  } finally {
    await context.close();
  }
}

/** 연달아 세 번 같은 그림이 나올 때까지 기다린다. 안쪽 스크롤은 끝까지 펴서 한 장에 담는다. */
async function settle(page) {
  let last = null, same = 0;
  for (let i = 0; i < 40; i++) {
    const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('div')].map((el) => {
      const s = getComputedStyle(el);
      return /(auto|scroll)/.test(s.overflowY) && el.clientHeight > 200 ? el.scrollHeight - el.clientHeight : 0;
    })));
    const v = page.viewport();
    if (extra > 1 && v.height < 5000) { await page.setViewport({ ...v, height: Math.min(5000, v.height + extra) }); same = 0; }
    const png = Buffer.from(await page.screenshot());
    same = last && png.equals(last) ? same + 1 : 0;
    if (same >= 2) return png;
    last = png;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('화면이 멈추지 않는다');
}

async function shoot(dist, out, only, failOnContrast) {
  if (!existsSync(dist)) throw new Error(`번들이 없다: ${dist}`);
  await mkdir(out, { recursive: true });
  const server = await serve(dist);
  const origin = `http://localhost:${server.address().port}`;
  const browser = await launch();
  const queue = SHOTS.filter((s) => !only || s.name.includes(only));
  const total = queue.length, failed = [], missing = new Set(), contrast = new Map(), asked = new Set();
  const worker = async () => {
    for (let shot = queue.shift(); shot; shot = queue.shift()) {
      try { await writeFile(join(out, `${shot.name}.png`), await shootOne(browser, origin, shot, missing, contrast, asked)); }
      catch (e) { failed.push(`${shot.name}: ${e.message}`); }
    }
  };
  try { await Promise.all([worker(), worker(), worker()]); } finally { await browser.close(); server.close(); }
  // 주소가 빠진 번들은 모든 화면이 «불러오지 못했어요» 로 찍힌다. 빌드 캐시가 옛 주소를 쓰면 생긴다 — expo export --clear
  if (!only && !asked.size) throw new Error('번들이 https://api.test 를 부르지 않는다 — 환경 변수를 넣고 --clear 로 다시 만든다');
  if (missing.size) console.log(`가짜 응답이 없는 조회: ${[...missing].join(', ')}`);
  if (failed.length) throw new Error(`${failed.length}장을 찍지 못했다\n${failed.join('\n')}`);
  console.log(`${total}장 → ${out}`);
  const measured = [...contrast.values()].reduce((n, c) => n + c.measured, 0);
  const low = [...contrast].flatMap(([name, c]) => c.low.map((l) => `  ${name}: «${l.text}» ${l.fg} / ${l.bg} = ${l.ratio} (기준 ${l.min})`));
  console.log(`명암비: 글자 ${measured}곳 가운데 기준 아래 ${low.length}곳`);
  if (low.length) console.log(low.sort().join('\n'));
  if (failOnContrast && (low.length || !measured)) throw new Error('읽기 어려운 글자가 있다(docs/29-app-colors.md)');
}

/** 색이 이만큼(0~255) 넘게 다르면 다른 점, 그런 점이 이보다 많으면 바뀐 화면. */
const COLOR_GAP = 24, MIN_PIXELS = 10;

async function compare(beforeDir, afterDir, out) {
  await mkdir(out, { recursive: true });
  const names = async (d) => new Set((await readdir(d)).filter((f) => f.endsWith('.png')));
  const [before, after] = [await names(beforeDir), await names(afterDir)];
  const rows = [];
  const browser = await launch();
  try {
    const page = await browser.newPage();
    for (const f of [...new Set([...before, ...after])].sort()) {
      const name = f.slice(0, -4);
      if (!before.has(f) || !after.has(f)) { rows.push({ name, what: before.has(f) ? '없어짐' : '새로 생김' }); continue; }
      const [a, b] = await Promise.all([readFile(join(beforeDir, f)), readFile(join(afterDir, f))]);
      if (a.equals(b)) continue;
      const r = await page.evaluate(async (a64, b64, gap) => {
        const load = (s) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = `data:image/png;base64,${s}`; });
        const [x, y] = await Promise.all([load(a64), load(b64)]);
        const w = Math.max(x.width, y.width), h = Math.max(x.height, y.height);
        const read = (img) => {
          const c = new OffscreenCanvas(w, h).getContext('2d');
          c.drawImage(img, 0, 0);
          return c.getImageData(0, 0, w, h);
        };
        const p = read(x), q = read(y);
        let count = 0;
        const mark = new ImageData(w, h);
        for (let i = 0; i < p.data.length; i += 4) {
          const far = Math.max(...[0, 1, 2, 3].map((k) => Math.abs(p.data[i + k] - q.data[i + k]))) > gap;
          if (far) count++;
          mark.data.set(far ? [255, 0, 80, 255] : [q.data[i] / 3, q.data[i + 1] / 3, q.data[i + 2] / 3, 255], i);
        }
        const sheet = document.createElement('canvas');
        sheet.width = w * 3 + 40; sheet.height = h;
        const c = sheet.getContext('2d');
        c.fillStyle = '#fff'; c.fillRect(0, 0, sheet.width, h);
        c.putImageData(p, 0, 0); c.putImageData(q, w + 20, 0); c.putImageData(mark, w * 2 + 40, 0);
        return { count, share: count / (w * h), png: sheet.toDataURL('image/png').split(',')[1] };
      }, a.toString('base64'), b.toString('base64'), COLOR_GAP);
      if (r.count <= MIN_PIXELS) continue;
      await writeFile(join(out, f), Buffer.from(r.png, 'base64'));
      rows.push({ name, what: `${(r.share * 100).toFixed(2)}% 다름` });
    }
  } finally { await browser.close(); }
  const md = rows.length
    ? [`### 바뀐 화면 ${rows.length}장 (전체 ${after.size}장)`, '', '| 화면 | 무엇이 |', '|---|---|', ...rows.map((r) => `| ${r.name} | ${r.what} |`), '', '그림(이전 · 지금 · 다른 점)은 이 실행의 «screen-compare» 파일에 있습니다. 일부러 바꾼 것이면 그대로 두면 됩니다.']
    : [`### 바뀐 화면 없음 (${after.size}장 비교)`];
  await writeFile(join(out, 'summary.md'), `${md.join('\n')}\n`);
  console.log(md.join('\n'));
}

const [cmd, ...args] = process.argv.slice(2);
const only = args.indexOf('--only');
if (cmd === 'shoot' && args.length >= 2) await shoot(args[0], args[1], only > 0 ? args[only + 1] : undefined, args.includes('--contrast'));
else if (cmd === 'compare' && args.length === 3) await compare(...args);
else { console.error('쓰는 법: shoot <번들> <저장 폴더> [--only 이름] [--contrast] | compare <이전> <지금> <결과>'); process.exit(2); }
