// Email OTP verification (step 2). Live: POST /auth/email/send-code and
// POST /auth/email/verify. With no mail server the code is printed in the
// backend console (and shown here only when the backend has DEV_SHOW_OTP=true).
// No codes or passwords are logged here.
import { requireAuth } from "../shared/session.js";
import { sendEmailCode, verifyEmailCode } from "../../services/auth.service.js";
import { goTo } from "../shared/nav.js";

requireAuth();
const form = document.querySelector("#verify-form");
const inputs = [...document.querySelectorAll(".otp-input")];
const submitButton = form?.querySelector('[type="submit"]');
const errorBox = document.querySelector("#verify-error");
const noteBox = document.querySelector("#verify-note");
const resendButton = document.querySelector("#resend-button");
const resendTimer = document.querySelector("#resend-timer");
const emailSlot = document.querySelector("#verify-email");
const otpToast = document.querySelector("#otp-toast");
const otpToastCode = document.querySelector("#otp-toast-code");

const RESEND_SECONDS = 30;
let remaining = RESEND_SECONDS;
let timerId = 0;
let devCode = "";

// Show the address typed on the previous step, if available (email only).
try {
  const saved = window.sessionStorage.getItem("votex-email");
  if (saved && emailSlot) emailSlot.textContent = saved;
} catch {
  // Storage unavailable, the generic label already covers it.
}

function code() {
  return inputs.map((input) => input.value).join("");
}

function syncOtpToast() {
  if (!otpToast || !otpToastCode) return;
  const complete = code().length === inputs.length;
  if (devCode && !complete) {
    otpToastCode.textContent = devCode;
    otpToast.hidden = false;
    otpToast.classList.add("is-visible");
  } else {
    otpToast.hidden = true;
    otpToast.classList.remove("is-visible");
  }
}

function refreshSubmit() {
  if (submitButton) submitButton.disabled = code().length !== inputs.length;
  syncOtpToast();
}

function clearStatus() {
  // The note (which shows the code in demo mode) stays visible while typing.
  if (errorBox) errorBox.hidden = true;
  inputs.forEach((input) => input.removeAttribute("aria-invalid"));
}

inputs.forEach((input, index) => {
  input.addEventListener("input", () => {
    input.value = input.value.replace(/\D/g, "").slice(0, 1);
    clearStatus();
    if (input.value && index < inputs.length - 1) inputs[index + 1]?.focus();
    refreshSubmit();
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Backspace" && !input.value && index > 0) {
      inputs[index - 1]?.focus();
    }
  });

  input.addEventListener("paste", (event) => {
    event.preventDefault();
    const digits = (event.clipboardData?.getData("text") ?? "").replace(/\D/g, "").slice(0, inputs.length);
    if (!digits) return;
    digits.split("").forEach((digit, offset) => {
      const target = inputs[index + offset];
      if (target) target.value = digit;
    });
    const next = inputs[Math.min(index + digits.length, inputs.length - 1)];
    next?.focus();
    clearStatus();
    refreshSubmit();
  });
});

function tick() {
  remaining -= 1;
  if (remaining <= 0) {
    window.clearInterval(timerId);
    if (resendButton) {
      resendButton.disabled = false;
      resendButton.innerHTML = "Resend code";
    }
    return;
  }
  if (resendTimer) resendTimer.textContent = `0:${String(remaining).padStart(2, "0")}`;
}

function startCooldown() {
  remaining = RESEND_SECONDS;
  if (resendButton) {
    resendButton.disabled = true;
    resendButton.innerHTML = `Resend in <span id="resend-timer">0:${RESEND_SECONDS}</span>`;
  }
  window.clearInterval(timerId);
  timerId = window.setInterval(tick, 1000);
}

function showNote(text) {
  if (!noteBox) return;
  noteBox.hidden = false;
  noteBox.textContent = text;
}

/** Request a code. The backend logs it if email is not configured. */
async function requestCode() {
  try {
    const result = await sendEmailCode();
    devCode = typeof result?.dev_code === "string" ? result.dev_code : "";
    showNote("A code was sent. Check your email or the server console if mail is not configured.");
    syncOtpToast();
  } catch (error) {
    if (error?.status === 409) {
      goTo("./sign-up-done.html", { replace: true }); // already verified
      return;
    }
    showNote(error?.message || "Could not send a code. Try again.");
  }
}

resendButton?.addEventListener("click", () => {
  if (resendButton.disabled) return;
  startCooldown();
  clearStatus();
  requestCode();
  inputs[0]?.focus();
});

startCooldown();
requestCode();
(window.__spaCleanups ??= []).push(() => window.clearInterval(timerId));

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form || !submitButton || submitButton.disabled) return;

  // Honest pending state. Never claim verification before the API confirms.
  submitButton.disabled = true;
  const originalLabel = submitButton.textContent;
  submitButton.textContent = "Verifying…";

  try {
    await verifyEmailCode(code());
    goTo("./sign-up-done.html", { replace: true });
  } catch (error) {
    submitButton.disabled = false;
    submitButton.textContent = originalLabel;
    refreshSubmit();
    if (errorBox) {
      errorBox.hidden = false;
      if (error?.status === 401) {
        goTo("./sign-in.html", { replace: true });
        return;
      }
      if (error?.status === 0) {
        errorBox.textContent = "Can’t reach the server. Check your connection and try again.";
      } else if (error?.message) {
        errorBox.textContent = error.message;
      } else {
        errorBox.textContent = "That code didn’t work. Please try again.";
      }
    }
    inputs.forEach((input) => input.setAttribute("aria-invalid", "true"));
    inputs[0]?.focus();
  }
});
