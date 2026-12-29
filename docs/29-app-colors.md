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

싱크로율의 높음·중간·낮음은 그대로 `syncHigh`·`syncMid`·`syncLow` 입니다. 배경·글자·상태 색의 이름은 바꾸지 않았습니다.

어느 이름인지 애매하면 «눌리는가 → `action`», «사용자가 골랐는가 → `selected`», «둘 다 아니고 없어도 뜻이 같은가 → `decor`» 순서로 봅니다.

## 검사

`frontend/utils/colorLiteral.test.cjs` 가 화면 코드에 색 값(`#…`, `rgb(…)`)을 직접 쓴 곳을 찾습니다. 지금 남은 곳은 파일별 개수로 시험 안에 두었고, 늘어나면 실패합니다.

```bash
cd frontend
node utils/colorLiteral.test.cjs
node utils/colorLiteral.test.cjs --list
```

이름이 용도에 맞는지(예: 눌리지 않는 곳에 `action`)는 검사가 보지 못합니다.

## 아직 하지 않은 것

- 꾸밈에 쓴 라임색 줄이기 — 보이는 색이 바뀌므로 `decor` 를 쓰는 곳을 화면에서 보고 따로 정합니다.
- 화면 캡처 비교. 이름을 바꾼 커밋은 색 이름을 값으로 바꿔 놓고 이전 코드와 글자까지 같은 것으로 확인했습니다.
