import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * 카메라 위치 확인을 통과한 적이 있는가 — 종목마다 따로 둔다(스쿼트는 45도, 런지는 옆이라 놓는 자리가 다르다).
 * 건너뛴 것은 기록하지 않는다. 기기에만 남긴다.
 */
const key = (exerciseId: number) => `shadowfit.cameraCheck.v1.${exerciseId}`;

/** 저장소를 못 읽으면 확인 단계를 보여 준다 — 그 자리에서 건너뛸 수 있다. */
export async function needsCameraCheck(exerciseId: number): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(key(exerciseId))) !== '1';
  } catch {
    return true;
  }
}

export async function markCameraChecked(exerciseId: number): Promise<void> {
  try {
    await AsyncStorage.setItem(key(exerciseId), '1');
  } catch {
    // 저장 실패 — 다음 운동 때 한 번 더 보여 줄 뿐이다.
  }
}
