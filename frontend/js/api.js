// Thin fetch wrapper. The backend is the only source of truth for authorization —
// this file never makes an access-control decision, it only attaches the token and
// surfaces backend errors consistently.
const API_BASE = '/api';

// ---------------------------------------------------------------------------
// Theme (light/dark). An explicit user choice (persisted here) always wins over the
// OS-level prefers-color-scheme, which app.css falls back to when nothing is stored.
// This runs immediately, as the very first script on every page, specifically so the
// <html> attribute is set before the page has a chance to paint in the wrong theme.
// ---------------------------------------------------------------------------
const THEME_KEY = 'themePreference'; // 'light' | 'dark' | absent (= follow system)
function getThemePreference() {
  return localStorage.getItem(THEME_KEY);
}
function isDarkActive() {
  const pref = getThemePreference();
  if (pref === 'dark') return true;
  if (pref === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}
function applyTheme(pref) {
  if (pref === 'light' || pref === 'dark') document.documentElement.setAttribute('data-theme', pref);
  else document.documentElement.removeAttribute('data-theme');
}
const THEME_ICON_SUN = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v3M12 18.5v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>';
const THEME_ICON_MOON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/></svg>';
function updateThemeToggleIcon() {
  const btn = document.getElementById('themeToggleBtn');
  if (!btn) return;
  const dark = isDarkActive();
  btn.innerHTML = dark ? THEME_ICON_SUN : THEME_ICON_MOON;
  btn.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
}
function toggleTheme() {
  const next = isDarkActive() ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
  updateThemeToggleIcon();
}
applyTheme(getThemePreference());

function getToken() {
  return localStorage.getItem('token');
}
function getCurrentUser() {
  const raw = localStorage.getItem('user');
  return raw ? JSON.parse(raw) : null;
}
function setSession(token, user) {
  localStorage.setItem('token', token);
  localStorage.setItem('user', JSON.stringify(user));
}
function clearSession() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
}
function hasRole(...roles) {
  const user = getCurrentUser();
  if (!user) return false;
  return user.roles.some((r) => roles.includes(r));
}
function requireAuth() {
  if (!getToken()) {
    window.location.href = '/login.html';
    throw new Error('redirecting to login');
  }
}

async function api(path, { method = 'GET', body, isForm = false } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!isForm) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });

  if (res.status === 401) {
    clearSession();
    window.location.href = '/login.html';
    throw new Error('Session expired');
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const message = (data && data.error) || `Request failed (${res.status})`;
    const err = new Error(message);
    err.details = data && data.details;
    err.status = res.status;
    throw err;
  }
  return data;
}

function toast(message, type = 'info') {
  let stack = document.querySelector('.toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    document.body.appendChild(stack);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

// Mirrors backend/src/utils/cycleWindow.js exactly — direct expense entry is only open for
// the current month and the 2 before it; anything older needs the Excel template + Admin
// bulk-upload path instead. Kept here too so the UI can gate/hide the picker up front
// instead of only finding out from a 400 after the fact — the backend check is still the
// real authority.
const MAX_BACKDATE_MONTHS = 2;
function isCycleWithinDirectEntryWindow(cycle) {
  const now = new Date();
  const diff = (now.getFullYear() - cycle.year) * 12 + (now.getMonth() + 1 - cycle.month);
  return diff >= 0 && diff <= MAX_BACKDATE_MONTHS;
}

function fmtMoney(n) {
  if (n === null || n === undefined) return '—';
  return '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}
// Indian-style compact notation (K/L/Cr) for high-level summary figures — dashboards and
// chart labels, where scannability matters more than to-the-rupee precision. Never used for
// line items, deduction ledgers, or exports, where the exact amount is the point.
function fmtMoneyCompact(n) {
  if (n === null || n === undefined) return '—';
  const num = Number(n);
  const abs = Math.abs(num);
  if (abs >= 1e7) return '₹' + (num / 1e7).toFixed(2) + ' Cr';
  if (abs >= 1e5) return '₹' + (num / 1e5).toFixed(2) + ' L';
  if (abs >= 1e3) return '₹' + (num / 1e3).toFixed(1) + ' K';
  return '₹' + num.toLocaleString('en-IN');
}
function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
// Display-only relabeling: at this company the "SM" (first-line) reviewer role is always
// filled by an ASM, so the UI names it "ASM" everywhere a role/stage is shown as text.
// Every backend call, role check, URL param, and stored value still uses the real "SM"
// role/stage identifier completely untouched — only what a person reads changes.
function roleDisplay(role) {
  return role === 'SM' ? 'ASM' : role;
}

// Display-only shortening of a cycle's stored label ("October 2026" -> "Oct26") — the
// underlying label itself is left untouched since other logic (dashboard trend grouping,
// URL params) keys off its exact stored string; this only reformats it at render time.
function fmtCycleShort(label) {
  if (!label) return '—';
  const [monthName, year] = label.split(' ');
  if (!monthName || !year) return label;
  return monthName.slice(0, 3) + year.slice(-2);
}
function fmtDateTime(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// Day-of-week label for a claim date. Deliberately uses LOCAL getDay(), matching
// fmtDate()/fmtDateTime() above (toLocaleDateString with no explicit timeZone) — claim
// dates were seeded from naive local timestamps with no timezone marker, so local
// rendering is what actually round-trips to the calendar day the data represents. Using
// getUTCDay() here would silently disagree with the Date column on any date whose local
// midnight sits on the other side of a UTC day boundary.
const DAY_ABBREV = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function dayAbbrev(d) {
  if (!d) return '—';
  return DAY_ABBREV[new Date(d).getDay()];
}
function isSunday(d) {
  if (!d) return false;
  return new Date(d).getDay() === 0;
}

const SEVERITY_TO_BADGE = { GREEN: 'green', YELLOW: 'yellow', ORANGE: 'orange', RED: 'red' };
function severityBadge(sev) {
  const cls = SEVERITY_TO_BADGE[sev] || 'gray';
  return `<span class="badge ${cls}"><span class="dot ${cls}"></span>${sev}</span>`;
}

const STATUS_BADGE = {
  DRAFT: 'gray', SUBMITTED: 'blue', SYSTEM_VALIDATION: 'blue', SM_REVIEW: 'yellow', RSM_REVIEW: 'yellow',
  NSM_REVIEW: 'yellow', CENTRAL_VALIDATION: 'orange', CORRECTION_REQUIRED: 'orange', REJECTED: 'red',
  FINALIZED: 'green', READY_FOR_DISBURSEMENT: 'green', PAID: 'green', CANCELLED: 'gray',
};
function statusBadge(status) {
  const cls = STATUS_BADGE[status] || 'gray';
  return `<span class="badge ${cls}">${status.replace(/_/g, ' ').replace(/\bSM\b/, 'ASM')}</span>`;
}
