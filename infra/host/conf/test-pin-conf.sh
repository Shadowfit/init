#!/usr/bin/env bash
# pin-conf.sh 시험 — 임시 폴더로(도커 없이).   bash infra/host/conf/test-pin-conf.sh
# 핵심: 릴리스 폴더가 달라도 내용이 같으면 같은 경로(→ compose 가 컨테이너를 그대로 둔다), 내용이 다르면 다른 경로.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PIN="$HERE/pin-conf.sh"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
STORE="$WORK/conf"
pass=0; fail=0
ok()  { echo "  ✓ $*"; pass=$((pass + 1)); }
bad() { echo "  ✗ $*"; fail=$((fail + 1)); }
mode() { stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1"; }

# 두 릴리스 폴더에 같은 번들을 푼 모양
for r in A B C; do mkdir -p "$WORK/releases/$r/mysql" "$WORK/releases/$r/site/account"; done
for r in A B; do
  printf '[mysqld]\nslow_query_log = ON\n' > "$WORK/releases/$r/mysql/my.cnf"
  echo '<h1>삭제</h1>' > "$WORK/releases/$r/site/account/delete.html"
  echo 'index' > "$WORK/releases/$r/site/index.html"
done
printf '[mysqld]\nslow_query_log = OFF\n' > "$WORK/releases/C/mysql/my.cnf"

a="$(bash "$PIN" "$WORK/releases/A/mysql/my.cnf" "$STORE" mysql-cnf)"
b="$(bash "$PIN" "$WORK/releases/B/mysql/my.cnf" "$STORE" mysql-cnf)"
c="$(bash "$PIN" "$WORK/releases/C/mysql/my.cnf" "$STORE" mysql-cnf)"
[ "$a" = "$b" ] && ok "릴리스가 달라도 내용이 같으면 같은 경로 ($a)" || bad "같은 내용인데 경로가 다르다: $a / $b"
[ "$a" != "$c" ] && ok "내용이 바뀌면 다른 경로" || bad "내용이 바뀌었는데 같은 경로: $c"
case "$a" in "$STORE"/mysql-cnf/*/my.cnf) ok "경로 모양: <보관 루트>/<이름>/<해시>/my.cnf" ;; *) bad "경로 모양: $a" ;; esac
case "$a" in *releases*) bad "릴리스 폴더를 가리킨다: $a" ;; *) ok "릴리스 폴더 밖이다" ;; esac
grep -q 'slow_query_log = ON' "$a" && grep -q 'slow_query_log = OFF' "$c" && ok "각 경로에 그 내용이 있다" || bad "내용이 틀렸다"
[ -f "$a" ] && ok "새 내용을 받아도 옛 경로는 그대로 남는다(떠 있는 컨테이너가 보고 있다)" || bad "옛 경로가 사라졌다"

sa="$(bash "$PIN" "$WORK/releases/A/site" "$STORE" edge-site)"
sb="$(bash "$PIN" "$WORK/releases/B/site" "$STORE" edge-site)"
[ "$sa" = "$sb" ] && [ -f "$sa/account/delete.html" ] && ok "폴더도 내용이 같으면 같은 경로, 하위 폴더까지 복사" || bad "폴더: $sa / $sb"
echo 'new' > "$WORK/releases/B/site/new.html"
sb2="$(bash "$PIN" "$WORK/releases/B/site" "$STORE" edge-site)"
[ "$sb2" != "$sa" ] && ok "폴더에 파일이 늘면 다른 경로" || bad "파일이 늘었는데 같은 경로"
rm "$WORK/releases/B/site/new.html"; mv "$WORK/releases/B/site/index.html" "$WORK/releases/B/site/home.html"
sb3="$(bash "$PIN" "$WORK/releases/B/site" "$STORE" edge-site)"
[ "$sb3" != "$sa" ] && ok "내용이 같아도 파일 이름이 바뀌면 다른 경로" || bad "이름이 바뀌었는데 같은 경로"

# deploy.sh 는 .env 를 쓰려고 umask 077 을 건 뒤에 부른다 — 그래도 컨테이너 사용자가 읽을 수 있어야 한다.
printf '[mysqld]\n# umask\n' > "$WORK/releases/C/mysql/my.cnf"
u="$( (umask 077; bash "$PIN" "$WORK/releases/C/mysql/my.cnf" "$STORE" mysql-cnf) )"
[ "$(mode "$u")" = 644 ] && [ "$(mode "$(dirname "$u")")" = 755 ] && ok "umask 077 아래서도 파일 644·폴더 755" || bad "권한: 파일 $(mode "$u") 폴더 $(mode "$(dirname "$u")")"
ls -a "$STORE/mysql-cnf" | grep -q '^\.tmp\.' && bad "임시 폴더가 남았다" || ok "임시 폴더가 남지 않는다"

if bash "$PIN" "$WORK/releases/A/nope.cnf" "$STORE" mysql-cnf >/dev/null 2>&1; then bad "원본이 없는데 성공"; else ok "원본이 없으면 실패"; fi
if bash "$PIN" "$a" "$STORE" '../x' >/dev/null 2>&1; then bad "이름에 ../ 를 받았다"; else ok "이름에 경로 문자를 받지 않는다"; fi

# 정리: 참조 파일에 적힌 것 + 최근 N 개를 남긴다
for i in 1 2 3 4; do
  printf 'v%s\n' "$i" > "$WORK/v.cnf"; last="$(bash "$PIN" "$WORK/v.cnf" "$STORE" prune-me)"; sleep 1
  [ "$i" = 1 ] && first="$last"
done
echo "      - $first:/etc/x.cnf:ro" > "$WORK/override.yml"
bash "$PIN" --prune "$STORE" 2 "$WORK/override.yml"
left="$(ls -1 "$STORE/prune-me" | wc -l | tr -d ' ')"
[ -f "$first" ] && [ -f "$last" ] && [ "$left" = 3 ] && ok "정리: 최근 2개 + override 가 가리키는 1개만 남는다" || bad "정리 뒤 $left 개: $(ls "$STORE/prune-me")"
[ -f "$u" ] && [ "$(ls -1 "$STORE/mysql-cnf" | wc -l | tr -d ' ')" = 2 ] && ok "다른 이름(mysql-cnf)도 이름마다 따로 최근 2개를 남긴다" || bad "mysql-cnf 정리: $(ls "$STORE/mysql-cnf")"

echo; echo "통과 $pass, 실패 $fail"; [ "$fail" -eq 0 ]
