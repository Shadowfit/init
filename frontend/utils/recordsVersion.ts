// 운동 기록이 바뀌었을 때 무엇을 다시 받을지 정하는 한 곳.
//
// 부르는 곳은 두 군데다 — 서버가 운동 종료를 받았을 때(useWorkoutSession), 기록을 지웠을 때(app/report/[id].tsx).
// 기록에서 나온 조회(홈 달력·일별 목록, 활동 탭 이번 주·지난 주·추세)는 모두 `report` 접두를 쓰므로 여기서 한꺼번에
// 낡은 것으로 만든다. 떠 있는 화면은 바로, 나머지는 다음에 열 때 다시 받는다. 목표·추천은 접두가 달라 따로 부른다. 모임·프로필처럼 무관한 캐시는 그대로 둔다.
//
// 🔴 이것이 없으면 지난 날짜의 일별 목록이 30분 캐시되어, 지운 세션이 남아 있다가 누르면 «보고서를 찾을 수 없어요» 가 된다.
import { queryClient, queryKeys } from '../lib/queryClient';

export function invalidateRecords(): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.reportAll });
  // 목표 달성 수와 다음 운동 추천도 완료한 세션에서 나온다.
  void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
  void queryClient.invalidateQueries({ queryKey: queryKeys.nextSession });
}
