import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// 화면 시험(§6-9). vite.config.ts 와 나눈 이유: 개발 서버 프록시 설정이 시험에 끼지 않게.
export default defineConfig({
  plugins: [react()],
  test: { environment: 'jsdom', include: ['test/**/*.test.{ts,tsx}'], restoreMocks: true, testTimeout: 20000 },
});
