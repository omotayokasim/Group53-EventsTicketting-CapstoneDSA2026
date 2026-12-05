import { login, signup } from '../api.js';
import { saveSession } from '../session.js';

const loginForm = document.querySelector('#login-form');
const signupForm = document.querySelector('#signup-form');
const status = document.querySelector('#auth-status');

function showError(error) {
  status.className = 'form-status error-message';
  status.textContent = error.error?.message ?? error.message ?? 'Something went wrong.';
}

function setBusy(form, busy, idleText) {
  const button = form.querySelector('button[type="submit"]');
  button.disabled = busy;
  button.textContent = busy ? 'Please wait…' : idleText;
}

function redirectForRole(role) {
  const destination = role === 'organizer'
    ? '/organizer.html'
    : role === 'staff'
      ? '/checkin.html'
      : '/tickets.html';
  window.location.assign(destination);
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.className = 'form-status';
  status.textContent = 'Signing in…';
  setBusy(loginForm, true, 'Sign in');
  try {
    const session = await login(Object.fromEntries(new FormData(loginForm)));
    saveSession(session);
    redirectForRole(session.user.role);
  } catch (error) {
    showError(error);
    setBusy(loginForm, false, 'Sign in');
  }
});

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.className = 'form-status';
  status.textContent = 'Creating your account…';
  setBusy(signupForm, true, 'Create account');
  try {
    const session = await signup(Object.fromEntries(new FormData(signupForm)));
    saveSession(session);
    redirectForRole(session.user.role);
  } catch (error) {
    showError(error);
    setBusy(signupForm, false, 'Create account');
  }
});