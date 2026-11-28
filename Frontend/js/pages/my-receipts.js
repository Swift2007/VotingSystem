// My Receipts: shows receipt data from the backend when available.
import { refreshIcons } from "../shared/icons.js";
import { requireAuth } from "../shared/session.js";
import { listMyReceipts } from "../../services/receipt.service.js";
import { emptyState } from "../shared/dom.js";

// Signed-out visitors bounce to sign-in; sign-out links clear the token.
requireAuth();

refreshIcons();
window.addEventListener("load", refreshIcons, { once: true });

/** Copy buttons: clipboard write with visible confirmation. */
function wireCopyButtons(scope = document) {
  scope.querySelectorAll(".copy-btn").forEach((button) => {
    if (button instanceof HTMLElement && button.dataset.wired) return;
    if (button instanceof HTMLElement) button.dataset.wired = "1";
    button.addEventListener("click", async () => {
      const text = button.dataset.copy ?? "";
      const label = button.querySelector("span");
      const original = label?.textContent ?? "Copy";
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        // Clipboard unavailable, still confirm the code visibly.
      }
      if (label) label.textContent = "Copied ✓";
      window.setTimeout(() => {
        if (label) label.textContent = original;
      }, 1500);
    });
  });
}

/** Verify links: pass the code via sessionStorage (never in the URL). */
function wireVerifyLinks(scope = document) {
  scope.querySelectorAll(".verify-link").forEach((link) => {
    if (link instanceof HTMLElement && link.dataset.wired) return;
    if (link instanceof HTMLElement) link.dataset.wired = "1";
    link.addEventListener("click", () => {
      try {
        window.sessionStorage.setItem("votex-verify-code", link.dataset.code ?? "");
      } catch {
        // Non-essential convenience only.
      }
    });
  });
}

wireCopyButtons();
wireVerifyLinks();

/** Build one .receipt-card from an API item (textContent only, codes are untrusted). */
function receiptCard(item) {
  const code = item?.code ?? "";
  const title = item?.election_title ?? "Election";
  const meta = item?.cast_at ? `Voted ${new Date(item.cast_at).toLocaleString()}` : "";
  const counted = false; // counting is confirmed on the Verify page

  const li = document.createElement("li");
  li.className = "receipt-card";

  const top = document.createElement("div");
  top.className = "receipt-top";
  const head = document.createElement("div");
  const h2 = document.createElement("h2");
  h2.textContent = title;
  const metaEl = document.createElement("p");
  metaEl.className = "receipt-meta";
  metaEl.textContent = meta;
  head.append(h2, metaEl);

  const pill = document.createElement("span");
  pill.className = `pill ${counted ? "pill-counted" : "pill-recorded"}`;
  const pillIcon = document.createElement("i");
  pillIcon.dataset.lucide = counted ? "check" : "clock";
  pillIcon.setAttribute("aria-hidden", "true");
  pill.append(pillIcon, counted ? "Counted" : "Recorded");
  top.append(head, pill);

  const row = document.createElement("div");
  row.className = "code-row";
  const codeEl = document.createElement("code");
  codeEl.textContent = code;
  const copy = document.createElement("button");
  copy.className = "copy-btn";
  copy.type = "button";
  copy.dataset.copy = code;
  const copyIcon = document.createElement("i");
  copyIcon.dataset.lucide = "copy";
  copyIcon.setAttribute("aria-hidden", "true");
  const copyLabel = document.createElement("span");
  copyLabel.textContent = "Copy";
  copy.append(copyIcon, copyLabel);
  row.append(codeEl, copy);

  const verify = document.createElement("a");
  verify.className = "inline-link verify-link";
  verify.href = "./verify-receipt.html";
  verify.dataset.code = code;
  verify.textContent = "Verify this receipt →";

  li.append(top, row, verify);
  return li;
}

const items = await listMyReceipts();
const list = document.querySelector(".receipt-list");
if (list) {
  list.textContent = "";
  if (items.length === 0) {
    list.appendChild(emptyState({
      icon: "receipt-text",
      title: "No receipts here yet",
      text: "Once you cast a vote, your receipt will show up here so you can check it anytime.",
      tag: "li",
    }));
  }
  for (const item of items) list.appendChild(receiptCard(item));
  wireCopyButtons(list);
  wireVerifyLinks(list);
  refreshIcons();
}
