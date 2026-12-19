const LOCAL = 'http://localhost:5000';
const API =
  import.meta.env.VITE_API_URL ||
  (window.location.protocol === 'https:'
    ? window.location.origin
    : `http://${window.location.hostname}:5000`);
const nativeFetch = window.fetch.bind(window);

export function getVisitorId() {
  let id = localStorage.getItem('artipro_visitor_id');
  if (!id) {
    id = 'vis_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('artipro_visitor_id', id);
  }
  return id;
}

window.fetch = async (url, opts = {}) => {
  const ours = typeof url === 'string' && url.startsWith(LOCAL);
  if (ours) {
    url = API + url.slice(LOCAL.length);
    const token = localStorage.getItem('artipro_token');
    const headers = { 'X-Visitor-Id': getVisitorId(), ...(opts.headers || {}) };
    // Never attach a stale auth token to auth endpoints.
    const isAuthEndpoint = url.includes('/api/auth/');
    if (token && !isAuthEndpoint) headers.Authorization = `Bearer ${token}`;
    opts = { ...opts, headers };
  }
  const res = await nativeFetch(url, opts);
  if (ours && res.status === 401 && localStorage.getItem('artipro_token') && !url.includes('/api/auth/')) {
    // Clear only the invalid token and reload to reset state cleanly.
    localStorage.removeItem('artipro_token');
    window.location.reload();
  }
  return res;
};
