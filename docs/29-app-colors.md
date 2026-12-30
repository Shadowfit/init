# 앱 색 이름

앱의 색은 `frontend/constants/Colors.ts` 에 두 단계로 둡니다(#1551). 2026-12-30 기준입니다.

1. `PALETTE` — 원래 색 값. 화면에서 직접 쓰지 않습니다.
2. `COLORS` — **어디에 쓰는가** 이름. 화면은 이것만 씁니다.

한 용도의 색을 바꾸려면 `COLORS` 의 그 줄만 고칩니다. 예: «고른 것» 은 `selected`(글자색은 `onSelected`, 옅은 바탕은 `selectedSurface`).

## 라임색의 용도

| 이름 | 쓰는 곳 |
|---|---|
| `action` / `onAction` | 누르는 것(버튼·글자 링크) / 그 위의 글자·아이콘 |
| `selected` / `onSelected` / `selectedSurface` | 고른 것(선택지·탭·체크·칩) |
| `emphasis` | 강조하는 숫자와 짧은 제목 |
| `good` | 좋은 결과(점수·오름·완료) |
| `progress` / `onProgress` | 진행·기다림(막대·슬라이더·도는 표시) / 그 위의 글자 |
| `record` | 기록이 있다는 표시(점수가 없는 날의 달력 점) |
| `highlight` / `onHighlight` | 눈에 띄어야 하는 카드 테두리·새 알림·배지 |
| `decor` / `decorSurface` | 꾸밈 아이콘·바탕 |
| `brand` | 앱 이름·로고 |

배경·글자·상태 색의 이름은 바꾸지 않았습니다.

## 싱크로율

싱크로율은 색만으로 보이지 않고 늘 짧은 말과 함께 보입니다(#1549). `components/ui/SyncScore.tsx` 를 씁니다.

| 단계 | 기본 기준 | 색 | 말 |
|---|---|---|---|
| 높음 | 80% 이상 | `syncHigh` | 좋아요 |
| 중간 | 60% 이상 | `syncMid` | 조금 더 |
| 낮음 | 60% 미만 | `syncLow` | 다시 보기 |

- 기준은 종목마다 관리자가 정한 값이 먼저입니다. 여러 종목이 섞인 목록은 기본 기준을 씁니다.
- 단계는 화면에 보이는 반올림한 숫자로 정합니다. 79.6 은 «80% 좋아요» 입니다.
- 점수가 없으면 0% 가 아니라 «측정 전» 입니다.
- 관리자 웹의 말(`admin-web/src/format.ts`)도 같아야 합니다. `utils/syncScore.test.cjs` 가 봅니다.
- 3D 비교 화면의 점수는 기준 시범과 견준 유사도이고 싱크로율이 아닙니다. 흰 숫자로만 보이고 위의 색과 말을 쓰지 않습니다.
- 홈 달력의 점은 아직 색으로만 구분합니다. 날짜를 누르면 목록에 말이 나옵니다.

## 글자색의 명암비

읽는 글자는 네 배경(`background`·`surface`·`surfaceLight`·`card`) 어디서나 명암비 4.5 이상입니다(#1550). 가장 밝은 배경인 `surfaceLight` 에서 `textMuted`·`textPlaceholder`(`#949494`)는 4.7, `textSecondary`(`#B3B3B3`)는 6.9 입니다. 색 값으로 계산한 것이고, 카메라 위의 반투명 바탕은 재지 않았습니다.

어느 이름인지 애매하면 «눌리는가 → `action`», «사용자가 골랐는가 → `selected`», «둘 다 아니고 없어도 뜻이 같은가 → `decor`» 순서로 봅니다.

## 검사

`frontend/utils/colorLiteral.test.cjs` 가 화면 코드에 색 값(`#…`, `rgb(…)`)을 직접 쓴 곳을 찾습니다. 지금 남은 곳은 파일별 개수로 시험 안에 두었고, 늘어나면 실패합니다.

```bash
cd frontend
node utils/colorLiteral.test.cjs
node utils/colorLiteral.test.cjs --list
node utils/colorContrast.test.cjs   # 글자색 명암비
node utils/syncScore.test.cjs       # 싱크로율의 단계와 말
```

이름이 용도에 맞는지(예: 눌리지 않는 곳에 `action`)는 검사가 보지 못합니다.

## 아직 하지 않은 것

- 꾸밈에 쓴 라임색 줄이기 — 보이는 색이 바뀌므로 `decor` 를 쓰는 곳을 화면에서 보고 따로 정합니다.
- 화면 캡처 비교. 이름을 바꾼 커밋은 색 이름을 값으로 바꿔 놓고 이전 코드와 글자까지 같은 것으로 확인했습니다.
