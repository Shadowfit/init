import { defineConfig, devices } from '@playwright/test';

// 실제 백엔드·DB 를 붙인 브라우저 시험(#1462). 직접 부르지 말고 e2e/run.sh 로 — 백엔드를 띄워 준다.
const api = process.env.E2E_API ?? 'http://127.0.0.1:18462';

export default defineConfig({
  testDir: './e2e',
  // 신고 목록·공지 목록은 모두가 함께 본다 — 시험마다 데이터를 새로 만들되 차례로 돌린다
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:5262',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 5262 --strictPort',
    url: 'http://127.0.0.1:5262',
    env: { ADMIN_API_TARGET: api },
    reuseExistingServer: false,
  },
});
