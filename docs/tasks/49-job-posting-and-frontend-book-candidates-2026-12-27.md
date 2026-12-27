# 49. 채용공고와 프론트 책에서 고른 적용 후보

작성: 2026-12-27. **후보 목록입니다. 무엇을 할지는 아직 정하지 않았습니다.** 고른 항목과 순서는 Claude 제안(사용자 미확정)입니다.

두 가지를 `main`(`5b260bf1`)의 코드·문서와 맞춰 봤습니다.

- **채용공고**: DevOps·SRE·인프라 공고를 분석한 글(당근, 토스뱅크, KT DS, 채널톡, 클루닉스, 페이타랩 등). 사용자가 붙여 준 글만 읽었고 공고 원문은 열지 않았습니다.
- **프론트 책**: Manning 책의 **공식 목차만** 봤습니다. 본문은 읽지 않았으므로 «할 일»은 책을 인용한 것이 아니라 이 프로젝트에 맞춘 제안입니다.

코드는 검색과 일부 파일 읽기로 확인했습니다. 테스트를 돌리거나 화면을 띄워 보지는 않았습니다.

## 1. 가장 먼저 할 일

**관리자 웹에 오류 화면 넣기**(3절 1번)를 권합니다. 작업이 작고, 서버를 켜지 않아도 되고, 지금 비어 있는 것을 코드로 확인했습니다.

## 2. 채용공고에서 고른 주제

| 순서 | 할 일 | 나온 곳 | 지금 상태 |
|---|---|---|---|
| 1 | 한 장애에 여러 개씩 오는 알림 묶기 | 당근 | 디스크 장애 하나에 오류 로그·5xx·API 불통·디스크 알람이 따로 울림([D1 실험](../../loadtest/results/ops-lab-d1-alarm-lag-2026-12-26/README.md)). `alert_forwarder.py`는 받은 알람을 하나씩 그대로 보냄 |
| 2 | 배포 시간을 재고 줄이기 | 토스뱅크 | 최근 성공한 `cd-backend.yml` 실행이 약 8~15분 |
| 3 | 누가 언제 무엇을 바꿨는지 남기기 | 토스뱅크 | 테라폼에 CloudTrail 추적 설정이 없음. [문서 46](46-infra-book-chapters-2026-12-27.md) 1절 3번과 같은 일 |
| 4 | 실제 사고 1건을 회고 문서로 쓰기 | 당근, 토스뱅크 | 사고 한 건을 다룬 회고를 찾지 못함. 문서 46의 2절에도 있는 후보 |
| 5 | 서버를 내릴 때 공인 IP를 남길지 정하기 | 당근 | 아래 2-3 |

### 2-1. 알림 묶기

- **할 일**: D1 실험에 남은 알람 시각으로 묶는 규칙을 먼저 만들어 봅니다. 장애를 새로 내지 않아도 됩니다.
- **끝난 기준**: 같은 기록에서 알림 수가 줄고, 놓치는 장애가 없으며, 첫 알림이 늦어지지 않습니다.
- **주의**: 알람이 풀렸다고 장애가 끝난 것은 아니었습니다(D1). 묶은 알림의 «복구»를 언제 보낼지도 정해야 합니다.

### 2-2. 배포 시간

- **지금**: 성공한 실행 1건을 나눠 보니 테스트 269초, 이미지 빌드·푸시 130초, 취약점 검사 43초였습니다. 한 번 본 값입니다.
- **할 일**: 여러 실행으로 다시 재고, 테스트 병렬화와 빌드 캐시 같은 대안을 비교한 뒤 하나만 적용해 다시 잽니다.
- **끝난 기준**: 같은 조건의 전후 시간이 있고, 고르지 않은 대안과 이유가 남습니다.
- **포트폴리오**: 토스뱅크 글이 강조한 «문제 정의 → 대안 도출 → 비교 검증 → 점진 적용»에 가장 잘 맞습니다.

### 2-3. 공인 IP

당근 글에는 로드밸런서를 지우다가 공인 IP까지 지운 사례가 나옵니다. 우리도 서버를 내렸다 올리면 IP가 바뀌고, 운영 주소가 IP로 만들어져(`sslip.io`) 주소까지 바뀝니다.

다만 `aws_eip.app`에 `prevent_destroy`만 넣으면 안 됩니다. [인프라 README](../../infra/README.md)의 «비용 줄이기» 절차가 서버와 함께 IP도 **일부러** 지우기 때문에 그 절차가 막힙니다. 먼저 정할 것은 둘 중 하나입니다.

- 지금처럼 IP도 지우고, 다시 올릴 때 주소 설정을 바꾼다.
- IP는 남기고 절차에서 뺀다. 서버를 꺼 둔 동안에도 IP 요금이 나간다.

도메인을 사면 IP가 바뀌어도 앱의 주소는 그대로 둘 수 있으므로 급하지 않습니다.

### 2-4. 이미 했거나 하지 않을 것

| 주제 | 판단 |
|---|---|
| 쿠버네티스 프로브, 서비스 메시(Linkerd), Loki, 분산 추적 | [쿠버네티스 실습](../../infra/k8s-lab/README.md)에서 함. 운영이 아니라 실습이라고 적어야 함 |
| 노드 비우기, 카나리 배포 | [C4](../../loadtest/results/ops-lab-c4-node-drain-2026-12-26/README.md), [C3](../../loadtest/results/ops-lab-c3-canary-2026-12-26/README.md) 실험에서 함 |
| Istio, ArgoCD, Ansible, Kafka | 서버 한 대 운영에서 이 도구로 풀 문제가 없음 |

## 3. 프론트 책에서 고른 주제

[문서 48](48-in-action-book-chapters-2026-12-27.md)에는 프론트 책이 없어 따로 찾았습니다.

| 순서 | 할 일 | 책과 장 | 지금 상태 |
|---|---|---|---|
| 1 | 관리자 웹에 오류 화면 넣기 | React Hooks in Action 11.3, React in Action 4.2.7 | 앱에는 `ErrorBoundary`가 있고 `admin-web`에는 없음 |
| 2 | 운동 세션 상태를 한곳에서 바꾸기 | React Hooks in Action 3장, React in Depth 8.7 | `useWorkoutSession.ts`에 `useState` 11개, `useRef` 7개 |
| 3 | 운동 중 화면이 얼마나 다시 그려지는지 재기 | React in Depth 3.2, 4.4.4 | 측정 기록을 찾지 못함 |
| 4 | 직접 짠 조회 코드를 TanStack Query로 옮기기 | React in Depth 9.3~9.4, React Hooks in Action 10.3 | 일부 화면만 `useQuery`·`useFocusQuery`를 씀 |
| 5 | 모임 피드를 `FlatList`로 바꾸기 | React Native in Action 12.2 | `GroupFeedSection.tsx`가 `map`으로 모두 그림 |

### 3-1. 관리자 웹 오류 화면

- **위험**: 화면을 그리다 오류가 나면 React가 화면 전체를 내립니다. 관리자는 빈 화면만 보게 됩니다. 일부러 오류를 내서 확인하지는 않았습니다.
- **할 일**: 메뉴는 남기고 본문만 오류 안내로 바꿉니다. «다시 시도»를 두고, 다른 메뉴로 옮기면 오류가 풀리게 합니다.
- **끝난 기준**: 한 화면이 오류를 던져도 메뉴가 남고 다른 화면으로 갈 수 있다는 테스트가 있습니다.

### 3-2. 운동 세션 상태

- **지금**: 시작, 이어하기, 재연결, 종료 상태가 따로 있어 동시에 켜지면 안 되는 조합을 코드로 막아야 합니다. 실제 버그를 찾은 것은 아닙니다.
- **할 일**: 가능한 상태와 바뀌는 조건을 표로 먼저 적고, 지금 동작을 테스트로 고정한 뒤 `useReducer`로 옮깁니다. XState 같은 라이브러리는 들이지 않습니다.
- **주의**: 앱의 핵심 화면이라 실제 휴대폰 확인([#1303](https://github.com/Shadowfit/init/issues/1303))을 먼저 하는 편이 안전합니다.

### 3-3. 나머지 셋

- **다시 그리기**: 느리다는 증거가 없으니 재는 것까지만 합니다. 문제가 나오면 그때 고칩니다.
- **TanStack Query**: 한꺼번에 옮기지 않고 다른 이유로 고치는 화면부터 옮깁니다. `frontend/lib/queryClient.ts` 주석의 방침과 같습니다.
- **모임 피드**: «더 보기»를 누를수록 사진 카드가 화면에 쌓입니다. 실제로 느려지는지 먼저 봅니다. 피드가 화면 전체의 `ScrollView` 안에 있어 바꾸려면 화면 구조도 손봐야 합니다.

### 3-4. 책을 산다면

1. **React in Depth**: Zustand(8.6)와 TanStack Query(9장)를 모두 다뤄 지금 앱과 가장 잘 맞습니다.
2. **React Hooks in Action**: 3장(`useReducer`)과 11장(오류 화면).

React in Action은 2018년 책이라 Redux와 Enzyme 비중이 큽니다. React Native in Action도 지금은 쓰지 않는 API가 많습니다. 둘 다 필요한 장만 봅니다.

Redux, Vue, Angular, Svelte, Flutter, GraphQL, RxJS, WebAssembly, Micro Frontends는 쓰지 않는 기술이거나 지금 규모에 과해서 뺐습니다. 대부분 제목과 주제만 보고 뺐습니다. Testing JavaScript Applications, Web Performance in Action, D3.js in Action 3판은 장 제목까지 봤지만 먼저 할 일을 고르지 않았습니다.

결과 문서에 책을 적을 때는 실제로 읽은 장만 적습니다.

## 4. 목차를 확인한 곳

2026-12-27에 Manning 책 페이지의 목차에서 확인했습니다. 한국어 장 이름은 뜻만 옮긴 것입니다.

- [React in Action](https://www.manning.com/books/react-in-action) · [React Hooks in Action](https://www.manning.com/books/react-hooks-in-action) · [React in Depth](https://www.manning.com/books/react-in-depth) · [React Native in Action](https://www.manning.com/books/react-native-in-action)
- [Redux in Action](https://www.manning.com/books/redux-in-action) · [Testing JavaScript Applications](https://www.manning.com/books/testing-javascript-applications) · [Web Performance in Action](https://www.manning.com/books/web-performance-in-action) · [D3.js in Action 3판](https://www.manning.com/books/d3js-in-action-third-edition)
