// 계정 삭제 — 같은 출처의 /api/ 로 로그인해 받은 토큰으로 바로 탈퇴한다(Caddyfile 이 이 두 요청만 백엔드로 넘긴다).
// 토큰은 이 함수 안의 변수에만 두고 저장하지 않는다.
(function () {
  var form = document.getElementById('delete-form');
  var btn = document.getElementById('submit');
  var out = document.getElementById('result');

  function show(msg, ok) {
    out.textContent = msg;
    out.className = ok ? 'ok' : 'err';
  }

  async function messageOf(res, fallback) {
    try {
      var body = await res.json();
      if (body && typeof body.message === 'string') return body.message;
    } catch (e) { /* 본문 없음 */ }
    return fallback;
  }

  form.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var email = document.getElementById('email').value.trim();
    var password = document.getElementById('password').value;
    if (!document.getElementById('confirm').checked) return show('삭제에 동의하는 칸을 선택해 주세요.', false);

    btn.disabled = true;
    show('확인하는 중...', true);
    try {
      var login = await fetch('/api/member/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, password: password }),
      });
      if (!login.ok) return show(await messageOf(login, '이메일 또는 비밀번호가 맞지 않습니다.'), false);
      var token = (await login.json()).accessToken;

      var del = await fetch('/api/member/' + encodeURIComponent(email), {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + token },
      });
      if (del.status === 204 || del.ok) {
        form.reset();
        return show('계정과 데이터를 삭제했습니다. 이용해 주셔서 감사합니다.', true);
      }
      show(await messageOf(del, '삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.'), false);
    } catch (e) {
      show('서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.', false);
    } finally {
      btn.disabled = false;
    }
  });
})();
