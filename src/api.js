// Thin client for the Express API. Every call goes to /api/* (Vite proxies it in dev,
// Vercel rewrites it in production). Vote totals are never sent from the browser.

const TOKEN_KEY = 'ledger-ballot-admin-token';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status; // 0 = network failure
  }
}

// Admin token lives in sessionStorage: it ends with the tab.
export function getToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
export function setToken(token) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* storage unavailable: the session just won't persist */
  }
}
export function clearToken() {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

async function request(method, path, { body, admin = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (admin) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON body (for example a gateway error page) */
  }

  if (!res.ok) {
    if (admin && res.status === 401) clearToken(); // expired or invalid session
    throw new ApiError(res.status, data?.error || `Request failed (${res.status})`);
  }
  return data;
}

const eid = (id) => encodeURIComponent(id);

export const api = {
  // public
  listElections: () => request('GET', '/elections'), // { elections, demoMode }
  getElection: (id) => request('GET', `/elections/${eid(id)}`), // { election, results, verification, headHash }
  getChain: (id) => request('GET', `/elections/${eid(id)}/chain`), // { electionId, blocks }
  verifyChain: (id) => request('GET', `/elections/${eid(id)}/verify`), // { valid, ... }
  castVote: (id, code, candidateId) =>
    request('POST', `/elections/${eid(id)}/vote`, { body: { code, candidateId } }), // { receipt }

  // admin
  async adminLogin(password) {
    const data = await request('POST', '/admin/login', { body: { password } });
    setToken(data.token);
    return data;
  },
  createElection: (input) => request('POST', '/admin/elections', { body: input, admin: true }), // { election, codes, genesis }
  addVoters: (id, count) =>
    request('POST', `/admin/elections/${eid(id)}/voters`, { body: { count }, admin: true }), // { codes }
  closeElection: (id) => request('POST', `/admin/elections/${eid(id)}/close`, { admin: true }), // { election, block }
  tamperElection: (id) => request('POST', `/admin/elections/${eid(id)}/tamper`, { admin: true }), // { tampered, blockIndex }
  deleteElection: (id) => request('DELETE', `/admin/elections/${eid(id)}`, { admin: true }), // { deleted }
};
