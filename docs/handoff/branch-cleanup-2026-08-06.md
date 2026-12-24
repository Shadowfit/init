# 삭제한 브랜치 복원 목록 (2026-08-06)

2026-08-06에 삭제한 브랜치와 마지막 커밋 해시입니다. 되살리려면 `git branch <이름> <해시>`를 실행한 뒤 push합니다.

origin/main에 모두 머지됐거나(`git branch -r --merged`로 확인) 더 쓰지 않는 브랜치만 지웠습니다.

> **2026-08-08 확인: 아직 되살릴 수 있습니다.** 해시 6개(`cef5162`, `8ba93b0`, `eebf852`, `c98d405`, `025a014`, `96b8dca`)를 골라 `git cat-file -e <hash>^{commit}`으로 확인했고 모두 남아 있었습니다. 31개를 전부 확인한 것은 아닙니다.
>
> ⚠️ **계속 남아 있다는 보장은 없습니다.** 대부분은 origin/main에 머지돼 있어 안전합니다. 머지하지 않고 지운 브랜치는 로컬 reflog와 아직 정리되지 않은 Git 객체에만 남아 있습니다. `git gc --prune`을 실행하거나 저장소를 새로 clone하면 사라집니다. 되살릴 가능성이 있다면 미리 태그를 달아 두는 편이 안전합니다.

## origin (원격)

| 브랜치 | 커밋 |
|---|---|
| `chore/coderabbit-review-schema` | `cef5162` |
| `ci/ai-server-tests` | `1d5762b` |
| `ci/backend-test-workflow` | `bd37e25` |
| `docs/frontend-session-lifecycle` | `3b4ce3b` |
| `docs/outbox-recheck` | `02d50b2` |
| `docs/outbox-review-followup` | `1c3a4a1` |
| `docs/outbox-sync-implementation` | `8ba93b0` |
| `docs/plan-sync-0803` | `721c525` |
| `docs/planning-and-querydsl` | `27c6a12` |
| `docs/session-liveness` | `f9a06e9` |
| `docs/withdrawal-active-session` | `4c24917` |
| `feat/active-session-query` | `d123f12` |
| `feat/admin-indexes` | `b18028e` |
| `feat/exercise-analysis-guard` | `52d8b7f` |
| `feat/observability-correlation-id` | `81f6c55` |
| `feat/outbox` | `eebf852` |
| `feat/rep-cleanup` | `2abf49b` |
| `feat/session-idle-timeout` | `31ffe25` |
| `feat/session-reattach` | `c98d405` |
| `feat/withdrawal-active-session-guard` | `2cf096e` |
| `feat/worst-rep-resolution` | `6d5d419` |
| `fix/ai-stop-success-flag` | `90120fc` |
| `fix/false-rep-bottom-dwell` | `4d420dc` |
| `fix/rep-frame-buffer-cap` | `0247ff6` |
| `fix/reports-updated-at` | `1979e26` |
| `fix/session-stats-and-tx-boundary` | `ca17ec0` |
| `fix/set-summary-unify` | `5cabbd9` |
| `fix/sync-rate-null-average` | `0914082` |
| `fix/timeout-notifies-ai` | `025a014` |
| `test/reattach-timeout-race` | `d440cae` |
| `ai-server` | `96b8dca` |
| `docs/plan-sync-and-integration-candidates` | `fe0a2d0` |

## 로컬

| 브랜치 | 커밋 |
|---|---|
| `Dev` | `0d89668` |
| `ci/ai-server-tests` | `1d5762b` |
| `ci/backend-test-workflow` | `bd37e25` |
| `docs/plan-sync-0803` | `721c525` |
| `docs/planning-and-querydsl` | `27c6a12` |
| `docs/session-liveness` | `f9a06e9` |
| `docs/withdrawal-active-session` | `4c24917` |
| `feat/active-session-query` | `d123f12` |
| `feat/admin-indexes` | `b18028e` |
| `feat/exercise-analysis-guard` | `52d8b7f` |
| `feat/observability-correlation-id` | `81f6c55` |
| `feat/rep-cleanup` | `2abf49b` |
| `feat/session-idle-timeout` | `31ffe25` |
| `feat/session-reattach` | `c98d405` |
| `feat/withdrawal-active-session-guard` | `2cf096e` |
| `feat/worst-rep-resolution` | `6d5d419` |
| `fix/false-rep-bottom-dwell` | `e7e04b7` |
| `fix/rep-frame-buffer-cap` | `35c8d1e` |
| `fix/session-stats-and-tx-boundary` | `ca17ec0` |
| `fix/set-summary-unify` | `5cabbd9` |
| `fix/sync-rate-null-average` | `0914082` |
| `fix/timeout-notifies-ai` | `025a014` |
| `test/reattach-timeout-race` | `d440cae` |
