// Auth client for backend/app/api/auth.py.
// Contract: { student_id: 1 to 64 chars, password: 8 to 128 chars } →
// { access_token, token_type: "bearer", user: { student_id } }.
// Token is tab-scoped in sessionStorage, never localStorage or URL.
import { clearToken, getToken, request, setToken } from "./http.js";

/** sessionStorage key for the display ID (token itself lives under TOKEN_KEY). */
const SESSION_USER_KEY = "votex-user";
const SESSION_ROLE_KEY = "votex-role";
const SESSION_NAME_KEY = "votex-name";

/** Store token + identity details after register/login so the UI survives SPA swaps. */
function rememberSession(payload) {
  setToken(payload?.access_token ?? "");
  try {
    if (payload?.user?.student_id) {
      window.sessionStorage.setItem(SESSION_USER_KEY, payload.user.student_id);
    }
    if (payload?.user?.role) window.sessionStorage.setItem(SESSION_ROLE_KEY, payload.user.role);
    if (payload?.user?.full_name) {
      window.sessionStorage.setItem(SESSION_NAME_KEY, payload.user.full_name);
    }
  } catch {
    // Display details are convenience only; auth still works via the token.
  }
  return payload;
}

/** Last signed-in student ID for headers/avatars ("" when unknown). */
export function getSessionUser() {
  try {
    return window.sessionStorage.getItem(SESSION_USER_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Last signed-in full name for greetings/avatars ("" when unknown). */
export function getSessionName() {
  try {
    return window.sessionStorage.getItem(SESSION_NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Cache name/email from a /auth/me profile response. */
export function rememberProfile(profile) {
  try {
    if (profile?.full_name) window.sessionStorage.setItem(SESSION_NAME_KEY, profile.full_name);
    if (profile?.student_id) window.sessionStorage.setItem(SESSION_USER_KEY, profile.student_id);
    if (profile?.role) window.sessionStorage.setItem(SESSION_ROLE_KEY, profile.role);
  } catch {
    // Convenience only.
  }
  return profile;
}
export function getSessionRole() {
  try {
    return window.sessionStorage.getItem(SESSION_ROLE_KEY) ?? "";
  } catch {
    return "";
  }
}

/** True when a Bearer token is present (server still validates it). */
export function isSignedIn() {
  return Boolean(getToken());
}

/** Revoke the session on the server, then drop the token + cached ID. */
export function logout() {
  const token = getToken();
  if (token) {
    // keepalive: sign-out links navigate immediately. A failure still signs out locally.
    request("/auth/logout", { method: "POST", auth: token, keepalive: true }).catch(() => {});
  }
  clearToken();
  try {
    window.sessionStorage.removeItem(SESSION_USER_KEY);
    window.sessionStorage.removeItem(SESSION_ROLE_KEY);
    window.sessionStorage.removeItem(SESSION_NAME_KEY);
  } catch {
    // Ignore storage failures on logout.
  }
}

/** Create account and sign in (409 when the reg number or email is taken). */
export function register(studentId, password, email = "") {
  return request("/auth/register", {
    method: "POST",
    body: { student_id: studentId.trim(), password, ...(email ? { email: email.trim() } : {}) },
  }).then(rememberSession);
}

/** Sign in with registration number or university email (401 with generic message to avoid revealing which IDs exist). */
export function login(studentId, password) {
  return request("/auth/login", {
    method: "POST",
    body: { student_id: studentId.trim(), password },
  }).then(rememberSession);
}

/** Current user from the token; throws 401 when missing/expired. */
export function me() {
  return request("/auth/me", { auth: true });
}

/** Change your own password (400 when the current one is wrong). Other sessions are signed out. */
export function changePassword(currentPassword, newPassword) {
  return request("/auth/change-password", {
    method: "POST",
    auth: true,
    body: { current_password: currentPassword, new_password: newPassword },
  });
}

/** Ask the server for an email verification code ({ expires_at, dev_code? }). */
export function sendEmailCode() {
  return request("/auth/email/send-code", { method: "POST", auth: true });
}

/** Submit the 6-digit code; resolves the updated user, 400 when wrong/expired. */
export function verifyEmailCode(code) {
  return request("/auth/email/verify", { method: "POST", auth: true, body: { code } });
}
