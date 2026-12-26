-- D-10: 이미지가 기본으로 만드는 원격 root 를 없앤다. 앱 계정은 Docker 내부 대역에서만 받는다.
DROP USER IF EXISTS 'root'@'%';
RENAME USER 'shadowfit'@'%' TO 'shadowfit'@'172.16.0.0/255.240.0.0';
-- D-03: 복잡도 검사. 만료(default_password_lifetime)는 켜지 않는다 — 앱 계정이 만료되면 서비스가 멈춘다.
INSTALL COMPONENT 'file://component_validate_password';
