// Small DOM + formatting helpers. Always textContent, server data is untrusted.
export function el(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** "000a91c4…e07f" for display; full value goes in the title attribute. */
export function shortHash(hash, head = 8, tail = 6) {
  if (!hash) return "n/a";
  return hash.length <= head + tail + 1 ? hash : `${hash.slice(0, head)}…${hash.slice(-tail)}`;
}

export function hashSpan(hash) {
  const span = el("code", "hash", shortHash(hash));
  span.title = hash ?? "";
  return span;
}

export function fmtTime(value) {
  if (!value) return "n/a";
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
}

/** Run `fn` now and every `ms`; stops on SPA navigation. */
export function poll(fn, ms) {
  fn();
  const id = window.setInterval(fn, ms);
  (window.__spaCleanups ??= []).push(() => window.clearInterval(id));
}
