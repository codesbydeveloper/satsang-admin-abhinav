// Thin client for the Satsang Spark backend (/api/v1). Errors come back as { error: { code, message } }.
import { API_BASE_URL } from './config.js';

const BASE = `${API_BASE_URL}/api/v1`;
// Session storage rules:
// - Remember me OFF: the admin token lives in sessionStorage only (gone when the browser closes).
// - Remember me ON: the admin token + the 30-day rolling refresh token live in localStorage.
// - The trusted-device token (DEVICE_KEY) is separate: it survives logout so this browser skips the email code.
const KEY = 'ssa_admin_token';
const REFRESH_KEY = 'ssa_admin_refresh';
export const DEVICE_KEY = 'satsang_admin_device';

const read = (store, k) => { try { return store.getItem(k); } catch { return null; } };
const write = (store, k, v) => { try { if (v) store.setItem(k, v); else store.removeItem(k); } catch { /* storage blocked: stay logged in for this page only */ } };

export function getToken() { return read(sessionStorage, KEY) || read(localStorage, KEY); }
export function getRefreshToken() { return read(localStorage, REFRESH_KEY); }
export const isRemembered = () => !!(read(localStorage, KEY) || getRefreshToken());
// Starts a session. remember: true → localStorage (token + refreshToken); false → sessionStorage (token only).
export function setSession({ token, refreshToken = null, remember = false }) {
  if (remember) { write(sessionStorage, KEY, null); write(localStorage, KEY, token); write(localStorage, REFRESH_KEY, refreshToken); }
  else { write(localStorage, KEY, null); write(localStorage, REFRESH_KEY, null); write(sessionStorage, KEY, token); }
}
// Ends the session (both storages). The trusted-device token is kept on purpose.
export function clearSession() { write(sessionStorage, KEY, null); write(localStorage, KEY, null); write(localStorage, REFRESH_KEY, null); }
// Kept for older callers: null ends the session; a token replaces the current one where it is stored.
export function setToken(t) {
  if (!t) clearSession();
  else write(isRemembered() ? localStorage : sessionStorage, KEY, t);
}
export function getDeviceToken() { return read(localStorage, DEVICE_KEY); }
export function setDeviceToken(t) { write(localStorage, DEVICE_KEY, t); }

// Expiry (seconds since epoch) of a JWT, or null if it is not a readable JWT.
export function tokenExpiry(t) {
  try {
    const part = String(t).split('.')[1];
    if (!part) return null;
    const exp = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))).exp;
    return typeof exp === 'number' ? exp : null;
  } catch { return null; }
}
export const REFRESH_EARLY_SECONDS = 60;   // renew this long before the admin token runs out
const expiresSoon = (t) => { const exp = tokenExpiry(t); return exp !== null && exp * 1000 - Date.now() < REFRESH_EARLY_SECONDS * 1000; };

// One refresh at a time: parallel requests share it (a refresh token works only once).
let refreshing = null;
let onRefreshed = () => {};
export function setRefreshedHandler(fn) { onRefreshed = fn; }
export function refreshSession() {
  if (refreshing) return refreshing;
  const rt = getRefreshToken();
  if (!rt) return Promise.resolve(null);
  refreshing = (async () => {
    try {
      const r = await api('/admin/auth/refresh', { method: 'POST', token: '', body: { refreshToken: rt } });
      setSession({ token: r.token, refreshToken: r.refreshToken, remember: true });
      onRefreshed(r);
      return r.token;
    } catch (e) {
      // 401 REFRESH_INVALID (logged out, password/role changed, 30 days passed): the session is over.
      // A network error keeps it, so a short outage does not sign anyone out.
      if (e.status === 401) clearSession();
      return null;
    } finally { refreshing = null; }
  })();
  return refreshing;
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export class ApiError extends Error {
  // details: field errors from a 400, e.g. [{ field: 'email', message: '…' }]
  constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; }
}

const isAuthPath = (path) => path.startsWith('/admin/auth/') || path.startsWith('/public/');

// raw: true returns the fetch Response itself on success (file downloads); errors are still read as JSON.
export async function api(path, { method = 'GET', body, token, params, raw = false, retried = false } = {}) {
  const qs = params ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')).toString() : '';
  // token: undefined = "use the admin session". /admin/auth/me is the session check on start, so it counts too.
  const sessionCall = token === undefined && (!isAuthPath(path) || path === '/admin/auth/me');
  // Remember me: renew the admin token just before it runs out (or when only the refresh token is left).
  if (sessionCall && getRefreshToken() && (!getToken() || expiresSoon(getToken()))) await refreshSession();
  const t = token ?? getToken();
  let res;
  try {
    res = await fetch(`${BASE}${path}${qs}`, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection.');
  }
  if (raw && res.ok) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data.error || {};
    // A stale admin session (never the login steps): try the refresh token once, else back to login.
    if (res.status === 401 && sessionCall) {
      if (!retried && getRefreshToken() && await refreshSession()) return api(path, { method, body, params, raw, retried: true });
      if (!isAuthPath(path)) onUnauthorized();
    }
    throw new ApiError(res.status, e.code || 'ERROR', e.message || `Request failed (${res.status})`, e.details);
  }
  return data;
}

// multipart/form-data upload with progress (fetch cannot report upload progress, so this uses XMLHttpRequest).
// The file goes in the form field "file", after the text fields; `files` holds more files by field name (empty ones are left out). onProgress(0–100); signal (AbortController) cancels:
// rejects with ApiError code 'ABORTED'. Same session rules as api(): refresh just before expiry, one retry on a 401.
export async function upload(path, { method = 'POST', file, files = {}, fields = {}, onProgress, signal, retried = false } = {}) {
  if (getRefreshToken() && (!getToken() || expiresSoon(getToken()))) await refreshSession();
  const t = getToken();
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) form.append(k, v);
  form.append('file', file);
  for (const [k, f] of Object.entries(files)) if (f) form.append(k, f);
  const { status, data } = await new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new ApiError(0, 'ABORTED', 'Upload cancelled.')); return; }
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${BASE}${path}`);
    if (t) xhr.setRequestHeader('Authorization', `Bearer ${t}`);
    if (xhr.upload && onProgress) xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100))); };
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText || '{}'); } catch { /* not JSON, e.g. a proxy's error page */ }
      resolve({ status: xhr.status, data: body });
    };
    xhr.onerror = () => reject(new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection.'));
    xhr.onabort = () => reject(new ApiError(0, 'ABORTED', 'Upload cancelled.'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
  if (status >= 200 && status < 300) return data;
  const e = data.error || {};
  if (status === 401) {
    if (!retried && getRefreshToken() && await refreshSession()) return upload(path, { method, file, files, fields, onProgress, signal, retried: true });
    onUnauthorized();
  }
  // A proxy in front of the API may refuse a big body with its own (non-JSON) 413 page.
  const code = e.code || (status === 413 ? 'FILE_TOO_LARGE' : 'ERROR');
  throw new ApiError(status, code, e.message || (status === 413 ? 'The file is too large.' : `Upload failed (${status})`), e.details);
}

export const adminApi = {
  // Step 1. A trusted device (deviceToken) can finish here with step: 'done'; otherwise step: 'email_otp'.
  login: (email, password, { deviceToken, rememberMe = false } = {}) => api('/admin/auth/login', { method: 'POST', token: '',
    body: { email, password, rememberMe, ...(deviceToken ? { deviceToken } : {}) } }),
  // Step 2: the 6-digit code emailed after a correct password. token: '' so no admin token is ever sent with it.
  // trustDevice: true → the answer carries a new deviceToken for this browser.
  verifyOtp: (challengeToken, code, trustDevice = false) => api('/admin/auth/verify-otp', { method: 'POST', token: '',
    body: { challengeToken, code, ...(trustDevice ? { trustDevice: true } : {}) } }),
  resendOtp: (challengeToken) => api('/admin/auth/resend-otp', { method: 'POST', token: '', body: { challengeToken } }),
  me: () => api('/admin/auth/me'),
  logout: () => api('/admin/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword, newPassword) => api('/admin/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } }),
  // Trusted devices: your own (both roles) and, for Full Admins, any admin's.
  myDevices: () => api('/admin/me/devices'),
  removeMyDevice: (id) => api(`/admin/me/devices/${id}`, { method: 'DELETE' }),
  adminDevices: (adminId) => api(`/admin/admins/${adminId}/devices`),
  removeAdminDevice: (adminId, deviceId) => api(`/admin/admins/${adminId}/devices/${deviceId}`, { method: 'DELETE' }),
  admins: () => api('/admin/admins'),   // { admins, fullAdminLimit: { max, used } }
  createAdmin: (b) => api('/admin/admins', { method: 'POST', body: b }),
  updateAdmin: (id, b) => api(`/admin/admins/${id}`, { method: 'PATCH', body: b }),   // { role? , active? }
  resendInvite: (id) => api(`/admin/admins/${id}/resend-invite`, { method: 'POST' }),
  cancelInvite: (id) => api(`/admin/admins/${id}`, { method: 'DELETE' }),
  // Public invite page: token: '' so an admin token in this browser is never sent along.
  inviteInfo: (inviteToken) => api(`/admin/auth/invite/${encodeURIComponent(inviteToken)}`, { token: '' }),
  acceptInvite: (inviteToken, password) => api('/admin/auth/accept-invite', { method: 'POST', token: '', body: { token: inviteToken, password } }),
  resetAdminPassword: (id, newPassword) => api(`/admin/admins/${id}/reset-password`, { method: 'POST', body: { newPassword } }),
  users: (params) => api('/admin/users', { params }),
  // Export to CSV (Full Admin; audited users.exported): the same filters and sort as users(), every page.
  // Returns { blob, filename }; the server names it satsang-spark-users-YYYY-MM-DD.csv.
  exportUsersCsv: async (params) => {
    const res = await api('/admin/users/export.csv', { params, raw: true });
    const m = /filename="?([^";]+)"?/i.exec(res.headers?.get?.('content-disposition') || '');
    return { blob: await res.blob(), filename: m ? m[1] : `satsang-spark-users-${new Date().toISOString().slice(0, 10)}.csv` };
  },
  user: (id) => api(`/admin/users/${id}`),
  // Loyadham Online Satsang Classes: action 'verify' | 'reject' | 'confirm_interest' | 'reset' (Full Admin; audited).
  studentStatusAction: (profileId, action) => api(`/admin/profiles/${profileId}/student-status`, { method: 'POST', body: { action } }),
  // Sparks (Full Admin; backend chunk 2.1). Balance: { profileId, balance, lifetimeEarned, lifetimeSpent, pending }.
  profileSparks: (profileId) => api(`/admin/profiles/${profileId}/sparks`),
  // History, newest first: { page, pageSize, total, items: [{ id, transactionId, amount, type, status, note, createdBy, createdAt, … }] }.
  sparksHistory: (profileId, params) => api(`/admin/profiles/${profileId}/sparks/history`, { params }),
  // amount ≠ 0 (negative deducts), reason 3–255 chars (audited sparks.adjusted). transactionId makes a retry safe.
  // 201 new / 200 duplicate: { duplicate, transaction, balance, … }; 409 INSUFFICIENT_SPARKS { details: { balance, needed } }.
  adjustSparks: (profileId, { amount, reason, transactionId }) => api(`/admin/profiles/${profileId}/sparks/adjust`, { method: 'POST', body: { amount, reason, transactionId } }),
  // Reward per activity and age group: { activities, ageGroups: [{ key, label }], rewards: [{ activity, ageGroup, sparks, defaultSparks, isDefault, … }], note }.
  sparksConfig: () => api('/admin/sparks/config'),
  // Partial update: { rewards?: [{ activity, ageGroup, sparks }] (never empty), puzzleRules?: { minSecondsPerWord?, minSecondsPerDifference?, minSecondsPerPiece?, jigsawSessionMinutes?, rewardsPerPuzzlePerDay?, featuredBonus?,
  // jigsawPieces?: { [ageGroup]: count }, jigsawRotation?: { [ageGroup]: boolean } (never empty) } }.
  // Audited sparks.config_changed. Returns { changed: [{ activity, ageGroup, from, to }], puzzleRulesChanged: [{ rule, ageGroup?, from, to }], …config }.
  saveSparksConfig: (b) => api('/admin/sparks/config', { method: 'PUT', body: b }),
  // Home tab (M2 chunk 2.3C; backend 2.3A). News: Full Admin + Content Editor; everything else Full Admin only.
  // News list: { page, pageSize, total, items: [{ id, title: { en, gu }, body: { en, gu }, imageUrl, publishAt, pinned, active, … }] }.
  news: (params) => api('/admin/news', { params }),   // q, status all|published|scheduled|inactive, page, pageSize
  createNews: (b) => api('/admin/news', { method: 'POST', body: b }),   // audited news.created
  updateNews: (id, b) => api(`/admin/news/${id}`, { method: 'PATCH', body: b }),   // only the fields sent change
  deleteNews: (id) => api(`/admin/news/${id}`, { method: 'DELETE' }),
  // Feedback: { page, pageSize, total, openCount, items: [{ id, username, isChild, category, message, status, adminNote, … }] }.
  feedback: (params) => api('/admin/feedback', { params }),   // q ("#12" = id), status all|open|resolved, category all|bug|idea|other
  updateFeedback: (id, status, note) => api(`/admin/feedback/${id}`, { method: 'PATCH', body: { status, ...(note !== undefined ? { note } : {}) } }),
  // Daily Spin wheel: { isDefault, segments: [{ index, label, sparks, weight, chancePercent }], note }. PUT replaces the wheel.
  spinSegments: () => api('/admin/home/spin-segments'),
  saveSpinSegments: (segments) => api('/admin/home/spin-segments', { method: 'PUT', body: { segments } }),
  // Daily Spin "today's top winners" (usernames only) in the app: { enabled, isDefault, defaultEnabled, updatedBy, updatedAt }.
  // PUT { enabled } is audited spin.winners_toggled; off → the app's GET /spin/winners/today returns winners: [].
  spinWinners: () => api('/admin/home/spin-winners'),
  saveSpinWinners: (enabled) => api('/admin/home/spin-winners', { method: 'PUT', body: { enabled } }),
  // Streak Bonus: { isDefault, amounts: [day 1, day 2, …] } (days after the last repeat the last).
  streakBonus: () => api('/admin/home/streak-bonus'),
  saveStreakBonus: (amounts) => api('/admin/home/streak-bonus', { method: 'PUT', body: { amounts } }),
  // Streak milestones: { milestones: [{ day, sparks, active, updatedBy, updatedAt }], note }. PUT replaces the whole list
  // ([] = none); audited streak.milestones_changed.
  streakMilestones: () => api('/admin/home/streak-milestones'),
  saveStreakMilestones: (milestones) => api('/admin/home/streak-milestones', { method: 'PUT', body: { milestones } }),
  // Donate button: { donateUrl, isDefault, defaultDonateUrl }. "" hides the button in the app.
  donateUrl: () => api('/admin/home/donate-url'),
  saveDonateUrl: (donateUrl) => api('/admin/home/donate-url', { method: 'PUT', body: { donateUrl } }),
  // Background music + opening jingle (M2 chunk 2.4C; backend 2.4A; Full Admin + Content Editor; every change audited).
  // List: { tracks: [{ id, slot (1–3 | null), title: { en, gu }, url, version, mimeType, duration (s), size, active, … }],
  //         jingle: null | { url, version, mimeType, duration, size, updatedBy, updatedAt }, limits: { maxBytes, maxMb, extensions, featuredSlots } }.
  music: () => api('/admin/music'),
  // MP3 / OGG / M4A ≤ limits.maxMb. 201 { track }; 400 FILE_TYPE_NOT_ALLOWED / AUDIO_INVALID, 413 FILE_TOO_LARGE, 409 TRACK_DUPLICATE.
  uploadTrack: (file, { titleEn, titleGu }, opts = {}) => upload('/admin/music', { file, fields: { titleEn, titleGu: titleGu || undefined }, ...opts }),
  // { titleEn?, titleGu? (null clears), active? }. Deactivating a featured track: 409 TRACK_FEATURED.
  updateTrack: (id, b) => api(`/admin/music/${id}`, { method: 'PATCH', body: b }),
  deleteTrack: (id) => api(`/admin/music/${id}`, { method: 'DELETE' }),   // 409 TRACK_FEATURED while in a slot
  // slots: exactly 3 entries, [slot 1, slot 2, slot 3], each a track id or null. Returns { slots, tracks }.
  saveFeatured: (slots) => api('/admin/music/featured', { method: 'PUT', body: { slots } }),
  // Single sounds: key = 'jingle' (opening jingle) | 'onboarding' (setup background loop) | 'congrats'. A failed upload
  // keeps the current file. PUT 201 first upload / 200 replace: { [key]: sound }; DELETE 404 <KEY>_NOT_FOUND when none.
  // The list (GET /admin/music) also returns onboarding: null | sound and congrats: null | sound.
  uploadSound: (key, file, opts = {}) => upload(`/admin/music/${key}`, { method: 'PUT', file, ...opts }),
  deleteSound: (key) => api(`/admin/music/${key}`, { method: 'DELETE' }),
  // Dress Up (M2 chunk 2.5C; backend 2.5A /admin/dressup). Full Admin + Content Editor; prices and the canvas size are
  // Full Admin only (403 ROLE_FORBIDDEN). Every change is audited (dressup.*).
  // { idols: [{ key, name: { en, gu }, canvas: { width, height }, base: null | { url, version, thumbnail, placeholder }, active,
  //   categories: [{ key, name, layerOrder, items: [{ id, name, price, sortOrder, offset: { x, y }, placeholder, image, thumbnail,
  //   active, ownedCount, … }] }] }], limits: { maxBytes, maxMb, thumbnailSize, maxOffset, maxPrice, maxShangars } }.
  dressup: () => api('/admin/dressup'),
  // { nameEn?, nameGu?, active?, canvasWidth?, canvasHeight? } → { idol }. Canvas: 409 CANVAS_LOCKED once real art exists.
  updateIdol: (idol, b) => api(`/admin/dressup/idols/${idol}`, { method: 'PATCH', body: b }),
  // PNG, exactly the canvas size (transparency optional). 201 first / 200 replaced: { idol, base }.
  uploadBase: (idol, file, opts = {}) => upload(`/admin/dressup/idols/${idol}/base`, { method: 'PUT', file, ...opts }),
  // Every category key of the idol exactly once, first = lowest layer. 400 ORDER_INVALID otherwise.
  reorderCategories: (idol, categories) => api(`/admin/dressup/idols/${idol}/categories/order`, { method: 'PUT', body: { categories } }),
  updateCategory: (idol, category, b) => api(`/admin/dressup/idols/${idol}/categories/${category}`, { method: 'PATCH', body: b }),   // { nameEn?, nameGu? }
  reorderItems: (idol, category, itemIds) => api(`/admin/dressup/idols/${idol}/categories/${category}/items/order`, { method: 'PUT', body: { itemIds } }),
  // Transparent PNG, exactly the canvas size. fields: idol, category, nameEn, nameGu?, price? (Full Admin), active?. 201 { item }.
  // 400 IMAGE_SIZE_MISMATCH { width, height, expected } / IMAGE_NO_ALPHA / IMAGE_INVALID / FILE_TYPE_NOT_ALLOWED, 413 FILE_TOO_LARGE.
  createItem: (file, fields, opts = {}) => upload('/admin/dressup/items', { file, fields, ...opts }),
  // { nameEn?, nameGu?, price? (Full Admin; 409 FREE_ITEM_PRICE_LOCKED for a free item), sortOrder?, active?, offsetX?, offsetY? } → { item }.
  updateItem: (id, b) => api(`/admin/dressup/items/${id}`, { method: 'PATCH', body: b }),
  // Same rules as createItem; keeps the item, its price and owners and clears the placeholder flag. 200 { item }.
  replaceItemImage: (id, file, opts = {}) => upload(`/admin/dressup/items/${id}/image`, { method: 'PUT', file, ...opts }),
  // { deleted: true } or, when owned or in a saved look, { deleted: false, deactivated: true, ownedBy, savedShangars }.
  deleteItem: (id) => api(`/admin/dressup/items/${id}`, { method: 'DELETE' }),
  // Thakorji Shangar (client request Dec 2026; backend /admin/dressup/thakorji-shangar). Items come from the app catalogue and are
  // known by their stable catalog key <group>:<slug>; no upload or delete. Full Admin + Content Editor read and edit names / active /
  // order; price and the category lock are Full Admin only (403 ROLE_FORBIDDEN). Audited dressup.shangar_item_updated /
  // dressup.category_locked / dressup.category_unlocked.
  // { idol, idolActive, categories: [{ key, name: { en, gu }, layerOrder, locked }], groups: [{ key, name: { en, gu }, category,
  //   items: [{ id, catalogKey, name: { en, gu }, price, free, active, locked, sortOrder, ownedCount, savedShangars, … }] }],
  //   limits: { maxPrice, maxShangars } }.
  shangar: () => api('/admin/dressup/thakorji-shangar'),
  // { nameEn?, nameGu? (null = none), price? (Full Admin; 0 = Free), active?, sortOrder? } → { item }. 404 ITEM_NOT_FOUND.
  updateShangarItem: (catalogKey, b) => api(`/admin/dressup/thakorji-shangar/items/${catalogKey}`, { method: 'PATCH', body: b }),
  // Full Admin only → { category }. 404 CATEGORY_NOT_FOUND.
  setShangarCategoryLock: (category, locked) => api(`/admin/dressup/thakorji-shangar/categories/${category}`, { method: 'PATCH', body: { locked } }),
  // Question Bank (M3 chunk 3.1B; backend 3.1A). Full Admin + Content Editor; deleting is Full Admin only. Audited question.* / quiz_group.*.
  // List: { questions: [adminView], page, pageSize, total }. Filters: mode, ageGroup, quizGroupId (id | 'none'), type / difficulty /
  // status / useIn (comma lists), search, sort, page, pageSize ≤ 100. adminView: { id, mode, quizGroup: { id, name: { en, gu } } | null,
  // type, status, text, explanation, difficulty, useIn, ageGroups, options: [{ id, text, isCorrect, correctPosition }], image, imageFileName,
  // publishProblems: [{ field, message }], stats: { timesAnswered, timesCorrect, correctRate }, … }.
  questions: (params) => api('/admin/questions', { params }),
  question: (id) => api(`/admin/questions/${id}`),
  // { limits: { questionMax, optionMax, explanationMax } }: characters = code points of the trimmed NFC text.
  questionConfig: () => api('/admin/questions/config'),
  // Always a draft. 400 QUESTION_INVALID { details: [{ field, message }] }, QUIZ_GROUP_NOT_FOUND / QUIZ_GROUP_MODE_MISMATCH. → { question }
  createQuestion: (b) => api('/admin/questions', { method: 'POST', body: b }),
  // Any fields; options replace the old ones. A published question must stay publishable (400 QUESTION_NOT_PUBLISHABLE).
  updateQuestion: (id, b) => api(`/admin/questions/${id}`, { method: 'PATCH', body: b }),
  duplicateQuestion: (id) => api(`/admin/questions/${id}/duplicate`, { method: 'POST' }),   // 201 { question } (a draft)
  // action: 'publish' | 'unpublish' | 'archive'. 409 STATUS_CONFLICT when already there; publish 400 QUESTION_NOT_PUBLISHABLE.
  questionStatus: (id, action) => api(`/admin/questions/${id}/${action}`, { method: 'POST' }),
  // Full Admin. { deleted: true } for a draft; { deleted: false, archived: true } for a published / archived one.
  deleteQuestion: (id) => api(`/admin/questions/${id}`, { method: 'DELETE' }),
  // PNG / JPEG ≤ 5 MB, ≤ 4096 px a side. → { question }. 400 FILE_TYPE_NOT_ALLOWED / IMAGE_INVALID / IMAGE_TOO_LARGE, 413 FILE_TOO_LARGE.
  uploadQuestionImage: (id, file, opts = {}) => upload(`/admin/questions/${id}/image`, { method: 'PUT', file, ...opts }),
  deleteQuestionImage: (id) => api(`/admin/questions/${id}/image`, { method: 'DELETE' }),
  // { threshold, useIn, modes: [{ mode, published, warning, ageGroups: [{ key, label, published, warning }],
  //   quizGroups: [{ id, name, active, published, warning, ageGroups }], withoutGroup }] }
  questionCounts: (useIn) => api('/admin/questions/counts', { params: { useIn } }),
  // format 'xlsx' | 'csv' → { blob, filename }
  questionTemplate: (format = 'xlsx') => download('/admin/questions/template', { format }, `Satsang-Spark-Question-Template.${format}`),
  // The list's filters, every page, template columns (audited question.exported).
  exportQuestionsCsv: (params) => download('/admin/questions/export.csv', params, `satsang-spark-questions-${new Date().toISOString().slice(0, 10)}.csv`),
  // Nothing saved: { importId, fileName, expiresAt, summary: { rows, ready, errors, skipped, newQuizGroups }, rows: [{ row, status, … }] }
  previewQuestionImport: (file, opts = {}) => upload('/admin/questions/import/preview', { file, ...opts }),
  // 201 { imported, questionIds, createdQuizGroups, summary, rows }. 404 IMPORT_NOT_FOUND, 409 IMPORT_EXPIRED / IMPORT_ALREADY_CONFIRMED.
  confirmQuestionImport: (importId) => api(`/admin/questions/import/${importId}/confirm`, { method: 'POST' }),
  // Quiz groups: { quizGroups: [{ id, mode, name: { en, gu }, type, active, sortOrder, questions, published, … }] }
  quizGroups: (mode) => api('/admin/quiz-groups', { params: { mode } }),
  createQuizGroup: (b) => api('/admin/quiz-groups', { method: 'POST', body: b }),   // { mode, nameEn, nameGu?, type?, active? }; 409 QUIZ_GROUP_EXISTS
  updateQuizGroup: (id, b) => api(`/admin/quiz-groups/${id}`, { method: 'PATCH', body: b }),   // { nameEn?, nameGu?, type?, active? }
  reorderQuizGroups: (mode, ids) => api('/admin/quiz-groups/order', { method: 'PUT', body: { mode, ids } }),   // every id of the mode once
  deleteQuizGroup: (id) => api(`/admin/quiz-groups/${id}`, { method: 'DELETE' }),   // Full Admin; 409 QUIZ_GROUP_IN_USE
  // Puzzles (M3 Puzzles part 1). Full Admin + Content Editor; deleting is Full Admin only. Audited puzzle.*.
  // List: { puzzles: [{ id, type, title: { en, gu }, status draft|published, difficulty easy|medium|hard, ageGroups, sortOrder, content: { wordsEn, wordsGu: [{ word, hint }] },
  //   sample, publishProblems, … }], page, pageSize, total }. Filters: type, status, difficulty, ageGroup, search, page, pageSize ≤ 100.
  puzzles: (params) => api('/admin/puzzles', { params }),
  // Read only, both roles: { puzzleRules: { minSecondsPerPiece, jigsawPieces: { [ageGroup]: count }, jigsawRotation: { [ageGroup]: boolean } } }.
  puzzlesConfig: () => api('/admin/puzzles/config'),
  createPuzzle: (b) => api('/admin/puzzles', { method: 'POST', body: b }),   // always a draft → { puzzle }
  updatePuzzle: (id, b) => api(`/admin/puzzles/${id}`, { method: 'PATCH', body: b }),   // content is replaced as a whole → { puzzle }
  // action: 'publish' | 'unpublish'. 409 STATUS_CONFLICT when already there; publish 400 PUZZLE_NOT_PUBLISHABLE. → { puzzle }
  puzzleStatus: (id, action) => api(`/admin/puzzles/${id}/${action}`, { method: 'POST' }),
  deletePuzzle: (id) => api(`/admin/puzzles/${id}`, { method: 'DELETE' }),   // Full Admin; 409 PUZZLE_PUBLISHED
  // Guess the Difference (M3 Puzzles part 2): side 'a' (the original) | 'b' (with the differences). PUT multipart "file"
  // (PNG / JPEG ≤ 5 MB, ≤ 4096 px a side); a published puzzle must stay publishable (same shape). Both → { puzzle } with
  // content.imageA / imageB = { url, version, width, height, fileName, … }. DELETE 404 IMAGE_NOT_FOUND. Audited puzzle.image_*.
  // Jigsaw (part 3): side null, its one picture (content.image).
  uploadPuzzleImage: (id, side, file, opts = {}) => upload(`/admin/puzzles/${id}/${side ? `images/${side}` : 'image'}`, { method: 'PUT', file, ...opts }),
  deletePuzzleImage: (id, side) => api(`/admin/puzzles/${id}/${side ? `images/${side}` : 'image'}`, { method: 'DELETE' }),
  // New York days, today and later: { today, featured: [{ date, puzzle: { id, type, title, status } }] }
  featuredPuzzles: () => api('/admin/puzzles/featured'),
  setFeaturedPuzzle: (date, puzzleId) => api(`/admin/puzzles/featured/${date}`, { method: 'PUT', body: { puzzleId } }),   // 400 DATE_IN_PAST, 409 PUZZLE_NOT_PUBLISHED
  clearFeaturedPuzzle: (date) => api(`/admin/puzzles/featured/${date}`, { method: 'DELETE' }),
  // Learn tab part 1 (M3): the Sanatan PDF library. Full Admin + Content Editor. Audited learn_pdf.*.
  // { pdfs: [{ id, title: { en, gu }, description: { en, gu }, cover: { url, version, width, height } | null, url, size, pageCount,
  //   files: { en: { url, version, mimeType, size, pageCount }, gu: same, every field null without a Gujarati file }, sha256Gu, published,
  //   sortOrder, … }], limits: { maxBytes, maxMb, coverMaxMb, titleMax, descriptionMax, … } }, in display order.
  sanatanPdfs: () => api('/admin/learn/sanatan-pdfs'),
  // PDF ≤ 25 MB, cover (or null) PNG / JPEG ≤ 5 MB; fields: titleEn, titleGu?, descriptionEn?, descriptionGu?. 201 { pdf }, unpublished, last.
  // 400 FILE_TYPE_NOT_ALLOWED / PDF_INVALID / PDF_PASSWORD_PROTECTED / IMAGE_INVALID / IMAGE_TOO_LARGE, 413 FILE_TOO_LARGE, 409 PDF_DUPLICATE.
  createSanatanPdf: (file, cover, fields, opts = {}) => upload('/admin/learn/sanatan-pdfs', { file, files: { cover }, fields, ...opts }),
  updateSanatanPdf: (id, b) => api(`/admin/learn/sanatan-pdfs/${id}`, { method: 'PATCH', body: b }),   // the texts; null clears an optional one
  replaceSanatanPdfFile: (id, file, opts = {}) => upload(`/admin/learn/sanatan-pdfs/${id}/file`, { method: 'PUT', file, ...opts }),
  // Optional Gujarati PDF (same checks as the English file; 409 PDF_DUPLICATE if it is any entry's English or Gujarati file).
  // Upload or replace → { pdf } with files.gu set; remove → every files.gu field null, 404 GUJARATI_FILE_NOT_FOUND when there is none.
  uploadSanatanPdfGujarati: (id, file, opts = {}) => upload(`/admin/learn/sanatan-pdfs/${id}/gujarati-file`, { method: 'PUT', file, ...opts }),
  deleteSanatanPdfGujarati: (id) => api(`/admin/learn/sanatan-pdfs/${id}/gujarati-file`, { method: 'DELETE' }),
  uploadSanatanPdfCover: (id, file, opts = {}) => upload(`/admin/learn/sanatan-pdfs/${id}/cover`, { method: 'PUT', file, ...opts }),
  deleteSanatanPdfCover: (id) => api(`/admin/learn/sanatan-pdfs/${id}/cover`, { method: 'DELETE' }),
  publishSanatanPdf: (id, published) => api(`/admin/learn/sanatan-pdfs/${id}/${published ? 'publish' : 'unpublish'}`, { method: 'POST' }),
  reorderSanatanPdfs: (ids) => api('/admin/learn/sanatan-pdfs/order', { method: 'PUT', body: { ids } }),   // every id once, else 400 ORDER_INVALID
  deleteSanatanPdf: (id) => api(`/admin/learn/sanatan-pdfs/${id}`, { method: 'DELETE' }),
  setAgeGroup: (profileId, ageGroup, reason) => api(`/admin/users/profiles/${profileId}/age-group`, { method: 'PATCH', body: { ageGroup, reason } }),
  words: () => api('/admin/blocked-words'),
  addWord: (word, kind) => api('/admin/blocked-words', { method: 'POST', body: { word, kind } }),
  removeWord: (id) => api(`/admin/blocked-words/${id}`, { method: 'DELETE' }),
  audit: (params) => api('/admin/audit-log', { params }),
  // One call fills the whole dashboard; the 7/30-day toggle slices the 30-day series in the browser.
  dashboard: () => api('/admin/dashboard', { params: { days: 30, recent: 5, activity: 10 } }),
  // Deletion requests (list, approve, reject): SAMPLE DATA in src/api/deletionRequests.js until the backend has them.
  // Deletes the account and every profile on it (a parent's child profiles too); reason is audited.
  // Referrals (Full Admin): settings (audited as referral_settings.updated) and the list (usernames, never emails).
  referralSettings: () => api('/admin/referrals/settings'),
  saveReferralSettings: (settings) => api('/admin/referrals/settings', { method: 'PUT', body: settings }),
  referrals: (params) => api('/admin/referrals', { params }),
  // For a parent: deletes the parent account and every child profile (the parent is emailed; email kept 30 days).
  deleteUserAccount: (accountId, reason) => api(`/admin/users/${accountId}`, { method: 'DELETE', body: { confirm: true, reason } }),
  // Deletes ONE child profile and only its own data; the parent and other children are untouched (audited child.deleted).
  // 200 { deleted, profileId, parentAccountId, sessionsEnded }; 409 NOT_A_CHILD_PROFILE for an adult's own profile.
  deleteProfile: (profileId, reason) => api(`/admin/users/profiles/${profileId}`, { method: 'DELETE', body: { confirm: true, reason } }),
  // NOT CONNECTED YET: the screen is designed, the backend endpoint doesn't exist. Suggested route:
  //   renameProfile: PATCH  /admin/users/profiles/:id/username { username, reason }
  renameProfile: (_profileId, _username, _reason) => notConnected(),
};

// A file from the API (raw response) → { blob, filename }; the server's Content-Disposition name wins.
async function download(path, params, fallback) {
  const res = await api(path, { params, raw: true });
  const m = /filename="?([^";]+)"?/i.exec(res.headers?.get?.('content-disposition') || '');
  return { blob: await res.blob(), filename: m ? m[1] : fallback };
}

const notConnected = () => Promise.reject(new ApiError(501, 'NOT_CONNECTED', 'This action is designed but not connected to the server yet. Nothing was changed.'));

// The public delete-account page uses submitPublicRequest in src/api/deletionRequests.js (sample data for now).
// When it is connected, call api(..., { token: '' }) so an admin token in this browser is never sent.

// Age groups (keys + display labels): src/ageGroups.js is the one list.
