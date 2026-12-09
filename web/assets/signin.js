'use strict';

const reason = new URLSearchParams(location.search).get('error');
if (reason) {
  const error = document.getElementById('signin-error');
  error.textContent = reason === 'limit' ? '登录尝试过多，请稍后再试。' : '用户名或密码有误，请重试。';
  error.hidden = false;
}

const password = document.getElementById('password');
const toggle = document.getElementById('toggle-password');
toggle.hidden = false;
toggle.addEventListener('click', () => {
  const reveal = password.type === 'password';
  password.type = reveal ? 'text' : 'password';
  toggle.setAttribute('aria-pressed', String(reveal));
  toggle.textContent = reveal ? '隐藏' : '显示';
});
