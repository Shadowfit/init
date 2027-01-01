# 53. 위협 모델: 로그인과 운동 한 번

> 2027-01-02. [#1399](https://github.com/Shadowfit/init/issues/1399). 커밋 `7d20ab8e`의 코드와 시험을 읽고 만들었습니다. 공격을 실제로 해 보지는 않았습니다. **«받아들임» 판단은 Claude의 제안이고 사용자 미확정입니다.**

[공격 지점 점검](./decisions/attack-surface-review-2026-12-09.md)은 입구별로 봤습니다. 이 문서는 데이터가 지나가는 길을 따라 STRIDE 여섯 가지를 빠짐없이 대 봅니다.

저장소가 공개입니다. 아직 고치지 않은 취약점의 위치와 재현 방법은 여기에 적지 않고 GitHub 비공개 보안 권고에 남깁니다. 이번에 새로 찾아 그곳에 올린 것은 없습니다.

## 1. 지킬 것

| 지킬 것 | 어디에 있나 | 새거나 바뀌면 |
|---|---|---|
| 계정(비밀번호, 로그인 토큰) | MySQL(해시), 휴대폰 보안 저장소 | 남이 회원 행세를 함 |
| 건강정보(키, 몸무게) | MySQL, 백업 | 민감한 정보 노출 |
| 운동 기록과 관절 좌표 | MySQL, AI 서버 메모리와 `ai_spool`, 백업 | 몸의 움직임 노출, 기록 신뢰 하락 |
| 모임 사진 | 서버 폴더, S3 | 얼굴과 집 안 노출 |
| 관리자 권한 | MySQL의 역할 | 회원 정보 열람, 글 삭제, 시범 영상 교체 |
| 비밀값(JWT 키, 내부 토큰, DB 비밀번호) | SSM, 서버의 `.env` | 위의 모든 것 |

운동 영상은 서버로 보내지 않습니다. 등급과 보존 기간은 [데이터 분류](./27-data-classification.md)에 있습니다.

## 2. 데이터 흐름과 신뢰 경계

```mermaid
flowchart LR
    subgraph P["① 휴대폰 (믿지 않음)"]
        app[앱]
    end
    subgraph H["② 서버 한 대"]
        caddy[Caddy]
        nginx[ai-nginx]
        be[백엔드]
        ai[AI 서버]
        subgraph D["③ 안쪽 망 (인터넷 없음)"]
            db[(MySQL)]
        end
    end
    subgraph A["④ AWS"]
        s3[(S3)]
        ssm[SSM]
    end
    subgraph X["⑤ 외부 회사"]
        llm["Gemini (첫 출시에서는 끔)"]
        push[Expo 푸시]
        mail[메일 업체]
    end
    app -- "HTTPS: 로그인, 세션" --> caddy
    app -- "HTTPS: 관절 좌표" --> caddy
    caddy --> be
    caddy --> nginx --> ai
    be <-- "gRPC + 내부 토큰" --> ai
    be --> db
    be --> s3
    ssm -- "배포 때" --> H
    be --> llm
    be --> push
    be --> mail
```

| 경계 | 넘을 때 확인하는 것 |
|---|---|
| ① → ② 로그인·기록 | TLS, 로그인 토큰, 세션 주인인지 |
| ① → ② 관절 좌표 | TLS, 세션마다 다른 확인값(nonce) |
| 백엔드 ↔ AI 서버 | 내부 토큰, 인터넷과 끊긴 Docker 망 |
| ② → ③ | DB 계정, 백엔드만 붙는 망 |
| ② → ④ | 서버의 AWS 역할. 컨테이너 중 백엔드만 쓸 수 있음 |
| ② → ⑤ | 보낼 칸을 정해 두고 시험으로 고정([외부 회사](./legal/external-processors.md)) |

## 3. 로그인

**막음**은 장치가 있다는 뜻이고, 시험이 없으면 그렇게 적었습니다.

| | 위협 | 지금 막는 장치 | 확인하는 시험 | 남는 위험 | 판단 |
|---|---|---|---|---|---|
| S 사칭 | 비밀번호를 계속 넣어 본다 | 계정마다 1분에 3번 실패, IP마다 1분에 60번 | `AuthRateLimitTest`, `AuthRateLimitEncodedPathTest` | 많은 IP로 천천히 하면 계정당 하루 4,320번까지 가능. 비밀번호 세기에 달림 | 받아들임 |
| S 사칭 | 훔친 로그인 토큰을 쓴다 | 짧은 토큰은 30분, 긴 토큰은 쓸 때마다 바뀌고 옛것을 쓰면 세션을 끊음 | `TokenReissueIntegrationTest`, `JwtAuthFilterTest` | 로그아웃해도 짧은 토큰은 남은 시간(최대 30분) 동안 쓸 수 있음 | 받아들임 |
| S 사칭 | 관리자 비밀번호 하나로 들어온다 | IP 허용 목록(값을 넣어야 동작) | `infra/edge/admin-check` | 비밀번호를 빼앗기면 그대로 들어옴 | **할 일** [#1397](https://github.com/Shadowfit/init/issues/1397) |
| T 변조 | 토큰 내용을 고쳐 남이 된다 | 서명 검증 | `JwtAuthFilterTest` | 서명 키가 새면 막을 수 없음. 키를 바꾸는 절차가 필요 | **할 일** [#1217](https://github.com/Shadowfit/init/issues/1217) |
| T 변조 | 비밀번호 재설정 코드를 맞혀 바꾼다 | 코드는 10분, 5번 틀리면 폐기 | `PasswordResetIntegrationTest` | 메일함을 빼앗긴 경우 | 받아들임 |
| R 부인 | «내가 로그인하지 않았다», «관리자가 안 봤다» | 로그에 요청 번호와 회원 번호 | `JwtAuthFilterTest`(회원 번호 기록) | 14일 뒤 지워짐. 관리자가 보기만 한 기록은 점검 전 | **할 일** [#1404](https://github.com/Shadowfit/init/issues/1404) |
| I 노출 | 가입한 이메일인지 알아낸다 | 없는 계정과 틀린 비밀번호의 응답이 같음. 재설정도 같음 | `TokenReissueIntegrationTest`, `PasswordResetIntegrationTest` | 가입 화면은 쓰는 사람에게 중복을 알려야 함. IP 제한만 있음 | 받아들임 |
| I 노출 | 로그나 DB 덤프에서 토큰을 얻는다 | 로그에 토큰·이메일을 안 남김, 긴 토큰은 해시로 저장 | `JwtAuthFilterTest`, `log_pii_check.py` | 덤프에는 건강정보가 그대로 있음 | **할 일** [#1367](https://github.com/Shadowfit/init/issues/1367)(유출 대응) |
| I 노출 | 휴대폰에서 토큰을 꺼낸다 | 보안 저장소 | 없음 | 앱 쪽은 점검한 적이 없음 | **할 일** [#1401](https://github.com/Shadowfit/init/issues/1401) |
| D 거부 | 로그인을 몰아 보내 서버를 느리게 한다 | 비밀번호 계산을 동시에 2개로 제한 | `PasswordWorkGateFilterTest` | 큰 트래픽 공격은 AWS 기본 보호뿐 | 받아들임 |
| D 거부 | 남의 계정에 일부러 틀려 로그인을 막는다 | 1분이 지나면 풀림 | `AuthRateLimitTest` | 계속하면 계속 막힘. 이미 로그인한 회원은 영향 없음 | 받아들임 |
| E 권한 상승 | 일반 회원이 관리자 기능을 부른다 | 경로와 메서드 두 곳에서 역할 확인. 앱 주소에서는 `/admin`이 404 | `AdminAuthorizationIntegrationTest`, `infra/edge/admin-check` | — | 막음 |
| E 권한 상승 | 긴 토큰을 일반 요청에 쓴다 | 종류를 확인해 거절 | `JwtAuthFilterTest`, `TokenReissueIntegrationTest` | — | 막음 |

## 4. 운동 한 번

시작(백엔드) → 좌표 전송(AI 서버) → 회차 결과 저장(AI → 백엔드) → 종료와 리포트(백엔드) 순서입니다.

| | 위협 | 지금 막는 장치 | 확인하는 시험 | 남는 위험 | 판단 |
|---|---|---|---|---|---|
| S 사칭 | 남의 세션에 좌표를 보낸다 | 세션마다 128비트 확인값. 틀리면 «세션 없음»과 같은 응답 | `test_session_nonce_ownership.py`, `SessionNonceGeneratorTest` | — | 막음 |
| S 사칭 | AI 서버인 척 결과를 보낸다 | 내부 토큰, 밖에서 닿지 않는 포트 | `InternalAuthInterceptorTest`, `test-container-network.sh` | 토큰이 하나라 백엔드나 AI 중 하나가 뚫리면 둘 다 위험 | 받아들임 |
| T 변조 | 가짜 좌표를 보내 자기 기록을 꾸민다 | 좌표의 형식과 범위만 확인 | `test_pose_frames.py` | 막지 않음. 기록은 본인에게만 의미가 있고 상금이나 순위가 없음 | 받아들임 |
| T 변조 | 같은 묶음을 다시 보내 횟수를 늘린다 | 시각이 뒤로 가거나 같은 장은 건너뜀 | `test_pose_frames.py`(다시 보내기) | — | 막음 |
| T 변조 | 남의 세션을 끝내거나 지운다 | 주인인 세션만 찾음 | `SessionOwnershipNotFoundTest`, `MemberApiOwnershipCoverageTest` | — | 막음 |
| R 부인 | «판정이 틀렸다»를 나중에 확인할 수 없다 | 회차별 좌표와 판정 규칙 버전 저장, 판정 신고 | `test_rule_version.py` | 좌표는 이번 달과 지난달 것만 남음 | 받아들임 |
| I 노출 | 남의 기록이나 좌표를 본다 | 주인 확인, 남의 것은 404 | `SessionOwnershipNotFoundTest`, `MemberApiOwnershipCoverageTest` | — | 막음 |
| I 노출 | 외부 회사로 운동 기록이 나간다 | 보낼 칸을 고정. 첫 출시에서는 Gemini를 끔 | `OutboundPayloadTest` | 켤 때 다시 봐야 함 | 막음 |
| I 노출 | 백업이나 S3에서 통째로 샌다 | 공개 차단, 저장할 때 암호화 | 없음(Terraform 설정만 확인) | AWS 권한이 넓은 곳이 있고 지켜보는 장치가 없음 | **할 일** [#1402](https://github.com/Shadowfit/init/issues/1402) |
| D 거부 | 좌표를 쏟아부어 AI 서버를 멈춘다 | IP마다 초당 120번, 세션마다 2초에 60장, 본문 크기 제한 | `test_pose_frames.py`, `nginx-ai/realip-check` | 계정을 여러 개 만들면 세션을 늘릴 수 있음. 서버가 한 대라 API도 느려짐 | 받아들임 |
| D 거부 | AI 서버가 멈춰 결과를 잃는다 | 못 보낸 결과를 파일로 두고 다시 보냄 | `test_result_spool.py`, `test_result_spool_kill.py` | 서버를 통째로 잃으면 최대 약 5분 | 받아들임 |
| E 권한 상승 | 뚫린 컨테이너에서 AWS 권한을 얻는다 | 백엔드만 통과하는 방화벽, root가 아닌 실행 | `test-container-network.sh` | 백엔드가 뚫리면 비밀값 전체를 읽음 | **할 일** [#1402](https://github.com/Shadowfit/init/issues/1402) |

## 5. 받아들이는 위험을 다시 볼 때

| 위험 | 받아들이는 이유 | 다시 볼 조건 |
|---|---|---|
| 천천히 하는 비밀번호 추측 | 계정을 더 오래 잠그면 남이 회원을 못 들어오게 만들 수 있음 | 로그인 실패 알람이 반복될 때, 유출 비밀번호 검사를 넣을 때 |
| 로그아웃 뒤 최대 30분 | 막으려면 요청마다 차단 목록을 봐야 함([토큰 수명](./decisions/token-lifecycle.md)) | 결제처럼 피해가 큰 기능이 생길 때 |
| 메일함을 빼앗긴 회원 | 메일로 본인을 확인하는 한 막을 수 없음 | 다른 본인 확인 수단을 넣을 때 |
| 가입 화면에서 이메일 중복이 보임 | 숨기면 회원이 왜 가입이 안 되는지 모름 | 가입 시도가 비정상으로 늘 때, 이메일 인증을 넣을 때 |
| 큰 트래픽 공격, 여러 계정의 좌표 폭주 | 서버 한 대라 막을 수단의 비용이 더 큼 | 회원이 늘거나 실제로 한 번 겪었을 때 |
| 남의 계정 로그인을 잠깐 막기 | 이미 로그인한 회원은 영향이 없음 | 같은 계정의 제한이 반복될 때 |
| 내부 토큰 하나 | 둘 다 같은 서버에 있고 밖에서 닿지 않음 | AI 서버를 다른 서버로 옮길 때 |
| 자기 기록 꾸미기 | 본인만 손해 | 순위, 보상, 트레이너 숙제 평가를 넣을 때 |
| 지난 좌표가 없어 판정을 못 따짐 | 오래 두는 것이 더 위험함 | 보존 기간을 바꿀 때 |
| 서버를 잃으면 최대 약 5분의 기록 유실 | [복구 목표](./decisions/rpo-rto-targets.md)에서 정함 | 목표를 바꿀 때 |

## 6. 새 기능을 만들 때 쓰는 질문

기능 설계나 PR을 쓰기 전에 답해 봅니다. «예»가 하나라도 있으면 위 표에 줄을 더합니다.

1. 로그인하지 않고 부를 수 있는 주소가 생기나요? 얼마나 자주 부를 수 있나요?
2. 번호만 바꾸면 남의 것을 볼 수 있나요? (`MemberApiOwnershipCoverageTest`의 표에 추가)
3. 새로운 개인정보나 건강정보를 저장하나요? 언제 지우나요? ([데이터 분류](./27-data-classification.md))
4. 외부 회사로 나가는 값이 생기나요? 정확히 어떤 칸인가요?
5. 앱이 보낸 값을 그대로 믿나요? 거짓이면 누가 손해를 보나요?
6. 관리자만 할 수 있는 일이 있나요? 누가 했는지 남나요?
7. 새 비밀값이 생기나요? 새면 어떻게 바꾸나요?
8. 로그에 이메일, 토큰, 좌표가 남을 수 있나요?
9. 누군가 1초에 수백 번 부르면 무엇이 멈추나요?

## 7. 다루지 않은 것

- 모임, 피드 사진, 트레이너, 관리자 업로드의 흐름. 입구별 점검만 되어 있습니다.
- 구글·카카오 로그인([#1753](https://github.com/Shadowfit/init/pull/1753)). 병합되면 3절에 줄을 더해야 합니다.
- CI와 배포 경로(GitHub 계정, 액션, 이미지).
