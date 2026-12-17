SET SESSION cte_max_recursion_depth = 10000000;
CREATE TABLE pose_data (
  id bigint NOT NULL AUTO_INCREMENT,
  session_id bigint NOT NULL,
  rep_number int NOT NULL DEFAULT '0',
  timestamp_sec decimal(10,3) NOT NULL,
  joint_coordinates json NOT NULL,
  sync_rate decimal(5,2) DEFAULT NULL,
  smoothed_knee_angle decimal(5,2) NOT NULL DEFAULT '0.00',
  feedback_message varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lead_leg varchar(5) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  torso_tilt_deg double DEFAULT NULL,
  stagger_ratio double DEFAULT NULL,
  PRIMARY KEY (id,created_at),
  UNIQUE KEY uk_pose_event (session_id,rep_number,timestamp_sec,created_at),
  KEY idx_session_timestamp (session_id,timestamp_sec)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
PARTITION BY RANGE (unix_timestamp(created_at))
(PARTITION p2026_11 VALUES LESS THAN (1796050800),
 PARTITION p2026_12 VALUES LESS THAN (1798729200),
 PARTITION p2027_01 VALUES LESS THAN (1801407600),
 PARTITION p2027_02 VALUES LESS THAN (1803826800),
 PARTITION pfuture VALUES LESS THAN MAXVALUE);
CREATE TABLE seq (n int primary key);
INSERT INTO seq WITH RECURSIVE r(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM r WHERE n < 9999) SELECT n FROM r;
-- 세션 8,000개 × 250행 = 200만 행. 세션마다 시작 시각 하나(created_at = start_time 규칙, V9).
INSERT INTO pose_data (session_id, rep_number, timestamp_sec, joint_coordinates, sync_rate, smoothed_knee_angle, created_at)
SELECT s.n + 1, t.n DIV 25, t.n * 0.2,
       JSON_ARRAY(JSON_ARRAY(0.5123,0.4123,-0.1234,0.99),JSON_ARRAY(0.5223,0.3923,-0.1134,0.98),JSON_ARRAY(0.4923,0.3923,-0.1334,0.97),
                  JSON_ARRAY(0.5523,0.5123,-0.0234,0.99),JSON_ARRAY(0.4723,0.5123,-0.0334,0.99),JSON_ARRAY(0.5623,0.6523,0.0234,0.95),
                  JSON_ARRAY(0.4623,0.6523,0.0134,0.95),JSON_ARRAY(0.5423,0.7523,0.1234,0.93),JSON_ARRAY(0.4823,0.7523,0.1134,0.93),
                  JSON_ARRAY(0.5323,0.8523,0.1534,0.90),JSON_ARRAY(0.4923,0.8523,0.1434,0.90)),
       75.5, 120.25,
       FROM_UNIXTIME(1793458800 + s.n * 300)
  FROM seq s JOIN seq t ON s.n < 8000 AND t.n < 250;
DROP TABLE seq;
ANALYZE TABLE pose_data;
SELECT COUNT(*) rows_, ROUND((data_length+index_length)/1048576) mib FROM pose_data, information_schema.tables WHERE table_schema='lab' AND table_name='pose_data' GROUP BY mib;
