// node --test docs/cost/model.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { costOf, peakConcurrent, perSubscriber, pickServer, plansOf, valuesOf } from './model.mjs';

const a = JSON.parse(readFileSync(new URL('./assumptions.json', import.meta.url), 'utf8'));
const v = valuesOf(a);

test('부하 테스트 전략 문서의 피크 식과 같은 값이 나온다 (DAU 1,000 → 67.5)', () => {
  // DAU 1,000 × 하루 1.5회 = 회원 1,000명이 주 10.5회
  assert.equal(peakConcurrent(1000, { ...v, workoutsPerWeek: 10.5, busyDayFactor: 1 }), 67.5);
});

test('동시 인원이 상한을 넘으면 다음 서버를 고른다', () => {
  assert.equal(pickServer(20, a).name, 't3.medium 1대');
  assert.equal(pickServer(20.1, a).name, 'c7i.large 1대');
  assert.equal(pickServer(241, a).usdPerMonth, 444 + 147);
  assert.equal(pickServer(361, a).usdPerMonth, 444 + 294);
});

test('구독자 한 명에게서 부가세·수수료·환불을 뺀 돈', () => {
  assert.equal(Math.round(perSubscriber({ subPriceKrw: 11000, vatRate: 0.1, storeFee: 0.15, refundRate: 0 })), 8500);
});

test('본전 인원만큼 있으면 적자가 아니고, 한 명 모자라면 적자다', () => {
  const p = plansOf(1000, a);
  const left = (k) => k * perSubscriber(v) - p.all;
  assert.ok(left(p.needSubscribers) >= 0);
  assert.ok(left(p.needSubscribers - 1) < 0);
});

test('회원이 늘면 비용이 줄지 않는다', () => {
  let last = 0;
  for (const m of [0, 100, 1000, 5000, 10000, 50000]) {
    const { cash } = costOf(m, a);
    assert.ok(cash >= last);
    last = cash;
  }
});
