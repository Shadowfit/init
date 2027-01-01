import { create } from 'zustand';

/** 운동 중(과 카메라 위치 확인 중)인가 — 켜져 있으면 탭바를 숨긴다. 잘못 눌러 운동 화면을 벗어나지 않게. */
export const useWorkoutUiStore = create<{ immersive: boolean; setImmersive: (v: boolean) => void }>((set) => ({
  immersive: false,
  setImmersive: (immersive) => set({ immersive }),
}));
