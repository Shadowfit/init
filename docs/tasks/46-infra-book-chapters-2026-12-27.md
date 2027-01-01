# 46. 인프라 책에서 가져와 적용할 장

작성: 2026-12-27. **후보 목록입니다. 무엇을 할지는 아직 정하지 않았습니다.** 순서는 Claude 제안(사용자 미확정)입니다.

인프라 책 12종의 **목차만** 확인해 `main`(`3df808da`)의 문서·코드·열린 이슈와 맞춰 봤습니다. 본문은 읽지 않았습니다. 그래서 «할 일»은 책을 인용한 것이 아니라 이 프로젝트에 맞춘 제안입니다.
애플리케이션·데이터·테스트 쪽 책은 문서 45(책에서 가져와 적용할 후보, 별도 브랜치에서 작성 중)에서 다룹니다. 『데이터 중심 애플리케이션 설계』는 두 문서에 모두 나오며, 여기서는 격리 수준과 복제만 봅니다.

## 1. 먼저 할 일 세 가지

| 순서 | 할 일 | 책과 장 | 먼저 하는 이유 |
|---|---|---|---|
| 1 | 시험용 EC2를 재부팅해 서비스와 정기 작업이 스스로 살아나는지 확인 | 『유닉스·리눅스 시스템 관리 핸드북』 2.7, 2.9 | [#1224](https://github.com/Shadowfit/init/issues/1224). [RPO·RTO 문서](../decisions/rpo-rto-targets.md)의 호스트 재부팅 칸이 미측정 |
| 2 | 운영 서버에 스왑 2GB와 스왑 사용량 알람 추가 | 『리눅스 커널 이야기』 5장 | [A2 실험](../../loadtest/results/ops-lab-a2-memory-2026-12-24/README.md) 결과가 이미 있어 작업이 작음 |
| 3 | 누가 언제 무엇을 바꿨는지 남기는 감사 기록 | 『유닉스·리눅스 시스템 관리 핸드북』 28.8, 27.12 | 리눅스 심화 작업의 마지막 단계. 테라폼에 CloudTrail 설정이 없고 서버에 auditd 설정도 없음 |

1번과 2번은 같은 시험 서버에서 이어서 볼 수 있습니다. 시험용 EC2를 켜는 비용이 들어 시작 전에 승인이 필요합니다.

## 2. 새로 적용할 만한 장

| 책과 장 | 할 일 | 근거와 주의 |
|---|---|---|
| 『유닉스·리눅스 시스템 관리 핸드북』 2.7 systemd 세부 사항, 2.9 재부팅과 종료 절차 | 재부팅 뒤 자동 복구 확인(1절 1번) | [#1325](https://github.com/Shadowfit/init/pull/1325)(병합 전)의 메타데이터 차단도 재부팅 뒤에는 확인하지 않음 |
| 『리눅스 커널 이야기』 5장 swap, 메모리 증설의 포인트 | 스왑 2GB와 알람(1절 2번) | 스왑이 없으면 12판 모두 서버 전체가 96~165초 멈췄고, 2GB를 켠 6판은 멈추지 않음. 메모리를 한 번 쓰고 다시 건드리지 않는 유리한 조건이었으므로 계속 새는 상황까지 막는다는 뜻은 아님 |
| 『유닉스·리눅스 시스템 관리 핸드북』 28.8 보안 모니터링, 27.12 사이트가 공격당했을 때 | 감사 기록(1절 3번) | 기록할 범위와 보존 기간은 정하지 않음 |
| 『데이터 중심 애플리케이션 설계』 2판 8.2.3 갱신 유실 방지, 8.2.4 쓰기 쏠림과 허상 효과 | `READ_COMMITTED`로 낮춘 곳에서 동시 요청이 규칙을 깨지 않는지 점검 | `ExerciseAnalysisService`, `PoseDataService`, `GroupFeedService` 세 곳. 낮춘 이유는 [#276 문서](../decisions/r276-lock-root-cause-fix.md)에 있음. 문제가 발견된 것은 아님 |
| 『리눅스 커널 이야기』 7.8 keepalive, 7.10 nginx upstream에서 발생하는 TIME_WAIT | AI 앞단 nginx가 연결을 재사용하는지 재고, 필요하면 설정 | `nginx-ai/default.conf`에 `keepalive` 설정이 없음. 2027-01-01 측정: 초당 480 연결로 TIME_WAIT 상한에 닿아도 실패 0이라 [지금은 고칠 이유 없음](../../loadtest/results/ops-lab-e28-conn-limits-2027-01-01/README.md) |
| 『Real MySQL 8.0』 2권 11.7.6 인덱스 변경, 18.7.5 미사용 인덱스, 18.7.6 중복 인덱스 | 인덱스를 숨겨 보고 안전하게 지우기 | [#1223](https://github.com/Shadowfit/init/issues/1223). 미사용 인덱스 조회는 주간 보고에 이미 있음 |
| 『사이트 신뢰성 엔지니어링』 15장 Postmortem Culture, 부록 D | 실제 사고 1건을 장애 회고 문서로 쓰기 | 사고 한 건을 다룬 회고 문서를 찾지 못함. «배포마다 MySQL이 다시 만들어지던 문제»를 소재로 제안 |
| 『Systems Performance』 9장 Disks, 『리눅스 커널 이야기』 10장 dirty page | 부하 중 서버 전체가 함께 멈춘 원인 찾기 | [#603](https://github.com/Shadowfit/init/issues/603). 디스크 크레딧 소진은 아직 의심 단계 |
| 『IT 엔지니어를 위한 네트워크 입문』 13.4 데이터 센터 Zone/PoD 내부망/DMZ망/인터넷망 | DB를 외부에서 닿지 않는 내부망으로 옮기는 설계안 쓰기 | 지금은 서버 한 대가 공개 서브넷에 있고 보안 그룹은 80·443만 엶. 비용이 늘 수 있어 설계 문서까지만 제안 |

## 3. 이미 한 일을 설명할 때 읽을 장

새로 구현하기보다 결과의 근거를 말할 때 씁니다.

| 책과 장 | 이어지는 작업 |
|---|---|
| 『데이터 중심 애플리케이션 설계』 2판 8.4.4 ‘정확히 한 번’ 메시지 처리의 재고찰, 12.2.2 변경 데이터 캡처 | [아웃박스](../decisions/outbox-reliable-messaging.md) |
| 같은 책 6.1.5 복제 지연 문제, 6.1.6 복제 지연 해결책 | 저장 직후 복제본에서 읽으면 99.8%가 옛 상태였던 [B7 실험](../../loadtest/results/ops-lab-b7-replica-read-2026-12-26/README.md) |
| 『Real MySQL 8.0』 2권 16장 복제(16.5.2 반동기) | 반동기 복제로 처리량이 같은 AZ에서 5.9%, 다른 AZ에서 17.2% 줄어든 [측정](../decisions/replication-lag-and-semisync.md) |
| 『Real MySQL 8.0』 1권 3.3.2 이중 비밀번호 | 비밀번호 때문에 실패한 요청 없이 DB 비밀번호를 바꾼 [B4 실험](../../loadtest/results/ops-lab-b4-db-password-2026-12-26/README.md) |
| 『리눅스 커널 이야기』 9장 TCP 재전송과 타임아웃 | 요청이 약 16분 멈추던 문제와 [DB 소켓 타임아웃](../decisions/db-socket-timeout.md) 60초 |
| 『사이트 신뢰성 엔지니어링』 26장 데이터 무결성 | 백업과 매주 하는 복원 확인([배포 문서](../19-deployment.md)) |
| 『IT 엔지니어를 위한 네트워크 입문』 6.4 세션 관리, 10.1 리눅스 서버의 방화벽 | DB 연결 단절 대응, [#1325](https://github.com/Shadowfit/init/pull/1325)의 방화벽 규칙 |
| 『유닉스·리눅스 시스템 관리 핸드북』 3.3의 리눅스 자격, 3.4의 앱아머 | 컨테이너 권한 축소([#1315](https://github.com/Shadowfit/init/pull/1315)), 정기 작업 권한 축소(#1325) |
| 『시작하세요! 도커/쿠버네티스』 2.2.7 도커 네트워크, 2.2.9 자원 할당 제한 | 컨테이너 네트워크 분리([#1316](https://github.com/Shadowfit/init/pull/1316))와 메모리 한도 |
| 『쿠버네티스 인 액션』 13.4 파드 네트워크 격리 | AI를 백엔드만 부르게 한 [C5 실험](../../loadtest/results/ops-lab-c5-grpc-policy-2026-12-26/README.md) |
| 같은 책 17.3 모든 클라이언트 요청의 적절한 처리 보장 | 노드를 비워도 저장한 횟수를 잃지 않은 [C4 실험](../../loadtest/results/ops-lab-c4-node-drain-2026-12-26/README.md) |

운영은 쿠버네티스를 쓰지 않습니다. [로컬 실습](../../infra/k8s-lab/README.md)은 네 단계를 모두 한 번씩 돌렸으므로 새 기능을 더하기보다 이 실험들을 설명하는 데 씁니다.
『그림으로 공부하는 IT 인프라 구조』는 새로 적용할 것이 적습니다. 7장 «무정지를 위한 인프라 구조»는 서버 한 대인 지금 구성의 약점을 정리할 때 봅니다.

## 4. 지금은 미뤄도 되는 장

| 책과 장 | 이유 |
|---|---|
| 『사이트 신뢰성 엔지니어링』 4장, 『사이트 신뢰성 워크북』 5장 (SLO와 알람) | 가용성을 계산할 분모가 없음([SLO 문서](../decisions/slo-baseline.md)) |
| 『Terraform: Up & Running』 9장 테스트 | 서버 한 대 규모에서는 얻는 것이 적음 |
| 『Real MySQL 8.0』 2권 17장 InnoDB 클러스터 | 운영 MySQL이 한 대라 과함 |

## 5. 책을 산다면

1. 『DevOps와 SE를 위한 리눅스 커널 이야기』: 5·7·9·10장이 모두 걸립니다. 2017년쯤 나온 책이라 커널 설정값은 지금 버전과 다를 수 있습니다.
2. 『데이터 중심 애플리케이션 설계』 2판: 1판과 장 번호가 다릅니다. 이 문서의 번호는 2판 기준입니다.
3. 『유닉스·리눅스 시스템 관리 핸드북』은 두꺼운 참고서라 필요한 장만 봅니다.

결과 문서에 책을 적을 때는 실제로 읽은 장만 적습니다.

## 6. 목차를 확인한 곳

2026-12-27에 확인했습니다.

- [DevOps와 SE를 위한 리눅스 커널 이야기](https://www.yes24.com/product/goods/44376723)
- [데이터 중심 애플리케이션 설계 2판](https://www.yes24.com/product/goods/202948892)
- [유닉스·리눅스 시스템 관리 핸드북 5/e](https://www.yes24.com/product/goods/105642025)
- [IT 엔지니어를 위한 네트워크 입문](https://www.yes24.com/product/goods/93997435)
- [시작하세요! 도커/쿠버네티스](https://www.yes24.com/product/goods/148124010) · [쿠버네티스 인 액션](https://www.yes24.com/product/goods/89607047)
- [그림으로 공부하는 IT 인프라 구조](https://www.yes24.com/product/goods/95800974)
- Real MySQL 8.0 [1권](https://wikibook.co.kr/realmysql801/) · [2권](https://wikibook.co.kr/realmysql802/)
- [사이트 신뢰성 엔지니어링](https://sre.google/sre-book/table-of-contents/) · [사이트 신뢰성 워크북](https://sre.google/workbook/table-of-contents/)
- [Systems Performance 2판](https://brendangregg.com/systems-performance-2nd-edition-book.html)
- [Terraform: Up & Running](https://www.terraformupandrunning.com/)
