// 자동 생성 파일 — 손으로 고치지 않는다. 원본: api/openapi.json (백엔드 OpenApiContractTest 가 지킨다)
// 다시 만들기: cd tools/api-types && npm ci && npm run gen

export interface paths {
    "/admin/categories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 카테고리 목록 조회
         * @description 필터·페이징 없음 — 전체를 반환한다
         */
        get: operations["listCategories"];
        put?: never;
        /**
         * 카테고리 등록
         * @description 이름이 중복되면 409
         */
        post: operations["createCategory"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/categories/{categoryId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * 카테고리 삭제
         * @description 이 카테고리를 쓰는 운동 종목이 있으면 409
         */
        delete: operations["deleteCategory"];
        options?: never;
        head?: never;
        /** 카테고리 이름 수정 */
        patch: operations["updateCategory"];
        trace?: never;
    };
    "/admin/changes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 판정 설정 변경 이력
         * @description 최근 것부터. 판정 기준, AI 분석 켜기·끄기, 기준 동작을 바꾼 것이 남는다.
         */
        get: operations["list_6"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/changes/{id}/reason": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 바꾼 이유 적기
         * @description 급하게 바꾼 것은 나중에 적는다. 다시 적으면 덮어쓴다. 없는 기록 404(AC001).
         */
        put: operations["writeReason"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/daily-jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 작업별 최근 결과
         * @description 오늘부터 거꾸로 days 일(1~31). 실행이 없던 날은 MISSED 다.
         */
        get: operations["recent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/derived-values/daily-logs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 일지 합계 미리 보기
         * @description 바꾸지 않는다. from·to 포함 최대 92일, 결과 최대 100건.
         */
        get: operations["dailyLogs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/derived-values/daily-logs/recalculate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 고른 일지 다시 계산
         * @description 최대 100개. 남은 완료 세션으로 시간·칼로리를 다시 센다.
         */
        post: operations["fixDailyLogs"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/derived-values/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 세션 값 미리 보기
         * @description 바꾸지 않는다. 좌표가 남은 세션만 id 순으로 최대 100개. nextAfterId 가 null 이 될 때까지 이어서 부른다.
         */
        get: operations["sessions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/derived-values/sessions/recalculate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 고른 세션 다시 계산
         * @description 최대 100개. 하나씩 저장하며 다시 실행해도 결과가 같다. 바뀐 값은 기록에 남는다.
         */
        post: operations["fixSessions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/exercises": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 운동 종목 목록 조회
         * @description 필터 2종(검색어·카테고리)의 임의 조합으로 조회한다. 기본 정렬은 등록일 최신순이며, 페이지 크기는 최대 100 으로 제한된다.
         */
        get: operations["searchExercises"];
        put?: never;
        /**
         * 운동 종목 등록
         * @description analysisSupported 는 서버가 false 로 고정한다 — 분석기(ai-server)가 붙기 전에 세션이 열리는 것을 막기 위해서다. 판정 기준도 기본값(정석 80 / 위험 60)에서 시작하며, 바꾸려면 등록 후 PATCH /{id}/thresholds 를 쓴다.
         */
        post: operations["createExercise"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/exercises/{exerciseId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 운동 종목 상세 조회
         * @description 수정 폼을 채우는 데 필요한 전 필드를 돌려준다. 판정 기준 한 쌍(syncGoodThreshold·syncWarnThreshold)도 포함 — 값을 바꾸는 경로는 따로 있지만 보는 경로는 여기뿐이다.
         */
        get: operations["getExercise"];
        put?: never;
        post?: never;
        /**
         * 운동 종목 삭제
         * @description 기준 좌표·피드백 멘트는 FK CASCADE 로 함께 삭제된다. 다만 이 종목으로 만들어진 세션이 한 건이라도 있으면 409(W011) 로 거부한다 — 회원의 운동 이력은 종목을 지운다고 없앨 데이터가 아니다.
         */
        delete: operations["deleteExercise"];
        options?: never;
        head?: never;
        /**
         * 운동 종목 수정
         * @description 보낸 필드만 갱신한다(부분 수정). 생략한 필드는 그대로 남는다. 임계값과 analysisSupported 는 이 경로로 바꿀 수 없다.
         */
        patch: operations["updateExercise"];
        trace?: never;
    };
    "/admin/exercises/{exerciseId}/analysis-support": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * AI 분석 활성화 여부 변경
         * @description true 로 바꾸면 이 종목으로 세션을 시작할 수 있게 된다(W007 가드가 열린다). 기준 좌표가 0건이면 400(W012) 으로 거부한다 — 비어 있으면 ai-server 가 경고만 하고 진행해 싱크로율이 전부 0 이 되기 때문이다. 횟수만 세는 종목은 기준 좌표가 없어도 된다.
         *
         *     ⚠️ **이 검사는 필요조건이지 충분조건이 아니다.** ai-server 에 이 종목 코드의 분석기가 없으면 분석 시작이 거절돼 세션이 FAILED 로 닫힌다.
         */
        patch: operations["updateAnalysisSupport"];
        trace?: never;
    };
    "/admin/exercises/{exerciseId}/reference": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 기준 좌표 요약
         * @description 등록된 기준 좌표의 프레임 수·출처(MANNEQUIN_3D/VIDEO)·길이(없으면 frameCount=0), 기준 깊이(minKneeDeg·minHipDeg — AI 와 같은 2D 각도, depthVerdict: 무릎 최솟값 60° 미만 STRICT · 95° 초과 LENIENT · 그 사이 OK), 가장 최근 등록 시도 결과(extractionStatus NONE/EXTRACTING/READY/FAILED, extractionError, extractionAt). EXTRACTING 이 10분 넘게 그대로면 FAILED 로 보인다.
         */
        get: operations["getReferenceSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/exercises/{exerciseId}/reference-poses": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 기준 좌표 직접 등록 (3D 시범)
         * @description 관리자 웹이 3D 시범 마네킹의 관절을 가상 랜드마크 프레임으로 보내면 exercise_references 에 저장한다. 이미 있으면 409(W024). 영상 업로드와 달리 AI 추출을 거치지 않는다. 형식이 틀리면 400(W021).
         */
        put: operations["putReferencePoses"];
        post?: never;
        /**
         * 기준 좌표 삭제
         * @description 기준을 바꾸려면 분석을 끄고 여기서 지운 뒤 다시 등록한다. 분석이 켜진 종목은 409(W025).
         */
        delete: operations["deleteReferencePoses"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/exercises/{exerciseId}/reference-video": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 기준 영상(mp4) 업로드 → 기준 좌표 추출
         * @description multipart 필드 `file` 로 mp4 를 올리면 공유 볼륨에 저장하고 ai-server 에 기준 좌표 추출을 요청한다. **202 는 «추출이 시작됐다» 이지 «끝났다» 가 아니다** — 좌표는 AI 가 역호출로 `exercise_references` 에 저장할 때 바뀐다. 진행 상황은 GET /{id}/reference 의 extractionStatus(EXTRACTING → READY/FAILED, 실패 사유 extractionError)로 본다. 기준이 이미 있으면 받지 않는다 — 분석을 끄고 기준을 지운 뒤 올린다.
         *
         *     - 409(W024): 이미 등록된 기준이 있다
         *     - 400(W016): 비었거나 .mp4 가 아니거나 mp4 파일 머리(ftyp)가 아니다
         *     - 413(C007): 크기 상한 초과(application.yml `spring.servlet.multipart.max-file-size`)
         *     - 503(W017): AI 서킷브레이커 OPEN — 파일·DB 를 건드리기 전에 거부한다
         */
        post: operations["uploadReferenceVideo"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/exercises/{exerciseId}/thresholds": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 운동 싱크로율 판정 기준 변경
         * @description 본문 {"good": 80, "warn": 60}. 점수 ≥ good = 정석, ≥ warn = 교정 필요, < warn = 위험 — 페르소나와 무관한 종목당 한 쌍(V34). 신규 세션부터 AI 판정과 앱 표시에 같이 적용된다. 0 < warn < good ≤ 100 이 아니면 400(W022), 값이 빠지면 400(C001).
         */
        patch: operations["updateThresholds"];
        trace?: never;
    };
    "/admin/feed-posts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 피드 공유 글 목록 (사진 검수)
         * @description SESSION_SHARED 만, 최신순. groupId 로 좁힐 수 있다.
         */
        get: operations["feedPosts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/feed-posts/{postId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * 피드 공유 글 삭제
         * @description 응원 · 리액션과 사진 파일도 지운다. 공유 글이 아니면 404(G009).
         */
        delete: operations["deleteFeedPost"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/groups": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 모임 목록
         * @description 이름 검색(선택). 최신 생성순. 멤버 수 · 공유 글 수 · 마지막 활동 · 그룹장 포함.
         */
        get: operations["groups"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/groups/{groupId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 모임 상세
         * @description 요약 + 멤버(탈퇴 포함). 없으면 404(G001).
         */
        get: operations["group"];
        put?: never;
        post?: never;
        /**
         * 모임 삭제
         * @description 멤버십 · 피드 · 응원 · 리액션을 함께 지우고 공유 사진 파일도 지운다. 되돌릴 수 없다.
         */
        delete: operations["deleteGroup"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/inquiries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 문의 목록
         * @description OPEN(기본)은 오래 기다린 것부터, ANSWERED 는 최근에 답한 것부터.
         */
        get: operations["list_5"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/inquiries/causes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 한 달 동안 온 문의의 원인별 수와 걸린 시간
         * @description month 는 yyyy-MM. 없으면 이번 달.
         */
        get: operations["causes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/inquiries/{id}/answer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 답변 (다시 쓰면 덮어쓴다)
         * @description 고친 답변도 회원에게 «답변 도착» 으로 다시 보인다. 없는 문의 404(IQ002).
         */
        put: operations["answer"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/inquiries/{id}/triage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 원인·이슈 번호·해결 여부만 바꾸기
         * @description 답변은 그대로라 회원에게 «답변 도착» 이 다시 뜨지 않는다. 없는 문의 404(IQ002).
         */
        put: operations["triage"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 회원 목록 조회
         * @description 필터 5종(검색어·페르소나·운동레벨·온보딩여부·가입일범위)의 임의 조합으로 조회한다. 기본 정렬은 가입일 최신순이며, 페이지 크기는 최대 100 으로 제한된다.
         */
        get: operations["searchMembers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/members/{memberId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 회원 상세
         * @description 프로필 · 권한 · 세션 집계(전체·완료·평균 싱크로율·마지막 운동) · 참여 모임 · 최근 세션 10개. 없는 회원 404(U001).
         */
        get: operations["getMember"];
        put?: never;
        post?: never;
        /**
         * 회원 삭제
         * @description 메일로 받은 계정 삭제 요청을 처리한다. 사용자 탈퇴와 같은 삭제를 하고 되돌릴 수 없다. 본문 confirmEmail 이 회원 이메일과 다르면 400(U008), 관리자 계정이면 409(U009), 운동 중이면 409(W010), 멤버가 남은 그룹장이면 409(G010). 단 정지 중인 회원은 그룹장을 다른 멤버에게 넘기고 삭제한다.
         */
        delete: operations["deleteMember"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/members/{memberId}/suspend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 회원 정지
         * @description 7일·30일·영구. 다음 요청부터 로그인·토큰 갱신·API 가 403(A009)이고 그 사람의 글·응원이 안 보인다. 이미 정지 중이면 지금부터 새 기간으로 바꾼다. 관리자 계정은 409(U011). 조치 기록에 남는다.
         */
        post: operations["suspend"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/members/{memberId}/unsuspend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 회원 정지 해제
         * @description 바로 로그인할 수 있고 글·응원이 다시 보인다. 정지 중이 아니면 아무것도 하지 않는다(204).
         */
        post: operations["unsuspend"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/moderation-actions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 조치 기록
         * @description 누가·언제·무엇을. 대상으로 좁힐 수 있다. 최근 것부터.
         */
        get: operations["actions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/notices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 공지 목록
         * @description 초안과 내린 글까지, 최근에 만든 것부터.
         */
        get: operations["list"];
        put?: never;
        /**
         * 공지 쓰기
         * @description published=false 면 초안으로 저장한다.
         */
        post: operations["create_1"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/notices/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 공지 고치기·게시·내리기
         * @description 게시 중인 글을 고쳐도 게시 시각은 그대로다. 내렸다가 다시 게시하면 새 시각이 된다. 없는 공지 404(NT001).
         */
        put: operations["update"];
        post?: never;
        /**
         * 공지 지우기
         * @description 되돌릴 수 없다. 잠시 안 보이게 하려면 published=false 로 고친다. 없는 공지 404(NT001).
         */
        delete: operations["delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/outbox/failed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 실패한 이벤트 목록
         * @description 최근 것부터. type 을 주면 그 종류만. 페이지 크기 최대 100.
         */
        get: operations["listFailed"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/outbox/{id}/requeue": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 다시 보내기
         * @description FAILED 를 PENDING 으로 되돌리고 재시도 횟수를 0 으로. 누가 언제 했는지 남는다.
         */
        post: operations["requeue"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 신고된 대상 목록
         * @description 신고를 대상 단위로 묶었다. 첫 신고가 오래된 것부터. status 기본 OPEN(검토 대기).
         */
        get: operations["targets"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/reports/targets/{targetType}/{targetId}/remove": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 삭제
         * @description 글·응원을 모두에게서 지우고(복구 가능) 검토 대기 신고를 «조치함» 으로 닫는다. MEMBER 는 400(RP003).
         */
        post: operations["remove"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/reports/targets/{targetType}/{targetId}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 복구·기각
         * @description 숨김을 풀고 검토 대기 신고를 «기각» 으로 닫는다. MEMBER 는 기각만.
         */
        post: operations["restore"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 세션 목록 조회
         * @description 필터 4종(상태·운동종목·기간·회원검색어)의 임의 조합으로 조회한다. 기본 정렬은 시작시각 최신순이며, 페이지 크기는 최대 100 으로 제한된다.
         */
        get: operations["searchSessions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/sessions/delivery": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 전달 중 빠진 세션 요약
         * @description 최근 며칠 동안 완료된 세션을 휴대폰→AI→백엔드→DB 구간별로 맞춰 본 결과. days 는 1~90.
         */
        get: operations["getDelivery"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/sessions/{sessionId}/timeline": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 운동 한 건의 시간표
         * @description 문의에 답할 때 본다(#1508). 관절 좌표와 몸 정보는 없다. 누가 열었는지 서버 로그에 남는다. 없는 세션 404(W003).
         */
        get: operations["timeline"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/stats/activation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 가입 주별 첫 운동·재방문
         * @description 최근 weeks 주(이번 주 포함, 최대 26)에 가입한 회원이 첫 운동 시작 → 완료 → 7일 안 재방문까지 몇 명 왔는지. 최근 주부터. 탈퇴한 회원은 기록이 지워져 빠진다.
         */
        get: operations["getActivation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/stats/community": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 커뮤니티 지표
         * @description 모임 수 · ACTIVE 멤버십 · 공유 글 · 응원 한마디 · 오늘 재촉 수.
         */
        get: operations["getCommunity"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/stats/daily": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 일별 추이
         * @description 최근 days 일(오늘 포함, 최대 90)의 하루치 세션 수·완료 수·완료 평균 싱크로율·신규 가입자. 기록이 없는 날도 0 으로 채워 돌려준다(그래프 축이 끊기지 않게).
         */
        get: operations["getDaily"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/stats/exercise-funnel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 운동 화면에서 멈춘 단계
         * @description 최근 days 일(오늘 포함, 최대 365)에 운동 화면을 연 횟수를 가장 멀리 간 단계별로 센다. 이용 기록 수집에 동의한 회원만 세므로 전체 회원의 비율과 다를 수 있다.
         */
        get: operations["getExerciseFunnel"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/stats/overview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 대시보드 통계 조회
         * @description 위젯 5종(오늘 세션 수·상태별 분포·오늘 평균 싱크로율·오늘 신규 가입자·활성 회원)을 한 번에 반환한다. 필터는 없다. 현재는 매 요청 실시간 집계이며, 사전집계·캐시 도입 여부는 실측 후 결정한다.
         */
        get: operations["getOverview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/verdict-reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 판정 오류 신고 목록
         * @description OPEN(기본)은 오래 기다린 것부터, REVIEWED 는 최근에 확인한 것부터.
         */
        get: operations["list_4"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/verdict-reports/labels": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 라벨 내보내기
         * @description 정답을 정한 신고만 accuracy_report.py 의 labels.csv·results.csv 내용으로 준다.
         */
        get: operations["labels"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/verdict-reports/{id}/truth": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 정답 정하기 (다시 정하면 덮어쓴다)
         * @description 없는 신고 404(VR004).
         */
        put: operations["review"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/app-events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 모아 둔 이벤트 보내기
         * @description 한 번에 50개까지. 같은 eventId 는 다시 보내도 한 번만 저장한다. 목록(api/app-events.json)에 없는 이름이나 값, 7일이 지난 것은 그 건만 버리고 나머지는 저장한다. 이용 기록 수집에 동의하지 않은 회원의 것은 저장하지 않고 204 로 답한다.
         */
        post: operations["receive"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/attendance/mine": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 내 스트릭 카드
         * @description 오늘 완료 여부·현재 연속(시작일)·전 기간 최장 연속(구간)·이번 주 월~일 7칸. 출석 = 그날 COMPLETED 세션 1건 이상(서버 날짜 기준). 문구(«오늘 하면 N일째», «갱신 중»)는 프론트 파생.
         */
        get: operations["getMyAttendance"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/blocks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 차단한 사용자 목록
         * @description 내가 막은 사람만, 최근 것부터. 앱은 이 목록으로 실시간 피드 이벤트도 거른다.
         */
        get: operations["list_3"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/blocks/{memberId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 차단 (멱등)
         * @description 이미 막았으면 그대로 204. 자기 자신 400(BL001), 없는 회원 404(U001).
         */
        post: operations["block"];
        /**
         * 차단 해제 (멱등)
         * @description 내가 막은 것만 풀린다. 없으면 그대로 204.
         */
        delete: operations["unblock"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/coaching/trainer/{userId}/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["stream"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exercises": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 운동 종목 목록
         * @description 종목 선택 화면용. analysisSupported=false 인 종목은 세션을 시작할 수 없다(W007)
         */
        get: operations["getCatalog"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exercises/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 운동 세션 시작
         * @description 운동을 시작할 수 있음/ ai서버에서 특정 조건을 달성하면 운동 종료가됨
         */
        post: operations["startAnalysis"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exercises/{exerciseId}/feedback-templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 운동의 피드백 템플릿 전체 조회
         * @description 세션 시작 시 클라이언트가 호출. 인증 사용자의 selectedPersona 에 매칭되는 멘트, 없으면 NULL fallback.
         */
        get: operations["getTemplates"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exercises/{exerciseId}/reference": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 기준 좌표 추출 (AI 컨테이너 안 파일 경로)
         * @description ⚠️ 유튜브 등 http(s) URL 은 400(W023)으로 거절한다 — AI 가 URL 을 받지 않는다(다운로드 약관 미결정). 파라미터 이름만 youtubeUrl 이고 값은 AI 컨테이너가 열 수 있는 파일 경로다. 실사용 경로는 mp4 업로드 POST /admin/exercises/{id}/reference-video
         */
        post: operations["extractReference"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed-photos/{name}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 피드 사진
         * @description 공유 글 payload 의 photoUrl 을 그대로 쓴다. 서명이 없거나 틀리거나 만료되면 403, 없는 사진이면 404.
         */
        get: operations["photo"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/friends": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 친구의 운동 현황
         * @description 내가 속한 모든 모임의 ACTIVE 멤버(나 제외, 중복 제거)의 오늘 완료 여부·연속일수. 오늘 완료 → 진행 중 → 기록 없음 순. 모임이 없으면 빈 목록.
         */
        get: operations["getFriendStatuses"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/friends/nudged-today": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 오늘 내가 재촉한 친구
         * @description 회원 id 목록. 재촉 버튼을 «재촉함» 으로 잠그는 근거 — 화면을 다시 열어도 유지된다. 날짜는 서버 기준 오늘(하루 1회 판정과 같은 기준).
         */
        get: operations["nudgedToday"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/friends/{memberId}/cheer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 응원 보내기
         * @description 같은 모임의 ACTIVE 멤버에게 응원 문구(1~100자)를 남긴다. 같은 사람에게 하루 1회 — 두 번째는 409(N004). 같은 모임이 아니면 403, 없는 회원이면 404, 자기 자신은 400(N005). 전달 경로(알림함·소켓·푸시)는 재촉과 같다.
         */
        post: operations["cheer_1"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/friends/{memberId}/nudge": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 재촉하기
         * @description 같은 모임의 ACTIVE 멤버에게 재촉 알림을 남긴다(social-cheer-and-group-feed.md §3-C). 같은 사람에게 하루 1회 — 두 번째는 409(N002). 같은 모임이 아니면 403, 없는 회원이면 404, 자기 자신은 400. 상대가 오늘 이미 완료했는지는 서버가 보지 않는다(버튼 노출은 프론트). 전달은 알림함(항상)·소켓(접속 중)·Expo 푸시(기기 등록 시).
         */
        post: operations["nudge"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/goals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 목표 목록 조회
         * @description 본인 목표 전체 — 최근 7일 진척 포함
         */
        get: operations["getGoals"];
        put?: never;
        /**
         * 목표 생성
         * @description goalType당 1개만 허용(중복 시 409)
         */
        post: operations["createGoal"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/goals/{goalId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 목표 삭제 */
        delete: operations["deleteGoal"];
        options?: never;
        head?: never;
        /**
         * 목표 수정
         * @description targetValue만 변경 가능 — goalType은 불변
         */
        patch: operations["updateGoal"];
        trace?: never;
    };
    "/groups": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 그룹 생성
         * @description 생성자가 OWNER로 자동 가입된다.
         */
        post: operations["createGroup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/join": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 코드로 모임 참여
         * @description 초대 코드를 입력하면 승인 없이 바로 ACTIVE 멤버가 된다. 코드가 없으면 404, 이미 멤버면 409. 참여하면 모임 사람들에게 출석 여부·연속일수가 보인다(social-cheer-and-group-feed.md §3-G).
         */
        post: operations["joinByInviteCode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/mine": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 내 그룹 목록
         * @description 내가 ACTIVE 멤버인 그룹만 반환한다.
         */
        get: operations["listMyGroups"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/shares": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 이 운동을 이미 공유한 내 모임
         * @description 공유 화면에서 그 모임을 «공유됨» 으로 잠그는 용도. 내 세션이 아니면 404(G013).
         */
        get: operations["sharedGroups"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 그룹 상세 조회
         * @description 멤버 목록 포함. 그룹 멤버가 아니면 403.
         */
        get: operations["getGroupDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}/attendance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 모임 출석 캘린더
         * @description 그 달의 모든 날에 대해 «COMPLETED 세션이 있는 현재 ACTIVE 멤버 수»와 분모(현재 ACTIVE 멤버 수). 칸 농도 매핑은 프론트. 그룹 멤버가 아니면 403, month 가 1~12 밖이면 400.
         */
        get: operations["getAttendanceCalendar"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 재연결 백필
         * @description WebSocket이 끊긴 동안 놓친 이벤트를 seq 오름차순으로 반환한다. afterSeq는 마지막으로 받은 seq.
         */
        get: operations["getEventsAfter"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}/events/{seq}/cheers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 피드 글에 응원 한마디 (멱등)
         * @description 한 글에 회원당 한 줄 — 이미 있으면 문구를 바꾼다. 응답은 그 글의 응원 전부(오래된 순). 글 없음 404(G009), 모임 멤버가 아니면 403.
         */
        put: operations["cheer"];
        post?: never;
        /**
         * 내 응원 지우기 (멱등)
         * @description 없어도 200. 응답은 그 글의 응원 전부.
         */
        delete: operations["uncheer"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}/events/{seq}/reactions/{kind}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 리액션 달기(멱등)
         * @description 이미 있으면 그대로 200. 같은 글에 HEART·FIRE 둘 다 가능. kind 가 HEART|FIRE 밖이면 400, (groupId, seq) 의 글이 없으면 404, 같은 그룹 ACTIVE 멤버가 아니면 403. 응답은 갱신된 카운트·내 리액션.
         */
        put: operations["react"];
        post?: never;
        /**
         * 리액션 취소(멱등)
         * @description 없어도 200. 응답은 갱신된 카운트·내 리액션.
         */
        delete: operations["unreact"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}/feed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 모임 피드
         * @description 최신순 keyset. beforeSeq 를 생략하면 가장 최신부터. 응답의 nextBeforeSeq 를 다음 요청의 beforeSeq 로 넘긴다(null 이면 끝). size 기본 20·최대 100. 같은 그룹 ACTIVE 멤버만(403).
         */
        get: operations["feed"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 그룹 초대 발송
         * @description ACTIVE 멤버 누구나 초대할 수 있다.
         */
        post: operations["invite"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}/invite-code": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 초대 코드 재발급
         * @description 코드 유출 시 그룹장이 새 코드로 갈아끼운다. 이전 코드는 즉시 무효. OWNER 가 아니면 403.
         */
        post: operations["regenerateInviteCode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}/members/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * 그룹 탈퇴
         * @description MEMBER 는 행이 LEFT 로 남는다. OWNER 는 다른 ACTIVE 멤버가 있으면 409 G010(양도 먼저), 혼자 남았으면 모임 자체가 삭제된다.
         */
        delete: operations["leaveGroup"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}/members/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 구성원 운동 현황
         * @description ACTIVE 멤버 전원의 오늘 완료 여부·연속일수. 오늘 완료 → 진행 중 → 기록 없음 순. 그룹 멤버가 아니면 403. 노출 항목은 이 둘뿐(social-cheer-and-group-feed.md §3-G).
         */
        get: operations["getMemberStatuses"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}/owner": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 그룹장 양도
         * @description OWNER 가 다른 ACTIVE 멤버에게 그룹장을 넘긴다. 넘긴 쪽은 MEMBER 가 된다. OWNER 아니면 403 G007, 대상이 멤버가 아니면 404 G011, 자기 자신이면 400.
         */
        put: operations["transferOwnership"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/groups/{groupId}/shares": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 운동 공유 (사진·한마디 선택)
         * @description 끝낸 세션을 이 모임 피드에 SESSION_SHARED 글로 올린다. multipart — sessionId(필수), caption(선택, 200자), photo(선택, jpg·png·webp 10MB). 같은 운동을 같은 모임에 두 번 올리면 409(G012) — 다른 모임에는 올릴 수 있다. 내 것이 아니거나 끝나지 않은 세션 404(G013), 사진 형식 400(G014), 모임 멤버가 아니면 403. 공개 항목은 종목·유효 횟수·운동 시간뿐(싱크로율 비공개).
         */
        post: operations["share"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/inquiries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 내 문의 목록
         * @description 최근 것부터 100건. 답변이 있으면 함께 온다.
         */
        get: operations["mine_1"];
        put?: never;
        /**
         * 문의하기
         * @description 답변을 기다리는 문의가 5건이거나 하루 10건을 넘으면 409(IQ001).
         */
        post: operations["create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/inquiries/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 답변 읽음 (멱등)
         * @description seenUntil 까지 달린 내 답변을 읽음으로 바꾼다.
         */
        post: operations["read"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/inquiries/unread-count": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 안 읽은 답변 수 */
        get: operations["unreadCount_1"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/invitations/mine": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 내게 온 대기중인 초대 목록 */
        get: operations["listMyInvitations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/invitations/{invitationId}/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 초대 수락
         * @description 수락 시 그룹 멤버로 가입되고 MEMBER_JOINED 이벤트가 발행된다.
         */
        post: operations["accept"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/invitations/{invitationId}/decline": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 초대 거절 */
        post: operations["decline"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/consents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 동의 현황
         * @description 현재 문서 버전, 내 동의 이력, 현재 버전에 아직 동의하지 않은 가입 필수 문서(missing)를 돌려준다. 앱은 missing 이 비어 있지 않으면 동의 화면을 띄운다 — 문서가 개정돼 버전이 오른 경우도 여기 잡힌다.
         */
        get: operations["status_1"];
        put?: never;
        /**
         * 동의 기록
         * @description 동의한 문서를 기록한다. 같은 (종류, 버전)을 다시 보내도 행이 늘지 않는다(멱등). 현재 버전이 아닌 값이면 409(U006)로 거절한다.
         */
        post: operations["record"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/consents/health-info": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * 건강정보 동의 거두기
         * @description 키·몸무게·운동 수준과 지난 운동의 칼로리를 지운다. 운동 횟수·싱크로율·시간은 남고 운동은 계속할 수 있다. 다시 동의하기 전에는 건강정보 저장을 400(U007)으로 거절한다. 여러 번 불러도 같다(멱등).
         */
        delete: operations["withdrawHealthInfo"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/consents/usage-analytics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * 이용 기록 수집 동의 거두기
         * @description 모아 둔 이용 기록을 바로 지우고 더 모으지 않는다. 운동은 똑같이 할 수 있다. 여러 번 불러도 같다(멱등).
         */
        delete: operations["withdrawUsage"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 로그인
         * @description 로그인을 할 수 있음
         */
        post: operations["getMemberProfile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 로그아웃
         * @description 요청자의 리프레시 토큰을 폐기한다. **요청 본문이 없다** — 지울 대상은 인증된 본인이고(decisions/token-lifecycle.md §1-1-ㄴ), 액세스 토큰은 블랙리스트를 두지 않으므로(#137 ㄴ-4) 남은 수명 동안 유효하다.
         */
        post: operations["Logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/oauth/link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 기존 계정에 소셜 연결
         * @description 비밀번호를 확인한 뒤 연결하고 로그인한다. 비밀번호가 틀리면 401 A005(일반 로그인과 같은 시도 제한).
         */
        post: operations["link"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/oauth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 소셜 로그인
         * @description 연결된 계정이면 LOGGED_IN, 처음이면 SIGNUP_REQUIRED, 같은 이메일의 계정이 있으면 LINK_REQUIRED. 토큰이 틀리면 401 A012, 확인된 이메일이 없으면 400 A013, 설정이 없거나 제공자에게 닿지 않으면 503 A014.
         */
        post: operations["login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/oauth/signup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 소셜 첫 가입
         * @description 가입하고 바로 로그인한다. 나이·약관·닉네임 규칙은 일반 가입과 같다.
         */
        post: operations["signup_1"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/onboarding/{email}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 회원정보조회
         * @description 온보딩정보를 열람 할 수 있음 (본인만)
         */
        get: operations["getOnboarding"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 온보딩 단계별 저장
         * @description 온보딩을 수정할 수 있음 (본인만)
         */
        patch: operations["updateOnboarding"];
        trace?: never;
    };
    "/member/password/reset": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 비밀번호 재설정
         * @description 메일로 받은 코드로 비밀번호를 바꾼다. 코드는 10분·5번까지. 바꾸면 모든 기기에서 로그아웃된다. 코드가 틀렸거나 지났으면 400 A010.
         */
        post: operations["resetPassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/password/reset-request": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 비밀번호 재설정 코드 요청
         * @description 가입한 이메일로 숫자 6자리 코드를 보낸다(문서 41). 가입하지 않은 이메일이어도 응답은 같다. 같은 이메일은 60초에 한 번·하루 10번(429 A008), 서버에 메일 설정이 없으면 503 A011.
         */
        post: operations["requestPasswordReset"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/reissue": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 토큰 재발급
         * @description 리프레시 토큰으로 액세스·리프레시 토큰을 재발급한다 (이슈 #135). 액세스 토큰이 만료된 상태로 호출되는 것이 정상 경로라 인증을 요구하지 않는다 — 신원은 리프레시 토큰 자신의 서명에서 나온다.
         */
        post: operations["reissue"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/signup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 회원가입
         * @description 회원가입을 할 수 있음
         */
        post: operations["signup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/member/{email}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * 회원탈퇴
         * @description 회원탈퇴를 할 수 있음 (본인만)
         */
        delete: operations["deleteMember_1"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/notices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 공지 목록
         * @description 고정한 것 먼저, 그다음 최근에 게시한 것부터 50건. 본문까지 온다.
         */
        get: operations["list_2"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/notifications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 내 알림 목록
         * @description 최신순. 보낸 사람이 탈퇴했으면 sender* 필드가 null. 페이지 크기는 최대 100.
         */
        get: operations["list_1"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/notifications/unread-count": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 안 읽은 알림 수
         * @description 홈 종 아이콘 배지용. 응답 {"count": n}.
         */
        get: operations["unreadCount"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/notifications/{notificationId}/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 알림 읽음 처리
         * @description 내 알림이 아니거나 없으면 404. 이미 읽은 알림은 처음 읽은 시각 그대로 200.
         */
        patch: operations["markRead"];
        trace?: never;
    };
    "/patterns/consistency": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 연속성
         * @description 연속 운동일 수, 최근 4주 내 빠진 날 수
         */
        get: operations["getConsistency"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/patterns/intensity-trend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 강도 추세
         * @description 최근 4주간 주 단위 평균 syncRate·총 운동 시간 추세
         */
        get: operations["getIntensityTrend"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/patterns/periodicity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 요일/시간대 패턴
         * @description 사용자가 주로 운동하는 요일·시간대 분포
         */
        get: operations["getPeriodicity"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/preferences/tts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * TTS 설정 조회
         * @description 현재 로그인 사용자의 TTS 음성 피드백 설정
         */
        get: operations["getTtsPreferences"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * TTS 설정 변경
         * @description TTS 활성화 여부, 음성 속도(0.5 ~ 2.0)
         */
        patch: operations["updateTtsPreferences"];
        trace?: never;
    };
    "/push-tokens": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 푸시 토큰 등록(멱등)
         * @description 앱 실행마다 호출. 신규든 갱신이든 200. 같은 토큰을 다른 계정이 등록하면 소유자가 옮겨간다 (한 기기의 토큰은 마지막으로 등록한 계정 것). Expo 토큰 형식이 아니면 400.
         */
        post: operations["register"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/recommendations/next-session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 다음 세션 추천
         * @description 최근 완료 세션 평균 싱크로율 + 프로필 기반 강도·볼륨 추천, 근거 한 줄 포함
         */
        get: operations["getNextSessionRecommendation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/record-questions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 켜져 있나 */
        get: operations["status"];
        put?: never;
        /**
         * 내 기록에 묻기
         * @description 본인 기록만 답한다. 통증·부상·진단 질문에는 답하지 않는다(200, answered=false). 하루 한도를 넘으면 429(RQ002), 꺼져 있거나 AI 가 답하지 못하면 503(RQ001)
         */
        post: operations["ask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 신고 (멱등)
         * @description 신고한 사람에게는 바로 안 보인다. 서로 다른 3명이 신고하면 모두에게 숨기고 관리자 검토를 기다린다(사용자 신고는 검토만). 다시 신고해도 204. 자기 자신·내 글 400(RP001), 작성자가 없는 글 400(RP002), 볼 수 없는 대상 404(RP004).
         */
        post: operations["report"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/calendar": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 메인화면 달력 데이터 조회
         * @description 메인화면에 달력 api
         */
        get: operations["getCalendarRecords"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/daily": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 특정 날짜 운동 목록
         * @description 달력에서 날짜 클릭 시 그 날의 운동 세션 목록 조회. 빈 날은 sessions=[] 반환
         */
        get: operations["getDailyActivity"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/daily-logs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 운동 메모
         * @description 운동 메모를 적을 수 있다
         */
        post: operations["saveDailyLog"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/session/{sessionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 일 별 운동 보고서
         * @description 일 별 운동 보고서 열람 가능
         */
        get: operations["getSessionReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/session/{sessionId}/verdict-reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 이 세션에서 내가 보낸 판정 오류 신고 */
        get: operations["mine"];
        put?: never;
        /**
         * 판정 오류 신고 (같은 회차에 다시 보내면 이유만 바뀐다)
         * @description 리포트에 없는 회차 404(VR001), 관리자가 이미 확인한 회차 409(VR002), 회차 종류와 안 맞는 이유 400(VR003).
         */
        post: operations["report_1"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/weekly-report": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 끝난 주의 리포트
         * @description week(그 주의 아무 날, 기본 지난주)의 집계·템플릿 문장 + AI 총평. AI 문장은 처음 조회 때 생성이 걸리고(aiSummarySource=PENDING) 다음 조회부터 LLM 또는 TEMPLATE_FALLBACK. 이번 주·미래 주는 400(R002)
         */
        get: operations["getWeeklyReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/weekly-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 주간 운동 요약
         * @description 이번 주 활동 집계 + A층 요약(집계·문장). 기록이 없어도 200 이고 빈 집계를 돌려준다
         */
        get: operations["getWeeklySummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sessions/active": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 진행 중인 세션 조회
         * @description 이 회원의 IN_PROGRESS 세션을 반환. 클라가 앱 재시작 후 sessionId를 복원하는 경로 — 없으면 204 No Content(정상 상태이지 오류가 아니므로 404를 쓰지 않음). 이슈 #59 1단계.
         */
        get: operations["getActiveSession"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sessions/{sessionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * 세션 삭제
         * @description 세션 1건 삭제(pose_data 포함). 본인 세션 아니거나 존재하지 않으면 404, 진행 중(IN_PROGRESS)인 세션은 409 — 먼저 종료 후 삭제 가능.
         */
        delete: operations["deleteSession"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sessions/{sessionId}/end": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 세션 종료 (사용자 명시 / 목표 달성 자동)
         * @description 클라가 운동 종료 시 호출 → endTime 기록 + AI gRPC 통보. 본인 세션 아니면 403, 이미 종료된 세션 재호출은 멱등 (200 OK). 본문은 앱이 센 프레임 수이고 없어도 된다.
         */
        patch: operations["endSession"];
        trace?: never;
    };
    "/sessions/{sessionId}/feedback-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 세션의 피드백 집계 (type 별 카운트 + sync_rate 통계)
         * @description 리포트 차트용 — feedback_type 별 카운트 + avg/min/max sync_rate (협의 #17)
         */
        get: operations["getFeedbackSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sessions/{sessionId}/feedbacks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 세션의 피드백 이벤트 리스트
         * @description 발생 시각 오름차순. 본인 세션만. (MVP — 페이징 없음, 협의 #18)
         */
        get: operations["getFeedbacks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sessions/{sessionId}/reattach": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 세션 재부착 (이어하기)
         * @description AI 프로세스 메모리에만 있던 분석 상태를 DB 값으로 되살려, 진행 중이던 세션을 이어할 수 있게 한다. 클라는 GET /sessions/active 로 sessionId를 복원한 뒤 프레임 전송 전에 이 API를 호출한다. 멱등 — AI 상태가 이미 살아있으면 아무것도 하지 않고 alreadyActive=true로 200을 준다(재시도 안전). 본인 세션이 아니거나 이미 끝났거나 종료 요청된 세션은 404, 타임아웃 기준을 지났으면 410, AI 서버에 연결할 수 없으면 503(세션은 그대로 두므로 잠시 후 재시도 가능). 이슈 #59 2단계.
         */
        post: operations["reattachSession"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** @description 진행 중인 운동 세션 res dto */
        ActiveSessionResponseDto: {
            /**
             * Format: int32
             * @description AI 워커 인덱스. POST /pose 의 X-AI-Worker 헤더에 그대로 실을 것
             */
            aiWorkerIndex: number;
            /**
             * Format: date-time
             * @description 종료 요청 시각. null이면 운동 중(이어하기 가능), 값이 있으면 결과 처리 대기 중
             */
            endTime: string;
            /**
             * Format: int64
             * @description 운동 id
             */
            exerciseId: number;
            /** @description 운동 이름 */
            exerciseName: string;
            /**
             * Format: int64
             * @description 세션 id
             */
            sessionId: number;
            /** @description 세션 소유권 검증용 비밀값 (#187). POST /pose 에 동봉할 것. null이면 이 기능 배포 전 세션 */
            sessionNonce: string;
            /**
             * Format: date-time
             * @description 시작 시간
             */
            startTime: string;
            /**
             * @description 상태 (항상 IN_PROGRESS)
             * @enum {string}
             */
            status: "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "FAILED";
            /**
             * Format: double
             * @description 정석 기준 — 싱크로율이 이 점수 이상이면 정석
             * @example 80
             */
            syncGoodThreshold: number;
            /**
             * Format: double
             * @description 위험 기준 — 이 점수 이상이면 교정 필요, 미만이면 위험
             * @example 60
             */
            syncWarnThreshold: number;
            /**
             * Format: int32
             * @description 세트당 목표 횟수. null 이면 세트 도입 전 세션
             * @example 12
             */
            targetRepsPerSet: number;
            /**
             * Format: int32
             * @description 목표 세트 수. null = 열린 세트
             * @example 3
             */
            targetSets: number;
        };
        /** @description 관리자 대시보드 — 한 주(월~일)에 가입한 회원이 어디까지 왔나 */
        AdminActivationWeekDto: {
            /**
             * Format: int64
             * @description 그중 운동을 한 번이라도 끝까지 마친 회원(측정된 것이 있는 완료)
             */
            completedCount: number;
            /**
             * Format: int64
             * @description 그 주에 가입한 회원. 관리자와 트레이너, 탈퇴한 회원은 빠진다
             */
            joinedCount: number;
            /**
             * Format: int64
             * @description 그중 첫 완료 뒤 7일이 다 지나 재방문을 판단할 수 있는 회원
             */
            returnDueCount: number;
            /**
             * Format: int64
             * @description returnDueCount 중 첫 완료 다음 날부터 7일 안에 다시 운동을 시작한 회원
             */
            returnedCount: number;
            /**
             * Format: int64
             * @description 그중 운동을 한 번이라도 시작한 회원
             */
            startedCount: number;
            /**
             * Format: date
             * @description 그 주 월요일
             */
            weekStart: string;
        };
        AdminChangeDto: {
            /** Format: date-time */
            changedAt: string;
            /** @description 바꾼 관리자 */
            changedBy: string | null;
            /** Format: int64 */
            exerciseId: number;
            /** Format: int64 */
            id: number;
            /** @description 이유. null = 아직 안 적음 */
            reason: string | null;
            /** @description 무엇을 무엇으로 바꿨나 */
            summary: string;
        };
        AdminChangeReasonDto: {
            reason: string;
        };
        /** @description 관리자 대시보드 — 커뮤니티 지표 */
        AdminCommunityStatsDto: {
            /**
             * Format: int64
             * @description ACTIVE 모임 멤버십 수 (한 회원이 여러 모임이면 여러 번)
             */
            activeMembershipCount: number;
            /**
             * Format: int64
             * @description 응원 한마디 수
             */
            cheerCount: number;
            /**
             * Format: int64
             * @description 모임 수
             */
            groupCount: number;
            /**
             * Format: int64
             * @description 공유 글 수
             */
            sharedPostCount: number;
            /**
             * Format: int64
             * @description 오늘 보낸 재촉 수
             */
            todayNudgeCount: number;
        };
        /** @description 하루 한 번 도는 작업 하나와 최근 날짜별 결과 (#1453) */
        AdminDailyJobDto: {
            /** @description 최근 날짜부터 */
            days: components["schemas"]["JobDay"][];
            /** @description 작업 이름 */
            jobName: string;
            /** @description 화면에 보일 이름 */
            label: string;
        };
        /** @description 관리자 대시보드 — 하루치 추이 */
        AdminDailyStatDto: {
            /**
             * Format: double
             * @description 완료 세션 평균 싱크로율 (없으면 null)
             */
            averageSyncRate: number | null;
            /**
             * Format: int64
             * @description 그중 완료
             */
            completedCount: number;
            /** Format: date */
            date: string;
            /**
             * Format: int64
             * @description 그날 가입한 회원 수
             */
            newMemberCount: number;
            /**
             * Format: int64
             * @description 그날 시작된 세션 수
             */
            sessionCount: number;
        };
        /** @description 관리자 운동 상세 */
        AdminExerciseDetailDto: {
            /** @description AI 분석 지원 여부. 이 API 로는 바꿀 수 없다 — 클래스 주석 참고 */
            analysisSupported: boolean;
            /**
             * Format: int64
             * @description 부위 카테고리 ID
             */
            categoryId: number;
            /** @description 부위 카테고리 이름 */
            categoryName: string;
            /**
             * @description 종목 코드 — AI 분석기 키. null 이면 분석기가 없는 종목(분석을 켤 수 없다, W020)
             * @example SQUAT
             */
            code: string | null;
            /**
             * Format: date-time
             * @description 등록일시
             */
            createdAt: string;
            /** @description 설명 */
            description: string | null;
            /**
             * Format: int32
             * @description 예상 운동시간(분)
             * @example 15
             */
            expectedDurationMinutes: number | null;
            /**
             * Format: int64
             * @description 운동 ID
             * @example 1
             */
            id: number;
            /**
             * @description 운동명
             * @example 스쿼트
             */
            name: string;
            /** @description 대표 영상 URL */
            preferredUrl: string | null;
            /**
             * @description 기준 좌표를 뽑은 업로드 영상(저장 루트 기준 상대 경로). 업로드 이력이 없으면 null
             * @example 1/6f9a1c2e-….mp4
             */
            referenceVideoPath: string | null;
            /**
             * Format: double
             * @description 정석 기준 — 싱크로율이 이 점수 이상이면 정석
             * @example 80
             */
            syncGoodThreshold: number;
            /**
             * Format: double
             * @description 위험 기준 — 이 점수 이상이면 교정 필요, 미만이면 위험
             * @example 60
             */
            syncWarnThreshold: number;
            /** @description 분석 대상 관절 (JSON 문자열) */
            targetJoints: string | null;
        };
        /** @description 운동 화면을 연 뒤 어디까지 갔나(선택 동의한 회원만) */
        AdminExerciseFunnelDto: {
            /**
             * Format: int64
             * @description 지금 이용 기록 수집에 동의한 회원 수
             */
            agreedMembers: number;
            /** Format: date */
            from: string;
            /** @description 단계 순서대로. 한 번 연 것은 가장 멀리 간 단계 하나로만 센다 */
            stages: components["schemas"]["StageCount"][];
            /** Format: date */
            to: string;
        };
        /** @description 관리자 운동 목록 항목 */
        AdminExerciseListItemDto: {
            /** @description AI 분석 지원 여부. false 면 이 종목으로 세션을 시작할 수 없다(W007) */
            analysisSupported: boolean;
            /**
             * Format: int64
             * @description 부위 카테고리 ID
             */
            categoryId: number;
            /** @description 부위 카테고리 이름 */
            categoryName: string;
            /**
             * @description 종목 코드 — AI 분석기 키. null 이면 분석을 켤 수 없는 종목
             * @example SQUAT
             */
            code: string | null;
            /**
             * Format: date-time
             * @description 등록일시
             */
            createdAt: string;
            /**
             * Format: int32
             * @description 예상 운동시간(분)
             * @example 15
             */
            expectedDurationMinutes: number | null;
            /**
             * Format: int64
             * @description 운동 ID
             * @example 1
             */
            id: number;
            /**
             * @description 운동명
             * @example 스쿼트
             */
            name: string;
        };
        /** @description 관리자 운동 목록 검색 조건 (모든 항목 선택) */
        AdminExerciseSearchCondition: {
            /**
             * Format: int64
             * @description 운동 부위 카테고리 ID
             */
            categoryId?: number;
            /**
             * @description 검색어 — 운동명 부분일치
             * @example 스쿼
             */
            keyword?: string;
        };
        /** @description 관리자 — 피드 공유 글 한 줄 (사진 검수용) */
        AdminFeedPostDto: {
            /** Format: int64 */
            authorId: number | null;
            authorUsername: string | null;
            caption: string | null;
            /** Format: int64 */
            cheerCount: number;
            /** Format: date-time */
            createdAt: string;
            exerciseName: string | null;
            /** Format: int64 */
            groupId: number;
            groupName: string;
            /** @description 사진 경로 "/feed-photos/…" (없으면 null) */
            photoUrl: string | null;
            /**
             * Format: int64
             * @description group_events.id — 삭제 경로의 {postId}
             */
            postId: number;
            /** Format: int64 */
            seq: number;
            /** Format: int32 */
            totalReps: number | null;
        };
        /** @description 관리자 — 모임 상세 */
        AdminGroupDetailDto: {
            /** @description 멤버 (탈퇴 포함, 가입순) */
            members: components["schemas"]["Member"][];
            summary: components["schemas"]["AdminGroupListItemDto"];
        };
        /** @description 관리자 — 모임 목록 한 줄 */
        AdminGroupListItemDto: {
            /**
             * Format: int64
             * @description ACTIVE 멤버 수
             */
            activeMemberCount: number;
            /** Format: date-time */
            createdAt: string;
            description: string | null;
            /** Format: int64 */
            id: number;
            inviteCode: string;
            /**
             * Format: date-time
             * @description 마지막 피드 활동 시각 (없으면 null)
             */
            lastActivityAt: string;
            name: string;
            /** @description 그룹장 닉네임 (없으면 null) */
            ownerUsername: string | null;
            /**
             * Format: int64
             * @description 공유 글(SESSION_SHARED) 수
             */
            sharedPostCount: number;
        };
        AdminInquiryDto: {
            answer: string | null;
            /** @description 회원이 답변을 읽었다 */
            answerRead: boolean;
            /** Format: date-time */
            answeredAt: string | null;
            /** @description 답한 관리자 */
            answeredBy: string | null;
            /** @enum {string} */
            category: "ACCOUNT" | "WORKOUT" | "BUG" | "SUGGESTION" | "OTHER";
            /**
             * @description 관리자가 고른 원인. null = 아직 안 고름
             * @enum {string|null}
             */
            cause: "USAGE" | "BUG" | "REQUEST" | "ACCOUNT" | "UNKNOWN" | null;
            content: string;
            /** Format: date-time */
            createdAt: string;
            /** @description 회원이 함께 보낸 기기 정보 */
            diagnostics: components["schemas"]["InquiryDiagnostics"];
            email: string;
            /** Format: int64 */
            id: number;
            /**
             * Format: int32
             * @description 이어진 GitHub 이슈 번호
             */
            issueNumber: number | null;
            /** Format: int64 */
            memberId: number;
            /** @description 원인까지 해결됐다 */
            resolved: boolean;
            username: string;
        };
        AdminMemberDeleteRequestDto: {
            confirmEmail: string;
        };
        /** @description 관리자 — 회원 상세 */
        AdminMemberDetailDto: {
            /**
             * Format: double
             * @description 완료 세션 평균 싱크로율 (없으면 null)
             */
            averageSyncRate: number | null;
            /**
             * Format: int64
             * @description 완료 세션 수
             */
            completedSessionCount: number;
            /** Format: date-time */
            createdAt: string;
            email: string;
            /** @description 참여 중인 모임 */
            groups: components["schemas"]["GroupMembership"][];
            /** Format: double */
            height: number | null;
            /** Format: int64 */
            id: number;
            /** Format: date-time */
            lastSessionAt: string;
            onboardingCompleted: boolean;
            /**
             * Format: int64
             * @description 그중 검토 전
             */
            openReportCount: number;
            /**
             * Format: int64
             * @description 받은 신고 전체 — 회원 신고와 그 사람의 글·응원 신고를 합친 건수
             */
            receivedReportCount: number;
            /** @description 최근 세션 10개 (최신순) */
            recentSessions: components["schemas"]["RecentSession"][];
            /** @enum {string} */
            role: "USER" | "ADMIN" | "TRAINER";
            /** @enum {string} */
            selectedPersona: "BEGINNER" | "ADVANCED" | "DIET" | "REHAB";
            /**
             * Format: int64
             * @description 전체 세션 수
             */
            sessionCount: number;
            /** @enum {string|null} */
            sex: "MALE" | "FEMALE" | "NONE" | null;
            /**
             * Format: date-time
             * @description 정지가 풀리는 시각 — null 이거나 지났으면 정지 아님, 9999-12-31 이면 영구
             */
            suspendedUntil: string | null;
            username: string;
            /** Format: double */
            weight: number | null;
            /** @enum {string|null} */
            workoutLevel: "STARTER" | "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "EXPERT" | null;
        };
        /** @description 관리자 회원 목록 항목 */
        AdminMemberListItemDto: {
            /**
             * Format: date-time
             * @description 가입일시
             */
            createdAt: string;
            /**
             * @description 이메일
             * @example hong@example.com
             */
            email: string;
            /**
             * Format: int64
             * @description 회원 ID
             * @example 1
             */
            id: number;
            /** @description 온보딩 완료 여부 */
            onboardingCompleted: boolean;
            /**
             * @description 페르소나
             * @enum {string}
             */
            selectedPersona: "BEGINNER" | "ADVANCED" | "DIET" | "REHAB";
            /**
             * Format: date-time
             * @description 정지가 풀리는 시각 — null 이거나 지났으면 정지 아님, 9999-12-31 이면 영구
             */
            suspendedUntil: string | null;
            /**
             * @description 회원명
             * @example hong
             */
            username: string;
            /**
             * @description 운동 레벨. 온보딩 전이면 null
             * @enum {string|null}
             */
            workoutLevel: "STARTER" | "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "EXPERT" | null;
        };
        /** @description 관리자 회원 목록 검색 조건 (모든 항목 선택) */
        AdminMemberSearchCondition: {
            /**
             * Format: date
             * @description 가입일 시작 (해당일 00:00:00 포함)
             * @example 2026-01-01
             */
            joinedFrom?: string;
            /**
             * Format: date
             * @description 가입일 종료 (해당일 23:59:59 까지 포함)
             * @example 2026-08-04
             */
            joinedTo?: string;
            /**
             * @description 검색어 — username 또는 email 부분일치
             * @example hong
             */
            keyword?: string;
            /** @description 온보딩 완료 여부 */
            onboardingCompleted?: boolean;
            /**
             * @description 페르소나
             * @enum {string}
             */
            persona?: "BEGINNER" | "ADVANCED" | "DIET" | "REHAB";
            /**
             * @description 운동 레벨. 온보딩 전 회원은 이 값이 없어 어떤 레벨로도 걸리지 않는다 — 그런 회원은 onboardingCompleted=false 로 찾는다
             * @enum {string}
             */
            workoutLevel?: "STARTER" | "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "EXPERT";
        };
        AdminMemberSuspendRequestDto: {
            /** @enum {string} */
            period: "DAYS_7" | "DAYS_30" | "PERMANENT";
            /** @description 정지 사유(선택, 280자) — 조치 기록에 기간과 함께 남는다. 회원에게는 보이지 않는다 */
            reason?: string;
        };
        AdminNoticeDto: {
            content: string;
            /** Format: int64 */
            id: number;
            pinned: boolean;
            /**
             * Format: date-time
             * @description null 이면 초안이거나 내린 글
             */
            publishedAt: string | null;
            title: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description 마지막으로 고친 관리자 */
            updatedBy: string;
        };
        /** @description 실패한 아웃박스 이벤트 */
        AdminOutboxFailedDto: {
            /**
             * Format: int64
             * @description 대상 id(세션 id 등)
             */
            aggregateId: number;
            /**
             * @description 대상 종류
             * @example SESSION
             */
            aggregateType: string;
            /** Format: date-time */
            createdAt: string;
            /**
             * @description 이벤트 종류
             * @example STOP_ANALYSIS
             */
            eventType: string;
            /** Format: int64 */
            id: number;
            /** @description 마지막 실패 원인 */
            lastError: string | null;
            /** Format: date-time */
            lastRequeuedAt: string | null;
            /** @description 마지막으로 다시 보낸 관리자 */
            lastRequeuedBy: string | null;
            /**
             * Format: int32
             * @description 관리자가 다시 보낸 횟수
             */
            requeueCount: number;
            /** @description 이 화면에서 다시 보낼 수 있는가 */
            requeueable: boolean;
            /**
             * Format: int32
             * @description 실패 전 재시도 횟수
             */
            retryCount: number;
        };
        /** @description 기준 좌표 직접 등록 (3D 시범) */
        AdminReferencePosesDto: {
            /** @description 프레임(시간순). 한 반복 분량, 4~2000개 */
            frames: components["schemas"]["Frame"][];
            /**
             * @description 출처 — 지금은 MANNEQUIN_3D 만 쓴다
             * @example MANNEQUIN_3D
             */
            source: string;
        };
        /** @description 기준 좌표 요약 */
        AdminReferenceSummaryDto: {
            /**
             * @description 기준 깊이 판정 — STRICT(너무 깊어 대부분 감점) · OK · LENIENT(얕은 스쿼트도 만점) · null(프레임 없음)
             * @enum {string|null}
             */
            depthVerdict: "STRICT" | "OK" | "LENIENT" | null;
            /**
             * Format: double
             * @description 첫 프레임부터 마지막 프레임까지(초). 없으면 null
             */
            durationSec: number | null;
            /**
             * Format: date-time
             * @description 등록 상태가 바뀐 시각. 시도가 없으면 null
             * @example 2026-10-21T14:03:12
             */
            extractionAt: string;
            /** @description FAILED 사유(관리자에게 그대로 보여줄 문장). 아니면 null */
            extractionError: string | null;
            /**
             * @description 가장 최근 등록 시도 — NONE(시도 없음) · EXTRACTING(AI 추출 중) · READY · FAILED. EXTRACTING 이 10분 넘게 그대로면 FAILED 로 보인다
             * @enum {string}
             */
            extractionStatus: "NONE" | "EXTRACTING" | "READY" | "FAILED";
            /**
             * Format: int64
             * @description 프레임 수. 0 이면 기준 없음
             */
            frameCount: number;
            /**
             * Format: double
             * @description 기준의 가장 깊은 고관절각(도) — 좌우 평균. 없으면 null
             * @example 71.2
             */
            minHipDeg: number | null;
            /**
             * Format: double
             * @description 기준의 가장 깊은 무릎각(도) — 좌우 평균, 이미지 평면 2D(AI 와 같은 정의). 없으면 null
             * @example 88.4
             */
            minKneeDeg: number | null;
            /** @description MANNEQUIN_3D(3D 시범 관절) · VIDEO(업로드 영상에서 AI 가 추출) · null(없음) */
            source: string | null;
        };
        AdminReportTargetDto: {
            /** Format: date-time */
            firstReportedAt: string;
            /**
             * Format: int64
             * @description 글·응원이 속한 모임(MEMBER 면 null)
             */
            groupId: number;
            groupName: string;
            /** @description FEED_POST 의 사진 "/feed-photos/…" 또는 MEMBER 의 프로필 사진(없으면 null) */
            imageUrl: string;
            /** Format: date-time */
            lastReportedAt: string;
            /**
             * @description 글·응원의 현재 검수 상태 — null 정상, HIDDEN 자동 숨김, REMOVED 삭제
             * @enum {string}
             */
            moderationStatus: "HIDDEN" | "REMOVED";
            /** Format: int64 */
            ownerId: number;
            /**
             * Format: date-time
             * @description 정지가 풀리는 시각 — null 이거나 지났으면 정지 아님, 9999-12-31 이면 영구
             */
            ownerSuspendedUntil: string | null;
            ownerUsername: string;
            reasons: {
                [key: string]: number;
            };
            /** Format: int64 */
            reportCount: number;
            /** @description CHEER: 신고 당시 문구(서로 다른 것만, 오래된 신고부터) — 작성자가 지우거나 고쳐도 남는다. 다른 대상은 빈 목록 */
            reportedTexts: string[];
            /** @description 대상이 이미 지워졌으면 false(모임 삭제·탈퇴 등) — 미리보기가 비어 있다 */
            targetExists: boolean;
            /** Format: int64 */
            targetId: number;
            /** @enum {string} */
            targetType: "FEED_POST" | "CHEER" | "MEMBER";
            /** @description FEED_POST: 캡션, CHEER: 응원 문구, MEMBER: 닉네임 */
            text: string;
        };
        /** @description 최근 세션이 휴대폰에서 DB 까지 오는 동안 빠진 구간별 세션 수 */
        AdminSessionDeliveryDto: {
            /**
             * Format: int64
             * @description AI→백엔드에서 빠진 세션
             */
            aiToBackend: number;
            /**
             * Format: int64
             * @description 백엔드→DB 에서 빠진 세션
             */
            backendToDb: number;
            /** Format: int32 */
            days: number;
            /**
             * Format: int64
             * @description 프레임이나 회차가 빠진 세션
             */
            lost: number;
            /**
             * Format: int64
             * @description 빠진 것이 없는 세션
             */
            ok: number;
            /**
             * Format: int64
             * @description 휴대폰→AI 에서 빠진 세션
             */
            phoneToAi: number;
            /** @description 빠진 것이 있는 최근 세션 */
            recent: components["schemas"]["LostSession"][];
            /**
             * Format: int64
             * @description 비교할 숫자가 모자란 세션(옛 앱, 이어하기 등)
             */
            unknown: number;
        };
        /** @description 관리자 세션 목록 항목 */
        AdminSessionListItemDto: {
            /**
             * @description 평균 싱크로율. 분석 결과가 회수되기 전이면 null
             * @example 75
             */
            avgSyncRate: number | null;
            /**
             * Format: date-time
             * @description 종료 시각. 진행 중이거나 타임아웃 처리 전이면 null
             */
            endTime: string;
            /**
             * Format: int64
             * @description 운동 종목 ID
             * @example 1
             */
            exerciseId: number;
            /**
             * @description 운동 종목명
             * @example 스쿼트
             */
            exerciseName: string;
            /**
             * Format: int64
             * @description 세션 ID
             * @example 1
             */
            id: number;
            /**
             * Format: int64
             * @description 회원 ID
             * @example 1
             */
            memberId: number;
            /**
             * Format: date-time
             * @description 시작 시각
             */
            startTime: string;
            /**
             * @description 세션 상태
             * @enum {string}
             */
            status: "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "FAILED";
            /**
             * Format: int32
             * @description 총 반복 수
             * @example 30
             */
            totalReps: number | null;
            /**
             * @description 회원명
             * @example hong
             */
            username: string;
        };
        /** @description 관리자 세션 목록 검색 조건 (모든 항목 선택) */
        AdminSessionSearchCondition: {
            /**
             * Format: int64
             * @description 운동 종목 ID
             * @example 1
             */
            exerciseId?: number;
            /**
             * @description 회원 검색어 — username 또는 email 부분일치
             * @example hong
             */
            keyword?: string;
            /**
             * Format: date
             * @description 시작일 (해당일 00:00:00 포함)
             * @example 2026-01-01
             */
            startedFrom?: string;
            /**
             * Format: date
             * @description 종료일 (해당일 23:59:59 까지 포함)
             * @example 2026-08-04
             */
            startedTo?: string;
            /**
             * @description 세션 상태. CANCELLED 는 대입하는 코드가 없어 항상 0건이다 — 사용자 취소가 API 표면에 없다 (죽은 상태, 존치 여부 미결)
             * @enum {string}
             */
            status?: "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "FAILED";
        };
        AdminSessionTimelineDto: {
            /**
             * @description 왜 끝났나. 근거가 남아 있지 않으면 UNKNOWN — 추측하지 않는다
             * @enum {string}
             */
            endReason: "NOT_ENDED" | "USER" | "TIMEOUT" | "SERVER_ERROR" | "UNKNOWN";
            events: components["schemas"]["Event"][];
            exerciseName: string;
            /**
             * @description 측정된 것이 없는 이유
             * @enum {string|null}
             */
            measurementStatus: "NO_POSE" | "NOT_FULLY_VISIBLE" | "NO_REP" | null;
            /** @description 이 시간표로는 알 수 없는 것 */
            notRecorded: string[];
            /** Format: int64 */
            sessionId: number;
            /** @enum {string} */
            status: "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "FAILED";
            /** Format: int32 */
            totalReps: number;
            username: string;
        };
        /** @description 관리자 대시보드 통계 */
        AdminStatsOverviewDto: {
            /**
             * Format: int64
             * @description 활성 회원 수 — 최근 N일 내 세션을 시작한 서로 다른 회원
             * @example 153
             */
            activeMemberCount: number;
            /**
             * Format: int32
             * @description 활성 회원 판정 기간(일). activeMemberCount 의 N
             * @example 7
             */
            activeMemberWindowDays: number;
            /**
             * Format: date
             * @description 집계 기준 날짜 ('오늘' 위젯들의 기준)
             * @example 2026-08-06
             */
            baseDate: string;
            /** @description 상태별 세션 분포 (전체 기간). 0 건인 상태도 0 으로 포함된다 */
            sessionCountByStatus: {
                [key: string]: number;
            };
            /**
             * Format: double
             * @description 오늘 완료된 세션의 평균 싱크로율(%). 완료 세션이 없으면 null — '0%' 와 '잰 적 없음'은 다르다
             * @example 78.35
             */
            todayAverageSyncRate: number | null;
            /**
             * Format: int64
             * @description 오늘 신규 가입자 수
             * @example 7
             */
            todayNewMemberCount: number;
            /**
             * Format: int64
             * @description 오늘 시작된 세션 수
             * @example 42
             */
            todaySessionCount: number;
        };
        AdminVerdictReportDto: {
            /** @description 그 회차의 교정 알림 종류(FeedbackType) */
            aiFeedback: string[];
            /** @description AI 가 좋은 자세로 보았다(정석 기준 이상이고 교정 알림 없음) */
            aiGood: boolean;
            /**
             * Format: double
             * @description 가장 깊이 앉았을 때의 무릎각(도)
             */
            aiKneeAngle: number | null;
            /** @description 세지 않은 이유(RejectedAttemptReason) */
            aiRejectReason: string | null;
            /** Format: double */
            aiSyncRate: number;
            counted: boolean;
            /** Format: date-time */
            createdAt: string;
            exerciseName: string;
            /** Format: int64 */
            id: number;
            /**
             * @description 판정한 규칙(코드 버전-정석 기준-주의 기준). 모르면 null
             * @example r1-80-60
             */
            judgementRule: string | null;
            /** @enum {string} */
            reason: "SCORE_TOO_LOW" | "SCORE_TOO_HIGH" | "WRONG_FEEDBACK" | "NOT_A_REP" | "SHOULD_COUNT";
            /** Format: int32 */
            repNo: number;
            /** Format: date-time */
            reviewedAt: string | null;
            /** @description 확인한 관리자 */
            reviewedBy: string | null;
            /** Format: int64 */
            sessionId: number;
            /** @enum {string|null} */
            truth: "GOOD" | "BAD" | "NOT_A_REP" | "UNKNOWN" | null;
        };
        Agreed: {
            /** Format: date-time */
            agreedAt: string;
            /** @enum {string} */
            type: "TERMS" | "PRIVACY" | "HEALTH_INFO" | "COMMUNITY" | "USAGE_ANALYTICS";
            version: string;
        };
        /** @description AI 분석 활성화 여부 변경 요청 */
        AnalysisSupportUpdateDto: {
            /** @description true 면 이 종목으로 세션을 시작할 수 있게 된다 */
            supported: boolean;
        };
        /** @description 앱이 모아 둔 이벤트 묶음 */
        AppEventBatchDto: {
            /**
             * Format: int32
             * @description 휴대폰에 자리가 없거나 7일이 지나 보내지 못하고 버린 개수. 생략하면 0
             */
            dropped?: number;
            events: components["schemas"]["AppEventItemDto"][];
        };
        /** @description 앱 이벤트 한 건. 이름과 값은 api/app-events.json 에 있는 것만 저장한다 */
        AppEventItemDto: {
            /**
             * @description 앱 버전
             * @example 1.0.0
             */
            appVersion?: string;
            /** @description 운동 화면을 열 때마다 새로 만드는 번호(UUID) */
            attemptId?: string;
            /**
             * @description 위치 확인의 마지막 안내
             * @example OUT_OF_FRAME
             */
            detail?: string;
            /** @description 앱이 만든 무작위 번호(UUID). 다시 보내도 한 번만 저장한다 */
            eventId?: string;
            /**
             * @description 이벤트 이름
             * @example camera_permission_result
             */
            name?: string;
            /**
             * @description 휴대폰 시각(UTC, ISO-8601)
             * @example 2026-12-30T01:23:45Z
             */
            occurredAt?: string;
            /**
             * @description 정해진 낱말이나 번호
             * @example denied
             */
            value?: string;
        };
        BlockedMemberDto: {
            /** Format: date-time */
            blockedAt: string;
            /** Format: int64 */
            memberId: number;
            profileImageUrl: string;
            username: string;
        };
        CalendarDayDto: {
            /** Format: double */
            dailyAvgSyncRate: number | null;
            date: string;
            hasRecord: boolean;
        };
        CalendarMainResponseDto: {
            /** Format: int32 */
            consecutiveDays: number;
            /** Format: int32 */
            month: number;
            /** Format: int32 */
            monthlyExerciseDays: number;
            records: components["schemas"]["CalendarDayDto"][];
            /** Format: int32 */
            totalAvgSyncRate: number;
            /** Format: int32 */
            year: number;
        };
        /** @description 카테고리 등록 요청 */
        CategoryCreateDto: {
            /**
             * @description 카테고리 이름
             * @example 하체
             */
            name: string;
        };
        /** @description 카테고리 */
        CategoryResponseDto: {
            /**
             * Format: date-time
             * @description 등록일시
             */
            createdAt: string;
            /**
             * Format: int64
             * @description 카테고리 ID
             * @example 1
             */
            id: number;
            /**
             * @description 카테고리 이름
             * @example 하체
             */
            name: string;
        };
        /** @description 카테고리 수정 요청 */
        CategoryUpdateDto: {
            /**
             * @description 카테고리 이름
             * @example 하체
             */
            name: string;
        };
        CauseRow: {
            /**
             * @description null = 아직 안 고름
             * @enum {string|null}
             */
            cause: "USAGE" | "BUG" | "REQUEST" | "ACCOUNT" | "UNKNOWN" | null;
            /** Format: int64 */
            count: number;
            /**
             * Format: int64
             * @description 첫 답변까지 걸린 분의 중앙값. 답한 것이 없으면 null
             */
            firstAnswerMinutes: number | null;
            /**
             * Format: int64
             * @description 해결까지 걸린 분의 중앙값. 해결된 것이 없으면 null
             */
            resolveMinutes: number | null;
            /**
             * Format: int64
             * @description 아직 해결되지 않은 수
             */
            unresolved: number;
        };
        /** @description 응원 보내기 req dto */
        CheerRequestDto: {
            /**
             * @description 응원 문구 — 정형 칩 또는 직접 입력. 앞뒤 공백은 서버가 지운다 (1~100자)
             * @example 오늘도 힘내!
             */
            message: string;
        };
        ComparisonWithPreviousDto: {
            /** Format: int32 */
            caloriesDiff: number | null;
            /** Format: int32 */
            syncRateDiff: number | null;
            /** Format: int32 */
            workoutMinutesDiff: number;
        };
        /** @description 동의 한 건 */
        ConsentItemDto: {
            /**
             * @description 문서 종류
             * @example TERMS
             * @enum {string}
             */
            type: "TERMS" | "PRIVACY" | "HEALTH_INFO" | "COMMUNITY" | "USAGE_ANALYTICS";
            /**
             * @description 동의한 문서 버전 — 현재 버전과 같아야 한다
             * @example v1
             */
            version: string;
        };
        /** @description 동의 기록 요청 */
        ConsentRequestDto: {
            /** @description 동의한 항목들 */
            consents: components["schemas"]["ConsentItemDto"][];
        };
        /** @description 동의 현황 */
        ConsentStatusDto: {
            agreed: components["schemas"]["Agreed"][];
            current: {
                [key: string]: string;
            };
            enforced: boolean;
            missing: ("TERMS" | "PRIVACY" | "HEALTH_INFO" | "COMMUNITY" | "USAGE_ANALYTICS")[];
        };
        ConsistencyResponseDto: {
            /** Format: int32 */
            currentStreakDays: number;
            /** Format: int32 */
            missedDaysInLast4Weeks: number;
            sufficientData: boolean;
        };
        /** @description 그룹 생성 req dto */
        CreateGroupRequestDto: {
            /** @description 모임 소개 한 줄 (선택) */
            description?: string;
            /** @description 그룹 이름 */
            name: string;
        };
        /** @description 그룹 초대 req dto */
        CreateInvitationRequestDto: {
            /**
             * Format: int64
             * @description 초대할 회원 id
             */
            inviteeId: number;
        };
        DailyActivityResponseDto: {
            date: string;
            /** @description 그 날의 운동 메모 (없으면 null) */
            memo: string | null;
            /**
             * @description 그 날의 기분 (없으면 null)
             * @enum {string|null}
             */
            mood: "GREAT" | "GOOD" | "NORMAL" | "BAD" | "TERRIBLE" | null;
            sessions: components["schemas"]["ExerciseSessionDto"][];
            /** Format: int32 */
            totalWorkouts: number;
        };
        DailyLogAuditDto: {
            diffs: components["schemas"]["DerivedValueDiffDto"][];
            more: boolean;
        };
        DailyLogFixRequestDto: {
            days: components["schemas"]["DailyLogKey"][];
        };
        DailyLogKey: {
            /** Format: date */
            logDate: string;
            /** Format: int64 */
            memberId: number;
        };
        DailyLogRequestDto: {
            /** Format: date */
            logDate: string;
            memo?: string;
            /** @enum {string} */
            mood?: "GREAT" | "GOOD" | "NORMAL" | "BAD" | "TERRIBLE";
        };
        DailyLogSummaryDto: {
            dayOfWeek: string;
            today: boolean;
            /** Format: int32 */
            workoutMinutes: number;
        };
        /** @description 하루 */
        Day: {
            /**
             * Format: int32
             * @description 그날 COMPLETED 세션이 있는 현재 ACTIVE 멤버 수
             */
            attendedCount: number;
            /**
             * Format: date
             * @description 날짜
             */
            date: string;
        };
        DayOfWeekCount: {
            /** @enum {string} */
            dayOfWeek: "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY" | "SUNDAY";
            /** Format: int64 */
            sessionCount: number;
        };
        DerivedValueDiffDto: {
            fields: components["schemas"]["DerivedValueField"][];
            /** Format: date */
            logDate: string | null;
            /** Format: int64 */
            memberId: number;
            /** Format: int64 */
            sessionId: number | null;
        };
        DerivedValueField: {
            name: string;
            recomputed: string | null;
            stored: string | null;
        };
        DerivedValueFixResultDto: {
            /** Format: int32 */
            changed: number;
            /** Format: int32 */
            failed: number;
            /** Format: int32 */
            unchanged: number;
        };
        EndSessionRequestDto: {
            /**
             * Format: int32
             * @description 그중 일부러 버린 수(일시정지·종료 때 남은 것, AI 배정 전에 보낸 것)
             */
            framesDiscarded?: number;
            /**
             * Format: int32
             * @description 보내려고 만든 프레임 수
             */
            framesMade?: number;
            /**
             * Format: int32
             * @description 멈추거나 끝낼 때 보내던 중이라 닿았는지 모르는 수
             */
            framesUncertain?: number;
        };
        Event: {
            /** Format: date-time */
            at: string;
            detail: string | null;
            title: string;
        };
        /** @description 피드 글 응원 한 줄 */
        EventCheerDto: {
            /**
             * Format: int64
             * @description 응원 id — 신고(POST /reports, CHEER)의 targetId
             * @example 41
             */
            id: number;
            /**
             * Format: int64
             * @description 응원한 회원 id
             * @example 3
             */
            memberId: number;
            /**
             * @description 응원 문구
             * @example 😆 다음에 같이 운동하자
             */
            message: string;
            /**
             * @description 응원한 회원 닉네임
             * @example 채린
             */
            username: string;
        };
        /** @description 피드 글 응원 req dto */
        EventCheerRequestDto: {
            /**
             * @description 응원 문구 (1~100자, 앞뒤 공백은 서버가 지운다)
             * @example 😆 다음에 같이 운동하자
             */
            message: string;
        };
        /** @description 회원용 운동 종목 목록 항목 */
        ExerciseCatalogItemDto: {
            /** @description AI 분석 지원 여부. false 면 세션을 시작할 수 없다(W007) — 화면은 «준비 중» 으로 */
            analysisSupported: boolean;
            /**
             * Format: int64
             * @description 부위 카테고리 ID
             */
            categoryId: number;
            /**
             * @description 부위 카테고리 이름
             * @example LOWER
             */
            categoryName: string;
            /**
             * @description 종목 코드 — AI 분석기 키. null 이면 분석기가 없는 종목
             * @example SQUAT
             */
            code: string;
            /** @description 설명 */
            description: string;
            /**
             * Format: int32
             * @description 예상 운동시간(분)
             * @example 15
             */
            expectedDurationMinutes: number;
            /**
             * Format: int64
             * @description 운동 ID — POST /exercises/sessions 의 exerciseId
             * @example 1
             */
            id: number;
            /**
             * @description 운동명
             * @example 스쿼트
             */
            name: string;
            /** @description 대표 영상 URL */
            preferredUrl: string;
        };
        /** @description 운동 종목 등록 요청 */
        ExerciseCreateDto: {
            /**
             * Format: int64
             * @description 부위 카테고리 ID
             */
            categoryId: number;
            /**
             * @description 종목 코드 — AI 분석기 키(SQUAT·LUNGE·…). 분석기가 없는 종목은 생략(null). 대문자·숫자·밑줄 2~32자, 영문 시작
             * @example LUNGE
             */
            code?: string;
            /** @description 설명 */
            description?: string;
            /**
             * Format: int32
             * @description 예상 운동시간(분). 생략하면 엔티티 기본값(15)
             * @example 15
             */
            expectedDurationMinutes?: number;
            /**
             * @description 운동명
             * @example 데드리프트
             */
            name: string;
            /** @description 대표 영상 URL */
            preferredUrl?: string;
            /** @description 분석 대상 관절 (JSON 문자열). 형식이 JSON 이 아니면 400 */
            targetJoints?: string;
        };
        ExerciseSessionDto: {
            exerciseName: string;
            measured: boolean;
            measurementStatus: string;
            scoreAvailable: boolean;
            /** Format: int64 */
            sessionId: number;
            setSummary: string;
            /** Format: double */
            syncGoodThreshold: number;
            /** Format: double */
            syncRate: number;
            /** Format: double */
            syncWarnThreshold: number;
        };
        ExerciseSyncRateDto: {
            /** Format: int64 */
            exerciseId: number;
            name: string;
            setInfo: string;
            /** Format: double */
            syncRate: number;
        };
        /** @description 싱크로율 판정 기준 변경 결과 */
        ExerciseThresholdResponseDto: {
            /**
             * Format: int64
             * @description 운동 ID
             * @example 1
             */
            exerciseId: number;
            /**
             * Format: double
             * @description 정석 기준(이 점수 이상 = 정석)
             * @example 80
             */
            syncGoodThreshold: number;
            /**
             * Format: double
             * @description 위험 기준(이 점수 이상 = 교정 필요, 미만 = 위험)
             * @example 60
             */
            syncWarnThreshold: number;
        };
        /** @description 운동 종목 수정 요청 (보낸 필드만 갱신) */
        ExerciseUpdateDto: {
            /**
             * Format: int64
             * @description 부위 카테고리 ID. 생략하면 안 바뀐다
             */
            categoryId?: number;
            /**
             * @description 종목 코드. 생략하면 안 바뀐다. 분석이 켜진 종목은 바꿀 수 없다(W019)
             * @example LUNGE
             */
            code?: string;
            /** @description 설명. 생략하면 안 바뀌고, 빈 문자열이면 비운다 */
            description?: string;
            /**
             * Format: int32
             * @description 예상 운동시간(분)
             * @example 20
             */
            expectedDurationMinutes?: number;
            /**
             * @description 운동명. 생략하면 안 바뀐다
             * @example 데드리프트
             */
            name?: string;
            /** @description 대표 영상 URL. 생략하면 안 바뀌고, 빈 문자열이면 비운다 */
            preferredUrl?: string;
            /** @description 분석 대상 관절 (JSON 문자열). 형식이 JSON 이 아니면 400. 생략하면 안 바뀌고, 빈 문자열이면 비운다 */
            targetJoints?: string;
        };
        /** @description 운동세션 시작 res dto */
        ExercisesResponseDto: {
            /**
             * Format: int32
             * @description AI 워커 인덱스(0~N-1). POST /pose 호출 시 X-AI-Worker 헤더로 동봉할 것
             */
            aiWorkerIndex: number;
            /**
             * Format: int64
             * @description 운동 id
             */
            exerciseId: number;
            /**
             * Format: int64
             * @description 세션 id
             */
            sessionId: number;
            /** @description 세션 소유권 검증용 비밀값 (#187). POST /pose 에 동봉할 것. null이면 이 기능 배포 전 세션 */
            sessionNonce: string;
            /**
             * Format: date-time
             * @description 시작 시간
             */
            startTime: string;
            /**
             * @description 상태
             * @enum {string}
             */
            status: "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "FAILED";
            /**
             * Format: double
             * @description 정석 기준 — 싱크로율이 이 점수 이상이면 정석
             * @example 80
             */
            syncGoodThreshold: number;
            /**
             * Format: double
             * @description 위험 기준 — 이 점수 이상이면 교정 필요, 미만이면 위험
             * @example 60
             */
            syncWarnThreshold: number;
            /**
             * Format: int32
             * @description 세트당 목표 횟수 — 요청값 또는 추천 공식으로 확정된 값. 세션 도중 바뀌지 않는다
             * @example 12
             */
            targetRepsPerSet: number;
            /**
             * Format: int32
             * @description 목표 세트 수. null = 열린 세트
             * @example 3
             */
            targetSets: number;
        };
        FeedbackTemplateDto: {
            /** @enum {string} */
            feedbackType: "KNEE_OUT" | "KNEE_IN" | "HIP_LOW" | "HIP_HIGH" | "BACK_BENT" | "SHOULDER_TILT" | "ELBOW_BENT" | "HEAD_DOWN" | "TRUNK_FOLD" | "HEEL_LIFT";
            message: string;
            /** Format: int32 */
            priority: number;
        };
        Frame: {
            /** @description 랜드마크 JSON 배열 문자열 */
            jointCoordinates: string;
            /**
             * Format: double
             * @description 사이클 시작 기준 경과 초
             * @example 1.3
             */
            timestampSec: number;
        };
        GoalCreateRequestDto: {
            /** @enum {string} */
            goalType: "WEEKLY_SESSIONS" | "WEEKLY_MINUTES";
            /** Format: int32 */
            targetValue?: number;
        };
        GoalResponseDto: {
            /** Format: date-time */
            createdAt: string;
            /** Format: int32 */
            currentValue: number;
            /** @enum {string} */
            goalType: "WEEKLY_SESSIONS" | "WEEKLY_MINUTES";
            /** Format: int64 */
            id: number;
            /** @enum {string} */
            status: "IN_PROGRESS" | "ACHIEVED";
            /** Format: int32 */
            targetValue: number;
        };
        GoalUpdateRequestDto: {
            /** Format: int32 */
            targetValue?: number;
        };
        /** @description 모임 출석 캘린더 res dto */
        GroupAttendanceCalendarDto: {
            /**
             * Format: int32
             * @description 현재 ACTIVE 멤버 수 — 농도의 분모 (§3-E: 시점 멤버가 아니라 현재)
             */
            activeMemberCount: number;
            /** @description 그 달의 모든 날, 1일부터 */
            days: components["schemas"]["Day"][];
            /**
             * Format: int32
             * @description 월 (1~12)
             */
            month: number;
            /**
             * Format: int32
             * @description 연도
             */
            year: number;
        };
        /** @description 그룹 상세 res dto */
        GroupDetailResponseDto: {
            /**
             * Format: date-time
             * @description 생성 시각
             */
            createdAt: string;
            /** @description 모임 소개 한 줄 (선택) */
            description: string | null;
            /**
             * Format: int64
             * @description 그룹 id
             */
            id: number;
            /** @description 코드 참여용 초대 코드 (8자리). 멤버가 공유한다 */
            inviteCode: string;
            /** @description 멤버 목록 */
            members: components["schemas"]["GroupMemberResponseDto"][];
            /** @description 그룹 이름 */
            name: string;
        };
        /** @description 그룹 이벤트 res dto */
        GroupEventResponseDto: {
            /**
             * Format: int64
             * @description 그룹 id
             */
            groupId: number;
            /**
             * Format: date-time
             * @description 발생 시각
             */
            occurredAt: string;
            /** @description 이벤트 페이로드(JSON 문자열) */
            payload: string;
            /**
             * Format: int64
             * @description 발신자 회원 id (시스템 이벤트는 null)
             */
            senderId: number;
            /**
             * Format: int64
             * @description 그룹 내 시퀀스 번호
             */
            seq: number;
            /** @description 이벤트 타입 */
            type: string;
        };
        /** @description 모임 피드 res dto */
        GroupFeedResponseDto: {
            /** @description 최신순 항목 */
            items: components["schemas"]["Item"][];
            /**
             * Format: int64
             * @description 다음 페이지의 beforeSeq — 이 페이지가 size 만큼 찼을 때 마지막 항목의 seq, 아니면 null
             */
            nextBeforeSeq: number | null;
        };
        /** @description 그룹 멤버 res dto */
        GroupMemberResponseDto: {
            /**
             * Format: date-time
             * @description 가입 시각
             */
            joinedAt: string;
            /**
             * Format: int64
             * @description 회원 id
             */
            memberId: number;
            /**
             * @description 그룹 내 역할
             * @enum {string}
             */
            role: "OWNER" | "MEMBER";
            /**
             * @description 가입 상태
             * @enum {string}
             */
            status: "ACTIVE" | "LEFT";
            /** @description 닉네임 */
            username: string;
        };
        GroupMembership: {
            /** Format: int64 */
            groupId: number;
            name: string;
            /** @enum {string} */
            role: "OWNER" | "MEMBER";
        };
        /** @description 그룹 res dto */
        GroupResponseDto: {
            /**
             * Format: date-time
             * @description 생성 시각
             */
            createdAt: string;
            /**
             * Format: int64
             * @description 생성자 회원 id
             */
            createdById: number;
            /** @description 모임 소개 한 줄 (선택) */
            description: string | null;
            /**
             * Format: int64
             * @description 그룹 id
             */
            id: number;
            /** @description 코드 참여용 초대 코드 (8자리). 멤버가 공유한다 */
            inviteCode: string;
            /** @description 그룹 이름 */
            name: string;
        };
        InquiryAnswerRequestDto: {
            /** @description 답변(1000자). 이미 답했으면 덮어쓴다 */
            answer: string;
            /** @description 원인과 처리 상태. 없으면 지금 값을 그대로 둔다 */
            triage?: components["schemas"]["InquiryTriageDto"];
        };
        InquiryCauseStatsDto: {
            /** @description 많은 순 */
            causes: components["schemas"]["CauseRow"][];
            /** @description 문의가 이어진 GitHub 이슈. 많은 순 */
            issues: components["schemas"]["IssueRow"][];
            /** @example 2026-12 */
            month: string;
            /** Format: int64 */
            total: number;
        };
        InquiryCreateRequestDto: {
            /**
             * @description ACCOUNT · WORKOUT · BUG · SUGGESTION · OTHER
             * @enum {string}
             */
            category: "ACCOUNT" | "WORKOUT" | "BUG" | "SUGGESTION" | "OTHER";
            /** @description 문의 내용(1000자) */
            content: string;
            /** @description 기기 정보(#1507). 회원이 뺐거나 옛 앱이면 없다 */
            diagnostics?: components["schemas"]["InquiryDiagnostics"];
        };
        InquiryDiagnostics: {
            /** @example 1.0.0 */
            appVersion?: string | null;
            /** @example SM-S918N */
            device?: string | null;
            /** @description 마지막 서버 오류의 문의 번호 */
            errorId?: string | null;
            /** @description 모델을 고를 때 잰 초당 처리 장수 */
            fps?: number | null;
            network?: string | null;
            /** @example Android 14 */
            os?: string | null;
            /** @description 이 기기에 고른 관절 모델 */
            poseModel?: string | null;
        };
        InquiryDto: {
            /** @description 답변. 없으면 null(답변 대기) */
            answer: string | null;
            /** Format: date-time */
            answeredAt: string | null;
            /** @enum {string} */
            category: "ACCOUNT" | "WORKOUT" | "BUG" | "SUGGESTION" | "OTHER";
            content: string;
            /** Format: date-time */
            createdAt: string;
            /** Format: int64 */
            id: number;
            /** @description 아직 안 읽은 답변이 있다 */
            unread: boolean;
        };
        InquiryReadRequestDto: {
            /**
             * Format: date-time
             * @description 화면에 보인 답변 중 가장 늦은 answeredAt. 그 뒤에 달리거나 고쳐진 답변은 안 읽음으로 남는다
             */
            seenUntil: string;
        };
        InquiryTriageDto: {
            /**
             * @description USAGE · BUG · REQUEST · ACCOUNT · UNKNOWN
             * @enum {string}
             */
            cause: "USAGE" | "BUG" | "REQUEST" | "ACCOUNT" | "UNKNOWN";
            /**
             * Format: int32
             * @description 이어진 GitHub 이슈 번호
             */
            issueNumber?: number | null;
            /** @description 원인까지 해결됐는가. 버그는 답한 뒤에도 고쳐질 때까지 false 로 둔다 */
            resolved?: boolean;
        };
        IntensityTrendResponseDto: {
            sufficientData: boolean;
            weeklyTrend: components["schemas"]["WeeklyIntensity"][];
        };
        /** @description 그룹 초대 res dto */
        InvitationResponseDto: {
            /**
             * Format: date-time
             * @description 초대 생성 시각
             */
            createdAt: string;
            /**
             * Format: int64
             * @description 그룹 id
             */
            groupId: number;
            /** @description 그룹 이름 */
            groupName: string;
            /**
             * Format: int64
             * @description 초대 id
             */
            id: number;
            /**
             * Format: int64
             * @description 초대자 회원 id
             */
            inviterId: number;
            /**
             * @description 초대 상태
             * @enum {string}
             */
            status: "PENDING" | "ACCEPTED" | "DECLINED";
        };
        /** @description 초대 코드 res dto */
        InviteCodeResponseDto: {
            /** @description 코드 참여용 초대 코드 (8자리) */
            inviteCode: string;
        };
        IssueRow: {
            /** Format: int64 */
            count: number;
            /** Format: int32 */
            issueNumber: number;
        };
        /** @description 피드 항목 */
        Item: {
            /** @description 응원 한마디 — 오래된 순, 회원당 하나 */
            cheers: components["schemas"]["EventCheerDto"][];
            /**
             * Format: int64
             * @description 그룹 id
             */
            groupId: number;
            /**
             * Format: int64
             * @description 글 id — 신고(POST /reports, FEED_POST)의 targetId. seq 와 다르다(그룹마다 1부터 센다)
             */
            id: number;
            /**
             * Format: date-time
             * @description 발생 시각
             */
            occurredAt: string;
            /** @description 이벤트 페이로드(JSON 문자열) */
            payload: string;
            /** @description 리액션 개수·내 리액션 */
            reactionSummary: components["schemas"]["ReactionSummaryDto"];
            /**
             * Format: int64
             * @description 발신자 회원 id (시스템 이벤트는 null)
             */
            senderId: number | null;
            /**
             * Format: int64
             * @description 그룹 내 시퀀스 번호 — 리액션 경로의 {seq}
             */
            seq: number;
            /** @description 이벤트 타입 (SESSION_COMPLETED, MEMBER_JOINED, …) */
            type: string;
        };
        /** @description 하루 치 결과. 여러 번 돌았으면 성공이 있으면 성공, 없으면 마지막 실행 */
        JobDay: {
            /**
             * Format: int64
             * @description 처리하거나 찾은 건수
             */
            affectedCount: number | null;
            /**
             * Format: int32
             * @description 그날 치로 돌린 횟수
             */
            attempts: number;
            /** Format: date */
            date: string;
            /** @description 실패한 예외 종류 */
            error: string | null;
            /** Format: date-time */
            finishedAt: string | null;
            /** Format: date-time */
            startedAt: string | null;
            /** @enum {string} */
            status: "SUCCESS" | "FAILED" | "RUNNING" | "ABANDONED" | "MISSED" | "WAITING" | "UNKNOWN";
        };
        /** @description 코드로 모임 참여 req dto */
        JoinGroupRequestDto: {
            /** @description 초대 코드 (8자리). 대소문자·앞뒤 공백은 서버가 정규화한다 */
            inviteCode: string;
        };
        /** @description 로그인 req dto */
        LoginRequestDto: {
            /** @description email */
            email: string;
            /** @description PASSWORD */
            password: string;
        };
        /** @description 로그인 res dto (토큰 포함) */
        LoginResponseDto: {
            /**
             * @description 액세스 토큰 (API 요청 시 Authorization 헤더에 Bearer로 포함)
             * @example eyJhbGciOiJIUzI1NiJ9...
             */
            accessToken: string;
            /**
             * @description 리프레시 토큰 (액세스 토큰 만료 시 재발급용)
             * @example eyJhbGciOiJIUzI1NiJ9...
             */
            refreshToken: string;
            /**
             * @description 사용자 권한 — 로그인·재발급 모두 회원 엔티티에서 채워 항상 있다
             * @example USER
             * @enum {string}
             */
            role: "USER" | "ADMIN" | "TRAINER";
        };
        LostRep: {
            /** Format: int32 */
            repNumber: number;
            /** @enum {string} */
            stage: "PHONE_TO_AI" | "AI_TO_BACKEND" | "BACKEND_TO_DB" | "UNKNOWN";
        };
        LostSession: {
            /** Format: date-time */
            comparedAt: string;
            /**
             * Format: int32
             * @description 휴대폰→AI 에서 잃은 프레임. null = 모름
             */
            framesLost: number | null;
            /** Format: int32 */
            framesMade: number | null;
            lostReps: components["schemas"]["LostRep"][];
            /** Format: int32 */
            repsCounted: number;
            /** Format: int32 */
            repsSaved: number;
            /** Format: int64 */
            sessionId: number;
        };
        LungeDepthAnalysisDto: {
            /** @enum {string} */
            depthGrade: "EXCELLENT" | "GOOD" | "FAIR" | "NEEDS_WORK" | "POOR";
            /** Format: int32 */
            depthScore: number;
            /** Format: double */
            leftAvgKneeAngle: number | null;
            narrative: string[];
            repDepths: components["schemas"]["LungeRepDepthDto"][];
            /** Format: double */
            rightAvgKneeAngle: number | null;
        };
        LungeRepDepthDto: {
            /** Format: int32 */
            depthScore: number;
            /** Format: double */
            minKneeAngle: number;
            /** Format: int32 */
            repNumber: number;
            /** @enum {string|null} */
            side: "left" | "right" | null;
            timeStamp: string;
        };
        LungeStepLengthAnalysisDto: {
            narrative: string[];
            repStepLengths: components["schemas"]["RepStepLengthDto"][];
            /** @enum {string} */
            stepGrade: "EXCELLENT" | "GOOD" | "FAIR" | "NEEDS_WORK" | "POOR";
            /** Format: int32 */
            stepScore: number;
        };
        Member: {
            /** Format: date-time */
            joinedAt: string;
            /** Format: int64 */
            memberId: number;
            /** @enum {string} */
            role: "OWNER" | "MEMBER";
            /** @enum {string} */
            status: "ACTIVE" | "LEFT";
            username: string;
        };
        /** @description 구성원/친구 출석 상태 res dto */
        MemberAttendanceStatusDto: {
            /** @description 오늘 COMPLETED 세션이 있는가 */
            attendedToday: boolean;
            /**
             * Format: int64
             * @description 회원 id
             */
            memberId: number;
            /** @description 프로필 이미지 URL (없으면 null) */
            profileImageUrl: string | null;
            /**
             * Format: int32
             * @description 연속 출석 일수 (오늘 또는 어제까지 이어진 것, 없으면 0)
             */
            streak: number;
            /** @description 닉네임 */
            username: string;
        };
        /** @description 회원가입 req dto */
        MemberRequestDto: {
            /**
             * Format: date
             * @description 생년월일. 만 14세 이상인지 확인한 뒤 버린다(저장하지 않음)
             * @example 2000-01-31
             */
            birthDate: string;
            /** @description 가입 시 동의한 문서들(이용약관·개인정보 필수 — 서버가 강제할 때) */
            consents?: components["schemas"]["ConsentItemDto"][];
            /**
             * Format: email
             * @description Email
             */
            email: string;
            /** @description PASSWORD */
            password: string;
            /**
             * @description 성별
             * @example MALE
             * @enum {string}
             */
            sex: "MALE" | "FEMALE" | "NONE";
            /**
             * @description 사용자 아이디 (화면 표시용 고유 식별자)
             * @example shadow_fit_01
             */
            username: string;
        };
        ModerationActionDto: {
            /** @enum {string} */
            action: "REMOVE_CONTENT" | "RESTORE_CONTENT" | "DISMISS_REPORT" | "SUSPEND" | "UNSUSPEND";
            adminEmail: string;
            /** Format: date-time */
            createdAt: string;
            /** Format: int64 */
            id: number;
            reason: string;
            /** Format: int64 */
            targetId: number;
            /** @enum {string} */
            targetType: "FEED_POST" | "CHEER" | "MEMBER";
        };
        ModerationRequestDto: {
            /** @description 조치 사유(선택, 300자) */
            reason?: string;
        };
        /** @description 내 출석·스트릭 카드 res dto */
        MyAttendanceResponseDto: {
            /** @description 오늘 COMPLETED 세션이 있는가 */
            attendedToday: boolean;
            /**
             * Format: int32
             * @description 현재 연속 출석 일수 — 오늘 또는 어제까지 이어진 것. 없으면 0
             */
            currentStreak: number;
            /**
             * Format: date
             * @description 현재 연속 구간의 첫날. currentStreak 이 0 이면 null
             */
            currentStreakStart: string;
            /**
             * Format: int32
             * @description 전 기간 최장 연속 출석 일수. 기록 없으면 0
             */
            longestStreak: number;
            /**
             * Format: date
             * @description 최장 구간의 마지막 날. longestStreak 이 0 이면 null
             */
            longestStreakEnd: string;
            /**
             * Format: date
             * @description 최장 구간의 첫날 — 동률이면 가장 최근 구간. longestStreak 이 0 이면 null
             */
            longestStreakStart: string;
            /** @description 이번 주 월~일 7개 고정 — 오늘 이후의 날은 attended=false */
            thisWeek: components["schemas"]["Day"][];
            /**
             * Format: date
             * @description 서버 기준 오늘(Asia/Seoul) — 기기 시계와 어긋날 때 «오늘»이 어느 날인지
             */
            today: string;
        };
        NextSessionRecommendationResponseDto: {
            /** Format: int32 */
            difficultyLevel: number;
            reason: string;
            /** Format: int32 */
            restTimeSec: number;
            /** Format: int32 */
            targetReps: number;
            targetSyncRate: number;
        };
        NoticeDto: {
            content: string;
            /** Format: int64 */
            id: number;
            pinned: boolean;
            /** Format: date-time */
            publishedAt: string;
            title: string;
        };
        NoticeSaveRequestDto: {
            content: string;
            /** @description 목록 맨 위에 둔다 */
            pinned: boolean;
            /** @description true 면 회원에게 보인다. false 면 초안으로 두거나 내린다 */
            published: boolean;
            title: string;
        };
        /** @description 알림 res dto */
        NotificationDto: {
            /**
             * Format: date-time
             * @description 생성 시각
             */
            createdAt: string;
            /**
             * Format: int64
             * @description 알림 id
             */
            id: number;
            /** @description 응원 본문 (CHEER). 재촉(NUDGE)은 null */
            message: string | null;
            /** @description 읽었는가 */
            read: boolean;
            /**
             * Format: date-time
             * @description 읽은 시각 (안 읽었으면 null)
             */
            readAt: string | null;
            /**
             * Format: int64
             * @description 보낸 회원 id (탈퇴했으면 null)
             */
            senderId: number | null;
            /** @description 보낸 회원 프로필 이미지 URL (없거나 탈퇴했으면 null) */
            senderProfileImageUrl: string | null;
            /** @description 보낸 회원 닉네임 (탈퇴했으면 null) */
            senderUsername: string | null;
            /**
             * Format: date
             * @description 하루 1회 판정 날짜 (서버 기준)
             */
            targetDate: string;
            /**
             * @description 종류
             * @enum {string}
             */
            type: "NUDGE" | "CHEER";
        };
        /** @description 온보딩 멤버 정보 조회 res dto */
        OnboardingDto: {
            /**
             * Format: double
             * @description 신장 (cm)
             * @example 178.5
             */
            height: number | null;
            /**
             * Format: int64
             * @description 시스템 고유 번호 (PK)
             * @example 1
             */
            id: number;
            /** @description 온보딩을 마친 적이 있는가. 건강정보 동의를 거둬 키·몸무게가 비어도 true 다 */
            onboardingCompleted: boolean;
            /**
             * @description 선택한 기준 영상 유튜브 URL
             * @example https://www.youtube.com/watch?v=q6hBSSis_60
             */
            preferredUrl: string | null;
            /**
             * @description 선택한 운동 페르소나
             * @example DIET
             * @enum {string}
             */
            selectedPersona: "BEGINNER" | "ADVANCED" | "DIET" | "REHAB";
            /**
             * @description 사용자 계정 아이디 (표시용)
             * @example shadow_runner
             */
            username: string;
            /**
             * Format: double
             * @description 체중 (kg)
             * @example 72.3
             */
            weight: number | null;
            /**
             * @description 현재 운동 숙련도. 온보딩 전이거나 건강정보 동의를 거뒀으면 null
             * @example BEGINNER
             * @enum {string|null}
             */
            workoutLevel: "STARTER" | "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "EXPERT" | null;
        };
        /** @description 온보딩 멤버 정보 수정 req dto */
        OnboardingRequestDto: {
            /**
             * Format: double
             * @description 키 (cm 단위)
             * @example 180
             */
            height?: number;
            /**
             * @description 선택한 스쿼트 기준 영상 URL
             * @example https://www.youtube.com/watch?v=q6hBSSis_60
             */
            preferredUrl?: string;
            /**
             * @description 목표 페르소나 설정
             * @example ADVANCED
             * @enum {string}
             */
            selectedPersona?: "BEGINNER" | "ADVANCED" | "DIET" | "REHAB";
            /**
             * Format: double
             * @description 몸무게 (kg 단위)
             * @example 75.5
             */
            weight?: number;
            /**
             * @description 나의 운동 레벨
             * @example STARTER
             * @enum {string}
             */
            workoutLevel?: "STARTER" | "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "EXPERT";
        };
        /** @description 페이징 목록 응답 */
        PageResponseAdminChangeDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["AdminChangeDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseAdminExerciseListItemDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["AdminExerciseListItemDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseAdminFeedPostDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["AdminFeedPostDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseAdminGroupListItemDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["AdminGroupListItemDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseAdminInquiryDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["AdminInquiryDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseAdminMemberListItemDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["AdminMemberListItemDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseAdminNoticeDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["AdminNoticeDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseAdminOutboxFailedDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["AdminOutboxFailedDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseAdminReportTargetDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["AdminReportTargetDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseAdminSessionListItemDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["AdminSessionListItemDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseAdminVerdictReportDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["AdminVerdictReportDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseModerationActionDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["ModerationActionDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 페이징 목록 응답 */
        PageResponseNotificationDto: {
            /** @description 현재 페이지 내용 */
            content: components["schemas"]["NotificationDto"][];
            /**
             * Format: int32
             * @description 현재 페이지 번호 (0부터)
             * @example 0
             */
            page: number;
            /**
             * Format: int32
             * @description 페이지 크기
             * @example 20
             */
            size: number;
            /**
             * Format: int64
             * @description 조건에 맞는 전체 건수
             * @example 1234
             */
            totalElements: number;
            /**
             * Format: int32
             * @description 전체 페이지 수
             * @example 62
             */
            totalPages: number;
        };
        /** @description 메일로 받은 코드로 비밀번호 바꾸기 */
        PasswordResetConfirmDto: {
            /**
             * @description 메일로 받은 숫자 6자리
             * @example 012345
             */
            code: string;
            /** @description 코드를 요청한 이메일 */
            email: string;
            /** @description 새 비밀번호 */
            newPassword: string;
        };
        /** @description 비밀번호 재설정 코드 요청 */
        PasswordResetRequestDto: {
            /**
             * Format: email
             * @description 가입한 이메일
             */
            email: string;
        };
        PeriodicityResponseDto: {
            byDayOfWeek: components["schemas"]["DayOfWeekCount"][];
            byTimeOfDay: components["schemas"]["TimeOfDayCount"][];
            sufficientData: boolean;
        };
        /** @description 푸시 토큰 등록 req dto */
        PushTokenRegisterRequestDto: {
            /**
             * @description IOS | ANDROID
             * @enum {string}
             */
            platform: "IOS" | "ANDROID";
            /** @description ExponentPushToken[...] 또는 ExpoPushToken[...] */
            token: string;
        };
        /** @description 푸시 토큰 등록 res dto */
        PushTokenResponseDto: {
            /**
             * Format: date-time
             * @description 처음 등록된 때
             */
            createdAt: string;
            /** Format: int64 */
            id: number;
            /** @enum {string} */
            platform: "IOS" | "ANDROID";
            token: string;
            /**
             * Format: date-time
             * @description 마지막으로 등록(갱신)된 때 — 첫 등록이면 null
             */
            updatedAt: string;
        };
        /** @description 리액션 요약 res dto */
        ReactionSummaryDto: {
            /** @description 요청자가 누른 종류 */
            myReactions: ("HEART" | "FIRE")[];
            /**
             * @description 종류별 개수. 모든 종류의 키가 있다(0 포함)
             * @example {
             *       "FIRE": 1,
             *       "HEART": 3
             *     }
             */
            reactions: {
                [key: string]: number;
            };
        };
        /** @description 세션 재부착 res dto */
        ReattachSessionResponseDto: {
            /**
             * Format: int32
             * @description AI 워커 인덱스. POST /pose 의 X-AI-Worker 헤더에 그대로 실을 것
             */
            aiWorkerIndex: number;
            /** @description AI 상태가 이미 살아있어 복원이 불필요했는지 여부 */
            alreadyActive: boolean;
            /** @description 분석기 내부 상태가 리셋됐는지 여부 (true면 잠시 자세 판정이 흔들릴 수 있음) */
            analyzerStateReset: boolean;
            /** @description 클라가 그대로 노출해도 되는 안내 문구 */
            message: string;
            /**
             * Format: int32
             * @description 저장된 미인정 시도 수 (이어하기 화면의 미인정 카운터 시작값)
             * @example 2
             */
            restoredRejectedCount: number;
            /**
             * Format: int32
             * @description 복원된 rep 수 (여기서부터 이어서 셈)
             */
            restoredRepCount: number;
            /**
             * Format: int64
             * @description 재부착된 세션 id
             */
            sessionId: number;
            /** @description 세션 소유권 검증용 비밀값 (#187). POST /pose 에 동봉할 것. null이면 이 기능 배포 전 세션 */
            sessionNonce: string;
            /**
             * Format: double
             * @description 정석 기준 — 싱크로율이 이 점수 이상이면 정석
             * @example 80
             */
            syncGoodThreshold: number;
            /**
             * Format: double
             * @description 위험 기준 — 이 점수 이상이면 교정 필요, 미만이면 위험
             * @example 60
             */
            syncWarnThreshold: number;
        };
        RecentSession: {
            avgSyncRate: number;
            exerciseName: string;
            /** Format: int64 */
            id: number;
            /** Format: date-time */
            startTime: string;
            /** @enum {string} */
            status: "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "FAILED";
            /** Format: int32 */
            totalReps: number;
        };
        RecordAnswerDto: {
            /** @description 답 또는 답하지 않는 이유 */
            answer: string;
            /** @description 기록으로 답했으면 true, 답하지 않는 질문이면 false */
            answered: boolean;
        };
        RecordQuestionRequestDto: {
            question: string;
        };
        RecordQuestionStatusDto: {
            /** @description false 면 앱이 입구를 숨긴다 */
            enabled: boolean;
        };
        /** @description 토큰 재발급 req dto */
        ReissueRequestDto: {
            /** @description 발급받은 리프레시 토큰 */
            refreshToken: string;
        };
        RepDepthDto: {
            /** Format: int32 */
            attemptNumber: number | null;
            counted: boolean;
            /** Format: int32 */
            depthScore: number;
            /** Format: double */
            minKneeAngle: number;
            /** Format: int32 */
            repNumber: number | null;
            timeStamp: string;
        };
        RepStepLengthDto: {
            /** Format: int32 */
            repNumber: number;
            /** Format: double */
            staggerRatio: number;
            /** Format: int32 */
            stepScore: number;
            timeStamp: string;
        };
        RepSyncRateDto: {
            /** Format: int32 */
            attemptNumber: number | null;
            counted: boolean;
            /** @enum {string|null} */
            rejectReason: "DEPTH_NOT_CONFIRMED" | "SPLIT_STANCE" | null;
            /** Format: int32 */
            repNumber: number | null;
            /** Format: double */
            syncRate: number;
            timeStamp: string;
            /** Format: double */
            timestampSec: number | null;
        };
        RepTrunkLeanDto: {
            /** Format: int32 */
            attemptNumber: number | null;
            /** Format: double */
            avgTiltDeg: number;
            counted: boolean;
            /** Format: int32 */
            repNumber: number | null;
            /** Format: int32 */
            tiltScore: number;
            timeStamp: string;
        };
        ReportRequestDto: {
            /** @description 자세한 내용(선택, 300자) */
            detail?: string;
            /**
             * @description SPAM · ABUSE · SEXUAL · HATE · PRIVACY · OTHER
             * @enum {string}
             */
            reason: "SPAM" | "ABUSE" | "SEXUAL" | "HATE" | "PRIVACY" | "OTHER";
            /**
             * Format: int64
             * @description 대상 id
             */
            targetId: number;
            /**
             * @description FEED_POST(피드 글 id) · CHEER(응원 id) · MEMBER(회원 id)
             * @enum {string}
             */
            targetType: "FEED_POST" | "CHEER" | "MEMBER";
        };
        SessionFeedbackEventDto: {
            /** @enum {string} */
            feedbackType: "KNEE_OUT" | "KNEE_IN" | "HIP_LOW" | "HIP_HIGH" | "BACK_BENT" | "SHOULDER_TILT" | "ELBOW_BENT" | "HEAD_DOWN" | "TRUNK_FOLD" | "HEEL_LIFT";
            /** Format: int64 */
            id: number;
            /** Format: date-time */
            occurredAt: string;
            syncRateAtTrigger: number | null;
        };
        SessionFeedbackSummaryDto: {
            byType: components["schemas"]["TypeBucket"][];
            /** Format: int64 */
            sessionId: number;
            /** Format: int64 */
            totalCount: number;
        };
        SessionReportResponseDto: {
            aiSafetyReport: string | null;
            /** Format: int32 */
            avgSyncRate: number;
            /** Format: int32 */
            caloriesBurned: number | null;
            comparisonWithPrevious: components["schemas"]["ComparisonWithPreviousDto"];
            completedWithoutAi: boolean;
            lungeDepthAnalysis: components["schemas"]["LungeDepthAnalysisDto"];
            lungeStepLengthAnalysis: components["schemas"]["LungeStepLengthAnalysisDto"];
            lungeTrunkLeanAnalysis: components["schemas"]["TrunkLeanAnalysisDto"];
            measurementStatus: string | null;
            /** Format: int32 */
            rejectedReps: number;
            rejectedRepsByReason: {
                [key: string]: number;
            } | null;
            repTrend: components["schemas"]["RepSyncRateDto"][];
            scoreAvailable: boolean;
            /** Format: int64 */
            sessionId: number;
            sets: components["schemas"]["SessionSetDto"][];
            squatDepthAnalysis: components["schemas"]["SquatDepthAnalysisDto"];
            squatTrunkLeanAnalysis: components["schemas"]["TrunkLeanAnalysisDto"];
            /** Format: date-time */
            startTime: string;
            /** Format: double */
            syncGoodThreshold: number | null;
            syncRateDetails: components["schemas"]["ExerciseSyncRateDto"][];
            /** Format: double */
            syncWarnThreshold: number | null;
            /** Format: int32 */
            totalReps: number;
            /** Format: int32 */
            workoutMinutes: number;
            worstSection: components["schemas"]["WorstSectionDto"];
        };
        /** @description 세트별 요약 */
        SessionSetDto: {
            /**
             * Format: double
             * @description rep 가중 평균 싱크로율. 횟수만 세는 종목(채점 없음)은 null
             * @example 78.5
             */
            avgSyncRate: number | null;
            /**
             * Format: double
             * @description 세트 끝 — 첫 프레임 기준 경과 초
             * @example 58.9
             */
            endedSec: number;
            /**
             * Format: int32
             * @description 이 세트의 횟수. 마지막 세트만 목표 미달일 수 있다
             * @example 12
             */
            reps: number;
            /**
             * Format: int32
             * @description 세트 번호(1-based)
             * @example 2
             */
            setNo: number;
            /**
             * Format: double
             * @description 세트 시작 — 첫 프레임 기준 경과 초
             * @example 12.3
             */
            startedSec: number;
        };
        SessionValueAuditDto: {
            diffs: components["schemas"]["DerivedValueDiffDto"][];
            /** Format: int64 */
            nextAfterId: number | null;
            /** Format: date */
            rawSince: string;
            /** Format: int32 */
            scanned: number;
            /** Format: int32 */
            uncheckable: number;
        };
        SessionValueFixRequestDto: {
            sessionIds: number[];
        };
        SignupResponseDto: {
            username: string;
        };
        /** @description 비밀번호 계정에 소셜 수단 연결 req */
        SocialLinkRequestDto: {
            password: string;
            /** @enum {string} */
            provider: "GOOGLE" | "KAKAO" | "APPLE";
            token: string;
        };
        /** @description 소셜 로그인 req */
        SocialLoginRequestDto: {
            /** @enum {string} */
            provider: "GOOGLE" | "KAKAO" | "APPLE";
            /** @description 구글·Apple 은 ID 토큰, 카카오는 액세스 토큰 */
            token: string;
        };
        /** @description 소셜 로그인 res */
        SocialLoginResponseDto: {
            /** @description LOGGED_IN 일 때만 */
            accessToken: string;
            /** @description 계정 이메일. 앱이 /member/onboarding/{email} 같은 경로에 쓴다 */
            email: string;
            /** @description LINK_REQUIRED 일 때만 — false 면 비밀번호가 없어 linkedProviders 로 로그인해야 한다 */
            hasPassword: boolean;
            /** @description LINK_REQUIRED 일 때만 — 이미 연결된 수단 */
            linkedProviders: ("GOOGLE" | "KAKAO" | "APPLE")[];
            /** @description LOGGED_IN 일 때만 */
            refreshToken: string;
            /**
             * @description LOGGED_IN 일 때만
             * @enum {string}
             */
            role: "USER" | "ADMIN" | "TRAINER";
            /** @enum {string} */
            status: "LOGGED_IN" | "SIGNUP_REQUIRED" | "LINK_REQUIRED";
        };
        /** @description 소셜 첫 가입 req — 이메일은 보내지 않는다(토큰에서 읽는다) */
        SocialSignupRequestDto: {
            /**
             * Format: date
             * @description 만 14세 확인에만 쓰고 저장하지 않는다
             */
            birthDate: string;
            consents?: components["schemas"]["ConsentItemDto"][];
            /** @enum {string} */
            provider: "GOOGLE" | "KAKAO" | "APPLE";
            /** @enum {string} */
            sex?: "MALE" | "FEMALE" | "NONE";
            token: string;
            username: string;
        };
        SquatDepthAnalysisDto: {
            /** @enum {string} */
            depthGrade: "EXCELLENT" | "GOOD" | "FAIR" | "NEEDS_WORK" | "POOR";
            /** @enum {string} */
            depthMode: "FULL" | "HALF";
            /** Format: int32 */
            depthScore: number;
            narrative: string[];
            repDepths: components["schemas"]["RepDepthDto"][];
            /** Format: double */
            targetKneeDeg: number | null;
        };
        SseEmitter: {
            /** Format: int64 */
            timeout: number;
        };
        StageCount: {
            /** Format: int64 */
            attempts: number;
            /** @enum {string} */
            stage: "OPENED" | "PERMISSION_STOPPED" | "PERMISSION_GRANTED" | "DEVICE_UNSUPPORTED" | "START_PRESSED" | "HEALTH_NOTICE_CANCELLED" | "CAMERA_CHECK_CANCELLED" | "CAMERA_CHECK_DONE" | "SESSION_START_FAILED" | "SESSION_STARTED" | "FIRST_REP";
        };
        /** @description 싱크로율 판정 기준 변경 */
        ThresholdUpdateDto: {
            /**
             * @description 정석 기준 — 이 점수 이상이면 정석
             * @example 80
             */
            good: number;
            /**
             * @description 위험 기준 — 이 점수 이상이면 교정 필요, 미만이면 위험
             * @example 60
             */
            warn: number;
        };
        TimeOfDayCount: {
            /** @enum {string} */
            bucket: "MORNING" | "AFTERNOON" | "EVENING" | "NIGHT";
            /** Format: int64 */
            sessionCount: number;
        };
        /** @description 그룹장 양도 req dto */
        TransferOwnershipRequestDto: {
            /**
             * Format: int64
             * @description 새 그룹장이 될 회원 id — 이 모임의 ACTIVE 멤버여야 한다
             */
            memberId: number;
        };
        TrunkLeanAnalysisDto: {
            narrative: string[];
            repTrunkLeans: components["schemas"]["RepTrunkLeanDto"][];
            /** @enum {string} */
            tiltGrade: "EXCELLENT" | "GOOD" | "FAIR" | "NEEDS_WORK" | "POOR";
            /** Format: int32 */
            tiltScore: number;
        };
        TtsPreferenceDto: {
            ttsEnabled: boolean;
            ttsSpeed: number;
        };
        TtsPreferenceUpdateDto: {
            ttsEnabled?: boolean;
            ttsSpeed?: number;
        };
        TypeBucket: {
            avgSyncRate: number;
            /** Format: int64 */
            count: number;
            /** @enum {string} */
            feedbackType: "KNEE_OUT" | "KNEE_IN" | "HIP_LOW" | "HIP_HIGH" | "BACK_BENT" | "SHOULDER_TILT" | "ELBOW_BENT" | "HEAD_DOWN" | "TRUNK_FOLD" | "HEEL_LIFT";
            maxSyncRate: number;
            minSyncRate: number;
        };
        UnreadAnswerCountDto: {
            /** Format: int64 */
            count: number;
        };
        VerdictLabelExportDto: {
            /**
             * Format: int32
             * @description 들어간 회차 수
             */
            count: number;
            /** @description labels.csv 내용 — 사람이 확인한 정답 */
            labels: string;
            /** @description results.csv 내용 — 신고할 때의 AI 판정 */
            results: string;
        };
        VerdictReportDto: {
            counted: boolean;
            /** @enum {string} */
            reason: "SCORE_TOO_LOW" | "SCORE_TOO_HIGH" | "WRONG_FEEDBACK" | "NOT_A_REP" | "SHOULD_COUNT";
            /** Format: int32 */
            repNo: number;
            /** @description 관리자가 확인했다 — 이유를 더 바꿀 수 없다 */
            reviewed: boolean;
        };
        VerdictReportRequestDto: {
            /** @description 인정 회차면 true, 미인정 시도면 false */
            counted: boolean;
            /**
             * @description SHOULD_COUNT 는 미인정 시도에만, 나머지는 인정 회차에만
             * @enum {string}
             */
            reason: "SCORE_TOO_LOW" | "SCORE_TOO_HIGH" | "WRONG_FEEDBACK" | "NOT_A_REP" | "SHOULD_COUNT";
            /**
             * Format: int32
             * @description counted 면 repNumber, 아니면 attemptNumber
             */
            repNo: number;
        };
        VerdictReviewRequestDto: {
            /**
             * @description GOOD · BAD · NOT_A_REP · UNKNOWN(알 수 없음, 라벨에서 뺀다)
             * @enum {string}
             */
            truth: "GOOD" | "BAD" | "NOT_A_REP" | "UNKNOWN";
        };
        /** @description 운동세션 시작 req dto(앱->스프링) */
        VideoRequestDto: {
            /**
             * @description 스쿼트 깊이 모드 (FULL/HALF, 생략 시 FULL)
             * @enum {string}
             */
            depthMode?: "FULL" | "HALF";
            /**
             * Format: int64
             * @description 운동 ID
             */
            exerciseId: number;
            /**
             * @description 입력 방식. 앱은 DEVICE(기기가 찾은 관절 좌표)를 보낸다. SERVER(사진)는 2026-12-20 에 삭제된 방식으로, 구버전 앱의 요청을 받기 위해서만 남아 있다
             * @example DEVICE
             * @enum {string}
             */
            inputSource?: "DEVICE" | "SERVER";
            /**
             * Format: int32
             * @description 세트당 목표 횟수. 생략하면 추천 공식(페르소나·레벨)
             * @example 12
             */
            targetRepsPerSet?: number;
            /**
             * Format: int32
             * @description 목표 세트 수. 생략하면 열린 세트
             * @example 3
             */
            targetSets?: number;
        };
        WeeklyActivityResponseDto: {
            dailyLogs: components["schemas"]["DailyLogSummaryDto"][];
            dateRange: string;
            summary: components["schemas"]["WeeklySummaryResponseDto"];
            todayDetails: components["schemas"]["ExerciseSessionDto"][];
            /** Format: int32 */
            totalCalories: number;
            /** Format: int32 */
            totalMinutes: number;
            /** Format: int32 */
            totalWorkouts: number;
        };
        WeeklyIntensity: {
            avgSyncRate: number;
            /** Format: int32 */
            totalMinutes: number;
            /** Format: date */
            weekStart: string;
        };
        WeeklyReportResponseDto: {
            /** Format: date-time */
            aiGeneratedAt: string;
            aiSummary: string;
            /** @enum {string} */
            aiSummarySource: "PENDING" | "LLM" | "TEMPLATE_FALLBACK";
            /** Format: date */
            periodEnd: string;
            /** Format: date */
            periodStart: string;
            summary: components["schemas"]["WeeklySummaryResponseDto"];
        };
        WeeklySummaryResponseDto: {
            lastWeek: components["schemas"]["WeeklyTotalsDto"];
            /** Format: date */
            periodEnd: string;
            /** Format: date */
            periodStart: string;
            sentences: string[];
            thisWeek: components["schemas"]["WeeklyTotalsDto"];
        };
        WeeklyTotalsDto: {
            /** Format: int64 */
            activeDays: number;
            empty: boolean;
            repWeightedSyncRate: number;
            sessionWeightedSyncRate: number;
            /** Format: int64 */
            sessions: number;
            /** Format: int64 */
            totalReps: number;
        };
        WorstSectionDto: {
            exerciseName: string;
            jointCoordinates: string | null;
            /** Format: int64 */
            poseDataId: number;
            reason: string;
            /** Format: int32 */
            repNumber: number;
            timeStamp: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    listCategories: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["CategoryResponseDto"][];
                };
            };
        };
    };
    createCategory: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CategoryCreateDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["CategoryResponseDto"];
                };
            };
        };
    };
    deleteCategory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                categoryId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    updateCategory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                categoryId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CategoryUpdateDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["CategoryResponseDto"];
                };
            };
        };
    };
    list_6: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseAdminChangeDto"];
                };
            };
        };
    };
    writeReason: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AdminChangeReasonDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    recent: {
        parameters: {
            query?: {
                days?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminDailyJobDto"][];
                };
            };
        };
    };
    dailyLogs: {
        parameters: {
            query: {
                from: string;
                to: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["DailyLogAuditDto"];
                };
            };
        };
    };
    fixDailyLogs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DailyLogFixRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["DerivedValueFixResultDto"];
                };
            };
        };
    };
    sessions: {
        parameters: {
            query?: {
                afterId?: number;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["SessionValueAuditDto"];
                };
            };
        };
    };
    fixSessions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SessionValueFixRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["DerivedValueFixResultDto"];
                };
            };
        };
    };
    searchExercises: {
        parameters: {
            query: {
                condition: components["schemas"]["AdminExerciseSearchCondition"];
                /** @description 정렬 키 (기본 CREATED_AT) */
                sort?: "CREATED_AT" | "NAME";
                /** @description 오름차순 여부. 기본은 false(최신순) */
                asc?: boolean;
                /** @description 페이지 번호 (0부터) */
                page?: number;
                /** @description 페이지 크기 (최대 100) */
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseAdminExerciseListItemDto"];
                };
            };
        };
    };
    createExercise: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExerciseCreateDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminExerciseDetailDto"];
                };
            };
        };
    };
    getExercise: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                exerciseId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminExerciseDetailDto"];
                };
            };
        };
    };
    deleteExercise: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                exerciseId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    updateExercise: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                exerciseId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExerciseUpdateDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminExerciseDetailDto"];
                };
            };
        };
    };
    updateAnalysisSupport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                exerciseId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AnalysisSupportUpdateDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminExerciseDetailDto"];
                };
            };
        };
    };
    getReferenceSummary: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                exerciseId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminReferenceSummaryDto"];
                };
            };
        };
    };
    putReferencePoses: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                exerciseId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AdminReferencePosesDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminReferenceSummaryDto"];
                };
            };
        };
    };
    deleteReferencePoses: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                exerciseId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    uploadReferenceVideo: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                exerciseId: number;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "multipart/form-data": {
                    /**
                     * Format: binary
                     * @description 기준 영상 mp4
                     */
                    file: string;
                };
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminExerciseDetailDto"];
                };
            };
        };
    };
    updateThresholds: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                exerciseId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ThresholdUpdateDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ExerciseThresholdResponseDto"];
                };
            };
        };
    };
    feedPosts: {
        parameters: {
            query?: {
                groupId?: number;
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseAdminFeedPostDto"];
                };
            };
        };
    };
    deleteFeedPost: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                postId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    groups: {
        parameters: {
            query?: {
                /** @description 모임 이름 검색어 */
                keyword?: string;
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseAdminGroupListItemDto"];
                };
            };
        };
    };
    group: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminGroupDetailDto"];
                };
            };
        };
    };
    deleteGroup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    list_5: {
        parameters: {
            query?: {
                status?: "OPEN" | "ANSWERED";
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseAdminInquiryDto"];
                };
            };
        };
    };
    causes: {
        parameters: {
            query?: {
                month?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["InquiryCauseStatsDto"];
                };
            };
        };
    };
    answer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InquiryAnswerRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    triage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InquiryTriageDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    searchMembers: {
        parameters: {
            query: {
                condition: components["schemas"]["AdminMemberSearchCondition"];
                /** @description 정렬 키 (기본 CREATED_AT) */
                sort?: "CREATED_AT" | "USERNAME";
                /** @description 오름차순 여부. 기본은 false(최신순) */
                asc?: boolean;
                /** @description 페이지 번호 (0부터) */
                page?: number;
                /** @description 페이지 크기 (최대 100) */
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseAdminMemberListItemDto"];
                };
            };
        };
    };
    getMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                memberId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminMemberDetailDto"];
                };
            };
        };
    };
    deleteMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                memberId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AdminMemberDeleteRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    suspend: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                memberId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AdminMemberSuspendRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    unsuspend: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                memberId: number;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["ModerationRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    actions: {
        parameters: {
            query?: {
                targetType?: "FEED_POST" | "CHEER" | "MEMBER";
                targetId?: number;
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseModerationActionDto"];
                };
            };
        };
    };
    list: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseAdminNoticeDto"];
                };
            };
        };
    };
    create_1: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NoticeSaveRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminNoticeDto"];
                };
            };
        };
    };
    update: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NoticeSaveRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminNoticeDto"];
                };
            };
        };
    };
    delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    listFailed: {
        parameters: {
            query?: {
                type?: "STOP_ANALYSIS" | "REATTACH_ANALYSIS" | "PUSH_NOTIFICATION" | "SESSION_COMPLETED" | "GENERATE_WEEKLY_REPORT" | "PURGE_MEMBER_DATA" | "UNLINK_KAKAO";
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseAdminOutboxFailedDto"];
                };
            };
        };
    };
    requeue: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    targets: {
        parameters: {
            query?: {
                status?: "OPEN" | "ACTIONED" | "DISMISSED";
                targetType?: "FEED_POST" | "CHEER" | "MEMBER";
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseAdminReportTargetDto"];
                };
            };
        };
    };
    remove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                targetType: "FEED_POST" | "CHEER" | "MEMBER";
                targetId: number;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["ModerationRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    restore: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                targetType: "FEED_POST" | "CHEER" | "MEMBER";
                targetId: number;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["ModerationRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    searchSessions: {
        parameters: {
            query: {
                condition: components["schemas"]["AdminSessionSearchCondition"];
                /** @description 정렬 키 (기본 START_TIME) */
                sort?: "START_TIME" | "AVG_SYNC_RATE" | "TOTAL_REPS";
                /** @description 오름차순 여부. 기본은 false(최신순) */
                asc?: boolean;
                /** @description 페이지 번호 (0부터) */
                page?: number;
                /** @description 페이지 크기 (최대 100) */
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseAdminSessionListItemDto"];
                };
            };
        };
    };
    getDelivery: {
        parameters: {
            query?: {
                days?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminSessionDeliveryDto"];
                };
            };
        };
    };
    timeline: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminSessionTimelineDto"];
                };
            };
        };
    };
    getActivation: {
        parameters: {
            query?: {
                /** @description 기간 (주, 1~26) */
                weeks?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminActivationWeekDto"][];
                };
            };
        };
    };
    getCommunity: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminCommunityStatsDto"];
                };
            };
        };
    };
    getDaily: {
        parameters: {
            query?: {
                /** @description 기간 (일, 1~90) */
                days?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminDailyStatDto"][];
                };
            };
        };
    };
    getExerciseFunnel: {
        parameters: {
            query?: {
                /** @description 기간 (일, 1~365) */
                days?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminExerciseFunnelDto"];
                };
            };
        };
    };
    getOverview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["AdminStatsOverviewDto"];
                };
            };
        };
    };
    list_4: {
        parameters: {
            query?: {
                status?: "OPEN" | "REVIEWED";
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseAdminVerdictReportDto"];
                };
            };
        };
    };
    labels: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["VerdictLabelExportDto"];
                };
            };
        };
    };
    review: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["VerdictReviewRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    receive: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AppEventBatchDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    getMyAttendance: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["MyAttendanceResponseDto"];
                };
            };
        };
    };
    list_3: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["BlockedMemberDto"][];
                };
            };
        };
    };
    block: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                memberId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    unblock: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                memberId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    stream: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                userId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["SseEmitter"];
                };
            };
        };
    };
    getCatalog: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ExerciseCatalogItemDto"][];
                };
            };
        };
    };
    startAnalysis: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["VideoRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ExercisesResponseDto"];
                };
            };
        };
    };
    getTemplates: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                exerciseId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["FeedbackTemplateDto"][];
                };
            };
        };
    };
    extractReference: {
        parameters: {
            query: {
                youtubeUrl: string;
            };
            header?: never;
            path: {
                exerciseId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": string;
                };
            };
        };
    };
    photo: {
        parameters: {
            query?: {
                exp?: number;
                sig?: string;
            };
            header?: never;
            path: {
                name: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": string;
                };
            };
        };
    };
    getFriendStatuses: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["MemberAttendanceStatusDto"][];
                };
            };
        };
    };
    nudgedToday: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": number[];
                };
            };
        };
    };
    cheer_1: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                memberId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CheerRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["NotificationDto"];
                };
            };
        };
    };
    nudge: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                memberId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["NotificationDto"];
                };
            };
        };
    };
    getGoals: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["GoalResponseDto"][];
                };
            };
        };
    };
    createGoal: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["GoalCreateRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["GoalResponseDto"];
                };
            };
        };
    };
    deleteGoal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                goalId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    updateGoal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                goalId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["GoalUpdateRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["GoalResponseDto"];
                };
            };
        };
    };
    createGroup: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateGroupRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["GroupResponseDto"];
                };
            };
        };
    };
    joinByInviteCode: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["JoinGroupRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["GroupResponseDto"];
                };
            };
        };
    };
    listMyGroups: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["GroupResponseDto"][];
                };
            };
        };
    };
    sharedGroups: {
        parameters: {
            query: {
                sessionId: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": number[];
                };
            };
        };
    };
    getGroupDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["GroupDetailResponseDto"];
                };
            };
        };
    };
    getAttendanceCalendar: {
        parameters: {
            query: {
                year: number;
                month: number;
            };
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["GroupAttendanceCalendarDto"];
                };
            };
        };
    };
    getEventsAfter: {
        parameters: {
            query?: {
                afterSeq?: number;
            };
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["GroupEventResponseDto"][];
                };
            };
        };
    };
    cheer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
                seq: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EventCheerRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["EventCheerDto"][];
                };
            };
        };
    };
    uncheer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
                seq: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["EventCheerDto"][];
                };
            };
        };
    };
    react: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
                seq: number;
                kind: "HEART" | "FIRE";
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ReactionSummaryDto"];
                };
            };
        };
    };
    unreact: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
                seq: number;
                kind: "HEART" | "FIRE";
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ReactionSummaryDto"];
                };
            };
        };
    };
    feed: {
        parameters: {
            query?: {
                /** @description 이 seq 미만부터 (생략 시 최신) */
                beforeSeq?: number;
                /** @description 페이지 크기 (최대 100) */
                size?: number;
            };
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["GroupFeedResponseDto"];
                };
            };
        };
    };
    invite: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateInvitationRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["InvitationResponseDto"];
                };
            };
        };
    };
    regenerateInviteCode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["InviteCodeResponseDto"];
                };
            };
        };
    };
    leaveGroup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    getMemberStatuses: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["MemberAttendanceStatusDto"][];
                };
            };
        };
    };
    transferOwnership: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TransferOwnershipRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    share: {
        parameters: {
            query: {
                sessionId: number;
                caption?: string;
            };
            header?: never;
            path: {
                groupId: number;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    photo?: string;
                };
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["Item"];
                };
            };
        };
    };
    mine_1: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["InquiryDto"][];
                };
            };
        };
    };
    create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InquiryCreateRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["InquiryDto"];
                };
            };
        };
    };
    read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InquiryReadRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    unreadCount_1: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["UnreadAnswerCountDto"];
                };
            };
        };
    };
    listMyInvitations: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["InvitationResponseDto"][];
                };
            };
        };
    };
    accept: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                invitationId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    decline: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                invitationId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    status_1: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ConsentStatusDto"];
                };
            };
        };
    };
    record: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ConsentRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ConsentStatusDto"];
                };
            };
        };
    };
    withdrawHealthInfo: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ConsentStatusDto"];
                };
            };
        };
    };
    withdrawUsage: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ConsentStatusDto"];
                };
            };
        };
    };
    getMemberProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["LoginResponseDto"];
                };
            };
        };
    };
    Logout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    link: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SocialLinkRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["SocialLoginResponseDto"];
                };
            };
        };
    };
    login: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SocialLoginRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["SocialLoginResponseDto"];
                };
            };
        };
    };
    signup_1: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SocialSignupRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["SocialLoginResponseDto"];
                };
            };
        };
    };
    getOnboarding: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                email: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["OnboardingDto"];
                };
            };
        };
    };
    updateOnboarding: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                email: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OnboardingRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["OnboardingDto"];
                };
            };
        };
    };
    resetPassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PasswordResetConfirmDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    requestPasswordReset: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PasswordResetRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    reissue: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReissueRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["LoginResponseDto"];
                };
            };
        };
    };
    signup: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MemberRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["SignupResponseDto"];
                };
            };
        };
    };
    deleteMember_1: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                email: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    list_2: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["NoticeDto"][];
                };
            };
        };
    };
    list_1: {
        parameters: {
            query?: {
                /** @description 페이지 번호 (0부터) */
                page?: number;
                /** @description 페이지 크기 (최대 100) */
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PageResponseNotificationDto"];
                };
            };
        };
    };
    unreadCount: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": {
                        [key: string]: number;
                    };
                };
            };
        };
    };
    markRead: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                notificationId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["NotificationDto"];
                };
            };
        };
    };
    getConsistency: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ConsistencyResponseDto"];
                };
            };
        };
    };
    getIntensityTrend: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["IntensityTrendResponseDto"];
                };
            };
        };
    };
    getPeriodicity: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PeriodicityResponseDto"];
                };
            };
        };
    };
    getTtsPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["TtsPreferenceDto"];
                };
            };
        };
    };
    updateTtsPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TtsPreferenceUpdateDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["TtsPreferenceDto"];
                };
            };
        };
    };
    register: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PushTokenRegisterRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["PushTokenResponseDto"];
                };
            };
        };
    };
    getNextSessionRecommendation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["NextSessionRecommendationResponseDto"];
                };
            };
        };
    };
    status: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["RecordQuestionStatusDto"];
                };
            };
        };
    };
    ask: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordQuestionRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["RecordAnswerDto"];
                };
            };
        };
    };
    report: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReportRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    getCalendarRecords: {
        parameters: {
            query: {
                year: number;
                month: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["CalendarMainResponseDto"];
                };
            };
        };
    };
    getDailyActivity: {
        parameters: {
            query: {
                date: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["DailyActivityResponseDto"];
                };
            };
        };
    };
    saveDailyLog: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DailyLogRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    getSessionReport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["SessionReportResponseDto"];
                };
            };
        };
    };
    mine: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["VerdictReportDto"][];
                };
            };
        };
    };
    report_1: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["VerdictReportRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["VerdictReportDto"];
                };
            };
        };
    };
    getWeeklyReport: {
        parameters: {
            query?: {
                week?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["WeeklyReportResponseDto"];
                };
            };
        };
    };
    getWeeklySummary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["WeeklyActivityResponseDto"];
                };
            };
        };
    };
    getActiveSession: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ActiveSessionResponseDto"];
                };
            };
        };
    };
    deleteSession: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    endSession: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: number;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["EndSessionRequestDto"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    getFeedbackSummary: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["SessionFeedbackSummaryDto"];
                };
            };
        };
    };
    getFeedbacks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["SessionFeedbackEventDto"][];
                };
            };
        };
    };
    reattachSession: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "*/*": components["schemas"]["ReattachSessionResponseDto"];
                };
            };
        };
    };
}
