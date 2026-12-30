# 음성 안내와 기준 영상

## 음성 안내

운동 중에 횟수와 자세가 부족한 이유를 한국어로 말해 줍니다. 서버에서 음성 파일을 만들지 않고, 스마트폰에 내장된 음성을 `expo-speech`로 재생합니다.

### 무엇을 말하나

| 상황 | 안내 |
|---|---|
| 한 회를 인정함 | «3회» |
| 인정했지만 얕게 앉음 | «3회. 조금 더 앉아보세요» |
| 세지 않음 | AI 서버가 보낸 이유 |
| 자세에 문제가 있음 | 종목별 안내 문구. 지금은 AI 서버가 앱에 자세 유형을 보내지 않아 사용되지 않음 |

- 깊이 안내는 싱크로율이 양호 기준보다 낮고, 가장 큰 이유가 무릎 깊이일 때 나옵니다. 얕은 동작이 이어지면 첫 회에만 말하고 화면에는 매번 표시합니다. 하프 스쿼트와 재활 페르소나에서는 나오지 않습니다.
- 45°에서 촬영하면 충분히 앉아도 깊이 안내가 나올 수 있습니다. 실제 기기에서는 아직 확인하지 않았습니다.
- 같은 안내는 4초 안에 다시 말하지 않습니다.
- 새 횟수가 나오면 하던 말을 멈춥니다. 지나간 횟수를 뒤늦게 말하지 않기 위해서입니다. 자세 안내는 횟수를 끊지 않고 기다립니다. 순서는 [운동 중 안내의 순서](./39-workout-cue-priority.md)에 있습니다.
- 음성이 나오지 않아도 운동은 계속되고, 효과음과 화면으로도 안내합니다.

무엇을 말할지는 [`utils/speech.ts`](../frontend/utils/speech.ts), 재생은 [`lib/speechPlayer.ts`](../frontend/lib/speechPlayer.ts)에서 처리합니다.

### 음성 설정 API

| API | 내용 |
|---|---|
| `GET /preferences/tts` | 음성 사용 여부와 속도 조회 |
| `PATCH /preferences/tts` | 설정 변경. 속도는 0.5~2.0 |

```json
{ "ttsEnabled": true, "ttsSpeed": 1.0 }
```

### 종목별 안내 문구

문구는 `exercise_feedback_templates` 테이블에 있고, 앱은 운동을 시작할 때 `GET /exercises/{exerciseId}/feedback-templates`로 받아 옵니다. 앱을 다시 배포하지 않아도 문구를 바꿀 수 있습니다.

```json
[
  { "feedbackType": "BACK_BENT", "message": "허리를 곧게 펴주세요. 가슴을 살짝 들면 도움돼요", "priority": 5 },
  { "feedbackType": "KNEE_OUT", "message": "무릎이 발끝을 넘었어요. 살짝 뒤로 빼면 완벽해요", "priority": 10 }
]
```

스쿼트 문구는 사용자 유형마다 다르게 준비돼 있습니다([사용자 유형](./12-persona-difficulty.md)).

## 기준 영상

싱크로율은 관리자가 등록한 기준 동작과 비교해 계산합니다. 사용자가 직접 영상을 올리는 기능은 없습니다.

1. 관리자가 관리자 웹에서 mp4 파일(최대 50MB)을 올립니다.
2. 백엔드가 영상을 저장하고 gRPC `ExtractReferenceData`로 AI 서버에 분석을 요청합니다.
3. AI 서버가 영상에서 한 회의 동작을 골라 관절 좌표를 만듭니다.
4. 백엔드가 좌표를 저장하고, 운동을 시작할 때 AI 서버로 보냅니다.

전체 과정은 [`architecture/ai-backend-integration.md`](./architecture/ai-backend-integration.md)에 있습니다.
