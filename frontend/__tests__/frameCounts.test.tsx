import { frameCounts } from '@/lib/devicePose/frameCounts';

describe('세션별 프레임 수 (#1454)', () => {
  it('만든 것·버린 것·보내던 중이던 것을 따로 센다', () => {
    frameCounts.start(7);
    for (let i = 0; i < 20; i += 1) frameCounts.made(7);
    frameCounts.discarded(7, 3);
    frameCounts.sending(7, 5);
    expect(frameCounts.snapshot(7)).toEqual({ framesMade: 20, framesDiscarded: 3, framesUncertain: 5 });

    frameCounts.settled(7, 5, false); // 답을 받았다
    frameCounts.sending(7, 4);
    frameCounts.settled(7, 4, true); // 보내는 사이 멈췄다
    expect(frameCounts.snapshot(7)).toEqual({ framesMade: 20, framesDiscarded: 3, framesUncertain: 4 });
  });

  it('이 앱이 시작하지 않은 세션은 모른다 — 덜 센 숫자를 보내지 않는다', () => {
    frameCounts.start(7);
    frameCounts.made(8);
    frameCounts.discarded(null, 3);
    expect(frameCounts.snapshot(8)).toBeNull();
    expect(frameCounts.snapshot(7)).toEqual({ framesMade: 0, framesDiscarded: 0, framesUncertain: 0 });
  });
});
