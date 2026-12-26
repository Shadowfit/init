-- 중간에 끊겨도 처음부터 다시 돌릴 수 있다. 다 끝난 뒤 또 돌리면 마지막 줄만 ERROR 3529(이미 설치됨)로 끝나며, 그것은 완료됐다는 뜻이다.
-- D-10: 이미지가 기본으로 만드는 원격 root 를 없앤다. 앱 계정은 Docker 내부 대역에서만 받는다.
DROP USER IF EXISTS 'root'@'%';
SET @s = IF(EXISTS(SELECT 1 FROM mysql.user WHERE user = 'shadowfit' AND host = '%'),
            'RENAME USER ''shadowfit''@''%'' TO ''shadowfit''@''172.16.0.0/255.240.0.0''', 'DO 0');
PREPARE p FROM @s; EXECUTE p; DEALLOCATE PREPARE p;
-- D-03: 복잡도 검사. 만료(default_password_lifetime)는 켜지 않는다 — 앱 계정이 만료되면 서비스가 멈춘다.
-- 조건부로 실행할 수 없는 명령이라(ERROR 1295) 반드시 맨 끝에 둔다.
INSTALL COMPONENT 'file://component_validate_password';
