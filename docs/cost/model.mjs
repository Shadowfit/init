// 비용·수익 계산. 가정은 assumptions.json 에만 있고 여기에는 식만 둔다.
const WEEKS_PER_MONTH = 365 / 7 / 12;

export const valuesOf = (a) => Object.fromEntries(Object.entries(a.values).map(([k, v]) => [k, v.value]));

export function peakConcurrent(members, v) {
  const perBusyDay = ((members * v.workoutsPerWeek) / 7) * v.busyDayFactor;
  return perBusyDay * v.peakHourShare * (v.sessionMinutes / 60);
}

export function pickServer(peak, a) {
  const fit = a.servers.find((s) => peak <= s.maxConcurrent);
  if (fit) return fit;
  const last = a.servers.at(-1);
  const extra = Math.ceil((peak - last.maxConcurrent) / a.extraServer.maxConcurrent);
  return { name: `${last.name} + 앱 서버 ${extra}대 추가`, usdPerMonth: last.usdPerMonth + extra * a.extraServer.usdPerMonth };
}

export function costOf(members, a, v = valuesOf(a)) {
  const peak = peakConcurrent(members, v);
  const server = pickServer(peak, a);
  const workouts = members * v.workoutsPerWeek * WEEKS_PER_MONTH;
  const poseGb = (workouts * v.repsPerWorkout * v.rowsPerRep * v.kbPerRow * v.poseMonths) / 1024 / 1024;
  const usd = {
    server: server.usdPerMonth,
    disk: (v.baseDiskGb + poseGb) * v.diskUsdPerGb,
    fixed: v.fixedCloudUsd + v.appleUsdPerYear / 12,
    gemini: members * WEEKS_PER_MONTH * v.geminiUsdPerReport,
  };
  const won = Object.fromEntries(Object.entries(usd).map(([k, x]) => [k, x * v.krwPerUsd]));
  won.fixed += v.domainKrwPerYear / 12;
  const cash = Object.values(won).reduce((s, x) => s + x, 0);
  const hours = v.upkeepHours + ((members / 100) * v.inquiriesPer100 * v.minutesPerInquiry) / 60;
  return { members, peak, server, workouts, poseGb, won, cash, hours, people: hours * v.hourlyKrw };
}

/** 한 명이 한 달 낼 때 손에 남는 돈. 소득세는 넣지 않았다. */
export const perSubscriber = (v) => (v.subPriceKrw / (1 + v.vatRate)) * (1 - v.storeFee) * (1 - v.refundRate);
export const perTrainer = (v) =>
  (v.trainerPriceKrw / (1 + v.vatRate)) * (1 - v.pgFee * (1 + v.vatRate)) * (1 - v.refundRate) -
  (v.trainerSupportMinutes / 60) * v.hourlyKrw;

export function plansOf(members, a, v = valuesOf(a)) {
  const c = costOf(members, a, v);
  const sub = members * v.subConversion * perSubscriber(v);
  const trainers = (members / v.membersPerTrainer) * v.trainerPaidShare;
  const need = (cost, unit) => (unit > 0 ? Math.ceil(cost / unit) : Infinity);
  const all = c.cash + c.people;
  return {
    ...c,
    all,
    free: -all,
    sub: sub - all,
    trainer: trainers * perTrainer(v) - all,
    needSubscribers: need(all, perSubscriber(v)),
    needTrainers: need(all, perTrainer(v)),
    totalTrainers: members / v.membersPerTrainer,
  };
}
