// 자동 생성 파일 — 손으로 고치지 않는다. 원본: api/app-events.json (백엔드 AppEventContractTest 가 지킨다)
// 다시 만들기: cd tools/api-types && npm ci && npm run gen

export interface AppEvents {
  exercise_opened: { value: number; detail: undefined };
  camera_permission_asked: { value: undefined; detail: undefined };
  camera_permission_result: { value: 'granted' | 'denied' | 'blocked'; detail: undefined };
  device_unsupported: { value: 'no_module' | 'model_failed' | 'too_slow'; detail: undefined };
  start_pressed: { value: number; detail: undefined };
  health_notice_result: { value: 'accepted' | 'cancelled'; detail: undefined };
  camera_check_result: { value: 'passed' | 'skipped' | 'cancelled'; detail: 'WAITING' | 'NO_PERSON' | 'OUT_OF_FRAME' | 'UNCLEAR' | 'NOT_PLANK' | 'FRONT' | 'OK' };
  session_start_failed: { value: 'offline' | 'server_error' | 'config'; detail: undefined };
  session_started: { value: number; detail: undefined };
}
