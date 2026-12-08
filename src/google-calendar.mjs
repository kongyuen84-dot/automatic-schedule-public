// Optional Node HTTP boundary. Native n8n uses its own Google OAuth2 credential.
// The trusted caller owns token acquisition/refresh; tokens never enter cycle state.
export function googleCalendarAdapter({ getAccessToken, fetcher = fetch, timeoutMs = 30000 } = {}) {
  if (typeof getAccessToken !== 'function') throw new TypeError('A trusted getAccessToken provider is required');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new TypeError('Invalid Calendar timeout');
  const request = async (r, method) => {
    let url;
    try { url = new URL(r.url); } catch { return { error: 'Invalid Calendar request URL' }; }
    if (url.origin !== 'https://www.googleapis.com' || !url.pathname.startsWith('/calendar/v3/') || url.username || url.password || url.hash || r.method !== method) {
      return { error: 'Calendar adapter rejected an unsupported endpoint or method' };
    }
    let token;
    try { token = await getAccessToken(); } catch { return { error: 'Calendar token provider failed' }; }
    if (typeof token !== 'string' || !token || /\s/.test(token)) return { error: 'Calendar token provider returned no usable token' };
    const headers = new Headers(r.headers ?? {});
    headers.delete('cookie');
    headers.set('authorization', `Bearer ${token}`);
    if (r.body !== undefined) headers.set('content-type', 'application/json');
    try {
      const response = await fetcher(url.href, {
        method, headers, body: r.body === undefined ? undefined : JSON.stringify(r.body),
        signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
      });
      const raw = await response.text();
      let body = raw;
      if (raw) { try { body = JSON.parse(raw); } catch { /* Retain non-JSON HTTP errors. */ } }
      else body = null;
      return { statusCode: response.status, headers: Object.fromEntries(response.headers.entries()), body };
    } catch {
      // Do not include transport/provider error text that might contain a token.
      return { error: 'Calendar transport failed; retain the command for reconciliation' };
    }
  };
  return {
    getPrimary: r => request(r, 'GET'), get: r => request(r, 'GET'),
    insert: r => request(r, 'POST'), patch: r => request(r, 'PATCH'),
  };
}
