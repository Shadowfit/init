// 개발 전용 API 프록시 (2026-10-06).
//
// 폰 시연에서 앱은 Metro(8081)로는 열리는데 PC 방화벽(Public 프로필)이 도커 포트(백엔드
// 18080·AI 18000)로 들어오는 폰 접속을 막아 모든 API 호출이 «응답 없음(status undefined)»
// 으로 실패했다. 방화벽 규칙을 건드리지 않으려고, 폰이 이미 접속 가능한 Metro 서버가 대신
// 받아 PC 안(localhost)의 백엔드/AI로 전달한다.
//
//   /__backend/**  ->  localhost:EXPO_PUBLIC_BACKEND_PORT (기본 8080)
//   /__ai/**       ->  localhost:EXPO_PUBLIC_AI_PORT      (기본 8000)
//
// 앱 쪽은 EXPO_PUBLIC_API_VIA_METRO=1 일 때만 이 경로를 쓴다(services/devProxy.ts).
// 릴리스 번들에는 Metro 가 없으므로 이 파일은 개발 서버에만 영향을 준다.
// Sentry 를 켠 빌드(app.config.ts 와 같은 조건)는 번들과 소스맵에 같은 번호(Debug ID)를 심는다. 이게 없으면 소스맵을 올려도
// 무선 업데이트에서 난 오류가 어느 소스맵 것인지 몰라 줄어든 코드 위치로 보인다(#1421).
const SENTRY_ON = !!(process.env.SENTRY_ORG?.trim() && process.env.SENTRY_PROJECT?.trim());
const getDefaultConfig = SENTRY_ON
  ? require('@sentry/react-native/metro').getSentryExpoConfig
  : require('expo/metro-config').getDefaultConfig;
const http = require('http');

const config = getDefaultConfig(__dirname);

// 3D 시범 자료(components/exercise/mannequin 의 body.glb·three.min.txt)를 JS 가 아니라 파일로 싣는다(#1569).
config.resolver.assetExts.push('glb', 'txt');

// 웹 관절 찾기(@mediapipe/tasks-vision, 2026-12-17)는 CommonJS 판으로 묶는다. ESM 판(vision_bundle.mjs)은 WASM 로더를
// `import(t.toString())` 로 부르는데 Metro 가 이 동적 import 를 «Invalid call» 로 거절해 웹 번들링이 멈춘다. CJS 판에는
// 그 구문이 없다(로더를 importScripts·script 태그로 부른다). 패키지 exports 가 "import" 를 먼저 적어 두어 조건 이름으로는
// 못 고르므로 경로를 직접 준다. 이 패키지를 쓰는 곳은 modules/pose-camera/src/PoseCameraView.web.tsx 하나다.
const TASKS_VISION_CJS = require.resolve('@mediapipe/tasks-vision'); // Node 의 require 는 exports 의 "require" 조건 → vision_bundle.cjs
const previousResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@mediapipe/tasks-vision') return { type: 'sourceFile', filePath: TASKS_VISION_CJS };
  return previousResolve ? previousResolve(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};

const RULES = [
  { prefix: '/__backend', port: Number(process.env.EXPO_PUBLIC_BACKEND_PORT || 8080) },
  { prefix: '/__ai', port: Number(process.env.EXPO_PUBLIC_AI_PORT || 8000) },
];

const previous = config.server && config.server.enhanceMiddleware;
config.server = {
  ...config.server,
  enhanceMiddleware: (middleware, metroServer) => {
    const base = previous ? previous(middleware, metroServer) : middleware;
    return (req, res, next) => {
      const rule = RULES.find((r) => req.url === r.prefix || req.url.startsWith(r.prefix + '/') || req.url.startsWith(r.prefix + '?'));
      if (!rule) return base(req, res, next);

      // origin/referer 는 지운다 — 웹(PC 브라우저)에서 오면 Spring CORS 가 낯선 Origin 을 403 으로
      // 거절하는데, 프록시 입장에서는 같은 출처 요청이라 필요 없는 헤더다.
      const headers = { ...req.headers, host: `localhost:${rule.port}` };
      delete headers.origin;
      delete headers.referer;

      const upstream = http.request(
        { host: 'localhost', port: rule.port, method: req.method, path: req.url.slice(rule.prefix.length) || '/', headers },
        (upstreamRes) => {
          res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
          upstreamRes.pipe(res);
        },
      );
      upstream.on('error', (error) => {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ message: `dev proxy -> localhost:${rule.port} 실패: ${error.message}` }));
      });
      req.pipe(upstream);
    };
  },
};

module.exports = config;
