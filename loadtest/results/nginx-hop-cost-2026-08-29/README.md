# #590 — nginx-ai(X-AI-Worker map+proxy_pass) 홉 비용 실측 (2026-08-29)

측정: `c7i.4xlarge` 1대(`i-087b68a389d8caf1f`, 16 vCPU) · plain AL2023 AMI(`ami-0ba2a8e103d0623b8`)
· N=3 AI 워커(legacy backend) · 세션 53개/워커(합계 159) · 풀 57/워커 · 3.0fps(앱 실제 레이트)
· 판당 45초 · 서버는 라운드 내내 **재기동 없이 한 번만 기동**(direct↔nginx 전환은 부하 경로만 바뀜).

## 방법

`overhead_rig.py`를 복제해 `X-AI-Worker` 헤더를 붙일 수 있게 최소 수정한
`overhead_rig_hdr.py` + 드라이버 `nginx_hop_driver.py`. 조건 둘을 **같은 살아있는 서버**에
번갈아 걸었다(버림 1 + D,N,D,N,D,N 순서 균형):

- **direct**: 각 rig이 자기 워커 포트(8100/8101/8102)로 직접 — 기존 `run_sweep.sh` 방식과 동일
- **nginx**: 전부 nginx(:8000)로, `X-AI-Worker: {0,1,2}` 헤더로 sticky 라우팅
  (`nginx_hop_test.conf` — 프로덕션 `nginx-ai/default.conf`와 같은 map+proxy_pass 로직,
  docker DNS 대신 localhost 정적 매핑만 다름)

## 결과 — 홉 비용은 무시할 만한 수준

| | 처리량(3판 평균) | p50(9샘플 평균) | p95(9샘플 평균) |
|---|--:|--:|--:|
| direct | **383.79 rps** | 400.4ms | 554.1ms |
| nginx | **381.17 rps** | 404.5ms | 554.0ms |
| 차이 | **−0.68%** | **+4.1ms(+1.0%)** | 거의 없음 |

조건별 3판 내부 산포(direct 0.17%·nginx 0.10%)보다 두 조건 간 차이(0.68%)가 더 크므로 **잡음이
아니라 실재하는 차이**다 — 단 크기 자체가 p95 554ms 총 지연 대비 무시할 만하다.

🔑 **결론: nginx map lookup + proxy_pass 홉 자체는 캐패시티 문제의 원인이 아니다.** 처리량
0.68% 감소·p50 4ms 증가는 이 규모(#589가 답한 N=3, 451rps대)의 실제 병목(프로세스당 GIL
천장)에 비하면 잡히지 않는 크기다.

## 미확인/한계

- 이 판의 절대 처리량(383~384rps)은 §5-2·`proc-count-sweep`의 451.2rps와 **조건이 달라 직접
  비교 불가** — 세션 159 vs 160(반올림), 판당 45초 vs 90초, GIL 프로브(0.001s)·floor 측정 없음.
  **내부 A/B(direct↔nginx, 같은 서버)만 유효**하다.
- 합성 프레임 단일 템플릿([[project_synthetic_data_distribution_limit]])
- 부하기 동거([[project_loadtest_env_constraint]]) — 절대값은 참고용

원본: `overhead_rig_hdr.py`(패치본, `overhead_rig.py` §12 원본에 `--ai-worker-header`만 추가)
· `nginx_hop_driver.py` · `nginx_hop_test.conf` · `/home/ec2-user/results/nginx_hop_cost.json`
(박스와 함께 종료 — 콘솔 출력만 이 문서에 반영)
