// Profile: account details + voter status.
// Details come live from GET /auth/me; password change uses POST /auth/change-password.
import { refreshIcons } from "../shared/icons.js";
import { requireAuth, wireSignOut } from "../shared/session.js";
import { changePassword, getSessionName, getSessionUser, me, rememberProfile } from "../../services/auth.service.js";
import { listMyReceipts } from "../../services/receipt.service.js";

// Signed-out visitors bounce to sign-in; sign-out links clear the token.
requireAuth();
// The page's second sign-out button uses .profile-signout, not .sign-out.
wireSignOut(".profile-signout, .sign-out");

refreshIcons();
window.addEventListener("load", refreshIcons, { once: true });

const setText = (selector, text) => {
  const slot = document.querySelector(selector);
  if (slot) slot.textContent = text;
};

// Live account details from GET /auth/me (requireAuth() handles expired sessions).
try {
  const profile = await me();
  rememberProfile(profile);
  const id = profile?.student_id ?? getSessionUser();
  const fullName = profile?.full_name?.trim() || getSessionName() || id || "Student";
  setText("#profile-name", fullName);
  const initials = fullName
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  setText("#profile-initials", initials || (id || "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?");
  setText("#profile-regno", id || "—");
  setText("#profile-email", profile?.email ? `${profile.email}${profile.email_verified ? " ✓" : " (not verified)"}` : "—");
  if (profile?.role && profile.role !== "student") setText("#profile-pill", profile.role.replace("_", " "));
} catch {
  const fallback = getSessionName() || getSessionUser() || "Student";
  setText("#profile-name", fallback);
}

try {
  setText("#profile-votes", "—");
} catch {
  // ignore
}

const pwButton = document.querySelector("#password-btn");
const pwForm = document.querySelector("#password-form");
const pwNote = document.querySelector("#password-note");

function pwMessage(text) {
  if (!pwNote) return;
  pwNote.hidden = !text;
  pwNote.textContent = text;
}

pwButton?.addEventListener("click", () => {
  if (!pwForm) return;
  pwForm.hidden = !pwForm.hidden;
  pwButton.setAttribute("aria-expanded", String(!pwForm.hidden));
  if (!pwForm.hidden) pwForm.querySelector("input")?.focus();
});

pwForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const current = pwForm.querySelector("#pw-current");
  const next = pwForm.querySelector("#pw-new");
  const confirm = pwForm.querySelector("#pw-confirm");
  if (!current?.value || !next?.value) return pwMessage("Fill in every field.");
  if (next.value.length < 8 || !/\d/.test(next.value) || !/[^A-Za-z0-9]/.test(next.value)) {
    return pwMessage("The new password needs 8+ characters, a number and a symbol.");
  }
  if (next.value !== confirm?.value) return pwMessage("The new passwords don’t match.");
  const submit = pwForm.querySelector('[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    await changePassword(current.value, next.value);
    pwForm.reset();
    pwForm.hidden = true;
    pwButton?.setAttribute("aria-expanded", "false");
    pwMessage("Password updated. Other devices were signed out.");
  } catch (error) {
    current.value = "";
    pwMessage(error?.status === 0 ? "Cannot reach the server." : error?.message || "Could not change the password.");
  } finally {
    if (submit) submit.disabled = false;
  }
});
