// 자동 생성 파일 — 손으로 고치지 않는다. 원본: api/ai-openapi.json (AI 서버 tests/test_openapi_contract.py 가 지킨다)
// 다시 만들기: cd tools/api-types && npm ci && npm run gen

export interface paths {
    "/api/v1/pose/frames": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Detect Pose Frames
         * @description 좌표 묶음 → 판정. `def` 인 이유는 `/pose` 와 같다 — Spring 콜백 gRPC 가 동기 블로킹이라 threadpool 에서 돈다.
         */
        post: operations["detect_pose_frames_api_v1_pose_frames_post"];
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
        /**
         * DeviceFrame
         * @description 폰이 찍은 프레임 하나. `lm` 이 None 이면 사람을 못 찾은 프레임이다 — 빼지 말고 보낸다(진행 중 시도 무효화).
         */
        DeviceFrame: {
            /**
             * Lm
             * @description 33 × [x, y, z, visibility]. 카메라 원본 기준·위가 위인 이미지 좌표(전면 카메라 좌우 반전은 앱이 풀어서 보낸다)
             */
            lm?: [
                number,
                number,
                number,
                number
            ][] | null;
            /**
             * T Ms
             * @description 촬영 시각(앱 단조 시계, ms). 기준점은 아무거나 — 서버가 세션 첫 프레임을 0 으로 옮긴다
             */
            t_ms: number;
        };
        /**
         * FrameEvent
         * @description 묶음 안에서 일어난 일 — **일어난 순서대로** 싣는다. 앱은 차례로 재생한다(소리·음성·진동).
         */
        FrameEvent: {
            /** Feedback Type */
            feedback_type?: ("TRUNK_FOLD" | "BACK_BENT" | "HEEL_LIFT") | null;
            /**
             * Go Deeper
             * @default false
             */
            go_deeper: boolean;
            /** Message */
            message?: string | null;
            /** Reason */
            reason?: string | null;
            /** Rep Count */
            rep_count?: number | null;
            /** Sync Rate */
            sync_rate?: number | null;
            /** T Ms */
            t_ms: number;
            /**
             * Type
             * @enum {string}
             */
            type: "REP_COMPLETED" | "REJECTED" | "COACHING";
        };
        /** FrameSkip */
        FrameSkip: {
            reason: components["schemas"]["PoseSkipReason"];
            /** T Ms */
            t_ms: number;
        };
        /** HTTPValidationError */
        HTTPValidationError: {
            /** Detail */
            detail?: components["schemas"]["ValidationError"][];
        };
        /** LungeProgress */
        LungeProgress: {
            /** Guidance */
            guidance: string;
            /** Lead Leg */
            lead_leg?: ("left" | "right") | null;
            /**
             * Left Reps
             * @default 0
             */
            left_reps: number;
            /**
             * Phase
             * @enum {string}
             */
            phase: "calibrating" | "ready" | "descending" | "returning";
            /**
             * Right Reps
             * @default 0
             */
            right_reps: number;
            /**
             * Score Available
             * @default false
             */
            score_available: boolean;
            /**
             * Unassigned Reps
             * @default 0
             */
            unassigned_reps: number;
        };
        /** PoseFramesRequest */
        PoseFramesRequest: {
            /** Frames */
            frames: components["schemas"]["DeviceFrame"][];
            /**
             * Image Aspect Ratio
             * @description 좌표를 정규화한 프레임의 너비/높이(회전 반영 후)
             */
            image_aspect_ratio: number;
            /**
             * Pose Model
             * @enum {string}
             */
            pose_model: "blazepose_lite" | "blazepose_full" | "blazepose_heavy";
            /** Session Id */
            session_id: number;
            /** Session Nonce */
            session_nonce?: string | null;
            /**
             * Source
             * @default device
             * @constant
             */
            source: "device";
        };
        /**
         * PoseFramesResponse
         * @description 묶음 응답. 끝의 rep_count·squat·lunge 는 묶음 마지막 프레임 직후 상태(화면 표시용).
         *
         *     세션 문제(SESSION_NOT_FOUND·UNSUPPORTED_EXERCISE)면 success=False 로 묶음 전체를 거절한다 — 모양은 `/pose` 의
         *     «세션 없음» 과 같다(#187·#605 열거 방지). landmarks·angles 는 돌려주지 않는다 — 폰이 이미 가졌다.
         */
        PoseFramesResponse: {
            /**
             * Accepted
             * @default 0
             */
            accepted: number;
            /** Events */
            events?: components["schemas"]["FrameEvent"][];
            lunge?: components["schemas"]["LungeProgress"] | null;
            /** Message */
            message?: string | null;
            /** Rejected Count */
            rejected_count?: number | null;
            /** Rep Count */
            rep_count?: number | null;
            skip_reason?: components["schemas"]["PoseSkipReason"] | null;
            /** Skipped */
            skipped?: components["schemas"]["FrameSkip"][];
            squat?: components["schemas"]["SquatProgress"] | null;
            /**
             * Success
             * @default true
             */
            success: boolean;
            /** Sync Rate */
            sync_rate?: number | null;
        };
        /**
         * PoseSkipReason
         * @description 프레임이 **판정에 못 들어간** 사유 (이슈 #267).
         *
         *     `message` 는 사람이 읽는 자리다. 프로그램이 보는 축이 따로 없으면 계약을 아는 쪽만
         *     안전하다 — 실제로 #196 통주행과 `e1_walkthrough.py` 가 각각 한 번씩 걸렸다.
         *
         *     ⚠️ **두 부류가 섞여 있다.** 아래 주석의 «정상/비정상» 구분이 이 enum 의 존재 이유다 —
         *     `RATE_LIMITED` 는 서버가 의도적으로 자른 것이라 세션이 건강해도 나오고, 나머지는
         *     무언가 잘못됐다는 신호다. 이걸 `success` 한 축으로만 보면 둘을 못 가른다.
         * @enum {string}
         */
        PoseSkipReason: "RATE_LIMITED" | "NO_POSE" | "LOW_VISIBILITY" | "TARGET_CHANGED" | "OUT_OF_ORDER" | "TOO_DENSE" | "ASPECT_CHANGED" | "NO_LEASE" | "SESSION_NOT_FOUND" | "UNSUPPORTED_EXERCISE";
        /**
         * SquatProgress
         * @description 스쿼트 카운터의 현재 단계 — 앱이 «지금 뭘 해야 하는지»를 화면에 보여주려고 싣는다.
         *
         *     stage 는 SquatCounter.stage 그대로다: waiting_for_standing(똑바로 선 자세를 아직 못 봄) →
         *     ready(준비 완료, 스쿼트를 시작해도 됨) → descending → bottom. guidance 는 서버가 단계에
         *     맞춰 만든 안내 문장이다(2026-10-06).
         */
        SquatProgress: {
            /** Guidance */
            guidance: string;
            /** Stage */
            stage: string;
        };
        /** ValidationError */
        ValidationError: {
            /** Context */
            ctx?: Record<string, never>;
            /** Input */
            input?: unknown;
            /** Location */
            loc: (string | number)[];
            /** Message */
            msg: string;
            /** Error Type */
            type: string;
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
    detect_pose_frames_api_v1_pose_frames_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PoseFramesRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PoseFramesResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
}
