// SPA-aware navigation helper. Uses the router when available, falls back to a full load.
export function goTo(url, { replace = false } = {}) {
  const navigate = window.__votexNavigate;
  if (typeof navigate === "function") {
    return navigate(url, { push: !replace, replace });
  }
  if (replace) window.location.replace(url);
  else window.location.href = url;
  return Promise.resolve();
}
