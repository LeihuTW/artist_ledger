/* 繪師委託帳本｜手機版（PWA）
 * 電腦版由 Electron 的 preload 提供 window.api；手機版在瀏覽器裡用 IndexedDB 做出同樣的 window.api，
 * 畫面（app.js）兩邊共用。資料存在這支手機的瀏覽器裡，另外可以透過使用者自己的 Apps Script 和電腦同步。
 */
(function () {
'use strict';
const M = window.Model, Sh = window.Sheets, Cloud = window.Cloud;
const VERSION = '1.9.0'; // 打包時（scripts/build-web.js）換成 package.json 的版本
const DBNAME = 'artist-ledger';

// ───────── IndexedDB ─────────
let idb = null;
let fxCache = null;
function openIdb() {
  if (idb) return Promise.resolve(idb);
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DBNAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('files'); };
    r.onsuccess = () => { idb = r.result; resolve(idb); };
    r.onerror = () => reject(r.error);
  });
}
function tx(store, mode, fn) {
  return openIdb().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(store, mode); const os = t.objectStore(store);
    const req = fn(os);
    t.oncomplete = () => resolve(req && req.result);
    t.onerror = () => reject(t.error);
  }));
}
const kvGet = (k) => tx('kv', 'readonly', (os) => os.get(k));
const kvSet = (k, v) => tx('kv', 'readwrite', (os) => os.put(v, k));
const fileGet = (k) => tx('files', 'readonly', (os) => os.get(k));
const fileSet = (k, v) => tx('files', 'readwrite', (os) => os.put(v, k));
const fileDel = (k) => tx('files', 'readwrite', (os) => os.delete(k));
const fileKeys = () => tx('files', 'readonly', (os) => os.getAllKeys());

// ───────── 狀態 ─────────
const st = { config: null, dbs: {}, urls: new Map(), listeners: { db: [], cloud: [], sync: [], backup: [] }, cloudRunning: {}, epoch: 1 };
const cur = () => st.dbs[st.config.book];
const emit = (k, v) => st.listeners[k].forEach((fn) => { try { fn(v); } catch (e) { console.error(e); } });

async function saveDb(db) {
  db.meta.rev = Math.max((Number(db.meta.rev) || 0) + 1, Date.now()); // 每存一次換一個版號（見 putDb）
  await kvSet('db-' + db.book, JSON.parse(JSON.stringify(db)));
}
async function saveConfig() { await kvSet('config', st.config); }

// 沒有任何一本帳用到的圖（在別台裝置刪掉的委託、刪委託人留下的圖…）：
// 第一次發現先記下日期，30 天後還是沒用到才刪；多餘的縮圖直接刪
async function sweepFiles() {
  try {
    const keep = new Set();
    const walk = (v) => { if (typeof v === 'string') { if (v.startsWith('files/')) keep.add(v); } else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x); };
    for (const d of Object.values(st.dbs)) walk(d);
    const seen = (await kvGet('orphans')) || {}, next = {}, now = Date.now();
    for (const k of (await fileKeys()) || []) {
      if (keep.has(k)) continue;
      const at = seen[k] || now;
      if (now - at > 30 * 86400000) await fileDel(k); else next[k] = at;
    }
    await kvSet('orphans', next);
    for (const k of (await tx('kv', 'readonly', (os) => os.getAllKeys())) || []) if (String(k).startsWith('th:') && !keep.has(String(k).slice(3))) await tx('kv', 'readwrite', (os) => os.delete(k));
  } catch (e) { /* 清不了不影響使用 */ }
}

const ready = (async () => {
  st.config = Object.assign({ book: 'artist', cloud: { url: '', token: '', auto: true } }, (await kvGet('config')) || {});
  st.config.cloud = Object.assign({ url: '', token: '', auto: true }, st.config.cloud || {});
  for (const b of M.BOOKS) {
    const raw = await kvGet('db-' + b);
    const db = M.normalizeDb(raw || null, b); db.book = b;
    if (!raw) M.stampChanges(null, db);
    st.dbs[b] = db;
  }
  await sweepFiles();
  // 圖片先做好網址，畫面才能同步拿到
  for (const k of (await fileKeys()) || []) {
    const rec = await fileGet(k);
    if (rec && rec.blob) st.urls.set(k, URL.createObjectURL(rec.blob));
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();

// ───────── 檔案 ─────────
const safeName = (n) => String(n || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(-120);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2));
async function importOne(file, kind) {
  const id = uuid();
  const rel = ['files', kind || 'misc', M.today().slice(0, 7), `${id.slice(0, 8)}_${safeName(file.name)}`].join('/');
  await fileSet(rel, { blob: file, name: file.name, size: file.size, type: file.type, at: Date.now() });
  st.urls.set(rel, URL.createObjectURL(file));
  return { id, file: rel, name: file.name, size: file.size, addedAt: M.today(), addedTs: Date.now(), caption: '' };
}
function pick(opts) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    if (opts && opts.images) inp.accept = 'image/*';
    if (!(opts && opts.single)) inp.multiple = true;
    inp.style.display = 'none';
    inp.addEventListener('change', () => { resolve(Array.from(inp.files || [])); inp.remove(); });
    document.body.appendChild(inp);
    inp.click();
  });
}
function download(name, blob) {
  if (window.I18N) name = window.I18N.L(name).replace(/\s+/g, '-');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
const RISKY = /\.(exe|com|bat|cmd|ps1|vbs|js|msi|scr|lnk|hta|jar|reg|dll|apk)$/i;

// ───────── Google 表格與雲端同步 ─────────
async function postScript(url, body) {
  const chk = Sh.checkExecUrl(url);
  if (!chk.ok) throw new Error(chk.msg || '網址看起來不對，應該是 https://script.google.com/macros/s/……/exec');
  const res = await fetch(chk.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' });
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) { throw new Error(Sh.describeBadResponse(res.status, res.url, text)); }
}
function cloudConf() {
  const c = st.config.cloud;
  if (c.url && c.token) return { url: c.url, token: c.token };
  for (const db of Object.values(st.dbs)) { const s = db.settings.sync; if (s.url && s.token) return { url: s.url, token: s.token }; }
  return { url: '', token: '' };
}
function cloudInfo() {
  const eff = cloudConf();
  const books = {}; for (const b of M.BOOKS) { const s = st.dbs[b] && st.dbs[b].settings.sync; books[b] = s ? { url: s.url || '', token: s.token || '' } : { url: '', token: '' }; }
  return { url: st.config.cloud.url, token: st.config.cloud.token, auto: st.config.cloud.auto, effective: eff, code: eff.url && eff.token ? Cloud.makeCode(eff.url, eff.token) : '', relinkAt: '', books };
}
const sameExec = (a, b) => { const x = Sh.checkExecUrl(a).url, y = Sh.checkExecUrl(b).url; return !!x && x === y; };
// 同一個腳本換了密碼（貼了新的連線代碼、或在這裡重新產生）：用同一個網址的帳本表格同步設定一起換新
function followToken(url, tok, except) {
  const changed = [];
  for (const d of Object.values(st.dbs)) {
    const s = d.settings.sync;
    if (d === except || !s.url || s.token === tok) continue;
    if (sameExec(s.url, url)) { s.token = tok; changed.push(d); }
  }
  return changed;
}
async function casePost(url, body) {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(String(url || ''))) throw new Error('共享個案網址不正確');
  try { return await postScript(url, body); } catch (e) { throw new Error('對方的共享個案網址沒有回應，可能已經停止分享'); }
}
// 腳本回「同步密碼不正確」：拿這支手機帳本表格同步設定裡的其他網址／密碼試試，腳本接受了才換掉連線設定
async function cloudCall(b) {
  const conf = cloudConf();
  const post = async (url, token) => { const j = await postScript(url, Object.assign({ token }, b)); if (j.ok === false && j.error) throw new Error(j.error); return j; };
  try { return await post(conf.url, conf.token); } catch (e) {
    if (!/同步密碼/.test(e.message)) throw e;
    const books = Object.values(st.dbs).map((d) => d.settings.sync).filter((x) => x.url && x.token);
    const alts = [];
    const add = (url, token) => { if (!(sameExec(url, conf.url) && token === conf.token) && !alts.some((a) => a.token === token && sameExec(a.url, url))) alts.push({ url, token }); };
    books.filter((x) => sameExec(x.url, conf.url)).forEach((x) => add(conf.url, x.token));
    books.filter((x) => !sameExec(x.url, conf.url)).forEach((x) => add(x.url, x.token));
    for (const a of alts) {
      let j; try { j = await post(a.url, a.token); } catch (e2) { continue; }
      st.config.cloud.url = a.url; st.config.cloud.token = a.token; await saveConfig();
      for (const d of followToken(a.url, a.token)) await saveDb(d);
      return j;
    }
    throw e;
  }
}
const myName = (db) => (db.settings.profile && db.settings.profile.nickname) || db.settings.artistName || '';
const anyCaseWork = () => M.BOOKS.some((b) => Cloud.hasCaseWork(st.dbs[b]));
async function runCloud(book) {
  const conf = cloudConf();
  if (!conf.url && !Cloud.hasCaseWork(st.dbs[book])) return { ok: false, error: '還沒有設定同步' };
  if (st.cloudRunning[book]) return { ok: false, error: '同步進行中' };
  st.cloudRunning[book] = true;
  emit('cloud', { book, running: true });
  let result;
  // 同步要等網路好幾秒：用複本去同步，等的時候使用者存的修改最後再合併進來，不會被蓋掉
  const start = st.dbs[book], base = JSON.parse(JSON.stringify(start)), epoch = st.epoch;
  let db = JSON.parse(JSON.stringify(start)), cloudMeta = null;
  const sig = (d) => JSON.stringify(d.commissions) + JSON.stringify(d.clients.map((c) => [c.id, c.name, c.nickname]));
  const before = sig(db);
  try {
    const call = cloudCall;
    const cr = await Cloud.syncCases(db, { call: conf.url ? call : null, post: casePost, myName: myName(db) });
    if (conf.url) { const r = await Cloud.syncBook(db, call); db = r.db; cloudMeta = db.meta.cloud; result = Object.assign(r.result, { incoming: cr.incoming }); }
    else result = { ok: true, casesOnly: true, incoming: cr.incoming };
  } catch (e) {
    cloudMeta = Object.assign({}, db.meta.cloud || {}, { error: e.message, errorAt: new Date().toISOString() });
    result = { ok: false, error: e.message };
  }
  st.cloudRunning[book] = false;
  let edited = false;
  if (st.epoch === epoch) { // 同步途中匯入了備份檔：這次的結果作廢
    const now = st.dbs[book], meta = Object.assign({}, now.meta, { seq: Object.assign({}, now.meta.seq) });
    for (const [y, n] of Object.entries((db.meta && db.meta.seq) || {})) meta.seq[y] = Math.max(meta.seq[y] || 0, Number(n) || 0);
    if (db.meta && 'caseError' in db.meta) meta.caseError = db.meta.caseError;
    if (cloudMeta) meta.cloud = cloudMeta;
    edited = (now.meta.rev || 0) !== (base.meta.rev || 0);
    const nd0 = edited ? M.normalizeDb(M.rebaseDb(base, now, db), book) : db;
    nd0.book = book; nd0.meta = meta; st.dbs[book] = nd0;
  }
  await saveDb(st.dbs[book]);
  if (book === st.config.book) emit('db', JSON.parse(JSON.stringify(st.dbs[book])));
  emit('cloud', { book, running: false, result });
  // 同步途中又改了資料：很快再同步一次，把新的修改送出去
  if (edited && result.ok && st.config.cloud.auto) setTimeout(() => { runCloud(book); }, 5000);
  // 其他裝置新增或改了委託：拉回來之後也更新 Google 表格與公開排單
  const nd = st.dbs[book];
  if (result.ok && !result.casesOnly && before !== sig(nd) && nd.settings.sync.auto && nd.settings.sync.url) scheduleSheets(book, 5000);
  if (result.ok && !result.casesOnly) setTimeout(() => syncImages(false), 500);
  return result;
}

// ───────── 圖片同步（經過 Google 雲端硬碟）─────────
// 帳本同步只帶文字；圖片放在使用者自己雲端硬碟的「ArtistLedger 備份」資料夾（路徑和帳本裡的一樣），用同步的同一個 Apps Script：
// 這支手機加的圖，雲端還沒有就傳上去；帳本裡有、這支手機沒有的圖，就從那裡下載
const NO_IMG = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240"><rect width="240" height="240" fill="#8a8a8a" fill-opacity=".18"/><path d="M84 96h72v52H84z" fill="none" stroke="#8a8a8a" stroke-width="5" stroke-linejoin="round"/><circle cx="104" cy="114" r="7" fill="#8a8a8a"/><path d="M88 144l22-20 14 12 12-10 18 18" fill="none" stroke="#8a8a8a" stroke-width="5" stroke-linejoin="round"/></svg>');
const IMG_RE = /\.(png|jpe?g|jfif|gif|webp|bmp|avif|heic|heif)$/i;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif' };
const IMG_MAX = 30e6; // 超過 30 MB 的圖不自動傳
const IMG_TRIES = 4;  // 雲端還沒有的圖：先每分鐘再看一次，之後改成一小時一次
const imgState = { running: false, status: '', missing: 0, got: 0, sent: 0, big: 0, error: '' };
const imgJob = { again: false, key: '', tries: 0, listAt: 0, timer: null };
const imgEvent = () => window.dispatchEvent(new CustomEvent('al-images', { detail: Object.assign({}, imgState) }));
function imgError(e) {
  const m = String((e && e.message) || e);
  if (/storageQuota|quota.{0,20}exceeded/i.test(m)) return 'Google 雲端硬碟空間不足，圖片傳不上去';
  if (/DriveApp|不認得的動作|authoriz/i.test(m)) return DRIVE_OLD;
  return m;
}
async function uploadBlob(path, blob, mtime) {
  const begin = await cloudCall({ action: 'driveBegin', path, size: blob.size, mtime: mtime || Date.now() });
  if (begin.done) return;
  if (!begin.session) throw new Error(DRIVE_OLD);
  for (let off = 0; off < blob.size; off += DRIVE_CHUNK) {
    const part = blob.slice(off, Math.min(off + DRIVE_CHUNK, blob.size));
    await cloudCall({ action: 'driveChunk', session: begin.session, offset: off, total: blob.size, data: await blobToB64(part) });
  }
}
async function syncImages(force) {
  const url = cloudConf().url;
  if (!url) return imgState;
  if (imgState.running) { imgJob.again = true; return imgState; }
  const sig = () => JSON.stringify([imgState.status, imgState.missing, imgState.got, imgState.sent, imgState.error]), before = sig();
  imgState.running = true;
  try { await syncImagesRun(url, force); } catch (e) { imgState.status = 'error'; imgState.error = imgError(e); }
  imgState.running = false;
  if (force || sig() !== before) imgEvent(); // 沒有變化就不用重畫畫面
  clearTimeout(imgJob.timer);
  const retry = (imgState.status === 'error' || imgState.missing > 0) && imgJob.tries < IMG_TRIES;
  if (st.config.cloud.auto && (imgJob.again || retry)) imgJob.timer = setTimeout(() => syncImages(false), imgJob.again ? 1000 : 60000);
  imgJob.again = false;
  return imgState;
}
async function syncImagesRun(url, force) {
  const refs = [...new Set(M.BOOKS.flatMap((b) => M.allFileRefs(st.dbs[b])))].filter((r) => IMG_RE.test(r) && /^files\//.test(r));
  // 已經知道雲端有的圖記下來，沒有新圖時就不用連線
  let known = await kvGet('cloudImgs');
  if (!known || known.url !== url) known = { url, listed: false, paths: {} };
  const missing = refs.filter((r) => !st.urls.has(r)), key = missing.join('|');
  if (force || key !== imgJob.key) { imgJob.key = key; imgJob.tries = 0; }
  let up = refs.filter((r) => st.urls.has(r) && !known.paths[r]);
  imgState.missing = missing.length;
  const look = missing.length && (force || imgJob.tries < IMG_TRIES || Date.now() - imgJob.listAt > 60 * 60 * 1000);
  if (!up.length && !missing.length && !force) { imgState.status = 'ok'; imgState.error = ''; return; }
  if (!up.length && !look && !force) return;
  imgJob.tries++;
  imgState.error = ''; imgState.got = 0; imgState.sent = 0; imgState.big = 0;
  let list = new Map();
  if (look || force || !known.listed) {
    const l = await cloudCall({ action: 'driveList' });
    if (!Array.isArray(l.files)) throw new Error(DRIVE_OLD);
    list = new Map(l.files.filter((f) => f.size > 0).map((f) => [f.path, f])); imgJob.listAt = Date.now();
    known = { url, listed: true, paths: {} };
    for (const r of refs) if (list.has(r)) known.paths[r] = 1;
    await kvSet('cloudImgs', known);
    up = up.filter((r) => !known.paths[r]);
    if (force) up = refs.filter((r) => st.urls.has(r) && !known.paths[r]);
  }
  // 先上傳：這支手機加的圖只有這裡有
  let err = null, bad = 0;
  for (const r of up) {
    const rec = await fileGet(r);
    if (!rec || !rec.blob || !rec.blob.size) continue;
    if (rec.blob.size > IMG_MAX) { imgState.big++; continue; }
    try {
      await uploadBlob(r, rec.blob, rec.at);
      known.paths[r] = 1; await kvSet('cloudImgs', known);
      if (++imgState.sent % 3 === 0) imgEvent();
    } catch (e) { err = e; if (++bad >= 2) break; } // 一張失敗先試下一張，連網路都不通就停
  }
  const todo = missing.map((r) => list.get(r)).filter(Boolean);
  for (const f of todo) {
    if (f.size > IMG_MAX) { imgState.big++; continue; }
    const parts = [];
    for (let off = 0; off < f.size; off += DRIVE_CHUNK) {
      const r = await cloudCall({ action: 'driveGet', id: f.id, offset: off, length: Math.min(DRIVE_CHUNK, f.size - off) });
      parts.push(b64ToBlob(r.data || '', 'application/octet-stream'));
    }
    const ext = (f.path.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
    const blob = new Blob(parts, { type: MIME[ext.toLowerCase()] || 'image/png' });
    if (blob.size !== f.size) throw new Error('下載的圖片不完整');
    const name = f.path.split('/').pop().replace(/^[0-9a-f]{8}_/, '');
    await fileSet(f.path, { blob, name, size: blob.size, type: blob.type });
    st.urls.set(f.path, URL.createObjectURL(blob));
    imgState.missing--;
    if (++imgState.got % 3 === 0) imgEvent();
  }
  if (err) throw err;
  imgState.status = !imgState.missing ? (imgState.big ? 'big' : 'ok') : imgState.big ? 'big' : look && ![...list.keys()].some((k) => /^files\//.test(k)) ? 'nobackup' : 'notyet';
}
let cloudTimer = null;
function scheduleCloud() {
  if (!(cloudConf().url || anyCaseWork()) || !st.config.cloud.auto) return;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => { runCloud(st.config.book); }, 15000);
}
async function runCloudAll() { const out = {}; for (const b of M.BOOKS) out[b] = await runCloud(b); return out; }
ready.then(() => {
  for (const d of shareSyncUrl()) saveDb(d);
  const on = () => (cloudConf().url || anyCaseWork()) && st.config.cloud.auto;
  setTimeout(() => { if (on()) runCloudAll(); }, 3000);
  setInterval(() => { if (on() && document.visibilityState === 'visible') runCloudAll(); }, 5 * 60 * 1000);
  // 從背景切回來時拉一次最新資料
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && on()) runCloud(st.config.book); });
});

// 繪師帳與委託者帳用同一個 Apps Script：一本設定好同步網址（或貼過連線代碼），另一本還沒設定就跟著用
function shareSyncUrl() {
  const c = st.config.cloud || {};
  const src = Object.values(st.dbs).map((d) => d.settings.sync).find((x) => x.url && x.token) || (c.url && c.token ? { url: c.url, token: c.token } : null);
  if (!src) return [];
  const changed = [];
  for (const d of Object.values(st.dbs)) if (!d.settings.sync.url) { d.settings.sync.url = src.url; d.settings.sync.token = src.token; changed.push(d); }
  return changed;
}
// book：要同步哪一本帳（排程時就決定）
async function runSheets(bookArg) {
  const book = bookArg && st.dbs[bookArg] ? bookArg : st.config.book;
  let db = st.dbs[book];
  const s = db.settings.sync;
  if (!s.url) return { ok: false, error: '還沒有填 Apps Script 網址' };
  if (st.cloudRunning[book]) { scheduleSheets(book, 15000); return { ok: false, error: '同步進行中' }; }
  emit('sync', { running: true });
  let result;
  try {
    const payload = { token: s.token, sheets: Sh.syncSheets(db) };
    if (s.sheets.public && db.book !== 'client' && window.PublicPage) { payload.page = window.PublicPage.render(db); payload.pageTitle = window.I18N.L(`${db.settings.artistName || '繪師'} 的委託排單`).replace(' ’s', '’s'); }
    const j = await postScript(s.url, payload);
    if (!j.ok) throw new Error(j.error || '同步失敗');
    db = st.dbs[book];
    db.meta.lastSync = new Date().toISOString(); db.meta.lastSyncError = null;
    if (j.url) db.meta.sheetUrl = j.url;
    db.meta.pageVer = j.ver || 1;
    result = { ok: true, sheetUrl: j.url || '' };
  } catch (e) {
    db = st.dbs[book];
    db.meta.lastSyncError = { at: new Date().toISOString(), message: e.message };
    result = { ok: false, error: e.message };
  }
  await saveDb(db);
  emit('sync', { running: false, result });
  return result;
}
const sheetTimers = {};
function scheduleSheets(book, ms) { clearTimeout(sheetTimers[book]); sheetTimers[book] = setTimeout(() => runSheets(book), ms); }

// ───────── 備份檔（手機）─────────
const blobToB64 = (blob) => new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] || ''); r.readAsDataURL(blob); });
function b64ToBlob(b64, type) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: type || 'application/octet-stream' }); }
async function backupBlob() {
  const files = {};
  const refs = new Set(M.BOOKS.flatMap((b) => M.allFileRefs(st.dbs[b])));
  for (const rel of refs) { const rec = await fileGet(rel); if (rec) files[rel] = { name: rec.name, type: rec.type, data: await blobToB64(rec.blob) }; }
  const out = { app: 'ArtistLedger', kind: 'backup', version: VERSION, at: new Date().toISOString(), books: st.dbs, files };
  return { blob: new Blob([JSON.stringify(out)], { type: 'application/json' }), count: Object.keys(files).length };
}
async function markBackup(folder, copied) {
  const at = new Date().toISOString();
  for (const b of M.BOOKS) { st.dbs[b].meta.lastBackup = { at, results: [{ folder, ok: true, copied }] }; await saveDb(st.dbs[b]); }
}
async function exportBackup() {
  const { blob, count } = await backupBlob();
  download(`繪師委託帳本-手機備份-${M.today()}.json`, blob);
  await markBackup('下載資料夾', count);
  return { ok: true, results: [] };
}
// 備份檔直接上傳到 Google 雲端（我的雲端硬碟 › ArtistLedger 備份 › 手機備份），用同步的同一個 Apps Script
const DRIVE_CHUNK = 8 * 1024 * 1024;
const DRIVE_OLD = '同步腳本需要更新才能備份到 Google 雲端：請在電腦版「Google 同步」頁照提示更新腳本並重新部署。';
async function driveBackup() {
  const conf = cloudConf();
  if (!conf.url) return { ok: false, error: '要先設定「電腦與手機同步」，才能備份到 Google 雲端' };
  const call = async (b) => { const j = await postScript(conf.url, Object.assign({ token: conf.token }, b)); if (j.ok === false && j.error) throw new Error(j.error); return j; };
  try {
    const info = await call({ action: 'driveInfo' });
    if (!info || !info.drive) throw new Error(DRIVE_OLD);
    const { blob, count } = await backupBlob();
    await uploadBlob(`手機備份/繪師委託帳本-手機備份-${M.today()}.json`, blob);
    // 每份都包含全部圖片：雲端只留最近 5 份（要第 17 版同步腳本，舊腳本就先不清）
    await call({ action: 'drivePhoneTrim', keep: 5 }).catch(() => {});
    await markBackup('Google 雲端', count);
    return { ok: true, url: info.url || '' };
  } catch (e) { return { ok: false, error: e.message }; }
}
async function importBackup() {
  const [f] = await pick({ single: true });
  if (!f) return { ok: false };
  let j; try { j = JSON.parse(await f.text()); } catch (e) { return { ok: false, error: '這不是繪師委託帳本的備份檔' }; }
  if (!j || j.app !== 'ArtistLedger' || !j.books) return { ok: false, error: '這不是繪師委託帳本的備份檔' };
  if (!confirm('確定要用這份備份取代手機裡目前的資料嗎？')) return { ok: false };
  for (const [rel, rec] of Object.entries(j.files || {})) {
    const blob = b64ToBlob(rec.data, rec.type);
    await fileSet(rel, { blob, name: rec.name, size: blob.size, type: rec.type });
    st.urls.set(rel, URL.createObjectURL(blob));
  }
  for (const b of M.BOOKS) if (j.books[b]) { const db = M.normalizeDb(j.books[b], b); db.book = b; st.dbs[b] = db; st.epoch++; await saveDb(db); }
  return { ok: true, previous: '（手機裡原本的資料已被取代）' };
}

// ───────── window.api ─────────
window.api = {
  getDb: async () => { await ready; return JSON.parse(JSON.stringify(cur())); },
  putDb: async (db) => {
    await ready;
    const prev = (db && st.dbs[db.book]) || cur();
    // 畫面拿的是舊版（中間同步進別台的資料）：不直接蓋掉，把最新的給畫面合併後再存
    const rev = db && db.meta && db.meta.rev;
    if (rev && prev.meta.rev && rev !== prev.meta.rev) return { ok: false, stale: true, db: JSON.parse(JSON.stringify(prev)) };
    const next = M.normalizeDb(JSON.parse(JSON.stringify(db)), prev.book);
    next.book = prev.book; next.meta = prev.meta;
    M.stampChanges(prev, next);
    st.dbs[prev.book] = next;
    await saveDb(next);
    scheduleCloud();
    for (const d of shareSyncUrl()) await saveDb(d);
    if (next.settings.sync.auto && next.settings.sync.url) scheduleSheets(next.book, 20000);
    return { ok: true, rev: next.meta.rev };
  },
  nextCode: async () => { await ready; const c = M.nextCode(cur()); await saveDb(cur()); return c; },
  onDbChanged: (fn) => st.listeners.db.push(fn),
  onNav: () => {},
  onBackupState: (fn) => st.listeners.backup.push(fn),
  onSyncState: (fn) => st.listeners.sync.push(fn),
  switchBook: async (b) => { await ready; if (M.BOOKS.includes(b)) { st.config.book = b; await saveConfig(); } return JSON.parse(JSON.stringify(cur())); },
  otherProfile: async () => {
    await ready; const b = st.config.book === 'client' ? 'artist' : 'client', d = st.dbs[b]; if (!d) return null;
    return JSON.parse(JSON.stringify({ book: b, profile: d.settings.profile || null, artistName: d.settings.artistName || '' }));
  },
  runCloud: () => runCloudAll(),
  cloudGet: async () => { await ready; return cloudInfo(); },
  cloudSet: async (c) => {
    await ready; c = c || {};
    if (typeof c.code === 'string') {
      const r = Cloud.readCode(c.code); if (!r) return { error: '連線代碼不正確，請從電腦版重新複製' };
      st.config.cloud.url = r.url; st.config.cloud.token = r.token;
      for (const d of followToken(r.url, r.token)) { await saveDb(d); if (d === cur()) emit('db', JSON.parse(JSON.stringify(d))); }
    }
    if (typeof c.url === 'string' && st.config.cloud.url) st.config.cloud.url = c.url.trim();
    if (typeof c.auto === 'boolean') st.config.cloud.auto = c.auto;
    await saveConfig();
    return cloudInfo();
  },
  onCloudState: (fn) => st.listeners.cloud.push(fn),

  setZoom: (f) => {
    // 網頁版用 CSS zoom；vh 不會跟著縮放，所以另外給 --vh 讓對話框高度正確
    const n = Number(f), el = document.documentElement, on = n && n !== 1;
    el.style.zoom = on ? String(n) : '';
    if (on) el.style.setProperty('--vh', `calc(${window.CSS && CSS.supports('height', '1dvh') ? '1dvh' : '1vh'} / ${n})`); else el.style.removeProperty('--vh');
  },
  // 還沒下載的圖片：先放「圖片在電腦上」的灰底小圖
  fileUrl: (rel) => st.urls.get(rel) || NO_IMG,
  pullImages: (force) => syncImages(!!force),
  imageState: () => Object.assign({}, imgState),
  pathsOf: (files) => Array.from(files || []),
  importFiles: async (files, kind) => { const out = []; for (const f of (files || []).slice(0, 200)) if (f instanceof Blob) out.push(await importOne(f, kind)); return out; },
  pickFiles: async (kind, opts) => { const files = await pick(opts); const out = []; for (const f of files) out.push(await importOne(f, kind)); return out; },
  openFile: async (rel) => {
    const rec = await fileGet(rel); if (!rec) return { ok: false, error: '找不到檔案' };
    if (RISKY.test(rec.name)) { download(rec.name, rec.blob); return { blocked: true }; }
    if (/^image\//.test(rec.type)) window.open(st.urls.get(rel), '_blank', 'noopener'); else download(rec.name, rec.blob);
    return { ok: true };
  },
  showFile: async (rel) => { const rec = await fileGet(rel); if (rec) download(rec.name, rec.blob); return true; },
  thumbGet: async (rel) => (await kvGet('th:' + rel)) || null,
  thumbSource: async (rel) => { const rec = await fileGet(rel); return rec && rec.blob && /\.(png|jpe?g|webp|bmp)$/i.test(rel) ? rec.blob : null; },
  thumbPut: async (rel, bytes) => { await kvSet('th:' + rel, new Blob([bytes], { type: 'image/webp' })); return true; },
  trashFile: async (rel) => { await fileDel(rel); await tx('kv', 'readwrite', (os) => os.delete('th:' + rel)); const u = st.urls.get(rel); if (u) URL.revokeObjectURL(u); st.urls.delete(rel); },
  missingFiles: async () => { await ready; const have = new Set((await fileKeys()) || []); return M.allFileRefs(cur()).filter((r) => !have.has(r)); },

  openMain: async () => true,
  openWidget: async () => true,
  closeWidget: async () => true,
  minimizeWidget: async () => true,
  setOnTop: async (on) => !!on,
  setAutostart: async (on) => !!on,
  setLang: async (l) => l,
  info: async () => { await ready; return { version: VERSION, dataDir: '（這支手機的瀏覽器）', platform: 'web', portable: false, hasBuiltinUpdateUrl: false, web: true, webUrl: location.origin + location.pathname.replace(/index\.html$/, '') }; },
  checkUpdate: async () => ({ ok: true, newer: false, current: VERSION }),
  setPrivacy: async (on) => { for (const b of M.BOOKS) { st.dbs[b].settings.privacyMode = !!on; await saveDb(st.dbs[b]); } return !!on; },
  openUpdatePage: async () => false,
  exportDiagnostics: async () => {
    const db = cur();
    const info = { 說明: '這份檔案只包含版本與設定，不含委託人姓名、聯絡方式、金額或圖片。', app: { version: VERSION, web: true, ua: navigator.userAgent }, generatedAt: new Date().toISOString(),
      counts: { clients: db.clients.length, commissions: db.commissions.length }, book: db.book, sync: { sheets: !!db.settings.sync.url, cloud: !!cloudConf().url, cloudError: db.meta.cloud && db.meta.cloud.error || '' } };
    download(`繪師委託帳本-診斷資訊-${M.today()}.json`, new Blob([JSON.stringify(info, null, 2)], { type: 'application/json' }));
    return { ok: true };
  },
  createShortcuts: async () => ({ ok: false, error: '手機版請用瀏覽器選單的「加到主畫面」' }),
  openExternal: async (url) => { try { const u = new URL(url); if (['https:', 'http:', 'mailto:'].includes(u.protocol)) window.open(u.href, '_blank', 'noopener'); } catch (e) { /* 忽略 */ } return true; },
  openDataDir: async () => true,
  saveImage: async (name, dataUrl) => {
    const bin = atob(String(dataUrl).split(',')[1] || '');
    const blob = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/png' });
    const file = new File([blob], name, { type: 'image/png' });
    // 手機上優先用系統分享（可以直接傳到 LINE、Discord、IG）
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return { ok: true, shared: true }; } catch (e) { if (e && e.name === 'AbortError') return { ok: false }; }
    }
    download(name, blob); return { ok: true };
  },
  readText: async () => { try { return await navigator.clipboard.readText(); } catch (e) { return ''; } },
  copyText: async (t) => { try { await navigator.clipboard.writeText(String(t || '')); } catch (e) { prompt('請複製：', String(t || '')); } return true; },
  changeDataDir: async () => ({ ok: false }),

  addBackupFolder: async () => ({ error: '手機版請用「匯出備份檔」' }),
  runBackup: () => exportBackup(),
  driveBackup: () => driveBackup(),
  removeBackup: async () => ({ ok: true }),
  restore: () => importBackup(),

  runSync: () => runSheets(),
  newToken: async () => {
    const a = new Uint8Array(12); crypto.getRandomValues(a);
    const s = cur().settings.sync, old = s.token, tok = Array.from(a).map((x) => x.toString(16).padStart(2, '0')).join('');
    s.token = tok;
    for (const d of followToken(s.url, tok, cur())) await saveDb(d);
    const c = st.config.cloud;
    if (c.url && c.token && c.token !== tok && ((s.url && sameExec(c.url, s.url)) || (old && c.token === old))) { if (s.url) c.url = s.url; c.token = tok; await saveConfig(); }
    await saveDb(cur()); return tok;
  },
  syncPreview: async () => Sh.localize(Sh.publicSheet(cur())),
  syncScript: async () => { const t = await (await fetch('gas/Code.gs')).text(); return t.replace('__TOKEN__', cur().settings.sync.token || ''); },

  exportXlsx: async () => {
    if (!window.XLSX) return { ok: false };
    const wb = XLSX.utils.book_new();
    for (const sh of Sh.allSheets(cur())) {
      const aoa = [];
      if (sh.title) aoa.push([sh.title]);
      aoa.push([`更新時間：${sh.updated}`], sh.header, ...sh.rows);
      const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = sh.header.map(() => ({ wch: 14 }));
      XLSX.utils.book_append_sheet(wb, ws, sh.name.slice(0, 31));
    }
    XLSX.writeFile(wb, (window.I18N ? window.I18N.L('委託紀錄-') : '委託紀錄-') + `${M.today()}.xlsx`);
    return { ok: true };
  },
  importTable: async () => {
    const [f] = await pick({ single: true }); if (!f) return { ok: false };
    if (f.size > 20 * 1024 * 1024) return { ok: false, error: '檔案太大（超過 20MB）' };
    if (/\.(csv|tsv|txt)$/i.test(f.name)) return { ok: true, name: f.name, text: await f.text() };
    if (!window.XLSX) return { ok: false, error: '這個版本不能讀 Excel 檔，請改用 CSV 或直接貼上' };
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      return { ok: true, name: f.name, rows: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' }) };
    } catch (e) { return { ok: false, error: '讀不到這個檔案：' + e.message }; }
  },
  importSample: async () => {
    if (!window.XLSX) return { ok: false };
    const wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(Sh.IMPORT_SAMPLE);
    ws['!cols'] = Sh.IMPORT_SAMPLE[0].map((h, i) => ({ wch: [10, 18, 14, 8, 10, 12, 12, 8, 24][i] || 12 }));
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    XLSX.writeFile(wb, (window.I18N ? window.I18N.L('委託匯入範例') : '委託匯入範例') + '.xlsx');
    return { ok: true };
  },
  exportCsv: async () => {
    const sh = Sh.csvSheet(cur());
    const e = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    download(`委託總表-${M.today()}.csv`, new Blob(['﻿' + [sh.header, ...sh.rows].map((r) => r.map(e).join(',')).join('\r\n')], { type: 'text/csv' }));
    return { ok: true };
  },
  openPublicPage: async () => { if (window.PublicPage) window.open(URL.createObjectURL(new Blob([window.PublicPage.render(cur())], { type: 'text/html' })), '_blank'); return { ok: true }; },
  imageData: async (rel, maxW) => {
    const rec = await fileGet(rel); if (!rec || !rec.blob) return '';
    // GIF 原檔送出，才會保留動畫
    if (/^image\/gif$/i.test(rec.type || rec.blob.type || '') || /\.gif$/i.test(rel)) return rec.blob.size < 8e6 ? 'data:image/gif;base64,' + await blobToB64(rec.blob) : '';
    try {
      const bmp = await createImageBitmap(rec.blob);
      const mw = Math.max(200, Math.min(Number(maxW) || 1600, 2400)), sc = Math.min(1, mw / bmp.width);
      const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * sc); cv.height = Math.round(bmp.height * sc);
      const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0, cv.width, cv.height);
      return cv.toDataURL('image/jpeg', 0.86);
    } catch (e) { return rec.blob.size < 8e6 ? 'data:' + (rec.type || 'image/png') + ';base64,' + await blobToB64(rec.blob) : ''; }
  },
  saveScript: async (t) => { download('繪師委託帳本同步腳本.txt', new Blob([t], { type: 'text/plain' })); return { ok: true }; },
  ocSaveHtml: async (html, name) => { download(`${name || '我的設定'}.html`, new Blob([html], { type: 'text/html' })); return { ok: true }; },
  // PDF：開新分頁叫出列印（選「另存為 PDF」）；PNG：把網頁畫進畫布存成圖片
  ocSaveAs: async (html, name, kind) => {
    if (kind === 'pdf') {
      const w = window.open(URL.createObjectURL(new Blob([html], { type: 'text/html' })), '_blank');
      if (!w) return { ok: false, error: '瀏覽器擋住了新分頁，請允許彈出視窗後再試一次' };
      w.addEventListener('load', () => setTimeout(() => { try { w.focus(); w.print(); } catch (e) { /* 使用者可自行列印 */ } }, 800));
      return { ok: true, print: true };
    }
    const ifr = document.createElement('iframe');
    ifr.setAttribute('aria-hidden', 'true');
    ifr.style.cssText = 'position:fixed;left:-20000px;top:0;width:1200px;height:100px;border:0;visibility:hidden';
    document.body.appendChild(ifr);
    try {
      await new Promise((res) => { ifr.onload = res; ifr.srcdoc = html; });
      const d = ifr.contentDocument;
      await Promise.race([d.fonts ? d.fonts.ready : 0, new Promise((r) => setTimeout(r, 3000))]);
      await Promise.all([...d.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))));
      const W = 1200, H = Math.min(16000, Math.ceil(d.documentElement.scrollHeight));
      const xml = new XMLSerializer().serializeToString(d.documentElement);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject x="0" y="0" width="${W}" height="${H}">${xml}</foreignObject></svg>`;
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await img.decode();
      const sc = Math.min(2, 16000 / H);
      const cv = document.createElement('canvas'); cv.width = Math.round(W * sc); cv.height = Math.round(H * sc);
      const cx = cv.getContext('2d'); cx.scale(sc, sc); cx.drawImage(img, 0, 0);
      return await window.api.saveImage(`${name || '我的設定'}.png`, cv.toDataURL('image/png'));
    } catch (e) {
      return { ok: false, error: '這個瀏覽器不能把網頁存成圖片，請改用「下載 PDF」' };
    } finally { ifr.remove(); }
  },
  ocOpenHtml: async (html) => { window.open(URL.createObjectURL(new Blob([html], { type: 'text/html' })), '_blank'); return { ok: true }; },
  ocCall: async (body) => {
    if (!body || !['ocImage', 'ocPage', 'driveInfo', 'info'].includes(body.action)) return { ok: false, error: '不支援的動作' };
    const conf = cloudConf();
    if (!conf.url) return { ok: false, error: '要先設定「電腦與手機同步」，才能發布到網路' };
    try { const j = await postScript(conf.url, Object.assign({ token: conf.token }, body)); if (j.ok === false) return j; return Object.assign({ ok: true, base: conf.url }, j); } catch (e) { return { ok: false, error: e.message }; }
  },
  // 縮網址：手機版由自己的同步腳本代為產生（瀏覽器不能直接呼叫縮網址服務）
  shorten: async (url, custom) => {
    const conf = cloudConf(), u = conf.url || ((cur().settings || {}).sync || {}).url;
    if (!u) return { ok: false, error: '要先設定同步，才能產生縮網址' };
    if (custom && !/^[A-Za-z0-9_]{5,30}$/.test(custom)) return { ok: false, error: '自訂名稱要 5–30 個英文字母、數字或底線' };
    try {
      const j = await postScript(u, Object.assign({ token: conf.token || ((cur().settings || {}).sync || {}).token, action: 'shorten', url }, custom ? { custom } : {}));
      if (j && j.short && custom && j.short.toLowerCase() !== ('https://is.gd/' + custom).toLowerCase()) return { ok: false, error: '同步腳本是舊版，不能自訂名稱。請更新同步腳本後再試' };
      return j && j.short ? { ok: true, short: j.short } : { ok: false, error: (j && j.error) || '縮網址失敗' };
    } catch (e) { return { ok: false, error: e.message }; }
  },
  // 臺灣銀行匯率：瀏覽器不能直接抓，請自己的同步腳本代抓（第 13 版起）；
  // 腳本也抓不到（臺銀常擋 Google 主機）或沒設定同步時，改用國際參考匯率（中間價），畫面上會註明
  fxRates: async (force) => {
    if (!force && fxCache && Date.now() - fxCache.ts < 600000) return fxCache.r;
    const conf = cloudConf(), u = conf.url || ((cur().settings || {}).sync || {}).url;
    let err = '';
    if (u) {
      try {
        const j = await postScript(u, { token: conf.token || ((cur().settings || {}).sync || {}).token, action: 'rates' });
        if (j && j.rates && j.rates.USD) { fxCache = { ts: Date.now(), r: { ok: true, rates: j.rates, at: j.at || '' } }; return fxCache.r; }
        err = (j && j.error) || '同步腳本是舊版，抓不到匯率。請更新同步腳本，或自己填匯率';
      } catch (e) { err = e.message; }
    }
    for (const url of M.FX_INTL_URLS) {
      try {
        const res = await fetch(url, { cache: 'no-store' }); const x = res.ok ? M.parseIntlRates(await res.json()) : null;
        if (x) { fxCache = { ts: Date.now(), r: { ok: true, rates: x.rates, at: x.at, source: 'intl' } }; return fxCache.r; }
      } catch (e) { /* 換下一個 */ }
    }
    return { ok: false, error: err || '臺灣銀行匯率暫時抓不到，可以自己填匯率' };
  },
  ocFetchImage: async (url, name) => {
    if (!/^https:\/\/lh3\.googleusercontent\.com\/d\/[A-Za-z0-9_-]+(=[a-z0-9-]+)?$/.test(String(url || ''))) return null;
    try {
      const res = await fetch(url); const blob = await res.blob();
      if (!res.ok || !/^image\//.test(blob.type) || blob.size > 25e6) return null;
      return await importOne(new File([blob], `${name || '設定圖'}.${blob.type.split('/')[1] || 'jpg'}`, { type: blob.type }), 'refs');
    } catch (e) { return null; }
  },
  importDataUrl: async (dataUrl, name, kind) => {
    const mm = String(dataUrl || '').match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/); if (!mm) return null;
    const blob = new Blob([Uint8Array.from(atob(mm[2]), (c) => c.charCodeAt(0))], { type: mm[1] });
    return importOne(new File([blob], `${name || '頭像'}.${mm[1].split('/')[1].replace('jpeg', 'jpg')}`, { type: mm[1] }), kind || 'refs');
  },
  // 短代碼：縮網址 → 設定網頁網址 → 網頁裡的名片代碼
  cardResolve: async (ref) => {
    ref = ref || {};
    let url = typeof ref.url === 'string' && Card.GAS_RE.test(ref.url) ? ref.url : '';
    const short = String(ref.short || '');
    if (!url && /^https:\/\/(is\.gd\/[A-Za-z0-9_]+|tinyurl\.com\/[A-Za-z0-9]+)$/.test(short)) {
      if (short.startsWith('https://is.gd/')) {
        try { const r = await fetch('https://is.gd/forward.php?format=json&shorturl=' + encodeURIComponent(short.slice(14))); const j = await r.json(); if (j && Card.GAS_RE.test(j.url || '')) url = j.url; } catch (e) { /* 改用自己的同步腳本 */ }
      }
      if (!url) {
        // 瀏覽器不能直接讀縮網址指向哪裡，請自己的同步腳本（v10 以上）幫忙查
        const conf = cloudConf(), u = conf.url || ((cur().settings || {}).sync || {}).url;
        if (!u) return { error: '手機網頁版要先設定同步，才能讀短代碼；或請對方改給長代碼' };
        try { const j = await postScript(u, { token: conf.token || ((cur().settings || {}).sync || {}).token, action: 'expand', url: short }); if (j && Card.GAS_RE.test(j.long || '')) url = j.long; } catch (e) { /* 失敗 */ }
        if (!url) return { error: '讀不到短代碼指向的網頁。請把同步腳本更新到 v10，或請對方改給長代碼' };
      }
    }
    if (!url) return { error: '短代碼不完整，請對方重新複製一次' };
    try {
      const res = await fetch(OcPage.rawUrl(url)); const j = res.ok ? await res.json() : null;
      if (!j || !j.ok || typeof j.html !== 'string') return { error: (j && j.error) || '對方的網頁暫時讀不到，請稍後再試' };
      const code = Card.fromPage(j.html);
      return code ? { code, url } : { error: '對方的網頁上沒有名片代碼，請對方重新發布網頁，或改給長代碼' };
    } catch (e) { return { error: '連不上對方的網頁，請確認網路後再試' }; }
  },
  ocFetchPageImages: async (url) => {
    const raw = window.OcPage && OcPage.rawUrl(url); if (!raw) return [];
    try {
      const res = await fetch(raw); if (!res.ok) return [];
      const j = await res.json(); if (!j || !j.ok || typeof j.html !== 'string') return [];
      const out = [];
      for (const im of OcPage.extractImages(j.html)) {
        const mm = im.src.match(/^data:(image\/[a-z]+);base64,(.+)$/); if (!mm) continue;
        const blob = new Blob([Uint8Array.from(atob(mm[2]), (c) => c.charCodeAt(0))], { type: mm[1] });
        if (!blob.size || blob.size > 25e6) continue;
        out.push({ ref: await importOne(new File([blob], `${im.name || '設定圖'}.${(blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`, { type: blob.type }), 'refs'), name: im.name, set: im.set || 0, nsfw: !!im.nsfw });
      }
      return out;
    } catch (e) { return []; }
  },
  exportPublicPage: async () => { if (window.PublicPage) download('委託排單.html', new Blob([window.PublicPage.render(cur())], { type: 'text/html' })); return { ok: true }; }
};

// 離線也能開：註冊 service worker
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
