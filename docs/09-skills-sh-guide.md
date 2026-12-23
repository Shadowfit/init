# AI 코딩 도구 스킬

스킬은 Claude Code 같은 AI 코딩 도구에 작업 방법을 알려 주는 문서입니다. 저장소의 `.claude/skills/`에 두면 팀원 모두 같은 방법으로 작업할 수 있습니다.

## 저장소에 있는 스킬

| 스킬 | 폴더 |
|---|---|
| `eli5` | [`.claude/skills/eli5/`](../.claude/skills/eli5/SKILL.md) |
| `record-docs` | [`.claude/skills/record-docs/`](../.claude/skills/record-docs/SKILL.md) |
| `verify` | [`.claude/skills/verify/`](../.claude/skills/verify/SKILL.md) |

각 스킬을 언제 쓰는지는 폴더 안의 `SKILL.md`에 적혀 있습니다.

## 외부 스킬 추가

[skills.sh](https://skills.sh/)에서 공개된 스킬을 찾을 수 있습니다. 저장소 루트에서 실행합니다.

```bash
npx skills add <owner/repo> --skill <skill-name>
npx skills list
```

외부 스킬은 AI 도구가 그대로 따르는 지시문입니다. 설치하기 전에 `SKILL.md`와 함께 들어 있는 스크립트를 읽고, 팀원과 공유할 스킬만 커밋합니다.
