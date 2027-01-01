# IPv6 만 있는 망 지원: 변환에 맡길지, 서버도 IPv6 를 받을지

작성일: 2026-12-30
이슈: #1467
상태: 🟡 **코드와 공식 문서 확인까지 했고, 시험 망 확인은 못 했습니다. 방식은 사용자 미확정입니다.**
기준: `origin/main` `c12e4865`.

## 0. 요약

- 애플이 요구하는 것은 **앱이 IPv6 만 있는 망에서 동작하는 것**입니다. 인터넷에 열린 서버는 IPv4 만 지원해도 변환 망(DNS64/NAT64)으로 닿습니다(§1).
- 앱 코드에서 배포 빌드가 쓰는 숫자 IPv4 주소나 IPv4 전용 소켓 호출은 찾지 못했습니다(§2).
- 지금 서버는 IPv6 를 받지 않으므로, IPv6 주소를 바꿔 가며 요청 제한을 피하는 일은 **지금은 일어나지 않습니다.** 서버에 IPv6 를 직접 붙이는 날에는 생깁니다(§3).
- **추천: 지금은 변환에 맡깁니다.** 출시 전에 시험 망에서 핵심 흐름을 한 번 확인합니다(§5).

## 1. 애플의 조건 (2026-12-30 확인)

- 심사 지침 2.5.5: «Apps must be fully functional on IPv6-only networks.» ([App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/))
- [Supporting IPv6-only Networks](https://developer.apple.com/support/ipv6/): 인터넷에 있는 서버는 당장 고치지 않아도 DNS64/NAT64 를 거쳐 IPv6 전용 기기에서 닿는다고 적혀 있습니다. 언젠가는 IPv6 를 지원하라고도 권합니다.
- 고쳐야 하는 경우는 앱이 IPv4 전용 API 나 숫자로 박은 주소를 쓸 때입니다.
- 서버가 IPv6 를 지원한다고 알리면서(AAAA 레코드) 실제로는 안 되면 더 나쁩니다. 애플의 [보관 문서](https://developer.apple.com/library/archive/documentation/NetworkingInternetWeb/Conceptual/NetworkingOverview/UnderstandingandPreparingfortheIPv6Transition/UnderstandingandPreparingfortheIPv6Transition.html)(2017)가 그 경우를 따로 확인하라고 합니다.

## 2. 앱이 접속하는 곳

| 대상 | 방식 | IPv6 전용 망에서 |
|---|---|---|
| API·AI 서버 | 빌드 때 넣는 `EXPO_PUBLIC_API_BASE_URL`·`EXPO_PUBLIC_AI_BASE_URL` | 이름이면 변환으로 닿음 |
| 도메인이 없을 때의 `<IP>.sslip.io` | 2026-12-30 에 문서용 주소로 조회: A 만 있고 AAAA 없음 | DNS64 가 AAAA 를 만들어 주는 조건에 해당 |
| 관절 모델(`storage.googleapis.com`) | `frontend/lib/devicePose/modelSpec.ts` | 조회 결과 AAAA 가 있어 직접 닿음 |
| 웹 빌드의 MediaPipe wasm(`cdn.jsdelivr.net`) | 이름 | 이번에 조회하지 않음 |

- `frontend/` 의 숫자 IPv4 는 에뮬레이터용 `10.0.2.2`, 개발 예시, 시험 값뿐입니다. `inet_addr`·`sockaddr_in`·`Inet4Address` 는 검색에 없었습니다.
- 배포 빌드는 `https://` 뒤에 숫자 주소를 넣어도 막지 않습니다(`frontend/services/api.ts`). **주소에는 이름만 넣어야 합니다.**

## 3. 서버에 IPv6 를 직접 붙이면 바뀌는 것

지금은 VPC·보안 그룹·DNS 가 IPv4 뿐이라 아래 항목은 동작에 영향이 없습니다.

| 곳 | 지금 | IPv6 를 열면 |
|---|---|---|
| `AuthRateLimitFilter` | 키가 `경로\|getRemoteAddr()` (주소 전체) | /64 하나를 가진 사람이 주소를 바꿔 IP 한도를 피함. **/64 로 묶어야 함** |
| `nginx-ai/default.conf` | 키가 `$binary_remote_addr` (주소 전체) | 같은 우회. /64 로 자른 값을 키로 써야 함 |
| 〃 `geo`·`set_real_ip_from` | IPv4 사설 대역만 | 내부 IPv6 망을 쓰면 `::1`·`fc00::/7` 을 정해야 함 |
| Docker | 컨테이너 망이 IPv4 | 망에 IPv6 를 안 켜고 게시 포트만 IPv6 로 열면, 모든 IPv6 접속이 도커 게이트웨이(사설 주소)로 보일 수 있음. 그러면 nginx 제한이 **전부 면제**되고 Spring 은 IPv6 사용자 전체를 한 칸에 셈. 알려진 도커 동작이며 **이 저장소에서 시험하지 않았습니다** |
| Terraform | `aws_eip`, IPv4 보안 그룹 규칙, `allowed_cidrs` 는 IPv4 만 검사 | VPC·서브넷·경로·보안 그룹 규칙을 한 벌 더 |
| `infra/host/firewall/imds-guard.sh` | `iptables` 로 `169.254.169.254` 만 막음 | 메타데이터의 IPv6 주소는 지금 꺼져 있음(`metadata_options` 에 설정 없음). 켜지 말 것. 켜면 `ip6tables` 규칙도 필요 |
| 도메인 | `<IP>.sslip.io` 가능 | 한 이름에 A 와 AAAA 를 같이 둘 수 없어 도메인이 필요 |
| 관리자 허용 목록 `ADMIN_ALLOWED_IPS` | IPv4 를 넣음 | IPv6 대역도 넣어야 관리자가 들어옴 |

- **계정 단위 제한은 주소와 무관하게 남습니다.** 로그인 실패(`LoginAttemptLimiter`)와 재설정 메일(`PasswordResetLimiter`)은 이메일로 셉니다. 주소를 바꿔 피할 수 있는 것은 가입 수 제한과, 여러 계정을 훑는 시도의 제한입니다.
- 접속 주소를 DB 에 저장하는 컬럼은 `backend`·`ai-server`·`mysql` 검색에서 찾지 못했습니다.

## 4. 후보

| | 가. 변환에 맡김 | 나. 서버도 IPv6 지원 |
|---|---|---|
| 작업 | 시험 망 확인 | §3 전부 + 시험 |
| 애플 조건 | §1 문서 기준 충족 가능 | 충족 가능 |
| 새 위험 | 없음 | 요청 제한 우회, 도커 주소 문제, 방화벽 두 벌 |
| 남는 것 | 변환 장비를 거치는 지연, 통신사 NAT 를 여럿이 함께 씀 | 운영 관리가 늘어남 |

통신사 NAT64 뒤의 사용자는 IPv4 주소를 함께 씁니다. `ai.` 의 요청 제한은 주소 하나당 동시 40명까지 받습니다(2027-01-01 에 약 6명에서 올림). 통신사 주소 하나를 실제로 몇 명이 함께 쓰는지는 재 본 적이 없습니다. 막히면 `ai-rate-limited` 알람이 옵니다.

## 5. 추천 (사용자 미확정)

**가.** 서버 구성을 늘릴 이유를 찾지 못했습니다. 나 는 통신사 망에서 실제 문제가 확인되거나 IPv4 주소 비용을 없애야 할 때 다시 봅니다.

## 6. 못 한 것: 시험 망 확인

애플이 안내하는 방법은 Mac 의 «인터넷 공유 → NAT64 망 만들기»입니다(보관 문서). Mac 은 유선으로 인터넷에 붙이고, 시험 휴대폰은 그 와이파이에 붙인 뒤 **셀룰러를 끕니다.**

- [ ] 로그인
- [ ] 관절 모델 내려받기(앱을 새로 설치한 상태)
- [ ] 운동 한 세트(좌표 전송과 안내 음성)
- [ ] 리포트와 피드 사진 보기

Mac 과 휴대폰이 필요해 이번에는 하지 않았습니다. 이 넷이 통과해야 이슈의 «끝나는 조건»이 채워집니다.
