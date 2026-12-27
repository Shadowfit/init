# 52. 프론트 책에서 고른 적용 후보 (2차)

작성: 2026-12-27. **후보 목록입니다.** 1번은 사용자가 골라 같은 날 구현했고([#1379](https://github.com/Shadowfit/init/pull/1379)), 나머지는 아직 정하지 않았습니다. 고른 항목과 순서는 Claude 제안(사용자 미확정)입니다.

[문서 49](49-job-posting-and-frontend-book-candidates-2026-12-27.md)는 Manning 책만 봤습니다. 이번에는 다른 출판사 책까지 8권을 찾아 `main`(`88efb043`)의 `frontend`·`admin-web` 코드와 맞춰 봤습니다.

- **책**: 목차나 소개만 봤습니다. 본문은 읽지 않았으므로 «할 일»은 책을 인용한 것이 아니라 이 프로젝트에 맞춘 제안입니다.
- **코드**: 후보를 고를 때는 검색과 일부 파일 읽기로만 확인했습니다. «지금 상태»는 1번을 고치기 전 기준입니다.

## 1. 가장 먼저 할 일

**관리자 웹을 키보드로 쓸 수 있게 고치기**(3-1)를 권합니다. 비어 있는 것을 코드로 확인했고, 고칠 곳이 적으며, 서버나 휴대폰 없이 테스트할 수 있습니다.

## 2. 후보

| 순서 | 할 일 | 책과 장 | 지금 상태 | 크기 |
|---|---|---|---|---|
| 1 | 관리자 웹 키보드 조작 | Inclusive Components의 Data Tables, Modal Dialogs | 표의 줄과 정렬이 마우스로만 눌림. 모달이 포커스를 다루지 않음 | 작음 |
| 2 | 화면 이동 주소를 타입으로 검사 | Effective TypeScript 9·43번 | `typedRoutes`는 켜져 있는데 `router.push`·`replace` 20줄이 `as any`로 건너뜀 | 작음 |
| 3 | 오류 처리의 `any`를 `unknown`으로 | Effective TypeScript 46번 | `catch (e: any)`가 관리자 웹 17곳, 앱 33곳 | 작음~중간 |
| 4 | 운동 세션 상태를 한 묶음으로 | Effective TypeScript 29·34번 | `useWorkoutSession.ts`에 `useState` 11개, `useRef` 7개 | 큼 |
| 5 | 앱 시작 시간과 운동 중 프레임 재기 | React Native 최적화 가이드(Callstack) | 느리다는 증거는 아직 없음 | 중간 |

## 3. 항목별 내용

### 3-1. 관리자 웹 키보드 조작

**상태**: [#1379](https://github.com/Shadowfit/init/pull/1379)에서 구현했습니다. 확인한 것과 확인하지 않은 것은 PR에 있습니다.

**고치기 전**

- 회원·모임·종목 표는 줄(`<tr>`)에 `onClick`만 있습니다. 줄 안에 버튼이나 링크가 없어 키보드로는 상세 화면을 열 수 없습니다.
- 회원·세션 표의 정렬은 `<th onClick>`입니다. 키보드로 누를 수 없고, 정렬 방향을 알리는 `aria-sort`도 없습니다.
- 공통 `Modal`·`Drawer`(`admin-web/src/ui.tsx`)에는 열 때 포커스를 안으로 옮기거나, 안에 가두거나, 닫은 뒤 원래 자리로 돌려놓는 코드가 없습니다.
- Esc 처리는 `Modal`과 `Drawer`가 각자 `window`에 겁니다. 종목 서랍 위에 수정 창을 연 상태에서 Esc를 누르면 코드상 둘 다 닫힙니다.
- `Drawer`는 `role="dialog"`인데 이름(`aria-label`)이 없습니다.

**할 일**: 표에서는 이름 칸과 정렬 제목 안에 `<button>`을 넣습니다. 줄을 마우스로 누르는 동작은 그대로 둡니다. 포커스와 Esc 처리는 `Modal`과 `Drawer`가 함께 쓰는 곳 한 군데에 넣고, 겹쳐 열렸을 때는 맨 위의 것만 반응하게 합니다.

**끝난 기준**: 아래 세 가지를 확인하는 테스트가 있습니다.

- 키보드만으로 회원 상세를 열고 닫으면 포커스가 눌렀던 곳으로 돌아옵니다.
- 모달이 열려 있는 동안 Tab이 뒤 화면으로 나가지 않습니다.
- 서랍 위에 모달이 있을 때 Esc를 한 번 누르면 모달만 닫힙니다.

### 3-2. 화면 이동 주소

- **위험**: 화면 파일 이름을 바꾸거나 주소를 잘못 적어도 `as any` 때문에 타입 검사가 잡지 못합니다. 지금 틀린 주소를 찾은 것은 아닙니다.
- **할 일**: 주소 타입을 만드는 단계를 CI에 넣고 `as any`를 지웁니다.
- **주의**: `frontend-test.yml`은 `tsc --noEmit`을 돌리지만 주소 타입을 만드는 단계는 찾지 못했습니다. `as any`만 지우면 PC에서는 잡혀도 CI에서는 못 잡을 수 있습니다.
- **끝난 기준**: 일부러 없는 주소를 넣으면 CI가 실패합니다.

### 3-3. 오류 처리의 `any`

- **지금**: 관리자 웹에 남은 `any`는 17곳이 모두 `catch`에서 받는 오류입니다.
- **할 일**: `unknown`을 받아 보여 줄 문장을 돌려주는 함수 하나를 두고 바꿉니다. 관리자 웹부터 합니다.
- **주의**: 앱은 화면마다 보여 주는 문장이 다를 수 있으니 한꺼번에 바꾸지 않고, 다른 이유로 고치는 화면부터 옮깁니다.
- **끝난 기준**: 관리자 웹에 `any`가 남지 않고, 오류 때 나오는 문장은 그대로입니다.

### 3-4. 운동 세션 상태

문서 49의 3-2와 같은 일입니다. Effective TypeScript 29·34번(항상 올바른 상태만 나타내는 타입, 인터페이스의 유니온)은 «동시에 켜지면 안 되는 조합을 타입으로 막는다»는 근거를 더해 줍니다. 할 일과 주의할 점은 문서 49를 따르고, 실제 휴대폰 확인([#1303](https://github.com/Shadowfit/init/issues/1303))을 먼저 합니다.

### 3-5. 시작 시간과 프레임

문서 49의 3-3에 있는 «다시 그리기 재기»에 앱 시작 시간을 더한 것입니다. 재는 것까지만 하고, 문제가 나오면 그때 고칩니다. 실제 휴대폰이 필요하므로 #1303과 함께 하는 편이 좋습니다.

## 4. 지금 하지 않을 것

| 주제 | 이유 |
|---|---|
| React Compiler, `React.memo` | 느리다는 측정값이 없음. `frontend/.oxlintrc.json`에도 Compiler를 쓰지 않는다고 적혀 있음 |
| Next.js, 서버 렌더링 | 앱은 Expo, 관리자 웹은 Vite라 해당 없음 |
| 화면 테스트 도구 추가 | jest·vitest 화면 테스트와 Maestro E2E가 이미 있음 |

## 5. 찾아본 책

2026-12-27에 확인했습니다.

| 책 | 확인한 범위 | 판단 |
|---|---|---|
| [Effective TypeScript 2판](https://github.com/danvk/effective-typescript) | 83개 항목 제목 전체 | 한 권만 산다면 이 책 |
| [Inclusive Components](https://www.smashingmagazine.com/printed-books/inclusive-components/) | 전체 목차 | 1번에 바로 쓸 수 있음 |
| [The Ultimate Guide to React Native Optimization](https://www.callstack.com/ebooks/the-ultimate-guide-to-react-native-optimization) | 소개와 구성 | 무료. 5번에 맞음 |
| [실무에 바로 적용하는 웹 접근성 가이드북](https://ebook-product.kyobobook.co.kr/dig/epd/ebook/E000011530746) | 검색 결과에 나온 목차 일부 | 1번을 한국어로 볼 때 |
| [프런트엔드 개발을 위한 테스트 입문](https://ebook-product.kyobobook.co.kr/dig/epd/ebook/E000008900593) | 검색 결과에 나온 목차 일부 | 급하지 않음 |
| [우아한 타입스크립트 with 리액트](https://ridibooks.com/books/443001236) | 검색 결과에 나온 소개와 리뷰 | 2·3번과 주제가 겹침 |
| [모던 리액트 Deep Dive](https://ridibooks.com/books/1160000135) | 소개 | Next.js·서버 렌더링 부분은 우리와 안 맞음 |
| [Fluent React](https://www.oreilly.com/library/view/fluent-react/9781098138707/) | 검색 결과에 나온 목차 일부 | 원리 공부용. 바로 적용할 것은 못 찾음 |

결과 문서에 책을 적을 때는 실제로 읽은 장만 적습니다.
