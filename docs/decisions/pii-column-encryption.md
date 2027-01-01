# 키·몸무게 컬럼 암호화

> 2026-12-31. **사용자 결정: `users.height`·`users.weight` 를 양방향 암호화합니다. 이메일은 암호화하지 않습니다.** 배포 순서는 **ㄱ(세 번)** 으로 정했고, 1단계를 구현했습니다.

## 지금 상태

| 대상 | 저장 방식 |
|---|---|
| 비밀번호, 재설정 코드 | BCrypt |
| refresh token | SHA-256 |
| `users.height`, `users.weight` | 평문 `DECIMAL(5,1)` → **암호화 대상** |
| `users.email` | 평문 — 암호화하지 않기로 함 |
| 디스크(EBS)·S3 | 저장 장치 암호화(Terraform 설정 기준, 운영에서 직접 확인하지 않음) |

컬럼 암호화가 더 막아 주는 것은 «DB 에 접속했거나 덤프를 손에 넣었지만 키는 없는» 경우입니다. 앱 서버가 뚫리면 키도 같이 나가므로 막지 못합니다.

## 방식

- AES-256-GCM, 매번 다른 IV. 암호문 앞에 키 버전을 붙입니다(키 교체용). 열은 `VARCHAR` 입니다.
- 1단계는 `height_enc`·`weight_enc` 에 **쓰기만** 합니다. 읽기는 평문 열이라 키가 틀려도 로그인과 조회는 영향이 없습니다. 2단계에서 JPA `AttributeConverter` 로 읽기를 옮기며, 온보딩·관리자 상세·칼로리 계산은 지금처럼 `Double` 을 씁니다. 키·몸무게를 조건이나 집계에 쓰는 SQL 은 앱 코드에서 찾지 못했습니다.
- 키는 DB 밖(SSM)에 두고 환경변수로 주입합니다. 운영은 필수값이고 dev·test 만 기본값을 둡니다.
- 🔴 **키를 잃으면 키·몸무게는 백업에서도 되살릴 수 없습니다.** SSM 말고 한 곳에 더 보관해야 합니다.

## 배포 순서 (ㄱ 채택)

| 안 | 내용 | 대가 |
|---|---|---|
| **ㄱ (추천)** | 세 번: ① 새 열 추가·양쪽에 쓰기·기존 행 채우기 ② 새 열에서 읽기 ③ 평문 열 삭제 | [스키마 변경 절차](../28-schema-change-procedure.md)대로. 이전 버전으로 되돌릴 수 있음 |
| ㄴ | 한 번에 | 빠름. 되돌리려면 백업 복원뿐 |

기존 행은 키가 앱에만 있어서 SQL 마이그레이션이 아니라 앱 코드로 채웁니다. 건강정보 동의 철회(`clearHealthInfo`)는 두 열을 함께 비워야 합니다.

## 같이 바뀌는 곳

- 1단계: `HealthDataCipher`, `HealthDataEncryptionBackfill`(기동할 때마다 평문과 암호문을 맞춤), `Member`, `V67`
- 2단계로 넘어가기 전: 운영 로그에서 채우기 실패·복호화 경고가 없고, 암호문 열이 빈 행이 없는지 확인합니다
- `application.yml`, `docker-compose.yml`·`docker-compose.prod.yml`, `.env.example`, 배포의 SSM 값
- 3단계에서 고칠 곳(`users` 에 SQL 로 직접 넣고 읽음): `scripts/demo-seed/`, `HealthConsentWithdrawalRaceTest`
- `docs/data-dictionary.json`, 처리방침 초안

## 남는 것

- 평문이 들어 있는 기존 덤프·binlog 는 보존 기간(최대 37일, [데이터 분류](../27-data-classification.md))이 지나야 사라집니다. 데이터 볼륨 스냅숏은 7개가 바뀔 때까지입니다.
