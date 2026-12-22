'use strict';
/* 繪師委託帳本｜完整版介面（電腦版與手機版共用；繪師帳與委託者帳共用同一套畫面） */
const M = window.Model;
const I18N = window.I18N;
// window.api 由 preload 提供

// 介面語言：繁體中文／简体中文／English／日本語（存在這台裝置，不會同步）
const LANGS = I18N.LANGS; // 繁體中文、简体中文、English、日本語
function langPref() { try { const v = localStorage.getItem('al-lang'); return LANGS[v] ? v : 'zh'; } catch (e) { return 'zh'; } }
I18N.setLang(langPref());
const EN = () => I18N.isEn(); // 只有英文（直接寫英文的地方用）
const LOC = () => I18N.locale();
function applyLang() {
  document.documentElement.lang = I18N.htmlLang();
  // index.html 裡固定的文字（側欄按鈕、說明）
  document.querySelectorAll('[data-i18n-src], .brand, [data-book], #side .side-btn:not(#privacy-btn)').forEach((el) => {
    if (!el.dataset.i18nSrc) el.dataset.i18nSrc = el.textContent;
    el.textContent = I18N.L(el.dataset.i18nSrc);
  });
  document.querySelectorAll('[title], [aria-label]').forEach((el) => {
    for (const a of ['title', 'aria-label']) {
      if (!el.hasAttribute(a) || el.closest('#view, #modal-root')) continue;
      const k = 'i18n' + a.replace('-', '');
      if (!el.dataset[k]) el.dataset[k] = el.getAttribute(a);
      el.setAttribute(a, I18N.L(el.dataset[k]));
    }
  });
  if (window.api && api.setLang) api.setLang(I18N.getLang());
}

// 外觀：跟隨系統／淺色／深色（存在這台裝置，不會同步）
const THEMES = { auto: '系統', light: '淺色', dark: '深色' };
function themePref() { try { return THEMES[localStorage.getItem('al-theme')] ? localStorage.getItem('al-theme') : 'auto'; } catch (e) { return 'auto'; } }
function applyTheme() {
  const t = themePref();
  const dark = t === 'dark' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? '#0F1514' : '#1E3F3B';
}
applyTheme();
if (window.matchMedia) { try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) { /* 舊瀏覽器 */ } }

// 畫面大小：字和介面一起放大，最大 150%；「依視窗」會隨視窗寬度自動調整（存在這台裝置）
const ZOOM_LIST = [['auto', '依視窗'], ['1', '100%'], ['1.1', '110%'], ['1.25', '125%'], ['1.4', '140%'], ['1.5', '150%']];
const ZOOMS = Object.fromEntries(ZOOM_LIST);
// 作品圖庫一排幾張（只存在這台裝置）
function galleryCols() { try { const v = localStorage.getItem('al-gcols'); return ['3', '6', '8'].includes(v) ? v : '6'; } catch (e) { return '6'; } }
function zoomPref() { try { const v = localStorage.getItem('al-zoom'); return ZOOMS[v] ? v : 'auto'; } catch (e) { return 'auto'; } }
function zoomFactor() {
  const z = zoomPref();
  if (z !== 'auto') return Number(z);
  const w = window.outerWidth || window.innerWidth || 1280; // outerWidth 不受縮放影響
  return Math.min(1.5, Math.max(1, Math.round((w / 1440) * 20) / 20));
}
function applyZoom() { if (window.api && api.setZoom) api.setZoom(zoomFactor()); }
applyZoom();
// 瀑布流欄數跟著視窗寬度變
window.addEventListener('resize', () => { clearTimeout(S._masT); S._masT = setTimeout(() => { if (!document.querySelector('.thumbs.mas')) return; const k = masN() + '|' + (window.innerWidth <= 760); if (S._masK && S._masK !== k) render(); S._masK = k; }, 250); });
window.addEventListener('resize', () => { if (zoomPref() !== 'auto') return; clearTimeout(applyZoom._t); applyZoom._t = setTimeout(applyZoom, 150); });

const S = {
  db: null, info: null, pendingDb: null, modal: null, syncRunning: false, backupRunning: false,
  view: { mode: 'board', q: '', type: '', showClosed: false, sort: 'deadline', calMonth: null, payMonth: '', payStatus: '', payAccount: '', paySource: '', galleryRev: false, gq: '', gFrom: '', gTo: '', gtag: '', cmp: [], ctag: '' }
};

// ───────── 小工具 ─────────
// 使用者輸入的文字一律經過 esc；前後加上記號，切換委託者用詞時才不會改到使用者自己寫的內容
const P0 = '\uE000', P1 = '\uE001';
const esc = (v) => P0 + String(v ?? '').replace(/[&<>"'\uE000\uE001]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\uE000': '', '\uE001': '' }[c])) + P1;
const BOOK = () => (S.db && S.db.book) || 'artist';
const CLIENT = () => BOOK() === 'client';
const WEB = () => !!(S.info && S.info.web);
// 畫面文字：委託者帳把固定用詞換成委託者的說法（esc 包起來的使用者內容不換）
// 英文介面：委託者用詞換完後，再把程式內建的文字換成英文（一樣不動使用者內容）
function tr(html) {
  html = String(html ?? '');
  const sw = CLIENT(), en = I18N.on();
  if (!sw && !en) return html.replace(/[\uE000\uE001]/g, '');
  const fix = (t) => { if (sw) t = M.swapTerms(t, 'client'); return en ? I18N.mark(t) : t; };
  let out = '', i = 0;
  while (i < html.length) {
    const a = html.indexOf(P0, i);
    if (a < 0) { out += fix(html.slice(i)); break; }
    out += fix(html.slice(i, a));
    const b = html.indexOf(P1, a);
    out += html.slice(a + 1, b < 0 ? html.length : b);
    i = b < 0 ? html.length : b + 1;
  }
  out = out.replace(/[\uE000\uE001]/g, '');
  return en ? I18N.finish(out) : out;
}
// 程式自己產生的訊息（錯誤、狀態）：只做 HTML 跳脫，不擋翻譯
const escT = (v) => String(v ?? '').replace(/[&<>"'\uE000\uE001]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\uE000': '', '\uE001': '' }[c]));
// 對話框（confirm）也要換用詞與語言
{ const c0 = window.confirm.bind(window); window.confirm = (m) => c0(tr(escT(m)).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")); }
const $ = (sel, root = document) => root.querySelector(sel);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2));
const PV = () => !!(S.db && S.db.settings.privacyMode);
// 不需要放原檔／圖檔的人可以關掉相關提醒（看板「缺繪圖原檔」、交付和結案時的提醒）
const FILE_TIPS = () => !CLIENT() && !(S.db && S.db.settings.noFileTips);
const maskTxt = (v) => { const t = String(v ?? ''); if (!t) return t; return t.length <= 1 ? t + '○' : t[0] + '○'.repeat(Math.min(3, t.length - 1)); };
const pv = (v) => PV() ? maskTxt(v) : String(v ?? '');
const amt = (n) => PV() ? '●●●' : Number(n || 0).toLocaleString(LOC());
const money = (n) => `${S.db.settings.currency} ${amt(n)}`;
// 常用貨幣（設定裡的下拉選單），不在清單裡的可以選「自訂」
const CURRENCIES = [['NT$', '新台幣'], ['HK$', '港幣'], ['US$', '美元'], ['¥', '日圓'], ['₩', '韓元'], ['RMB', '人民幣'], ['€', '歐元'], ['£', '英鎊'], ['S$', '新加坡幣'], ['MOP', '澳門幣'], ['A$', '澳幣'], ['C$', '加幣']];
const imgUrl = (rel) => (api.fileUrl ? api.fileUrl(rel) : 'ledger://f/' + String(rel).split('/').map(encodeURIComponent).join('/'));
const IMG_EXT = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const RISKY = /\.(exe|com|bat|cmd|ps1|psm1|psd1|vbs|vbe|js|jse|wsf|wsh|ws|msi|msp|mst|scr|pif|lnk|url|hta|cpl|jar|reg|inf|scf|dll|sys|appx|appxbundle|msix|msixbundle|application|gadget|iso|img|vhd|vhdx|chm)$/i;
const isImg = (f) => f && IMG_EXT.test(f.file || '');
// GIF 動圖：縮圖左上角標「GIF」（檔案原封保存，動畫不會被壓掉）
// NSFW：縮圖霧化並標示（點開檢視時顯示原圖）
const timg = (f) => `<img ${thumbAttr(f.file, f.size)} alt="" loading="lazy"${f.nsfw ? ' class="nsfwi"' : ''}>${gifB(f)}${f.nsfw ? '<span class="nsfwb">NSFW</span>' : ''}`;
const gifB = (f) => (f && /\.gif$/i.test(f.file || '') ? '<span class="gifb" aria-hidden="true">GIF</span>' : '');
// ───────── 縮圖 ─────────
// 清單和圖庫用縮小過的圖（長邊 640），點開檢視才讀原圖。第一次捲到時才做，做好存起來下次直接用。
const TH_MAX = 640, TH_MIN = 200 * 1024;
const TH = new Map(); // 檔案路徑 → 縮圖網址（'' 表示做不出來，改用原圖）
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
function thumbAttr(rel, size) {
  // GIF 要會動、SVG 和小圖本來就輕：直接用原圖；手機上還沒下載的圖也照舊顯示灰底小圖
  const direct = !api.thumbGet || !/\.(png|jpe?g|webp|bmp)$/i.test(rel) || (size && size < TH_MIN) || (WEB() && !/^blob:/.test(imgUrl(rel)));
  const u = direct ? imgUrl(rel) : TH.has(rel) ? (TH.get(rel) || imgUrl(rel)) : '';
  return u ? `src="${esc(u)}"` : `src="${BLANK}" data-th="${esc(rel)}"`;
}
async function makeThumb(rel) {
  if (TH.has(rel)) return;
  let url = '';
  try {
    let b = await api.thumbGet(rel);
    if (!b) {
      const src = await api.thumbSource(rel); if (!src) throw new Error('no source');
      const bmp = await createImageBitmap(src instanceof Blob ? src : new Blob([src]));
      const sc = Math.min(1, TH_MAX / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(bmp.width * sc)); cv.height = Math.max(1, Math.round(bmp.height * sc));
      const cx = cv.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close();
      const out = await new Promise((r) => cv.toBlob(r, 'image/webp', 0.82));
      b = new Uint8Array(await out.arrayBuffer());
      cv.width = cv.height = 0;
      api.thumbPut(rel, b).catch(() => {});
    }
    url = URL.createObjectURL(b instanceof Blob ? b : new Blob([b], { type: 'image/webp' }));
  } catch (e) { /* 做不出來就用原圖 */ }
  TH.set(rel, url);
}
const thQueue = []; let thBusy = 0;
function thNext() {
  while (thBusy < 2 && thQueue.length) {
    const rel = thQueue.shift(); thBusy++;
    makeThumb(rel).finally(() => {
      thBusy--;
      document.querySelectorAll('img[data-th]').forEach((im) => { if (im.dataset.th === rel) { im.src = TH.get(rel) || imgUrl(rel); im.removeAttribute('data-th'); } });
      thNext();
    });
  }
}
const thSeen = new IntersectionObserver((es) => {
  for (const e of es) {
    if (!e.isIntersecting) continue;
    thSeen.unobserve(e.target);
    const rel = e.target.dataset.th; if (!rel) continue;
    if (TH.has(rel)) { e.target.src = TH.get(rel) || imgUrl(rel); e.target.removeAttribute('data-th'); } else if (!thQueue.includes(rel)) thQueue.push(rel);
  }
  thNext();
}, { rootMargin: '400px' });
new MutationObserver((ms) => { if (ms.some((m) => m.addedNodes.length)) document.querySelectorAll('img[data-th]').forEach((im) => thSeen.observe(im)); }).observe(document.body, { childList: true, subtree: true });
const extOf = (f) => ((f && f.name) || '').split('.').pop().slice(0, 6).toUpperCase() || 'FILE';
const md = (d) => { const p = M.parseDate(d); return p ? `${p.getMonth() + 1}/${p.getDate()}` : ''; };
const wk = (d) => { const p = M.parseDate(d); return p ? I18N.wk(p.getDay()) : ''; };
const sizeTxt = (b) => !b ? '' : b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
const clientOf = (c) => S.db.clients.find((x) => x.id === c.clientId);
const comm = (id) => S.db.commissions.find((c) => c.id === id);
const client = (id) => S.db.clients.find((c) => c.id === id);
// 同好名冊（繪師帳）／好友名冊（委託者帳）
const isFriend = (cl) => !!cl && cl.group === 'friend';
const rosterOf = (cl) => (isFriend(cl) ? 'friends' : 'clients');
const nickOf = (cl) => cl ? pv(cl.nickname || cl.name || '（未命名）') : '（未指定）';
const initial = (cl) => (nickOf(cl).trim()[0] || '?').toUpperCase();
// 名冊的圓形頭像：有名片代碼帶來的頭像就顯示，沒有就顯示名字第一個字
const avHtml = (cl, cls) => (cl.avatar && cl.avatar.file && !PV() ? `<div class="av ${cls || ''} avimg"><img src="${imgUrl(cl.avatar.file)}" alt=""></div>` : `<div class="av ${cls || ''}">${esc(initial(cl))}</div>`);
// 固定選項：值維持中文（資料與名片代碼用），顯示文字跟著語言
const optListT = (arr, sel) => arr.map((v) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${escT(v)}</option>`).join('');
const optList = (arr, sel) => arr.map((v) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = tr(msg); t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), ms);
}

async function commit(msg) {
  S.pendingDb = null; // 對話框期間收到的舊資料不再套用，以這次送出的為準
  S.db.commissions.forEach((c) => { if (c._touch) { c.updatedAt = M.today(); delete c._touch; } });
  await saveDb();
  if (msg) toast(msg);
  render();
}

// ───────── 畫面資料與存檔 ─────────
// S.base：上次從主程式拿到（或存成功）的內容。存檔時主程式那邊如果已經有更新的資料
// （同步拉進別台裝置的修改），就用 base 做三方合併，兩邊的修改都留下來。
let putChain = Promise.resolve();
function saveDb() {
  S.pendingDb = null;
  const js = JSON.stringify(S.db), base = S.base || js;
  S.base = js;
  const job = async () => {
    let put = JSON.parse(js), stale = false;
    for (let i = 0; i < 6; i++) {
      // 前一次存檔剛完成：版號跟著更新，才不會每次都要重新合併
      const r = await api.putDb(put);
      if (!r || !r.stale) {
        if (S.db.book !== put.book) return;
        if (stale) { put.meta.rev = r && r.rev; adopt(put); } else if (r && r.rev && S.base === js) { S.db.meta.rev = r.rev; S.base = JSON.stringify(S.db); }
        return;
      }
      stale = true;
      put = Object.assign(M.rebaseDb(JSON.parse(base), JSON.parse(js), r.db), { book: put.book });
    }
    throw new Error('資料一直在變動，請再存一次');
  };
  const p = putChain.then(job);
  putChain = p.catch(() => {});
  return p;
}
// 換上新的資料：同一筆紀錄沿用原本的物件，開著的對話框、等待中的動作拿的還是有效的那一筆；
// 畫面上有還沒存的修改也合併進來。fresh＝整本換掉（切換帳本、還原）
function adopt(db, fresh) {
  if (!db) return;
  const old = S.db;
  if (fresh || !old || old.book !== db.book) { S.db = db; S.pendingDb = null; S.base = JSON.stringify(db); return; }
  const base = JSON.stringify(db);
  if (S.base && JSON.stringify(old) !== S.base) db = M.rebaseDb(JSON.parse(S.base), old, db);
  const into = (o, n) => { if (o === n) return o; for (const k of Object.keys(o)) delete o[k]; return Object.assign(o, n); };
  for (const k of ['clients', 'commissions', 'events']) {
    const had = new Map((old[k] || []).map((r) => [r.id, r]));
    db[k] = (db[k] || []).map((r) => { const o = had.get(r.id); return !o ? r : JSON.stringify(o) === JSON.stringify(r) ? o : into(o, r); });
  }
  db.settings = into(old.settings, db.settings);
  into(old, db);
  S.base = base; S.pendingDb = null;
}
// 正在畫面上的欄位打字時先不要重畫（游標會跑掉），離開欄位後再補
const typing = () => { const a = document.activeElement; return !!a && a.matches('#view input:not([type=checkbox]):not([type=radio]):not([type=button]),#view textarea'); };
function renderSoon() { if (typing()) { S.needRender = true; sideStatus(); } else render(); }
document.addEventListener('focusout', () => setTimeout(() => { if (S.needRender && !S.modal && !typing()) render(); }, 150));
function touch(c) { c._touch = true; }

// ───────── 路由 ─────────
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, id] = h.split('/');
  return { name: name || 'overview', id: id || '' };
}
function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }

// 切換語言：內建的階段、類型、款項來源名稱若還是預設值，問要不要一起換（會同步到其他裝置）
// 回傳 [[繁體原文, 各語言的名稱…]]：不管現在是哪一種語言的預設名稱，都能換成要切換的語言
function defaultPairs() {
  const z = [...M.DEFAULT_STAGES, ...M.CLIENT_STAGES].map((x) => x.name).concat(M.DEFAULT_TYPES, M.CLIENT_TYPES, M.DEFAULT_PAY_SOURCES, M.CLIENT_PAY_SOURCES, ['接單中']);
  return [...new Set(z)].map((a) => [a, I18N.dict[a], I18N.dictJa[a], I18N.toCn(a)].filter((v, i) => i === 0 || (v && v !== a)));
}
function nameIn(zh, to) { return to === 'en' ? (I18N.dict[zh] || zh) : to === 'ja' ? (I18N.dictJa[zh] || zh) : to === 'zh-CN' ? I18N.toCn(zh) : zh; }
function localizeDefaults(db, to) {
  const map = new Map();
  defaultPairs().forEach(([zh, ...alts]) => { const t = nameIn(zh, to); [zh, ...alts].forEach((v) => { if (v !== t && !map.has(v)) map.set(v, t); }); });
  const f = (v) => (map.has(v) ? map.get(v) : v);
  let n = 0;
  const g = (v) => { const r = f(v); if (r !== v) n++; return r; };
  const s = db.settings;
  s.stages.forEach((st) => { st.name = g(st.name); });
  s.commissionTypes = s.commissionTypes.map(g);
  s.paySources = s.paySources.map(g);
  s.sync.statusText = g(s.sync.statusText);
  db.commissions.forEach((c) => { const t = g(c.type); if (t !== c.type) { c.type = t; touch(c); } c.payments.forEach((p) => { p.source = g(p.source); }); });
  return n;
}
async function setLangUi(l, quiet) {
  try { localStorage.setItem('al-lang', l); } catch (e) { /* 忽略 */ }
  I18N.setLang(l); S.syncPreview = null; applyLang();
  const to = I18N.getLang();
  const probe = JSON.parse(JSON.stringify(S.db));
  if (!quiet && localizeDefaults(probe, to)) {
    const q = { zh: '也把內建的進度階段、類型和款項來源名稱換回中文嗎？', en: '也把內建的進度階段、類型和款項來源名稱換成英文嗎？', ja: '也把內建的進度階段、類型和款項來源名稱換成日文嗎？', 'zh-CN': '也把內建的進度階段、類型和款項來源名稱換成簡體中文嗎？' }[to];
    const ok = await confirmBox(q, '只會換還是預設名稱的項目，你自己改過的不會動。有設定同步的話，其他裝置也會看到新的名稱。', '換');
    if (ok) { localizeDefaults(S.db, to); await commit(); return; }
  }
  render();
}

function render() {
  if (!S.db) return;
  S.needRender = false;
  document.body.classList.toggle('privacy', PV());
  const r = route();
  if (S.cEdit && !(r.name === 'c' && r.id === S.cEdit)) S.cEdit = ''; // 離開這筆委託後，下次點進來又從瀏覽開始
  const views = { overview: vOverview, c: vCommission, clients: () => vClients(false), friends: () => vClients(true), client: vClient, payments: vPayments, calendar: vCalendar, gallery: vGallery, sync: vSync, settings: vSettings, more: vMore, mycard: vMyCard, about: vAbout };
  const navKey = { c: 'overview', client: rosterOf(client(r.id)) }[r.name] || r.name;
  document.querySelectorAll('#side a').forEach((a) => a.classList.toggle('on', a.dataset.nav === navKey));
  const tabKey = ['gallery', 'sync', 'settings', 'mycard', 'about', 'friends'].includes(navKey) ? 'more' : navKey;
  document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.nav === tabKey));
  sideNav();
  const fn = views[r.name];
  const scroll = $('#view').scrollTop;
  $('#view').innerHTML = tr(fn ? fn(r.id) : vOverview());
  if (render._last === location.hash) $('#view').scrollTop = scroll;
  render._last = location.hash;
  sideStatus();
  if (r.name === 'mycard') afterRenderCard();
  if (r.name === 'settings') { const b = $('.settabs'), on = b && b.querySelector('.on'); if (on) b.scrollLeft = on.offsetLeft - b.offsetLeft - (b.clientWidth - on.offsetWidth) / 2; } // 手機：選到的頁籤捲到看得見的位置
  quickRoutes(r);
}

function quickRoutes(r) {
  if (r.name === 'calendar' && /^ev-/.test(r.id)) { const e = evOf(r.id.slice(3)); history.replaceState(null, '', '#/calendar'); if (e) formEvent(e); return; }
  // 手機相機掃電腦的 QR code 會開 #/link/連線代碼：先把代碼從網址列拿掉，再問要不要連線
  if (r.name === 'link') {
    const code = findLinkCode(r.id);
    history.replaceState(null, '', '#/sync'); render();
    if (code) confirmLink(code); else toast('連線代碼不完整，請重新掃描', 4000);
    return;
  }
  // 網頁上的名片代碼按「用繪師委託帳本打開」會開 #/card/名片代碼
  if (r.name === 'card') {
    const code = r.id;
    history.replaceState(null, '', '#/overview'); render();
    openCardLink(code);
    return;
  }
  if (r.name === 'new') { history.replaceState(null, '', '#/overview'); render(); formCommission(); }
  if (r.name === 'quickpay') { history.replaceState(null, '', '#/overview'); render(); pickCommission('記一筆收款', (c) => formPayment(c)); }
  if (r.name === 'quickrev') { history.replaceState(null, '', '#/overview'); render(); pickCommission('上傳修改圖', (c) => { S.cEdit = c.id; go(`#/c/${c.id}`); pickInto('rev', c.id); }); }
}

function sideStatus() {
  const m = S.db.meta;
  const sync = !S.db.settings.sync.url ? 'Google 表格：未設定'
    : S.syncRunning ? '同步中…'
      : m.lastSyncError ? `同步失敗：${new Date(m.lastSyncError.at).toLocaleString(LOC(), { hour12: false })}`
        : m.lastSync ? `上次同步：${new Date(m.lastSync).toLocaleString(LOC(), { hour12: false })}` : '尚未同步';
  const bk = !S.db.settings.backupFolders.length ? '⚠ 尚未設定備份'
    : S.backupRunning ? '備份中…'
      : m.lastBackup ? `上次備份：${new Date(m.lastBackup.at).toLocaleString(LOC(), { hour12: false })}` : '尚未備份';
  const up = m.update && m.update.newer && m.update.latest ? `<br><a href="#/settings/about" class="side-up">● 有新版本 v${esc(m.update.latest.version)}</a>` : '';
  const cm = S.db.meta.cloud;
  const cloud = !S.cloud || !S.cloud.effective || !S.cloud.effective.url ? '' : S.cloudRunning ? '<br>手機同步中…'
    : cm && cm.error ? `<br><span class="side-err">手機同步失敗</span>` : cm && cm.at ? `<br>手機同步：${esc(new Date(cm.at).toLocaleString(LOC(), { hour12: false }))}` : '';
  $('#side-status').innerHTML = tr(`${escT(sync)}<br>${escT(WEB() ? '備份：用「設定與備份 › 匯出備份檔」' : bk)}${cloud}${up}`);
  const pb = $('#privacy-btn');
  if (pb) { pb.textContent = I18N.L(PV() ? '隱私模式：開' : '隱私模式：關'); pb.classList.toggle('on', PV()); pb.setAttribute('aria-pressed', String(PV())); }
}

// 側邊選單：依帳本換用詞、切換鈕狀態；委託者帳沒有桌面小工具
function sideNav() {
  document.querySelectorAll('#side a[data-nav], #tabs a[data-nav]').forEach((a) => {
    if (!a.dataset.label) a.dataset.label = a.textContent;
    a.textContent = I18N.L(M.swapTerms(a.dataset.label, BOOK()));
  });
  document.querySelectorAll('[data-book]').forEach((b) => { const on = b.dataset.book === BOOK(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  const w = $('#side [data-act=openWidget]'); if (w) w.hidden = CLIENT() || WEB();
  document.title = I18N.L('繪師委託帳本');
}

// ───────── 流程：進度變更、交付檢查、結案、收款連動 ─────────
function closeCommission(c) {
  c.closed = true; c.closedAt = M.today();
  if (!c.deliveredAt) c.deliveredAt = M.today();
  const last = M.stagesFor(S.db, c).filter((s) => s.done).pop() || S.db.settings.stages.filter((s) => s.done).pop(); if (last) c.stageId = last.id;
  touch(c);
}

// 點進度條、推進、拖曳都走這裡
async function changeStage(id, stageId) {
  const c = comm(id); if (!c) return;
  const before = M.isDelivered(S.db, c);
  c.closed = false; c.closedAt = '';
  c.stageId = stageId;
  const after = M.isDelivered(S.db, c);
  if (after && !before) c.deliveredAt = M.today();
  if (!after) c.deliveredAt = '';
  touch(c);
  await commit(`進度改為「${M.stageOf(S.db, c).name}」`);
  if (after && !before) await deliverCheck(id);
}

// 剛交付：提醒收尾款、放完成作品、放原檔；都好了就問要不要結案
async function deliverCheck(id) {
  const c = comm(id); if (!c) return;
  const todo = [];
  if (M.unpaid(c) > 0) todo.push(['pay', `還有 ${money(M.unpaid(c))} 尾款未收`, '記一筆收款']);
  if (!c.finals.length && !(S.db.settings.noFileTips && !CLIENT())) todo.push(['finals', '還沒放完成作品', '放完成作品']);
  if (!c.sourceFiles.length && FILE_TIPS()) todo.push(['source', '還沒放繪圖原檔備份', '放繪圖原檔']);
  if (!todo.length) return maybeClose(id);
  openModal(`<h2>已交付「${esc(c.title || c.type)}」</h2><p class="sub">還有幾件事可以順手完成：</p>
    <div class="mt">${todo.map(([k, t, b]) => `<div class="file-row"><span class="grow">${esc(t)}</span><button class="btn sm" data-dv="${k}">${b}</button></div>`).join('')}</div>
    <div class="foot"><button class="btn" data-act="close">稍後再說</button></div>`, {
    onOpen: (root) => root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dv]'); if (!b) return;
      const k = b.dataset.dv; S.modal = null; closeModal();
      if (k === 'pay') formPayment(comm(id)); else pickInto(k, id);
    })
  });
}

async function maybeClose(id) {
  const c = comm(id);
  if (!c || c.closed || !M.isDelivered(S.db, c) || !(M.totalDue(c) > 0) || M.unpaid(c) > 0) return;
  if (!(await confirmBox('款項已收齊，要結案嗎？', `「${c.title || c.type}」已交付，款項也收齊了。結案後會從看板移到「已結案」。`, EN() ? 'Close' : '結案'))) return;
  closeCommission(comm(id));
  await commit('已結案');
}

// 記了一筆已收款項之後：還在收訂金之前就問要不要推進；交付後收齊就問要不要結案
async function afterPayment(id, paidNow) {
  const c = comm(id); if (!c || !paidNow) return;
  const ds = M.depositStage(S.db);
  const di = ds ? M.stagesFor(S.db, c).indexOf(ds) : -1;
  if (ds && di >= 0 && !c.closed && M.stageIndex(S.db, c) < di) {
    if (await confirmBox(`要把進度推到「${ds.name}」嗎？`, '已經記錄收到款項，目前進度還在前面的階段。', '推進')) await changeStage(id, ds.id);
    return;
  }
  await maybeClose(id);
}

// ───────── 共用元件 ─────────
// 這兩個回傳的是固定用詞，常被 esc 包起來，所以在這裡先換成委託者用詞
function deadlineInfo(c) { const r = deadlineInfo0(c); r.txt = M.swapTerms(r.txt, BOOK()); return r; }
function deadlineInfo0(c) {
  if (c.closed) return { txt: '已結案', cls: '' };
  if (M.isDelivered(S.db, c)) return { txt: '已交付', cls: '' };
  const left = M.daysLeft(c.deadline);
  if (left === null) return { txt: '死線未定', cls: '' };
  if (left < 0) return { txt: `超過 ${-left} 天`, cls: 'badc', left };
  if (left === 0) return { txt: '今天到期', cls: 'badc', left };
  if (left <= S.db.settings.upcomingDays) return { txt: `剩 ${left} 天（${md(c.deadline)}）`, cls: 'warnc', left };
  return { txt: `死線 ${md(c.deadline)}`, cls: '', left };
}
function payInfo(c) { return M.swapTerms(payInfo0(c), BOOK()); }
function payInfo0(c) {
  const price = M.totalDue(c), paid = M.paidTotal(c);
  if (!price) return paid ? `已收 ${money(paid)}` : '未報價';
  if (paid >= price) return '已收齊 ✓';
  if (!paid) return '尚未收款';
  return `已收 ${Math.round((paid / price) * 100)}%`;
}

// 瀑布流：依序輪流放進幾欄（由左到右、由上到下的順序不變）
function viewW() { const v = $('#view'); return (v && v.clientWidth) || window.innerWidth; }
function masN(gc) { return gc ? (window.innerWidth <= 760 ? ({ 3: 2, 6: 3, 8: 4 })[gc] || 3 : Number(gc)) : Math.max(2, Math.min(6, Math.floor((viewW() - 90) / 190))); }
function masWrap(cells, n, cls) {
  const cols = Array.from({ length: n }, () => []);
  cells.forEach((h, i) => cols[i % n].push(h));
  return `<div class="thumbs mas${cls ? ' ' + cls : ''}">${cols.map((c) => `<div class="mascol">${c.join('')}</div>`).join('')}</div>`;
}
function thumbs(list, slot, owner, cls) {
  if (!list.length) return '';
  const cells = list.map((f) => `
    <figure class="thumb">
      <button class="img" data-act="view" data-slot="${slot}" data-owner="${owner}" data-fid="${f.id}" aria-label="檢視 ${esc(f.name)}">
        ${isImg(f) ? timg(f) : `<span class="file-ico">${esc(extOf(f))}</span>`}
      </button>
      <figcaption><textarea class="cap" rows="2" data-chg="caption" data-slot="${slot}" data-owner="${owner}" data-fid="${f.id}" placeholder="加註解…" aria-label="${esc(f.name)} 的註解">${esc(f.caption)}</textarea><span class="fname" title="${esc(f.name)}">${esc(f.name)}</span>${isImg(f) ? `<button type="button" class="nsfwt${f.nsfw ? ' on' : ''}" data-act="nsfwToggle" data-slot="${slot}" data-owner="${owner}" data-fid="${f.id}" aria-pressed="${!!f.nsfw}" title="標記成 NSFW（成人向），網頁上會先確認年齡">NSFW</button>` : ''}</figcaption>
      <button class="x" data-act="rmFile" data-slot="${slot}" data-owner="${owner}" data-fid="${f.id}" aria-label="移除">×</button>
    </figure>`);
  return cls === 'mas' ? masWrap(cells, masN()) : `<div class="thumbs${cls ? ' ' + cls : ''}">${cells.join('')}</div>`;
}
function dropZone(slot, owner, text) {
  return `<div class="drop-zone mt" data-drop="${slot}" data-owner="${owner}" data-act="pick" data-slot="${slot}" role="button" tabindex="0">${escT(text)}</div>`;
}

// 刪除前的提醒：電腦版移到 _removed（設定頁看得到），手機版直接刪掉
const TRASH_NOTE = () => (WEB() ? '會直接刪除。' : '會移到「設定 › 已刪除的檔案」，30 天後自動清掉。')
// 設定頁「已刪除的檔案」：位置、檔案數、大小（讀完再填進畫面）
function trashInfoHtml() {
  const t = S.trashInfo;
  if (!S.trashLoading) { S.trashLoading = true; api.trashInfo().then((x) => { S.trashInfo = x; const el = $('#trashInfo'); if (el) el.innerHTML = tr(trashInfoHtml()); }).catch(() => {}).finally(() => { setTimeout(() => { S.trashLoading = false; }, 3000); }); }
  if (!t) return escT('讀取中…');
  const old = t.old || [];
  return `${esc(t.dir)}<br>${t.files ? `${t.files} 個檔案，共 ${sizeTxt(t.bytes)}` : '目前是空的'}${old.length ? `<div class="oldrest"><b>還原備份前留下的舊資料</b><p class="hint">每次「從備份還原」都會把當時的資料整包留著，不會自動刪除。確定用不到了再清掉。</p>${old.map((d) => `<div>${esc(new Date(d.at).toLocaleString(LOC(), { hour12: false }))}｜${sizeTxt(d.bytes)}</div>`).join('')}<button class="btn sm danger" data-act="dropOldRestores">刪除這些舊資料</button></div>` : ''}`;
}

// 修改過程的一個版本：繪師傳的圖（可以多張）、委託人註記後回傳的圖
const revOf = (owner) => { const [cid, rid] = String(owner).split('|'); const c = comm(cid); return c ? { c, r: c.revisions.find((x) => x.id === rid) } : {}; };
function revThumb(c, r, f, slot) {
  const owner = `${c.id}|${r.id}`;
  return `<figure class="thumb"><button class="img" data-act="viewRev" data-owner="${c.id}" data-rid="${r.id}" data-fid="${f.id}" aria-label="檢視 ${esc(f.name)}">${isImg(f) ? timg(f) : `<span class="file-ico">${esc(extOf(f))}</span>`}</button>
    <button class="x" data-act="rmFile" data-slot="${slot}" data-owner="${owner}" data-fid="${f.id}" aria-label="移除">×</button></figure>`;
}
function revRow(c, r) {
  const owner = `${c.id}|${r.id}`;
  const add = (slot, text) => `<div class="drop-zone revadd" data-drop="${slot}" data-owner="${owner}" data-act="pick" data-slot="${slot}" role="button" tabindex="0">${escT(text)}</div>`;
  return `
          <div class="rev">
            <div class="revimgs">
              <div class="thumbs revth">${r.images.map((f) => revThumb(c, r, f, 'revImg')).join('')}${add('revImg', r.images.length ? '＋ 這一版再加圖' : '＋ 放這一版的圖')}</div>
            </div>
            <div class="grow col" style="gap:6px;min-width:0">
              <div class="row" style="gap:8px;flex-wrap:wrap">
                <span class="ver">${esc(r.ver)}</span>
                <input type="text" value="${esc(r.title)}" data-chg="revField" data-f="title" data-owner="${c.id}" data-rid="${r.id}" aria-label="版本名稱" style="flex:1;min-width:80px;height:32px">
                <input type="date" value="${esc(r.date)}" data-chg="revField" data-f="date" data-owner="${c.id}" data-rid="${r.id}" aria-label="日期" style="width:150px;height:32px">
                <label class="chk sub" style="white-space:nowrap"><input type="checkbox" data-chg="cmpSel" data-rid="${r.id}" ${S.view.cmp.includes(r.id) ? 'checked' : ''}> 比較</label>
                <button class="btn sm ghost danger" style="padding:0 6px" data-act="delRev" data-owner="${c.id}" data-rid="${r.id}">刪除</button>
              </div>
              <textarea data-chg="revField" data-f="feedback" data-owner="${c.id}" data-rid="${r.id}" placeholder="註解／委託人回饋（這一版改了什麼）" aria-label="註解與回饋">${esc(r.feedback)}</textarea>
              <div class="revmarks">
                <div class="sub">委託人回傳的註記圖${r.marks.length ? `（${r.marks.length}）` : ''}</div>
                <div class="thumbs revth sm">${r.marks.map((f) => revThumb(c, r, f, 'revMark')).join('')}${add('revMark', '＋ 加入委託人回傳的註記圖')}</div>
              </div>
              <label class="chk sub"><input type="checkbox" data-chg="revField" data-f="counted" data-owner="${c.id}" data-rid="${r.id}" ${r.counted ? 'checked' : ''}> 計入修改次數</label>
            </div>
          </div>`;
}

// 附件欄位對應
const SLOTS = {
  rev: { kind: 'revisions', images: true, list: (id) => comm(id).revisions.flatMap(M.revImages) },
  revImg: { kind: 'revisions', images: true, list: (o) => { const { r } = revOf(o); return r ? r.images : []; } },
  revMark: { kind: 'revisions', images: true, list: (o) => { const { r } = revOf(o); return r ? r.marks : []; } },
  refs: { kind: 'refs', images: true, list: (id) => comm(id).refs },
  finals: { kind: 'finals', images: true, list: (id) => comm(id).finals },
  source: { kind: 'source', images: false, list: (id) => comm(id).sourceFiles },
  clientRefs: { kind: 'refs', images: true, list: (id) => client(id).refs },
  clientWorks: { kind: 'refs', images: true, list: (id) => client(id).works || [] },
  recFiles: { kind: 'records', images: true, list: (id) => { const x = recOf(id); return x ? x.r.files : []; } },
  recDraft: { kind: 'records', images: true, list: () => (S.recDraft ? S.recDraft.files : []) },
  qfDraft: { kind: 'finals', images: true, list: () => (S.recDraft ? S.recDraft.files : []) },
  proof: { kind: 'proof', images: true, list: () => [] }
};

async function addFiles(slot, owner, refs) {
  if (!refs.length) return;
  // 委託記錄的編輯視窗：先放進草稿，按儲存才寫進資料
  if (slot === 'recDraft' || slot === 'qfDraft') {
    if (!S.recDraft) { refs.forEach((f) => api.trashFile(f.file)); return; }
    S.recDraft.files.push(...refs); S.recDraft.added.push(...refs);
    if (S.modal) S.modal.dirty = true;
    refreshRecFiles(); return;
  }
  if (slot === 'rev') {
    // 一次放進來的圖＝同一個版本（繪師常常一次傳好幾張）
    const c = comm(owner);
    const n = c.revisions.length + 1;
    c.revisions.push({ id: uid(), ver: `v${n}`, title: M.stageOf(S.db, c).name, date: M.today(), image: refs[0], images: refs.slice(), marks: [], feedback: '', counted: n > 1 });
    touch(c);
  } else if (slot === 'revImg' || slot === 'revMark') {
    const { c, r } = revOf(owner);
    if (!r) { refs.forEach((f) => api.trashFile(f.file)); return; }
    (slot === 'revImg' ? r.images : r.marks).push(...refs);
    r.image = r.images[0] || null;
    touch(c);
  } else if (slot === 'clientRefs') {
    client(owner).refs.push(...refs);
  } else if (slot === 'clientWorks') {
    const cl = client(owner); cl.works = cl.works || []; cl.works.push(...refs);
  } else {
    const c = comm(owner);
    (slot === 'source' ? c.sourceFiles : c[slot]).push(...refs);
    touch(c);
  }
  await commit(`已加入 ${refs.length} 個檔案`);
  const risky = refs.filter((f) => RISKY.test(f.name));
  if (risky.length) toast(`注意：${risky.map((f) => f.name).join('、')} 可能是程式檔，為了安全，工具裡不能直接開啟`, 6000);
}
async function pickInto(slot, owner) {
  const sl = SLOTS[slot];
  const refs = await api.pickFiles(sl.kind, { images: sl.images });
  await addFiles(slot, owner, refs);
}

// ───────── 委託總覽 ─────────
function filtered() {
  const v = S.view, q = v.q.trim().toLowerCase();
  const list = S.db.commissions.filter((c) => {
    if (!v.showClosed && c.closed) return false;
    if (v.type && c.type !== v.type) return false;
    if (!q) return true;
    const cl = clientOf(c) || {};
    return [c.code, c.title, c.type, cl.name, cl.nickname, c.notes].join(' ').toLowerCase().includes(q);
  });
  const key = { deadline: (c) => c.deadline || '9999-99-99', start: (c) => c.startDate, updated: (c) => c.updatedAt };
  const k = key[v.sort] || key.deadline;
  list.sort((a, b) => v.sort === 'deadline' ? k(a).localeCompare(k(b)) : k(b).localeCompare(k(a)));
  return list;
}

function vOverview() {
  const st = M.stats(S.db);
  const set = S.db.settings, v = S.view;
  const list = filtered();
  const now = new Date();
  const types = [...new Set([...set.commissionTypes, ...S.db.commissions.map((c) => c.type).filter(Boolean)])];
  let body;
  if (!S.db.commissions.length) {
    body = `<div class="panel empty"><h2>還沒有任何委託</h2><p>按右上角「＋ 新增委託」建立第一筆，委託人資料也可以在那裡一起建立。</p><button class="btn pri" data-act="newCommission">＋ 新增委託</button></div>`;
  } else if (v.mode === 'board') {
    const cols = set.stages.map((s) => ({ id: s.id, name: s.name, items: list.filter((c) => !c.closed && c.stageId === s.id) }));
    // 階段被刪掉的委託放到第一欄
    const known = new Set(set.stages.map((s) => s.id));
    cols[0].items.push(...list.filter((c) => !c.closed && !known.has(c.stageId)));
    // 自己把某個階段取名成「結案」時，已結案的委託就放進那一欄，不再多一欄同名的「結案」
    if (v.showClosed) {
      const same = cols.find((col) => /^(已)?結案$/.test(String(col.name).trim()));
      if (same) { same.items.push(...list.filter((c) => c.closed)); same.merged = true; }
      else cols.push({ id: '__closed', name: '結案', items: list.filter((c) => c.closed) });
    }
    body = `<div class="board" style="grid-template-columns:${cols.map((x) => (x.items.length ? 'minmax(150px,1fr)' : '46px')).join(' ')}">${cols.map((col) => `
      <section class="colm${col.items.length ? '' : ' none'}" data-stage="${col.id}"${col.merged ? ' data-merged="1"' : ''} aria-label="${esc(col.name)}">
        <div class="colm-h">${esc(col.name)}<span>${col.items.length}</span></div>
        ${col.items.map(cardHtml).join('')}
      </section>`).join('')}</div>
      <p class="hint">提示：把卡片拖到其他欄就能改變進度。</p>`;
  } else {
    body = `<div class="panel scroll-x"><table class="t" style="min-width:900px">
      <thead><tr><th>編號</th><th>委託人</th><th>項目</th><th>類型</th><th>進度</th><th>死線</th><th>報價</th><th>收款</th><th>修改</th>${FILE_TIPS() ? '<th>原檔</th>' : ''}</tr></thead>
      <tbody>${list.map((c) => {
        const d = deadlineInfo(c);
        return `<tr class="click" data-act="openC" data-id="${c.id}">
          <td>${esc(c.code)}</td><td>${esc(nickOf(clientOf(c)))}</td><td>${esc(c.title)}</td><td>${esc(c.type)}</td>
          <td>${escT(c.closed ? '結案' : M.stageOf(S.db, c).name)}</td><td class="${d.cls}">${escT(d.txt)}</td>
          <td>${money(M.totalDue(c))}</td><td>${escT(payInfo(c))}</td><td>${M.countedRevisions(c)} / ${c.freeRevisions}</td>
          ${!FILE_TIPS() ? '' : `<td>${c.sourceFiles.length ? '✓' : (M.isDelivered(S.db, c) || c.closed ? '<span class="tag warn">缺</span>' : '—')}</td>`}</tr>`;
      }).join('') || '<tr><td colspan="10" class="empty">沒有符合條件的委託</td></tr>'}</tbody></table></div>`;
  }
  return `
  <div class="between">
    <div><h1>委託總覽</h1><div class="sub">${now.getFullYear()} 年 ${now.getMonth() + 1} 月</div></div>
    <div class="row">
      <label class="search"><span aria-hidden="true">🔍</span><input type="search" data-input="q" value="${esc(v.q)}" placeholder="搜尋委託人、暱稱、編號、項目" aria-label="搜尋"></label>
      <div class="ovmore"><button type="button" class="btn" data-act="overMore" aria-haspopup="true" aria-expanded="false">更多 ▾</button><div class="ovmenu" hidden>
      <button class="btn" data-act="exportXlsx">匯出 Excel</button>
      <button class="btn" data-act="exportCsv">匯出 CSV</button>
      <button class="btn" data-act="importTable" title="從 Google 表格或 Excel 一次匯入很多筆委託">從表格匯入</button>
      <button class="btn" data-act="followCase" title="貼上對方給的共享個案網址，雙方同步進度與對話">加入共享個案</button></div></div>
      <button class="btn pri" data-act="newCommission">＋ 新增委託</button>
    </div>
  </div>
  <div class="stats mt">
    <div class="stat"><div class="sub">進行中</div><div class="n">${st.active} <small>件</small></div></div>
    <div class="stat warn"><div class="sub">${set.upcomingDays} 天內死線</div><div class="n">${st.upcoming} <small>件</small></div></div>
    <div class="stat"><div class="sub">本月已收款</div><div class="n">${money(st.monthPaid)}</div></div>
    <div class="stat"><div class="sub">待收款</div><div class="n">${money(st.pending)}</div></div>
  </div>
  <div class="row mt">
    <button class="pill ${v.mode === 'board' ? 'on' : ''}" data-act="mode" data-v="board">看板</button>
    <button class="pill ${v.mode === 'list' ? 'on' : ''}" data-act="mode" data-v="list">列表</button>
    <a class="pill" href="#/calendar" style="display:inline-flex;align-items:center;color:inherit;text-decoration:none">行事曆</a>
    <span class="grow"></span>
    <label class="chk"><input type="checkbox" data-chg="showClosed" ${v.showClosed ? 'checked' : ''}> 顯示已結案</label>
    <select data-chg="type" aria-label="類型篩選" style="width:auto"><option value="">類型：全部</option>${optList(types, v.type)}</select>
    <select data-chg="sort" aria-label="排序" style="width:auto">
      <option value="deadline"${v.sort === 'deadline' ? ' selected' : ''}>依死線排序</option>
      <option value="start"${v.sort === 'start' ? ' selected' : ''}>依接單日（新到舊）</option>
      <option value="updated"${v.sort === 'updated' ? ' selected' : ''}>依最近更新</option>
    </select>
  </div>
  <div class="mt">${body}</div>
  ${eventPanel()}
  ${CLIENT() && S.db.commissions.length ? clientPanels() : ''}`;
}

// 委託者帳總覽下方：該付款了、即將交稿
function clientPanels() {
  const open = S.db.commissions.filter((c) => !c.closed);
  const toPay = open.filter((c) => M.unpaid(c) > 0 && (M.isDelivered(S.db, c) || c.payments.some((p) => p.status !== 'paid')))
    .sort((a, b) => M.unpaid(b) - M.unpaid(a));
  const soon = M.upcoming(S.db).slice(0, 6);
  const row = (c, right, cls) => `<a class="between plist" href="#/c/${c.id}"><span>${esc(c.title || c.type)}・${esc(nickOf(clientOf(c)))}</span><span class="${cls}">${right}</span></a>`;
  return `<div class="split mt">
    <section class="panel main"><h2>該付款了</h2><div class="mt">${toPay.map((c) => row(c, `${M.isDelivered(S.db, c) ? '尾款' : '待付'} ${money(M.unpaid(c))}`, 'warnc')).join('') || '<div class="sub">目前沒有要付的款項</div>'}</div>
      <p class="hint">已收稿但還沒付清，或登記了「未付」的款項會列在這裡。</p></section>
    <section class="panel aside"><h2>即將交稿</h2><div class="mt">${soon.map((x) => row(x.c, escT(deadlineInfo(x.c).txt), deadlineInfo(x.c).cls)).join('') || '<div class="sub">最近沒有預計交稿的委託</div>'}</div></section>
  </div>`;
}

function cardHtml(c) {
  const cl = clientOf(c), d = deadlineInfo(c);
  const missing = FILE_TIPS() && (M.isDelivered(S.db, c) || c.closed) && !c.sourceFiles.length;
  return `<a href="#/c/${c.id}" class="card" draggable="true" data-card="${c.id}">
    <div class="row" style="gap:10px;flex-wrap:nowrap">
      ${avHtml(cl)}
      <div style="min-width:0"><div style="font-weight:700">${esc(nickOf(cl))}</div><div class="sub" style="font-size:12px">${esc(c.title || c.type)}</div></div>
    </div>
    <div class="between" style="margin-top:9px;font-size:12px"><span class="${d.cls}">${escT(d.txt)}</span><span class="sub" style="font-size:12px">${escT(payInfo(c))}</span></div>
    ${missing ? '<div style="margin-top:6px"><span class="tag warn">缺繪圖原檔</span></div>' : ''}
    <div class="bar"><i style="width:${M.progressPct(S.db, c)}%"></i></div>
  </a>`;
}

// ───────── 單筆委託 ─────────
// ───────── 單筆委託：瀏覽模式（只看，不顯示任何編輯欄位） ─────────
const cModeSeg = (c, edit) => `<div class="seg cmode" role="group" aria-label="顯示方式"><button type="button" data-act="cMode" data-id="${c.id}" data-m="view" aria-pressed="${!edit}" class="${edit ? '' : 'on'}">瀏覽</button><button type="button" data-act="cMode" data-id="${c.id}" data-m="edit" aria-pressed="${edit}" class="${edit ? 'on' : ''}">編輯</button></div>`;
function vCommissionView(c) {
  const cl = clientOf(c), idx = M.stageIndex(S.db, c), d = deadlineInfo(c), flow = M.stagesFor(S.db, c);
  const price = M.totalDue(c), paid = M.paidTotal(c), used = M.countedRevisions(c), tg = charTagsOf(c);
  const next = flow[idx + 1], due = M.unpaid(c), sharing = c.follow || (c.share && c.share.on);
  const evs = (S.db.events || []).filter((e) => e.commissionIds.includes(c.id));
  const pic = (f, attrs) => `<figure class="thumb"><button class="img" ${attrs} data-fid="${f.id}" aria-label="檢視 ${esc(f.name)}">${isImg(f) ? timg(f) : `<span class="file-ico">${esc(extOf(f))}</span>`}</button>${f.caption ? `<figcaption>${esc(f.caption)}</figcaption>` : ''}</figure>`;
  const slotPics = (list, slot) => `<div class="thumbs fit vthumbs mt">${list.map((f) => pic(f, `data-act="view" data-slot="${slot}" data-owner="${c.id}"`)).join('')}</div>`;
  const revPic = (r) => (f) => pic(f, `data-act="viewRev" data-owner="${c.id}" data-rid="${r.id}"`);
  const revs = c.revisions.slice().reverse();
  const refItems = (c.refItems || []).map((r) => `<div class="refitem"><div style="min-width:0;word-break:break-all">${PV() ? '<span class="sub">（隱私模式中不顯示）</span>' : r.url ? `<a href="#" data-act="ext" data-url="${esc(r.url)}">🔗 ${esc(r.title || r.url.replace(/^https?:\/\/(www\.)?/, ''))} ↗</a>` : `<div style="white-space:pre-wrap">${esc(r.text)}</div>`}</div></div>`).join('');
  const chars = (c.chars || []).map((r) => M.charOf(S.db, r)).filter(Boolean).length;
  const info = [['規格', c.spec], ['授權', c.license], ['公開排單備註', CLIENT() ? '' : c.publicNote], ['私人備註', c.notes]].filter((x) => x[1]);
  const ms = c.milestones.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  return `<div class="cview">
  <div class="between" style="align-items:flex-start">
    <div>
      <a href="#/overview" class="sub">← 回委託總覽</a>
      <h1 style="margin-top:6px">${esc(c.title || c.type || '（未命名委託）')} <span class="sub" style="font-size:14px;font-weight:400">#${esc(c.code)}</span> ${c.closed ? '<span class="tag">已結案</span>' : ''}</h1>
      <div class="sub" style="margin-top:6px">委託人：${cl ? `<a href="#/client/${cl.id}">${esc(nickOf(cl))}${cl.name && cl.nickname ? `（${esc(pv(cl.name))}）` : ''}</a>` : '未指定'}｜類型：${esc(c.type || '—')}｜接單日 ${esc(c.startDate || '—')}${CLIENT() && cl && cl.queueUrl ? `｜<a href="#" data-act="ext" data-url="${esc(cl.queueUrl)}">繪師排單頁 ↗</a>` : ''}</div>
      ${tg.length ? `<div class="chartags" style="margin-top:6px">${tg.map((t) => charChip(t)).join('')}</div>` : ''}
    </div>
    <div class="row">
      ${cModeSeg(c, false)}
      ${!c.closed || due > 0 ? `<button class="btn" data-act="payAdd" data-id="${c.id}">記一筆收款</button>` : ''}
      ${!c.closed && next ? `<button class="btn pri" data-act="nextStage" data-id="${c.id}">推進到「${esc(next.name)}」</button>` : ''}
    </div>
  </div>
  <section class="panel vsum mt">
    <div><span class="sub">目前進度</span><b>${c.closed ? '已結案' : esc((flow[idx] || {}).name || '—')}</b><span class="vdots" aria-hidden="true">${flow.map((s, i) => `<i class="${c.closed || i < idx ? 'past' : i === idx ? 'cur' : ''}" title="${esc(s.name)}"></i>`).join('')}</span></div>
    <div><span class="sub">死線</span><b>${c.deadline ? `${md(c.deadline)}（${wk(c.deadline)}）` : '未定'}</b><span class="sub ${d.cls}">${c.closed || !c.deadline ? '' : escT(d.left > 0 ? `剩 ${d.left} 天` : d.txt)}</span></div>
    <div><span class="sub">收款</span><b>${money(paid)}</b><span class="sub">${due > 0 ? `報價 ${money(price)}，未收 ${money(due)}` : price ? '已收清' : '還沒填報價'}</span></div>
    <div><span class="sub">修改次數</span><b class="${used > c.freeRevisions ? 'badc' : ''}">${used} / ${c.freeRevisions}</b><span class="sub">${used > c.freeRevisions ? `已超過免費修改次數 ${used - c.freeRevisions} 次` : `還可以免費改 ${c.freeRevisions - used} 次`}</span></div>
  </section>
  <div class="split mt">
    <div class="main">
      ${c.finals.length ? `<section class="panel"><h2>完成作品</h2>${slotPics(c.finals, 'finals')}</section>` : ''}
      ${revs.length ? `<section class="panel"><h2>修改過程</h2>${revs.map((r) => `<article class="vrev">
        <div class="row" style="gap:8px"><span class="ver">${esc(r.ver)}</span><b>${esc(r.title)}</b><span class="sub">${esc(r.date)}</span></div>
        <div class="vrevb"><div class="thumbs fit vthumbs">${r.images.map(revPic(r)).join('')}</div>
        ${r.feedback || r.marks.length ? `<div class="vfb">${r.feedback ? `<div class="sub">註解／回饋</div><p>${esc(r.feedback)}</p>` : ''}${r.marks.length ? `<div class="sub">委託人回傳的註記圖</div><div class="thumbs revth sm">${r.marks.map(revPic(r)).join('')}</div>` : ''}</div>` : ''}</div></article>`).join('')}</section>` : ''}
      ${c.refs.length || refItems ? `<section class="panel"><h2>參考資料</h2>${c.refs.length ? slotPics(c.refs, 'refs') : ''}${refItems ? `<div class="refitems mt">${refItems}</div>` : ''}
        ${cl && cl.refs.length ? `<p class="hint">委託人的角色設定圖在 <a href="#/client/${cl.id}">委託人資料卡</a>（${cl.refs.length} 張）。</p>` : ''}</section>` : ''}
      ${!c.finals.length && !revs.length && !c.refs.length && !refItems ? '<section class="panel empty">還沒有圖片。按上面的「編輯」就能加入。</section>' : ''}
    </div>
    <aside class="aside">
      ${evs.length ? `<section class="panel col"><h2>相關活動</h2>${evs.map((e) => `<a href="#" class="plist between" data-act="evOpen" data-id="${e.id}"><span>${esc(e.title)}</span><span class="sub">${e.submitBy ? `送稿 ${md(e.submitBy)}` : evRange(e)}</span></a>`).join('')}</section>` : ''}
      ${sharing ? `<section class="panel col"><h2>共享個案</h2>${c.follow ? caseFollowInfo(c) : ''}${caseConvo(c)}</section>` : ''}
      ${info.length ? `<section class="panel"><h2>委託內容</h2><dl class="vdl">${info.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}<dt>放作品集</dt><dd>${c.portfolioOk ? '可以（委託人已同意）' : '未同意／未確認'}</dd></dl></section>` : ''}
      ${chars ? commCharPanel(c) : ''}
      ${ms.length ? `<section class="panel"><h2>階段日期</h2>${ms.map((m) => `<div class="vline ${m.done ? 'done' : ''}"><span>${m.done ? '✓' : '○'} ${esc(m.name)}</span><span class="sub">${esc(md(m.date))}</span></div>`).join('')}</section>` : ''}
      ${c.payments.length ? `<section class="panel"><h2>收款紀錄</h2>${c.payments.map((p) => `<div class="vline"><span>${esc(p.label)}${p.proof ? ` <button class="btn sm ghost" style="padding:0 4px" data-act="viewProof" data-owner="${c.id}" data-pid="${p.id}" aria-label="看匯款截圖">🧾</button>` : ''}<span class="sub vsm">${esc([p.method, p.source, pv(M.accountLabel(S.db, p.account))].filter(Boolean).join('｜'))}</span>${fxLine(p)}${p.note ? `<span class="sub vsm">${esc(p.note)}</span>` : ''}</span><span class="nowrap"><b>${money(p.amount)}</b> <span class="${p.status === 'paid' ? 'sub' : 'warnc'}">${p.status === 'paid' ? `${esc(md(p.date))} 已收` : '未收'}</span></span></div>`).join('')}${collabPanel(c, price)}</section>` : ''}
      ${!CLIENT() && c.sourceFiles.length ? `<section class="panel"><h2>繪圖原檔</h2>${c.sourceFiles.map((f) => `<div class="vline"><span style="word-break:break-all">${esc(f.name)}<span class="sub">　${sizeTxt(f.size)}</span></span><button class="btn sm" data-act="openFile" data-rel="${esc(f.file)}">開啟</button></div>`).join('')}</section>` : ''}
    </aside>
  </div></div>`;
}
function vCommission(id) {
  const c = comm(id);
  if (!c) return `<div class="panel empty">找不到這筆委託。<a href="#/overview">回總覽</a></div>`;
  if (S.cEdit !== c.id) return vCommissionView(c); // 點進委託先是瀏覽模式，按「編輯」才顯示下面的編輯畫面
  const cl = clientOf(c), set = S.db.settings, idx = M.stageIndex(S.db, c), d = deadlineInfo(c);
  const price = M.totalDue(c), base = Number(c.price) || 0, extra = M.extraTotal(c), paid = M.paidTotal(c);
  const revs = c.revisions.slice().reverse();
  const used = M.countedRevisions(c);
  const lastBk = S.db.meta.lastBackup;
  const bkOk = lastBk && lastBk.results.length && lastBk.results.every((r) => r.ok) ? Date.parse(lastBk.at) : 0;
  const newSince = c.sourceFiles.filter((f) => (f.addedTs || Date.parse(f.addedAt + 'T23:59:59')) > bkOk).length;
  const flow = M.stagesFor(S.db, c);
  const next = flow[idx + 1];
  return `
  <div class="between" style="align-items:flex-start">
    <div>
      <a href="#/overview" class="sub">← 回委託總覽</a>
      <h1 style="margin-top:6px">${esc(c.title || c.type || '（未命名委託）')} <span class="sub" style="font-size:14px;font-weight:400">#${esc(c.code)}</span>
        ${c.closed ? '<span class="tag">已結案</span>' : ''}</h1>
      <div class="sub" style="margin-top:6px">委託人：${cl ? `<a href="#/client/${cl.id}">${esc(nickOf(cl))}${cl.name && cl.nickname ? `（${esc(pv(cl.name))}）` : ''}</a>` : '未指定'}
        ｜類型：${esc(c.type || '—')}｜接單日 ${esc(c.startDate || '—')}${CLIENT() && cl && cl.queueUrl ? `｜<a href="#" data-act="ext" data-url="${esc(cl.queueUrl)}">繪師排單頁 ↗</a>` : ''}</div>
      ${(() => { const tg = charTagsOf(c); return `<div class="row chartags" style="margin-top:6px;gap:6px"><span class="sub">角色設定：</span>${tg.length ? tg.map((t) => charChip(t)).join('') : '<span class="sub">未選</span>'}<button type="button" class="btn sm ghost" data-act="editC" data-id="${c.id}">${tg.length ? '更改' : '選擇'}</button></div>`; })()}
    </div>
    <div class="row">
      ${cModeSeg(c, true)}
      <button class="btn" data-act="editC" data-id="${c.id}">編輯基本資料</button>
      <button class="btn" data-act="toggleClose" data-id="${c.id}">${c.closed ? '重新開啟' : EN() ? 'Close' : '結案'}</button>
      <button class="btn danger" data-act="delC" data-id="${c.id}">刪除</button>
      ${!c.closed && next ? `<button class="btn pri" data-act="nextStage" data-id="${c.id}">推進到「${esc(next.name)}」</button>` : ''}
    </div>
  </div>

  <ol class="steps mt" aria-label="委託進度">${flow.map((s, i) => `
    <li class="${i < idx || c.closed ? 'past' : i === idx ? 'cur' : ''}">
      <button data-act="setStage" data-id="${c.id}" data-stage="${s.id}" aria-current="${i === idx ? 'step' : 'false'}">
        <span class="dot">${i < idx || c.closed ? '✓' : i + 1}</span><span>${esc(s.name)}</span></button></li>`).join('')}
  </ol>
  <div class="row" style="justify-content:flex-end;margin-top:4px">${CLIENT() && cl
    ? `<button class="btn sm ghost" data-act="editFlow" data-id="${cl.id}" title="每位繪師的流程不一樣時，可以替這位繪師另外排順序">${cl.flow ? `↕ ${esc(nickOf(cl))} 的流程（已自訂）` : `↕ 調整 ${esc(nickOf(cl))} 的進度順序`}</button>`
    : `<a href="#/settings/work" class="sub" style="font-size:12px">↕ 調整進度順序</a>`}</div>

  <div class="split mt">
    <div class="main">
      ${commCharPanel(c)}
      <section class="panel">
        <div class="between">
          <h2>修改過程圖面紀錄</h2>
          <div class="row">
            <span class="sub">已計修改 <b class="${used > c.freeRevisions ? 'badc' : ''}">${used}</b> / 免費 ${c.freeRevisions} 次</span>
            <button class="btn sm" data-act="compare" data-id="${c.id}" ${S.view.cmp.length === 2 ? '' : 'disabled'}>並排比較（勾 2 張）</button>
          </div>
        </div>
        ${used > c.freeRevisions ? `<div class="warnpanel mt" style="padding:10px 14px">已超過免費修改次數 ${used - c.freeRevisions} 次，記得和委託人確認加價。</div>` : ''}
        ${dropZone('rev', c.id, '＋ 上傳新版本：把圖拖到這裡，或點一下選檔（一次放進來的圖會在同一個版本）')}
        <div class="mt">${revs.map((r) => revRow(c, r)).join('') || '<div class="empty">還沒有任何版本</div>'}</div>
      </section>
      <section class="panel">
        <h2>參考資料（這筆委託）</h2>
        <div class="mt">${thumbs(c.refs, 'refs', c.id)}</div>
        ${dropZone('refs', c.id, '＋ 拖曳或點選加入參考圖、委託單截圖')}
        ${refItemsBlock('comm', c.id, c.refItems)}
        ${cl && cl.refs.length ? `<p class="hint">委託人的角色設定圖在 <a href="#/client/${cl.id}">委託人資料卡</a>（${cl.refs.length} 張）。</p>` : ''}
      </section>
      <section class="panel">
        <h2>完成作品</h2>
        <div class="mt">${thumbs(c.finals, 'finals', c.id)}</div>
        ${dropZone('finals', c.id, '＋ 拖曳或點選加入完稿圖（交付給委託人的版本）')}
      </section>
    </div>

    <aside class="aside">
      ${(() => { const evs = (S.db.events || []).filter((e) => e.commissionIds.includes(c.id)); return evs.length ? `<section class="panel col"><h2>相關活動</h2>${evs.map((e) => `<a href="#" class="plist between" data-act="evOpen" data-id="${e.id}"><span>${esc(e.title)}</span><span class="sub">${e.submitBy ? `送稿 ${md(e.submitBy)}` : evRange(e)}</span></a>`).join('')}</section>` : ''; })()}
      ${casePanel(c)}
      <section class="${d.cls ? 'warnpanel' : 'panel'}">
        <h2>死線</h2>
        <div style="font-size:28px;font-weight:700;margin-top:8px">${c.deadline ? `${md(c.deadline)}（${wk(c.deadline)}）` : '未定'}</div>
        <div style="margin-top:4px">${escT(d.txt)}</div>
        <div class="mt">${c.milestones.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')).map((m) => `
          <div class="ms ${m.done ? 'done' : ''}">
            <input type="checkbox" data-chg="msDone" data-owner="${c.id}" data-mid="${m.id}" ${m.done ? 'checked' : ''} aria-label="完成 ${esc(m.name)}">
            <span class="grow">${esc(m.name)}</span><span>${esc(md(m.date))}</span>
            <button class="btn sm ghost" data-act="delMs" data-owner="${c.id}" data-mid="${m.id}" aria-label="刪除階段日期">×</button>
          </div>`).join('') || '<div class="hint">可以替每個階段設定交付日期，例如草稿、線稿、上色。</div>'}</div>
        <form class="col mt" data-form="addMs" data-owner="${c.id}" style="gap:8px">
          <input type="text" name="name" placeholder="新增階段日期（如：線稿交付）" aria-label="階段名稱" list="stage-names">
          <div class="row" style="flex-wrap:nowrap"><input type="date" name="date" aria-label="日期"><button class="btn sm" type="submit">加入</button></div>
        </form>
        <button class="btn sm mt" data-act="autoMs" data-id="${c.id}" ${c.deadline ? '' : 'disabled'} title="把製作中的各階段，平均排在今天到死線之間">依死線自動排階段日期</button>
        <datalist id="stage-names">${set.stages.map((s) => `<option value="${esc(s.name)}交付">`).join('')}</datalist>
      </section>

      <section class="panel">
        <div class="between"><h2>收款紀錄</h2><span class="sub">${extra ? `報價 ${money(base)} ＋ 額外 ${money(extra)} ＝ <b>${money(price)}</b>` : `報價 ${money(price)}`}</span></div>
        <div class="bar big mt"><i style="width:${price ? Math.min(100, (paid / price) * 100) : 0}%"></i></div>
        <div class="sub" style="margin-top:6px">已收 ${money(paid)}${price ? `（${Math.round((paid / price) * 100)}%）` : ''}｜未收 ${money(M.unpaid(c))}</div>
        ${collabPanel(c, price)}
        <table class="t mt"><thead><tr><th>項目</th><th>金額</th><th>狀態</th><th></th></tr></thead><tbody>
        ${c.payments.map((p) => `<tr>
          <td><span style="white-space:nowrap">${esc(p.label)}</span>${p.extra ? ' <span class="tag xtag">額外</span>' : ''}${p.proof ? ` <button class="btn sm ghost" style="padding:0 4px" data-act="viewProof" data-owner="${c.id}" data-pid="${p.id}" aria-label="看匯款截圖">🧾</button>` : ''}<div class="sub" style="font-size:12px">${esc([p.method, p.source, pv(M.accountLabel(S.db, p.account)), CLIENT() && p.payer ? '→ ' + pv(p.payer) : ''].filter(Boolean).join('｜'))}</div>${fxLine(p)}${p.note ? `<div class="sub" style="font-size:12px;white-space:pre-wrap">${esc(p.note)}</div>` : ''}</td>
          <td>${amt(p.amount)}</td>
          <td><button class="btn sm ${p.status === 'paid' ? '' : 'danger'}" data-act="payToggle" data-owner="${c.id}" data-pid="${p.id}">${p.status === 'paid' ? `${esc(md(p.date))} 已收` : '未收'}</button></td>
          <td><button class="btn sm ghost" data-act="payEdit" data-owner="${c.id}" data-pid="${p.id}">編輯</button></td></tr>`).join('') || '<tr><td colspan="4" class="sub">還沒有收款紀錄</td></tr>'}
        </tbody></table>
        <button class="btn mt" style="width:100%" data-act="payAdd" data-id="${c.id}">＋ 記一筆收款（可附匯款截圖）</button>
      </section>

      ${CLIENT() ? '' : `<section class="panel">
        <div class="between"><h2>繪圖原檔備份</h2><span class="sub">${c.sourceFiles.length} 個檔案</span></div>
        <p class="hint">PSD、CLIP、SAI、KRA、Procreate 等原始檔放在這裡，會一起複製到所有備份位置，電腦壞掉也找得回來。</p>
        <div>${c.sourceFiles.map((f) => `
          <div class="file-row"><span class="file-ico">${esc(extOf(f))}</span>
            <div class="grow" style="min-width:0"><div style="word-break:break-all">${esc(f.name)}</div><div class="sub" style="font-size:12px">${sizeTxt(f.size)}｜${esc(f.addedAt)}</div>
              <input type="text" class="cap-line" value="${esc(f.caption)}" data-chg="caption" data-slot="source" data-owner="${c.id}" data-fid="${f.id}" placeholder="檔案說明（例：最終版、含拆件、印刷用 CMYK）" aria-label="檔案說明"></div>
            <button class="btn sm" data-act="openFile" data-rel="${esc(f.file)}">開啟</button>
            <button class="btn sm ghost" data-act="showFile" data-rel="${esc(f.file)}">位置</button>
            <button class="btn sm ghost danger" data-act="rmFile" data-slot="source" data-owner="${c.id}" data-fid="${f.id}" aria-label="移除">×</button>
          </div>`).join('')}</div>
        ${dropZone('source', c.id, '＋ 拖曳原檔到這裡，或點選選檔')}
        <div class="mt hint">${!set.backupFolders.length
          ? '<span class="badc">⚠ 還沒有設定備份資料夾</span>，原檔目前只存在這台電腦。<a href="#/settings/data">前往設定備份</a>'
          : newSince ? `<span class="warnc">有 ${newSince} 個新檔案還沒備份</span>，會在一分鐘內自動備份。<button class="btn sm" data-act="runBackup">立即備份</button>`
            : `✓ 已備份到 ${set.backupFolders.length} 個位置（${lastBk ? new Date(lastBk.at).toLocaleString(LOC(), { hour12: false }) : ''}）`}</div>
      </section>`}

      <section class="panel" style="line-height:1.8">
        <div class="between"><h2>委託內容與授權</h2><div class="row">${CLIENT() ? '' : `<button class="btn sm ghost" data-act="saveTpl" data-id="${c.id}" title="把這筆的類型、價格、規格、授權存成價目表方案">存成方案</button>`}<button class="btn sm" data-act="editC" data-id="${c.id}">編輯</button></div></div>
        <div class="mt"><b>規格</b>：${esc(c.spec || '—')}</div>
        <div><b>授權</b>：${esc(c.license || '—')}</div>
        <div><b>放作品集</b>：${c.portfolioOk ? '可以（委託人已同意）' : '未同意／未確認'}</div>
        ${CLIENT() ? '' : `<div><b>公開排單</b>：${{ nick: '顯示暱稱', anon: '匿名（保密委託）', hidden: '不公開' }[c.publicMode || 'nick']}${c.publicNote ? `｜${esc(c.publicNote)}` : ''}</div>`}
        ${c.notes ? `<div><b>私人備註</b>：<span style="white-space:pre-wrap">${esc(c.notes)}</span></div>` : ''}
      </section>
    </aside>
  </div>`;
}

// ───────── 委託人 ─────────
// 所有標籤與使用次數（多到少）
function allTags(fr) {
  const m = new Map();
  S.db.clients.filter((cl) => fr === undefined || isFriend(cl) === fr).forEach((cl) => cl.tags.forEach((t) => m.set(t, (m.get(t) || 0) + 1)));
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hant'));
}
// 名冊搜尋：名字、暱稱、標籤、社群、聯繫方式、備註、委託項目
function clientText(cl) {
  const cs = S.db.commissions.filter((c) => c.clientId === cl.id);
  return [cl.name, cl.nickname, cl.tags.join(' '), (cl.chars || []).map((x) => x.name).join(' '), cl.socials.map((x) => x.platform + ' ' + x.url).join(' '), cl.contacts.map((x) => x.type + ' ' + x.value).join(' '),
    cl.notes, cl.terms, (cl.payMethods || []).map((x) => x.label || '').join(' '), cs.map((c) => c.code + ' ' + c.title + ' ' + c.type).join(' ')].join(' ').toLowerCase();
}
function vClients(fr) {
  const q = S.view.q.trim().toLowerCase(), tag = S.view.ctag;
  const tags = allTags(fr), pool = S.db.clients.filter((cl) => isFriend(cl) === fr);
  const list = pool.filter((cl) => (!tag || cl.tags.includes(tag)) && (!q || q.split(/\s+/).every((w) => clientText(cl).includes(w))))
    .sort((a, b) => nickOf(a).localeCompare(nickOf(b), 'zh-Hant'));
  return `<div class="between"><h1>${fr ? '同好名冊' : '委託人名冊'}</h1>
    <div class="row"><label class="search"><span aria-hidden="true">🔍</span><input type="search" data-input="q" value="${esc(S.view.q)}" placeholder="搜尋名字、標籤、備註、委託項目" aria-label="搜尋"></label>
    <button class="btn" data-act="cardPaste" data-group="${fr ? 'friend' : ''}">貼上名片代碼</button>
    <button class="btn pri" data-act="newClient" data-group="${fr ? 'friend' : ''}">${fr ? '＋ 新增同好' : '＋ 新增委託人'}</button></div></div>
    ${fr ? '<p class="hint" style="margin:6px 0 0">放不是委託對象、但想記下來的人：一起畫圖的朋友、同好、合作對象。這裡的人不會出現在新增委託的選單裡。</p>' : ''}
    ${tags.length ? `<div class="tagbar mt" role="group" aria-label="依標籤篩選"><button class="tchip${tag ? '' : ' on'}" data-act="ctag" data-tag="" aria-pressed="${!tag}">全部 ${pool.length}</button>${tags.map(([t, n]) => `<button class="tchip${t === tag ? ' on' : ''}" data-act="ctag" data-tag="${esc(t)}" aria-pressed="${t === tag}">#${esc(t)} ${n}</button>`).join('')}</div>` : ''}
    ${q || tag ? `<p class="sub" style="margin:8px 0 0">找到 ${list.length} 位</p>` : ''}
    <div class="cgrid mt">${list.map((cl) => {
      const cs = S.db.commissions.filter((c) => c.clientId === cl.id);
      const act = cs.filter((c) => !c.closed).length;
      return `<button class="ccard" data-act="openClient" data-id="${cl.id}">
        ${avHtml(cl)}
        <div style="min-width:0"><div style="font-weight:700">${esc(nickOf(cl))}</div>
        <div class="sub" style="font-size:12px">${esc(pv(cl.name || ''))}${cl.name && cs.length ? '｜' : ''}${cs.length ? `委託 ${cs.length} 件${act ? `（進行中 ${act}）` : ''}` : ''}</div>
        <div style="margin-top:4px">${cl.tags.slice(0, 4).map((t) => `<span class="tag pri${t === tag ? ' hit' : ''}">#${esc(t)}</span>`).join(' ')}</div></div></button>`;
    }).join('') || `<div class="panel empty">${q || tag ? (fr ? '找不到符合的同好' : '找不到符合的委託人') : (fr ? '還沒有同好。貼上對方的名片代碼，或按「＋ 新增同好」。' : '還沒有委託人')}</div>`}</div>`;
}

// 繪師資料卡（委託者帳）：排單與價目、繪師的收款方式
function artistExtras(cl) {
  const link = (u, t) => u ? `<div><a href="#" data-act="ext" data-url="${esc(u)}">${t} ↗</a></div>` : '';
  const pay = cl.payMethods.filter((x) => x.label);
  return `<div class="infobox"><h3 class="sub" style="font-weight:500;margin-bottom:6px">排單與價目</h3>
      ${link(cl.queueUrl, '排單頁')}${link(cl.priceUrl, '價目表')}
      ${cl.terms ? `<div style="white-space:pre-wrap;margin-top:4px">${esc(cl.terms)}</div>` : ''}
      ${!cl.queueUrl && !cl.priceUrl && !cl.terms ? '<div class="sub">按「編輯資料」可以加上排單頁、價目表和委託須知</div>' : ''}</div>
    <div class="infobox"><h3 class="sub" style="font-weight:500;margin-bottom:6px">繪師的收款方式</h3>
      ${pay.map((x, i) => `<div>${i === 0 ? '<b>主要</b>　' : ''}${esc(pv(x.label))}${x.detail ? `<span class="sub">　${esc(pv(x.detail))}</span>` : ''}</div>`).join('') || '<div class="sub">記下要轉帳到哪裡，記一筆付款時就能直接選</div>'}</div>`;
}

function vClient(id) {
  const cl = client(id);
  if (!cl) return `<div class="panel empty">找不到這位委託人。<a href="#/clients">回名冊</a></div>`;
  const fr = isFriend(cl);
  const cs = S.db.commissions.filter((c) => c.clientId === cl.id).sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  const finals = cs.flatMap((c) => c.finals.map((f) => ({ f, c })));
  const total = cs.reduce((a, c) => a + M.totalDue(c), 0);
  const logs = cl.logs.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const channels = [...new Set([...cl.contacts.map((x) => x.type), 'Discord', 'LINE', 'Email', 'X 私訊', 'FB 私訊', '其他'])];
  return `
  <div class="split">
    <div class="aside" style="max-width:420px">
      <a href="#/${fr ? 'friends' : 'clients'}" class="sub">← ${fr ? '同好名冊' : '委託人名冊'}</a>
      <section class="panel col">
        <div class="row" style="flex-wrap:nowrap">${avHtml(cl, 'lg')}
          <div><h1 style="font-size:22px">${esc(nickOf(cl))}</h1><div class="sub">${cl.name ? `本名：${esc(pv(cl.name))}` : ''}${cl.nickname && cl.name ? '｜' : ''}${cl.nickname ? `暱稱：${esc(pv(cl.nickname))}` : ''}</div></div></div>
        <div class="row" style="gap:6px">${fr ? '<span class="tag">同好</span>' : ''}${CLIENT() && cl.openStatus ? `<span class="tag ${cl.openStatus === '開放接單' ? 'pri' : 'warn'}">${escT(cl.openStatus)}</span>` : ''}${cl.tags.map((t) => `<span class="tag pri tagx"><button type="button" class="tlink" data-act="ctagGo" data-tag="${esc(t)}" title="看所有有這個標籤的委託人">#${esc(t)}</button><button type="button" class="tdel" data-act="tagDel" data-id="${cl.id}" data-tag="${esc(t)}" aria-label="移除標籤 ${esc(t)}">×</button></span>`).join('')}
          <form class="tagadd" data-form="tagAdd" data-owner="${cl.id}"><input type="text" name="tag" list="alltags-dl" placeholder="＋ 標籤" aria-label="新增標籤"><datalist id="alltags-dl">${allTags().filter(([t]) => !cl.tags.includes(t)).map(([t]) => `<option value="${esc(t)}">`).join('')}</datalist></form></div>
        ${CLIENT() && (!fr || cl.queueUrl || cl.priceUrl || cl.terms || cl.payMethods.length) ? artistExtras(cl) : ''}
        <div><h3 class="sub" style="font-weight:500;margin-bottom:6px">社群連結</h3>
          ${cl.socials.map((s) => `<div><a href="${esc(s.url)}" data-act="ext" data-url="${esc(s.url)}">${esc(s.platform)}　${PV() ? '（隱私模式）' : esc(s.url.replace(/^https?:\/\/(www\.)?/, ''))} ↗</a></div>`).join('') || '<div class="sub">—</div>'}</div>
        <div><h3 class="sub" style="font-weight:500;margin-bottom:6px">聯繫管道</h3>
          ${cl.contacts.map((x) => `<div>${x.primary ? '<b>主要</b>　' : ''}${escT(x.type)}：${esc(pv(x.value))}</div>`).join('') || '<div class="sub">—</div>'}
          ${cl.replyTime ? `<div class="sub">回覆時段：${esc(cl.replyTime)}</div>` : ''}</div>
        <div><h3 class="sub" style="font-weight:500;margin-bottom:6px">私人備註（不會出現在公開排單和表格）</h3>
          <div style="white-space:pre-wrap;background:var(--stripe);border:1px solid var(--line2);border-radius:8px;padding:10px;line-height:1.7">${PV() ? '（隱私模式中不顯示）' : esc(cl.notes || '—')}</div></div>
        <div class="row"><button class="btn" data-act="editClient" data-id="${cl.id}">編輯資料</button>${fr ? '' : `<button class="btn pri" data-act="newCommissionFor" data-id="${cl.id}">＋ 為他新增委託</button>`}
          <span class="grow"></span>${cs.length ? `<button class="btn sm ghost" data-act="moveComms" data-id="${cl.id}" title="勾選幾筆委託，一次改到別的${CLIENT() ? '繪師' : '委託人'}底下">把委託改給別人…</button>` : ''}${S.db.clients.length > 1 ? `<button class="btn sm ghost" data-act="mergeClient" data-id="${cl.id}" title="把這筆的委託、款項和紀錄搬到另一筆（例如對方後來自己做的資料卡）">搬到另一筆…</button>` : ''}<button class="btn sm ghost danger" data-act="delClient" data-id="${cl.id}">刪除</button></div>
        ${CLIENT() && !fr ? `<div class="row" style="gap:8px"><span class="sub">進度流程：</span>${cl.flow ? `<span>${M.stagesFor(S.db, { clientId: cl.id }).map((x) => esc(x.name)).join(' → ')}</span>` : '<span class="sub">照預設順序</span>'}<button class="btn sm ghost" data-act="editFlow" data-id="${cl.id}" title="這位繪師的流程和預設不一樣時，替他另外排順序、拿掉用不到的階段">↕ 調整</button></div>` : ''}
        ${cl.noName && cs.length ? `<div class="warnpanel" style="padding:10px 14px;line-height:1.7">這裡是新增時沒填${CLIENT() ? '繪師' : '委託人'}的委託（${cs.length} 筆）。之後想起來是誰的，按「把委託改給別人…」就能勾選幾筆一次改過去。</div>` : ''}
      </section>
      ${CLIENT() && !fr ? recPanel(cl, cs) : ''}
      <section class="panel">
        <h2>聯繫簡易紀錄</h2>
        <form class="col mt" data-form="addLog" data-owner="${cl.id}" style="gap:8px">
          <div class="row" style="flex-wrap:nowrap"><input type="date" name="date" value="${M.today()}" aria-label="日期" style="width:150px">
            <select name="channel" aria-label="管道">${optListT(channels, (cl.contacts.find((x) => x.primary) || {}).type)}</select></div>
          <div class="row" style="flex-wrap:nowrap"><input type="text" name="text" placeholder="聊了什麼（例：傳草稿，對方要改手勢）" aria-label="內容"><button class="btn sm" type="submit">記錄</button></div>
        </form>
        <div class="col mt" style="gap:10px">${logs.map((l) => `<div class="between" style="align-items:flex-start;flex-wrap:nowrap"><div><span class="sub">${esc(md(l.date))} ${esc(l.channel)}</span><br>${PV() ? '（隱私模式中不顯示）' : esc(l.text)}</div>
          <button class="btn sm ghost" data-act="delLog" data-owner="${cl.id}" data-lid="${l.id}" aria-label="刪除紀錄">×</button></div>`).join('') || '<div class="sub">還沒有紀錄</div>'}</div>
      </section>
    </div>
    <div class="main" style="padding-top:26px">
      ${worksPanel(cl)}
      ${CLIENT() || fr ? '' : charPanel(cl)}
      <section class="panel"><h2>設定圖／參考資料</h2>
        <div class="mt">${thumbs(cl.refs, 'clientRefs', cl.id)}</div>
        ${dropZone('clientRefs', cl.id, '＋ 拖曳角色設定圖、配色表、參考姿勢到這裡')}
        ${refItemsBlock('client', cl.id, cl.refItems)}</section>
      ${fr && !finals.length ? '' : `<section class="panel"><div class="between"><h2 style="margin:0">完成作品</h2><button class="btn sm pri" data-act="quickFinal" data-id="${cl.id}" title="快速記錄一筆已結帳、已拿到圖的委託">＋ 匯入圖片</button></div>
        <div class="thumbs fit mt">${finals.map(({ f, c }) => `<figure class="thumb"><button class="img" data-act="view" data-slot="finals" data-owner="${c.id}" data-fid="${f.id}" aria-label="檢視">${isImg(f) ? timg(f) : `<span class="file-ico">${esc(extOf(f))}</span>`}</button>
          <figcaption>${esc(c.title)}（${esc((c.closedAt || c.startDate || '').slice(0, 7))}）${charTagsOf(c).length ? `<div class="chartags">${charTagsOf(c).map((t) => charChip(t)).join('')}</div>` : ''}</figcaption></figure>`).join('') || '<div class="sub">委託完成後，在單筆委託裡加入完稿圖就會出現在這裡。</div>'}</div></section>`}
      ${CLIENT() || fr ? '' : `<section class="panel"><h2>委託歷史</h2>
        <div class="scroll-x mt"><table class="t" style="min-width:560px"><thead><tr><th>編號</th><th>項目</th><th>金額</th><th>狀態</th><th>死線／交付</th></tr></thead><tbody>
        ${cs.map((c) => `<tr class="click" data-act="openC" data-id="${c.id}"><td>${esc(c.code)}</td><td>${esc(c.title)}</td><td>${money(M.totalDue(c))}</td>
          <td>${c.closed ? '<span style="color:var(--ok)">結案</span>' : `<span class="warnc">${esc(M.stageOf(S.db, c).name)}</span>`}</td><td>${esc(c.closed ? (c.closedAt || '') : (c.deadline || '未定'))}</td></tr>`).join('') || '<tr><td colspan="5" class="sub">還沒有委託</td></tr>'}
        </tbody></table></div>
        <div class="sub mt">累計委託 ${cs.length} 件｜累計金額 ${money(total)}</div></section>`}
    </div>
  </div>`;
}

// ───────── 委託記錄（委託者帳的繪師資料）─────────
// 帳本裡的委託和自己手動記的委託合在一起，依時間排；手動記錄的圖面以原檔保存（兼作備份）
function recOf(id) {
  for (const cl of S.db.clients) { const r = (cl.records || []).find((x) => x.id === id); if (r) return { cl, r }; }
  return null;
}
// 檔案在電腦上的完整位置
function fileWhere(f) {
  if (WEB()) return '';
  const win = S.info && S.info.platform === 'win32', sep = win ? '\\' : '/';
  return String((S.info && S.info.dataDir) || '').replace(/[\\/]+$/, '') + sep + String(f.file).split('/').join(sep);
}
function recThumb(f, slot, owner) {
  return `<button class="recimg" data-act="view" data-slot="${slot}" data-owner="${owner}" data-fid="${f.id}" aria-label="檢視 ${esc(f.name)}">${isImg(f) ? timg(f) : `<span class="file-ico">${esc(extOf(f))}</span>`}</button>`;
}
function recPanel(cl, cs) {
  const items = [
    ...cs.map((c) => ({ k: 'c', date: c.startDate || '', c })),
    ...(cl.records || []).map((r) => ({ k: 'r', date: r.date || '', r }))
  ].sort((a, b) => b.date.localeCompare(a.date));
  const total = cs.reduce((a, c) => a + M.totalDue(c), 0) + (cl.records || []).reduce((a, r) => a + (Number(r.fee) || 0), 0);
  const row = (it) => {
    if (it.k === 'c') {
      const c = it.c;
      const st = c.closed ? '<span style="color:var(--ok)">結案</span>' : `<span class="warnc">${esc(M.stageOf(S.db, c).name)}</span>`;
      return `<div class="rec">
        <div class="between" style="flex-wrap:nowrap"><span class="sub">${esc(c.startDate || '日期未填')}</span><b class="recfee">${money(M.totalDue(c))}</b></div>
         <button type="button" class="rect reclink" data-act="openC" data-id="${c.id}">${esc(c.title)} ›</button>
        <div class="sub" style="font-size:12.5px"><span class="tag" style="font-size:11.5px;padding:1px 8px">帳本委託</span> ${esc(c.code)}｜${st}｜已付 ${money(M.paidTotal(c))}</div>
        ${c.finals.length ? `<div class="recimgs">${c.finals.map((f) => recThumb(f, 'finals', c.id)).join('')}</div>` : ''}
      </div>`;
    }
    const r = it.r;
    return `<div class="rec">
      <div class="between" style="flex-wrap:nowrap"><span class="sub">${esc(r.date || '日期未填')}</span><b class="recfee">${money(r.fee)}</b></div>
      <div class="rect">${esc(r.title || '（未命名）')}</div>
      ${r.note ? `<div class="sub" style="font-size:13px;white-space:pre-wrap">${PV() ? '（隱私模式中不顯示）' : esc(r.note)}</div>` : ''}
      ${r.files.length ? `<div class="recimgs">${r.files.map((f) => recThumb(f, 'recFiles', r.id)).join('')}</div>
        <details class="recwhere"><summary>檔案位置與檔名（${r.files.length}）</summary>${WEB() ? '<div class="sub" style="font-size:12px;padding:4px 0">存在這支手機／這個瀏覽器裡（設定與備份 › 匯出備份檔時會一起帶出）</div>' : ''}${r.files.map((f) => `<div class="recfile"><div><b>${esc(f.name)}</b>${WEB() ? '' : `<div class="mono">${esc(fileWhere(f))}</div>`}</div><button type="button" class="btn sm ghost" data-act="showRecFile" data-rel="${esc(f.file)}">${WEB() ? '下載' : '開啟位置'}</button></div>`).join('')}</details>` : ''}
      <div class="row" style="gap:2px;justify-content:flex-end"><button class="btn sm ghost" data-act="recEdit" data-id="${r.id}">編輯</button><button class="btn sm ghost danger" data-act="recDel" data-id="${r.id}">刪除</button></div>
    </div>`;
  };
  return `<section class="panel">
    <div class="between"><h2 style="margin:0">委託記錄</h2><button class="btn pri sm" data-act="recNew" data-id="${cl.id}">＋ 新增</button></div>
    <div class="sub" style="margin-top:4px">${items.length} 筆｜累計 ${money(total)}${cs.length ? `｜帳本委託還沒付 ${money(cs.filter((c) => !c.closed).reduce((a, c) => a + M.unpaid(c), 0))}` : ''}</div>
    <div class="col mt" style="gap:10px">${items.map(row).join('') || '<div class="sub">還沒有記錄。按「＋ 新增」記下委託過的時間、圖面和費用；在帳本裡向這位繪師下的委託也會自動列在這裡。</div>'}</div>
  </section>`;
}
function recFilesEdit() {
  const fs = (S.recDraft && S.recDraft.files) || [];
  const qf = S.recDraft && S.recDraft.slot === 'qfDraft';
  return `${fs.length ? `<div class="recimgs">${fs.map((f) => `<div class="recedit">${isImg(f) ? `<img src="${imgUrl(f.file)}" alt="">` : `<span class="file-ico">${esc(extOf(f))}</span>`}<button type="button" class="x" data-recrm="${f.id}" aria-label="移除 ${esc(f.name)}">×</button><span class="fname" title="${esc(f.name)}">${esc(f.name)}</span></div>`).join('')}</div>` : ''}
    ${qf ? dropZone('qfDraft', 'draft', '＋ 拖曳完稿圖到這裡，或點這裡選檔（可一次選多張）') : dropZone('recDraft', 'draft', '＋ 拖曳圖面到這裡，或點這裡選檔（原檔保存，不壓縮）')}`;
}
function formRecord(cl, r) {
  S.recDraft = { files: r ? r.files.slice() : [], added: [] };
  openModal(`<h2>${r ? '編輯委託記錄' : '新增委託記錄'}</h2>
    <form class="col mt" style="gap:12px">
      <div class="grid2"><label class="f">委託時間<input type="date" name="date" value="${esc((r && r.date) || M.today())}"></label>
        <label class="f">委託費用<input type="number" name="fee" min="0" step="1" value="${esc(r && r.fee ? r.fee : '')}" placeholder="0"></label></div>
      <label class="f">項目<input type="text" name="title" required maxlength="80" value="${esc((r && r.title) || '')}" placeholder="例：半身立繪（米可・冬裝）"></label>
      <label class="f">備註（選填）<textarea name="note" rows="2" maxlength="1000" placeholder="例：含背景、可商用；交稿 11/02">${esc((r && r.note) || '')}</textarea></label>
      <div class="f"><span>圖面（可放多張：草稿、完稿、設定都行；以原檔保存，也算一份備份）</span><div id="recfiles">${recFilesEdit()}</div></div>
      <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">儲存</button></div>
    </form>`, {
    onOpen: (root) => root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-recrm]'); if (!b) return;
      S.recDraft.files = S.recDraft.files.filter((f) => f.id !== b.dataset.recrm);
      S.modal.dirty = true; refreshRecFiles();
    }),
    onClose: () => {
      // 沒儲存就關掉：這次新加進來的檔案收回 _removed
      const d = S.recDraft; S.recDraft = null;
      if (d && !d.saved) d.added.forEach((f) => api.trashFile(f.file));
    },
    onSubmit: async (fd) => {
      const d = S.recDraft;
      const data = { date: fd.get('date') || '', title: String(fd.get('title') || '').trim(), fee: Math.max(0, Number(fd.get('fee')) || 0), note: String(fd.get('note') || '').trim(), files: d.files };
      const removed = r ? r.files.filter((f) => !d.files.some((x) => x.id === f.id)) : [];
      if (r) Object.assign(r, data); else { cl.records = cl.records || []; cl.records.push(Object.assign({ id: uid(), createdAt: M.today() }, data)); }
      d.saved = true;
      for (const f of removed) await api.trashFile(f.file);
      d.added.filter((f) => !d.files.some((x) => x.id === f.id)).forEach((f) => api.trashFile(f.file));
      S.modal = null;
      S.recDraft = null;
      await commit(r ? '已更新委託記錄' : '已新增委託記錄');
    }
  });
}
// 快速記錄已結帳、已拿到圖的委託：一次建立「已結案、已付清」的委託並放進完稿
function formQuickFinal(cl) {
  S.recDraft = { files: [], added: [], slot: 'qfDraft' };
  const set = S.db.settings;
  openModal(`<h2>匯入完成作品</h2>
    <p class="hint" style="margin:4px 0 0">${CLIENT() ? '已經付清、也拿到圖的委託，' : '已經收齊款項、也交了圖的委託，'}在這裡一次記好：會建立一筆「已結案、已付清」的委託，圖放進完成作品。</p>
    <form class="col mt" style="gap:12px">
      <div class="f"><span>完稿圖</span><div id="recfiles">${recFilesEdit()}</div></div>
      <label class="f">項目<input type="text" name="title" required maxlength="80" placeholder="例：驚喜包、半身立繪"></label>
      <div class="grid2"><label class="f">金額<input type="number" name="price" min="0" step="1" placeholder="0"></label>
        <label class="f">完成日期<input type="date" name="date" value="${M.today()}" required></label></div>
      <label class="f">類型（選填）<select name="type"><option value="">—</option>${optList(set.commissionTypes || [], '')}</select></label>
      <label class="f">備註（選填）<textarea name="notes" rows="2" maxlength="1000"></textarea></label>
      <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">儲存</button></div>
    </form>`, {
    onOpen: (root) => root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-recrm]'); if (!b) return;
      const f = S.recDraft.files.find((x) => x.id === b.dataset.recrm);
      S.recDraft.files = S.recDraft.files.filter((x) => x.id !== b.dataset.recrm);
      if (f) api.trashFile(f.file);
      S.modal.dirty = true; refreshRecFiles();
    }),
    onClose: () => { const d = S.recDraft; S.recDraft = null; if (d && !d.saved) d.files.forEach((f) => api.trashFile(f.file)); },
    onSubmit: async (fd) => {
      const d = S.recDraft;
      if (!d.files.length) { toast('請先放至少一張完稿圖', 4000); return false; }
      const date = fd.get('date') || M.today(), price = Math.max(0, Number(fd.get('price')) || 0);
      const stages = set.stages, last = [...stages].reverse().find((x) => x.done) || stages[stages.length - 1];
      const c = { id: uid(), code: await api.nextCode(), clientId: cl.id, title: String(fd.get('title') || '').trim(), type: String(fd.get('type') || ''),
        stageId: last.id, startDate: date, deadline: '', price, milestones: [], revisions: [], refs: [], refItems: [], sourceFiles: [],
        finals: d.files.slice(), notes: String(fd.get('notes') || '').trim(), closed: true, closedAt: date, deliveredAt: date, createdAt: M.today(),
        payments: price > 0 ? [{ id: uid(), label: '全額', amount: price, method: '', date, status: 'paid', proof: null, source: '', account: '', payer: '', note: '' }] : [] };
      S.db.commissions.push(c); touch(c);
      d.saved = true; S.modal = null; S.recDraft = null;
      await commit(`已記錄 ${d.files.length} 張完成作品`);
    }
  });
}
function refreshRecFiles() { const el = $('#recfiles'); if (el) el.innerHTML = tr(recFilesEdit()); }

// ───────── 收款紀錄 ─────────
function vPayments() {
  const v = S.view;
  const all = [];
  for (const c of S.db.commissions) for (const p of c.payments) all.push({ p, c });
  const months = [...new Set(all.map((x) => (x.p.date || '').slice(0, 7)).filter(Boolean))].sort().reverse();
  const list = all.filter(({ p }) => (!v.payMonth || (p.date || '').startsWith(v.payMonth)) && (!v.payStatus || p.status === v.payStatus)
      && (!v.payAccount || (v.payAccount === '__none' ? !p.account : p.account === v.payAccount)) && (!v.paySource || (p.source || '') === v.paySource))
    .sort((a, b) => (b.p.date || '').localeCompare(a.p.date || ''));
  const sumPaid = list.filter((x) => x.p.status === 'paid').reduce((a, x) => a + (Number(x.p.amount) || 0), 0);
  const sumPend = list.filter((x) => x.p.status !== 'paid').reduce((a, x) => a + (Number(x.p.amount) || 0), 0);
  const noPay = S.db.commissions.filter((c) => !c.closed && M.unpaid(c) > 0);
  const byAcc = {};
  for (const { p } of list) if (p.status === 'paid') { const k = M.accountLabel(S.db, p.account) || '未指定帳戶'; byAcc[k] = (byAcc[k] || 0) + (Number(p.amount) || 0); }
  const sources = [...new Set(all.map((x) => x.p.source).filter(Boolean))];
  return `<div class="between"><h1>收款紀錄</h1><div class="row">
    <select data-chg="payAccount" aria-label="收款帳戶" style="width:auto"><option value="">全部帳戶</option>${S.db.settings.payAccounts.map((a) => `<option value="${a.id}"${a.id === v.payAccount ? ' selected' : ''}>${esc(a.label)}</option>`).join('')}<option value="__none"${v.payAccount === '__none' ? ' selected' : ''}>未指定帳戶</option></select>
    <select data-chg="paySource" aria-label="款項來源" style="width:auto"><option value="">全部來源</option>${optList(sources, v.paySource)}</select>
    <select data-chg="payMonth" aria-label="月份" style="width:auto"><option value="">全部月份</option>${months.map((m) => `<option value="${m}"${m === v.payMonth ? ' selected' : ''}>${m.replace('-', ' 年 ')} 月</option>`).join('')}</select>
    <select data-chg="payStatus" aria-label="狀態" style="width:auto"><option value="">全部狀態</option><option value="paid"${v.payStatus === 'paid' ? ' selected' : ''}>已收</option><option value="pending"${v.payStatus === 'pending' ? ' selected' : ''}>未收</option></select>
    <button class="btn pri" data-act="quickPay">＋ 記一筆收款</button></div></div>
  <div class="stats mt" style="grid-template-columns:repeat(3,minmax(0,1fr))">
    <div class="stat"><div class="sub">已收（篩選範圍）</div><div class="n">${money(sumPaid)}</div></div>
    <div class="stat"><div class="sub">已登記未收</div><div class="n">${money(sumPend)}</div></div>
    <div class="stat warn"><div class="sub">進行中委託尚未收齊</div><div class="n">${noPay.length} <small>件，共 ${money(noPay.reduce((a, c) => a + M.unpaid(c), 0))}</small></div></div>
  </div>
  ${Object.keys(byAcc).length ? `<div class="row mt sub">已收款依帳戶：${Object.entries(byAcc).map(([k, n]) => `<span class="tag pri">${k === '未指定帳戶' ? escT(k) : esc(pv(k))} ${money(n)}</span>`).join(' ')}</div>` : ''}
  <div class="panel mt scroll-x"><table class="t" style="min-width:980px"><thead><tr><th>日期</th><th>委託</th><th>委託人</th><th>款項</th><th>金額</th><th>方式</th><th>款項來源</th><th>收款帳戶</th><th>付款人／後五碼</th><th>狀態</th></tr></thead><tbody>
  ${list.map(({ p, c }) => `<tr class="click" data-act="openC" data-id="${c.id}"><td>${esc(p.date || '—')}</td><td>${esc(c.code)} ${esc(c.title)}</td><td>${esc(nickOf(clientOf(c)))}</td>
    <td>${esc(p.label)}${p.note ? `<div class="sub" style="font-size:12px">${esc(p.note)}</div>` : ''}</td><td>${money(p.amount)}</td><td>${esc(p.method)}</td><td>${esc(p.source || '—')}</td><td>${esc(pv(M.accountLabel(S.db, p.account)) || '—')}</td><td>${esc(pv(p.payer) || '—')}</td>
    <td>${p.status === 'paid' ? '<span style="color:var(--ok)">已收</span>' : '<span class="warnc">未收</span>'}</td></tr>`).join('') || '<tr><td colspan="10" class="empty">沒有紀錄</td></tr>'}
  </tbody></table></div>`;
}

// ───────── 死線行事曆 ─────────
function vCalendar() {
  const now = new Date();
  const base = S.view.calMonth ? M.parseDate(S.view.calMonth + '-01') : new Date(now.getFullYear(), now.getMonth(), 1);
  const y = base.getFullYear(), mo = base.getMonth();
  const first = new Date(y, mo, 1), start = new Date(y, mo, 1 - first.getDay());
  const events = {};
  const add = (d, e) => { (events[d] = events[d] || []).push(e); };
  for (const c of S.db.commissions) {
    if (c.closed) continue;
    const nick = nickOf(clientOf(c));
    if (c.deadline && !M.isDelivered(S.db, c)) add(c.deadline, { cls: 'dl', pre: '死線｜', txt: `${nick} ${c.title}`, id: c.id });
    for (const m of c.milestones) if (m.date && !m.done) add(m.date, { cls: 'ms', txt: `${m.name}｜${nick}`, id: c.id });
  }
  // 排程：活動（跨天的每天都標）、送稿截止、記事
  for (const e of S.db.events || []) {
    const t = PV() ? '（隱私模式）' : e.title;
    if (e.kind === 'event' && e.date) {
      const end = e.endDate && e.endDate > e.date ? e.endDate : e.date;
      for (let d = M.parseDate(e.date), n = 0; d && M.fmtDate(d) <= end && n < 31; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), n++) add(M.fmtDate(d), { cls: 'ev', pre: '活動｜', txt: t, ev: e.id, done: e.done });
    }
    if (e.kind === 'event' && e.submitBy) add(e.submitBy, { cls: 'sb', pre: `${e.submitted ? '✓ ' : ''}送稿截止｜`, txt: t, ev: e.id, done: e.submitted || e.done });
    if (e.kind === 'note' && e.date) add(e.date, { cls: 'nt', pre: e.done ? '✓ ' : '', txt: t, ev: e.id, done: e.done });
  }
  const todayS = M.today();
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const ds = M.fmtDate(d);
    cells += `<div class="d ${d.getMonth() !== mo ? 'out' : ''} ${ds === todayS ? 'today' : ''}"><span class="num">${d.getDate()}</span>
      ${(events[ds] || []).map((e) => e.ev ? `<button class="chip ${e.cls}${e.done ? ' done' : ''}" data-act="evOpen" data-id="${e.ev}" title="${escT(e.pre || '')}${esc(e.txt)}">${escT(e.pre || '')}${esc(e.txt)}</button>` : `<button class="chip ${e.cls}" data-act="openC" data-id="${e.id}" title="${escT(e.pre || '')}${esc(e.txt)}">${escT(e.pre || '')}${esc(e.txt)}</button>`).join('')}
      <button class="dadd" data-act="evNew" data-kind="note" data-date="${ds}" aria-label="在 ${ds} 新增記事" title="新增記事">＋</button></div>`;
  }
  const prev = M.fmtDate(new Date(y, mo - 1, 1)).slice(0, 7), nextM = M.fmtDate(new Date(y, mo + 1, 1)).slice(0, 7);
  return `<div class="between"><h1>行事曆與排程</h1><div class="row">
    <button class="btn" data-act="calMonth" data-v="${prev}">← 上個月</button><b style="min-width:110px;text-align:center">${y} 年 ${mo + 1} 月</b>
    <button class="btn" data-act="calMonth" data-v="${nextM}">下個月 →</button><button class="btn" data-act="calMonth" data-v="">今天</button>
    <button class="btn" data-act="evNew" data-kind="note">＋ 記事</button><button class="btn pri" data-act="evNew" data-kind="event">＋ 場次活動</button></div></div>
    <div class="row mt sub"><span class="chip dl" style="width:auto">死線</span><span class="chip ms" style="width:auto">階段交付日</span><span class="chip ev" style="width:auto">活動</span><span class="chip sb" style="width:auto">送稿截止</span><span class="chip nt" style="width:auto">記事</span></div>
    <div class="cal mt">${I18N.wkAll().map((w) => `<div class="h">${w}</div>`).join('')}${cells}</div>
    ${eventList()}`;
}

// ───────── 角色設定（委託畫的是哪個角色；完稿自動帶 TAG）─────────
// 繪師帳：每位委託人有自己的角色設定（cl.chars）；委託者帳：我自己的角色設定（settings.myChars，o＝'me'）
const charHome = (o) => (o === 'me' ? S.db.settings.myChars : (client(o) || {}).chars) || [];
const charTagsOf = (c) => M.charTags(S.db, c);
// 新增委託時可以選的設定：繪師帳＝主要委託人＋名冊裡的合委對象；委託者帳＝我的角色設定
function charSources(clientId, collabIds) {
  if (CLIENT()) return [{ o: 'me', label: '我的角色設定', chars: S.db.settings.myChars }];
  return [...new Set([clientId, ...(collabIds || [])].filter(Boolean))].map(client).filter(Boolean)
    .map((cl) => ({ o: cl.id, label: nickOf(cl), chars: cl.chars || [] }));
}
// 角色設定 TAG 小標籤：點了到作品圖庫看同一個設定的所有作品
const charChip = (name, on) => `<button type="button" class="tag pri charchip${on ? ' hit' : ''}" data-act="charGo" data-tag="${esc(name)}" title="看這個角色設定的所有作品">#${esc(name)}</button>`;
function charPickHtml(sources, picked, showNew) {
  const any = sources.some((s) => s.chars.length);
  return `${sources.map((s) => s.chars.length ? `<div class="charpick">${sources.length > 1 ? `<span class="sub">${esc(s.label)}</span>` : ''}${s.chars.map((ch) => {
    const k = `${s.o}/${ch.id}`;
    return `<label class="tchip charopt${picked.has(k) ? ' on' : ''}">${ch.image && isImg(ch.image) ? `<img src="${esc(imgUrl(ch.image.file))}" alt="">` : ''}<input type="checkbox" name="charSel" value="${esc(k)}"${picked.has(k) ? ' checked' : ''}> ${esc(ch.name || '（未命名）')}</label>`;
  }).join('')}</div>` : '').join('')}
  ${!any ? `<span class="hint" style="margin:0">${CLIENT() ? '還沒有角色設定。在下面輸入名字就會建立，之後到「收稿圖庫 › 我的角色設定」補設定圖和備註。' : '這位委託人還沒有角色設定。在下面輸入名字就會建立，之後到委託人資料補參考圖和備註。'}</span>` : ''}
  ${showNew ? `<input type="text" name="charNew" maxlength="80" placeholder="${any ? '新的設定（選填，多個用逗號分隔）' : '例：米可、米可（冬裝）'}" aria-label="新增角色設定">` : ''}`;
}
// 送出表單時：勾選的設定＋新輸入的設定名稱 → 委託的 chars
function charRefsFrom(fd, homeO) {
  const out = [];
  for (const k of fd.getAll('charSel')) {
    const [o, id] = String(k).split('/'); const ch = charHome(o).find((x) => x.id === id);
    if (ch) out.push({ o, id, name: ch.name });
  }
  const names = String(fd.get('charNew') || '').split(/[,，、]/).map((x) => x.trim().replace(/^#+/, '').trim()).filter(Boolean);
  if (names.length && homeO) {
    const home = homeO === 'me' ? S.db.settings.myChars : (client(homeO) || {}).chars;
    if (home) for (const n of names) {
      let ch = home.find((x) => x.name === n);
      if (!ch) { ch = { id: 'ch' + uid().slice(0, 10), name: n, image: null, notes: '' }; home.push(ch); }
      out.push({ o: homeO, id: ch.id, name: ch.name });
    }
  }
  return M.normCharRefs(out);
}
// 角色設定卡片清單（委託人資料、我的角色設定共用）
function charCountMap() {
  const m = new Map();
  for (const c of S.db.commissions) for (const t of charTagsOf(c)) m.set(t, (m.get(t) || 0) + c.finals.length);
  return m;
}
function charCards(o, list, noDel) {
  const cnt = charCountMap();
  return `<div class="charcards">${list.map((ch) => `<div class="charcard">
    ${ch.image && isImg(ch.image) ? `<button class="img" data-act="charView" data-o="${esc(o)}" data-id="${esc(ch.id)}" aria-label="看設定圖">${timg(ch.image)}</button>` : '<div class="img noimg" aria-hidden="true">🎭</div>'}
    <div class="charbody"><b>${esc(ch.name || '（未命名）')}</b>
      ${ch.notes ? `<div class="sub" style="white-space:pre-wrap;font-size:12.5px">${PV() ? '（隱私模式中不顯示）' : esc(ch.notes)}</div>` : ''}
      <div class="row" style="gap:6px;margin-top:6px">${ch.name ? `<button type="button" class="btn sm" data-act="charGo" data-tag="${esc(ch.name)}">作品 ${cnt.get(ch.name) || 0} 張</button>` : ''}
        <button type="button" class="btn sm ghost" data-act="charEdit" data-o="${esc(o)}" data-id="${esc(ch.id)}">編輯</button>
        ${noDel ? '' : `<button type="button" class="btn sm ghost danger" data-act="charDel" data-o="${esc(o)}" data-id="${esc(ch.id)}">刪除</button>`}</div></div>
  </div>`).join('')}</div>`;
}
function charPanel(cl) {
  const list = cl.chars || [];
  return `<section class="panel"><div class="between"><h2 style="margin:0">角色設定</h2><button class="btn sm pri" data-act="charEdit" data-o="${cl.id}" data-id="">＋ 新增角色設定</button></div>
    <p class="hint">委託人有好幾個角色時，在這裡各建一個設定（名稱、參考圖、備註）。新增委託時選這次畫哪一個，完稿就會自動帶上設定名稱的 TAG。</p>
    ${list.length ? charCards(cl.id, list) : ''}</section>`;
}
// 單筆委託頁：這次畫的角色設定（設定圖、備註），不用進編輯畫面就看得到
function commCharPanel(c) {
  const refs = c.chars || [];
  if (!refs.length) return '';
  const groups = new Map(), gone = [];
  for (const r of refs) {
    const ch = M.charOf(S.db, r);
    if (!ch) { if (r.name) gone.push(r.name); continue; }
    if (!groups.has(r.o)) groups.set(r.o, []);
    groups.get(r.o).push(ch);
  }
  const many = groups.size > 1;
  return `<section class="panel"><div class="between"><h2 style="margin:0">角色設定（這次畫的）</h2><button type="button" class="btn sm ghost" data-act="editC" data-id="${c.id}">更改</button></div>
    ${[...groups].map(([o, list]) => `${many ? `<div class="sub" style="margin-top:10px">${esc(o === 'me' ? '我的角色設定' : nickOf(client(o) || {}))}</div>` : ''}${charCards(o, list, true)}`).join('')}
    ${gone.length ? `<p class="hint">已刪除的設定（只留 TAG）：${gone.map((n) => '#' + esc(n)).join('、')}</p>` : ''}</section>`;
}
// 委託者帳：我的角色設定（從收稿圖庫打開）
function myCharsModal() {
  const list = S.db.settings.myChars, oc = ((S.db.settings.profile || {}).oc || []).filter((s) => s.name && !list.some((x) => x.name === s.name));
  openModal(`<h2>我的角色設定</h2><p class="hint">記錄委託時選這次畫的是哪個角色，收到的完稿會自動帶上設定名稱的 TAG，在收稿圖庫點 TAG 就能找到同一個角色的所有完稿。</p>
    ${list.length ? charCards('me', list) : '<div class="sub mt">還沒有角色設定。</div>'}
    <div class="foot">${oc.length ? `<button type="button" class="btn" data-act="charFromCard" title="把「我的資料卡」裡的設定名稱和設定圖帶進來">從資料卡帶入 ${oc.length} 個</button>` : ''}<span class="grow"></span><button type="button" class="btn" data-act="close">關閉</button><button type="button" class="btn pri" data-act="charEdit" data-o="me" data-id="">＋ 新增角色設定</button></div>`, { wide: true });
}
function formChar(o, ch) {
  const home = charHome(o), isNew = !ch, back = o === 'me' && S.modal && !S.modal.hasForm;
  const draft = { image: ch && ch.image ? Object.assign({}, ch.image) : null };
  const imgBox = () => draft.image ? `<div class="ocimg"><img src="${esc(imgUrl(draft.image.file))}" alt=""><div class="row"><button type="button" class="btn sm" data-chimg>更換</button><button type="button" class="btn sm ghost danger" data-chimgrm>移除</button></div></div>` : '<button type="button" class="btn sm" data-chimg style="width:max-content">選擇參考圖</button>';
  openModal(`<h2>${isNew ? '新增角色設定' : '編輯角色設定'}</h2><form class="fgrid mt">
    <label class="f full">設定名稱<input type="text" name="name" value="${esc(ch ? ch.name : '')}" maxlength="40" placeholder="例：米可、米可（冬裝）" required><span class="hint" style="margin:0">這個名稱就是完稿上的 TAG。</span></label>
    <div class="f full"><span>參考圖（選填）</span><div data-chimgbox>${imgBox()}</div></div>
    <label class="f full">備註（選填）<textarea name="notes" rows="3" placeholder="例：左眼下有痣、髮色 #3B2A4F、不要畫耳環">${esc(ch ? ch.notes : '')}</textarea></label>
    <div class="foot full"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">${isNew ? '建立' : '儲存'}</button></div></form>`, {
    onOpen: (root) => {
      const box = root.querySelector('[data-chimgbox]');
      box.addEventListener('click', async (e) => {
        if (e.target.closest('[data-chimgrm]')) { draft.image = null; } else if (e.target.closest('[data-chimg]')) {
          const r = await api.pickFiles('refs', { images: true, single: true }); if (!r || !r[0]) return;
          draft.image = { file: r[0].file, name: r[0].name };
        } else return;
        box.innerHTML = tr(imgBox()); if (S.modal) S.modal.dirty = true;
      });
    },
    onSubmit: async (fd) => {
      const name = String(fd.get('name') || '').trim().replace(/^#+/, '').trim();
      if (!name) return false;
      if (home.some((x) => x.name === name && x !== ch)) { toast('已經有同名的角色設定了'); return false; }
      const t = ch || { id: 'ch' + uid().slice(0, 10) };
      const oldName = ch ? ch.name : '';
      Object.assign(t, { name, notes: String(fd.get('notes') || ''), image: draft.image });
      if (isNew) home.push(t);
      // 改名：委託裡記下的名稱也一起換（TAG 跟著變）
      if (oldName && oldName !== name) for (const c of S.db.commissions) for (const r of c.chars || []) if (r.o === o && r.id === t.id) { r.name = name; touch(c); }
      S.modal = null;
      await commit(isNew ? '已新增角色設定' : '已儲存角色設定');
      // 從「我的角色設定」來的：存好回到清單（回傳 false，不要把剛開的清單關掉）
      if (back) { myCharsModal(); return false; }
    }
  });
}

// ───────── 作品圖庫 ─────────
// 圖片排列：mas 保持原比例（瀑布流）／sq 正方形格；排序與遞增遞減（只存在這台裝置）
function lsGet(k, ok, d) { try { const v = localStorage.getItem(k); return ok.includes(v) ? v : d; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 忽略 */ } }
const imgLayout = (k) => lsGet(k, ['mas', 'sq'], 'mas');
function layoutSeg(k) {
  const v = imgLayout(k);
  return `<div class="seg segsm" role="group" aria-label="圖片排列">${[['mas', '原比例'], ['sq', '正方形']].map(([x, t]) => `<button type="button" data-act="imgLayout" data-k="${k}" data-v="${x}" aria-pressed="${x === v}" class="${x === v ? 'on' : ''}" title="${x === 'mas' ? '保持原本的長寬比例，整張圖都看得到' : '裁成一樣大小的正方形縮圖，比較整齊'}">${t}</button>`).join('')}</div>`;
}
// 圖庫裡一張圖的完成日期：結案日 › 交付日 › 加入圖片的日期 › 開始日期
function galDate(x) { return x.c.closedAt || x.c.deliveredAt || (x.f.addedAt || '').slice(0, 10) || x.c.startDate || ''; }
function galText(x) {
  const cl = clientOf(x.c) || {};
  return [nickOf(cl), cl.name, (cl.tags || []).join(' '), x.tags.join(' '), x.c.code, x.c.title, x.c.type, x.label, x.f.caption, x.f.name].join(' ').toLowerCase();
}
function vGallery() {
  const v = S.view;
  let items = [];
  for (const c of S.db.commissions) {
    for (const f of c.finals) items.push({ f, c, slot: 'finals', label: '完稿' });
    if (v.galleryRev) for (const r of c.revisions) for (const f of M.revImages(r)) items.push({ f, c, slot: 'rev', label: r.ver, rid: r.id });
  }
  const total = items.length;
  const tagMemo = new Map(), tagsOf = (c) => { if (!tagMemo.has(c.id)) tagMemo.set(c.id, charTagsOf(c)); return tagMemo.get(c.id); };
  items.forEach((x) => { x.d = galDate(x); x.tags = tagsOf(x.c); });
  // 角色設定 TAG：每個 TAG 有幾張（點了只看那個設定）
  const tagCnt = new Map(); items.forEach((x) => x.tags.forEach((t) => tagCnt.set(t, (tagCnt.get(t) || 0) + 1)));
  const gtag = tagCnt.has(v.gtag) ? v.gtag : '';
  if (gtag) items = items.filter((x) => x.tags.includes(gtag));
  const q = (v.gq || '').trim().toLowerCase();
  if (q) items = items.filter((x) => q.split(/\s+/).every((w) => galText(x).includes(w)));
  if (v.gFrom) items = items.filter((x) => x.d && x.d >= v.gFrom);
  if (v.gTo) items = items.filter((x) => x.d && x.d <= v.gTo);
  const sort = lsGet('al-gsort', ['time', 'client', 'type', 'char'], 'time'), asc = lsGet('al-gorder', ['asc', 'desc'], 'desc') === 'asc';
  const byTime = (a, b) => (b.d || '').localeCompare(a.d || '') || (b.f.addedAt || '').localeCompare(a.f.addedAt || '');
  const dir = (n) => (asc ? -n : n);
  // 分組：名冊順序（跟名冊一樣依暱稱排）、委託種類（依設定裡的種類順序）、完成時間（依月份）
  let groups;
  if (sort === 'client') {
    const m = new Map();
    for (const x of items) { const k = x.c.clientId; if (!m.has(k)) m.set(k, { key: k, name: nickOf(clientOf(x.c)) || '（沒有名冊）', link: clientOf(x.c) ? `#/client/${k}` : '', list: [] }); m.get(k).list.push(x); }
    groups = [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant') * (asc ? 1 : -1));
  } else if (sort === 'char') {
    // 依角色設定：一張畫了兩個設定就兩組都放；沒選設定的放最後
    const m = new Map();
    for (const x of items) for (const k of (x.tags.length ? x.tags : [''])) { if (!m.has(k)) m.set(k, { key: k, name: k ? '#' + k : '沒有角色設定', raw: !!k, list: [] }); m.get(k).list.push(x); }
    groups = [...m.values()].sort((a, b) => (!a.key ? 1 : !b.key ? -1 : a.key.localeCompare(b.key, 'zh-Hant') * (asc ? 1 : -1)));
  } else if (sort === 'type') {
    const order = [...S.db.settings.commissionTypes];
    const m = new Map();
    for (const x of items) { const k = x.c.type || ''; if (!m.has(k)) m.set(k, { key: k, name: k || '未分類', list: [] }); m.get(k).list.push(x); }
    const rank = (k) => { const i = order.indexOf(k); return k ? (i < 0 ? order.length : i) : order.length + 1; };
    groups = [...m.values()].sort((a, b) => ((rank(a.key) - rank(b.key)) || a.name.localeCompare(b.name, 'zh-Hant')) * (asc ? 1 : -1));
  } else {
    const m = new Map();
    for (const x of items) { const k = (x.d || '').slice(0, 7); if (!m.has(k)) m.set(k, { key: k, name: k ? `${k.slice(0, 4)} 年 ${Number(k.slice(5, 7))} 月` : '沒有日期', list: [] }); m.get(k).list.push(x); }
    groups = [...m.values()].sort((a, b) => (!a.key ? 1 : !b.key ? -1 : dir(b.key.localeCompare(a.key))));
  }
  groups.forEach((g) => g.list.sort((a, b) => (sort === 'time' ? dir(byTime(a, b)) : byTime(a, b))));
  const gc = galleryCols(), lay = imgLayout('al-glay');
  const cell = (x) => `
    <figure class="thumb"><button class="img" data-act="${x.slot === 'rev' ? 'viewRev' : 'view'}" data-slot="${x.slot}" data-owner="${x.c.id}" data-fid="${x.f.id}" data-rid="${x.rid || ''}" aria-label="檢視">
      ${isImg(x.f) ? timg(x.f) : `<span class="file-ico">${esc(extOf(x.f))}</span>`}</button>
      <figcaption><a href="#/c/${x.c.id}">${esc(nickOf(clientOf(x.c)))}｜${esc(x.c.title)}</a> <span class="sub">${x.slot === 'finals' ? escT(x.label) : esc(x.label)}${x.d ? ` · <span class="nowrap">${esc(x.d)}</span>` : ''}</span>${x.f.caption ? `<div class="sub" style="font-size:12px;white-space:pre-wrap">${esc(x.f.caption)}</div>` : ''}${x.tags.length ? `<div class="chartags">${x.tags.map((t) => charChip(t, t === gtag)).join('')}</div>` : ''}</figcaption></figure>`;
  const filtered = q || v.gFrom || v.gTo || gtag;
  const sel = (val, t) => `<option value="${val}" ${sort === val ? 'selected' : ''}>${t}</option>`;
  return `<div class="between"><h1>作品圖庫</h1><div class="row">${CLIENT() ? `<button class="btn" data-act="myChars">我的角色設定${S.db.settings.myChars.length ? ` (${S.db.settings.myChars.length})` : ''}</button>` : ''}<label class="chk"><input type="checkbox" data-chg="galleryRev" ${v.galleryRev ? 'checked' : ''}> 也顯示修改過程圖</label>
    ${layoutSeg('al-glay')}
    <div class="seg" role="group" aria-label="一排幾張">${['3', '6', '8'].map((n) => `<button type="button" data-act="gcols" data-v="${n}" aria-pressed="${n === gc}" class="${n === gc ? 'on' : ''}">${n} 欄</button>`).join('')}</div></div></div>
  <div class="row galbar mt">
    <label class="search"><span aria-hidden="true">🔍</span><input type="search" data-input="gq" value="${esc(v.gq || '')}" placeholder="搜尋委託人、項目、種類、註解" aria-label="搜尋作品"></label>
    <label class="row galdate">完成日期 <input type="date" data-chg="gFrom" value="${esc(v.gFrom || '')}" aria-label="開始日期"> ～ <input type="date" data-chg="gTo" value="${esc(v.gTo || '')}" aria-label="結束日期"></label>
    ${filtered ? '<button class="btn sm ghost" data-act="galClear">清除搜尋</button>' : ''}
    <span class="grow"></span>
    <select data-chg="gSort" aria-label="排序方式" style="width:auto">${sel('client', '依委託人名冊')}${sel('time', '依完成時間')}${sel('type', '依委託種類')}${sel('char', '依角色設定')}</select>
    <button class="btn sm" data-act="gOrder" title="切換遞增／遞減">${asc ? '↑ 遞增' : '↓ 遞減'}</button>
  </div>
  ${tagCnt.size ? `<div class="tagbar mt" role="group" aria-label="依角色設定篩選" style="align-items:center"><span class="sub">角色設定</span><button class="tchip${gtag ? '' : ' on'}" data-act="gtag" data-tag="" aria-pressed="${!gtag}">全部</button>${[...tagCnt].sort((a, b) => a[0].localeCompare(b[0], 'zh-Hant')).map(([t, n]) => `<button class="tchip${t === gtag ? ' on' : ''}" data-act="gtag" data-tag="${esc(t)}" aria-pressed="${t === gtag}">#${esc(t)} ${n}</button>`).join('')}</div>` : ''}
  ${filtered ? `<div class="sub mt">找到 ${items.length} 張（共 ${total} 張）</div>` : ''}
  ${groups.map((g) => `<div class="galgrp mt">${groups.length > 1 || sort !== 'time' || g.key ? `<h3 class="galh">${g.link ? `<a href="${g.link}">${esc(g.name)}</a>` : g.raw ? esc(g.name) : escT(g.name)} <span class="sub">${g.list.length} 張</span></h3>` : ''}
    ${lay === 'mas' ? masWrap(g.list.map(cell), masN(gc), 'gal') : `<div class="thumbs gal fit gcols-${gc}">${g.list.map(cell).join('')}</div>`}</div>`).join('')
    || (total ? '<div class="panel empty mt">沒有符合搜尋條件的作品。</div>' : '<div class="panel empty mt">還沒有作品。在單筆委託的「完成作品」加入完稿圖就會出現在這裡。</div>')}`;
}

// ───────── Google 同步 ─────────
// 連線代碼輸入框下方的即時檢查（自動去掉空白換行，告訴使用者哪裡不對）
function codeHint(v) {
  const c = Cloud.checkCode(v);
  if (c.kind === 'empty') return escT('建議按「貼上」或掃 QR code，不要用手打：代碼很長，打錯一個字就連不上。');
  if (c.kind === 'ok') return `<span class="okc">✓ ${escT('代碼正確，按「連線」就好')}</span>`;
  if (c.kind === 'short') return `<span class="warnc">${escT('代碼不完整或有打錯的字（AL1- 後面那一長串要一字不漏）。請回到另一台裝置按「複製」，再按這裡的「貼上」；手機可以直接掃 QR code。')}</span>`;
  if (c.kind === 'url') return `<span class="warnc">${escT('這是同步腳本的網址，不是連線代碼。連線代碼在已設定好的那台裝置「Google 同步」頁，AL1- 開頭。如果這是你第一台設定的裝置，請改選上面的「① 這是我第一台設定的裝置」。')}</span>`;
  return `<span class="warnc">${escT('這不是連線代碼：連線代碼是 AL1- 開頭的一長串英數字。')}</span>`;
}
function updCodeHint(inp) {
  const f = inp.closest('form'), c = Cloud.checkCode(inp.value);
  const h = f && f.parentElement.querySelector('[data-code-hint]'); if (h) h.innerHTML = tr(codeHint(inp.value));
  const b = f && f.querySelector('[data-code-go]'); if (b) b.disabled = c.kind !== 'ok';
  // 整理過的代碼直接放回輸入框（去掉空白換行），游標放最後
  if (c.code && c.kind === 'ok' && inp.value !== c.code) inp.value = c.code;
}
function syncUrlHint(u) {
  const c = Sheets.checkExecUrl(u);
  return c.msg ? `<span class="warnc">${esc(c.msg)}</span>` : '';
}
// 存同步網址前先整理（去掉空白、換行、?後面的參數）；格式明顯不對就跳說明、不存
async function cleanSyncUrl(raw) {
  const c = Sheets.checkExecUrl(raw);
  if (!c.url) return '';
  if (!c.ok) { await alertBox('同步網址不對', c.msg); return null; }
  return c.url;
}
// 同步失敗時的說明（可能原因、怎麼處理、為什麼不用擔心）
function syncErrHelp(msg) {
  const ex = Sheets.explainSyncError(msg);
  return `<div class="warnpanel mt synchelp" style="padding:12px 16px;line-height:1.75">
    <b>可能原因：</b>${escT(ex.cause)}<br><b>怎麼處理：</b>${escT(ex.fix)}
    <div class="sub" style="margin-top:6px">資料都存在這台電腦裡，同步失敗不會讓資料遺失。自動同步遇到同樣的問題只會通知一次，暫時性的問題會自己重試；修好後按「更新工作表」確認一次就好。只改資料卡或設定網頁樣式時，工作表內容沒變，不會送出同步。</div>
    <div class="row mt">${Sheets.needsScriptUpdate(msg) ? '<button class="btn sm pri" data-act="syncGuide">看圖解步驟</button>' : ''}<button class="btn sm" data-act="runSync">再試一次</button>${S.db.settings.sync.auto ? '<button class="btn sm ghost" data-act="syncAutoOff">先關掉自動同步</button>' : ''}</div></div>`;
}
// 點「同步失敗」通知時：直接跳出原因和處理方式
function showSyncWhy() {
  history.replaceState(null, '', '#/sync'); render();
  const e = S.db.meta.lastSyncError;
  if (!e) { alertBox('目前沒有同步失敗', '最近一次同步已經成功，不用處理。'); return; }
  const ex = Sheets.explainSyncError(e.message);
  if (Sheets.needsScriptUpdate(e.message)) { scriptUpdateGuide(`${I18N.L('錯誤訊息')}：${e.message}\n${I18N.L(ex.cause)}`, 'sync'); return; }
  alertBox('Google 同步失敗的原因', `${I18N.L('錯誤訊息')}：${e.message}\n\n${I18N.L('可能原因：')}${I18N.L(ex.cause)}\n\n${I18N.L('怎麼處理：')}${I18N.L(ex.fix)}\n\n${I18N.L('資料都存在這台電腦裡，同步失敗不會讓資料遺失。')}`);
}
function vSync() {
  const s = S.db.settings.sync, m = S.db.meta, pp = S.db.settings.publicPage;
  const pv = S.syncPreview;
  const cl = CLIENT();
  const connected = !!((S.cloud || {}).effective || {}).url;
  if (!pv && !cl) api.syncPreview().then((p) => { S.syncPreview = p; if (route().name === 'sync') render(); });
  const status = S.syncRunning ? '同步中…'
    : m.lastSyncError ? `<span class="badc">上次同步失敗</span>：${esc(m.lastSyncError.message)}`
      : m.lastSync ? `✓ 上次同步：${new Date(m.lastSync).toLocaleString(LOC(), { hour12: false })}` : '還沒同步過';
  return `<div class="between"><h1>Google 同步</h1><div class="row">
    ${m.sheetUrl ? `<button class="btn" data-act="ext" data-url="${esc(m.sheetUrl)}">開啟 Google 表格 ↗</button>` : ''}
    <button class="btn" data-act="exportXlsx">匯出 Excel</button>
    ${s.url ? `<button class="btn pri" data-act="runSync" ${S.syncRunning ? 'disabled' : ''}>更新工作表</button>` : ''}</div></div>
  ${s.url ? `<div class="sub mt">工作表：${status}</div>` : ''}
  ${s.url && m.lastSyncError && !S.syncRunning ? syncErrHelp(m.lastSyncError.message) : ''}
  ${bookUrlMismatch()}
  <div class="warnpanel mt" style="padding:10px 14px;line-height:1.7"><b>請不要把整份試算表設成「知道連結的人都能檢視」</b>，裡面也有收款明細和內部資料。${cl ? '' : '要給委託人看進度，請分享下方的「公開網址」。'}如果以前用過「檔案 › 共用 › 發布到網路」，請回到試算表取消發布。</div>
  ${s.url || connected ? `<details class="panel mt adv"><summary><b>打開試算表是空白的？</b></summary>${sheetTabsHelp(cl)}</details>` : ''}
  ${s.url && m.pageVer && m.pageVer < 4 ? '<div class="warnpanel mt" style="padding:10px 14px">v1.4 更新了同步腳本（新增共享個案頁）。請按「複製同步腳本」，到 Apps Script 全部貼上取代，再到「部署 › 管理部署作業 › 編輯 › 版本：新版本」重新部署一次。</div>' : ''}
  ${connected ? connectedPanel() : setupPanel()}
  <div class="split mt">
    <div class="aside" style="max-width:460px">
      ${connected || s.url ? `<details class="panel col adv" ${S.view.advOpen ? 'open' : ''}>
        <summary><h2 style="display:inline">進階設定：網址與同步密碼</h2></summary>
        <label class="f mt">Apps Script 網頁應用程式網址（/exec 結尾）
          <input type="url" data-chg="syncUrl" value="${esc(s.url)}" placeholder="https://script.google.com/macros/s/……/exec"></label>
        <div class="sub" data-url-hint>${syncUrlHint(s.url)}</div>
        <div class="f"><span>同步密碼（已自動放進腳本裡）</span>
          <div class="row" style="flex-wrap:nowrap"><input type="text" readonly value="${PV() ? '（隱私模式中不顯示）' : escT(s.token || '（尚未產生）')}" class="mono" aria-label="同步密碼">
          <button class="btn sm" data-act="newToken">${s.token ? '重新產生' : '產生'}</button></div></div>
        <button class="btn" data-act="copyScript">複製同步腳本</button>
        <button class="btn" data-act="scriptGuide">怎麼更新 Apps Script 的腳本？（圖解）</button>
        <p class="hint" style="margin:0">重新產生密碼後，要重新複製腳本貼到 Apps Script，並在「部署 › 管理部署作業」編輯成新版本；其他裝置也要重新連線。</p>
        <label class="chk"><input type="checkbox" data-chg="syncAuto" ${s.auto ? 'checked' : ''}> 資料有變動就自動更新工作表（約 20 秒後）</label>
      </details>` : ''}
      <section class="panel col" style="gap:4px">
        <h2 style="margin-bottom:6px">要同步的工作表</h2>
        ${[['public', '公開排單（表格＋網頁）'], ['internal', '內部進度總表'], ['payments', '收款明細'], ['clients', '委託人名冊（含聯繫方式，請勿公開分享）'], ['stats', '統計（每月收入、各類型件數）']].filter(([k]) => !(cl && k === 'public')).map(([k, t]) =>
          `<label class="chk"><input type="checkbox" data-chg="syncSheet" data-k="${k}" ${s.sheets[k] || (k === 'stats' && s.sheets[k] !== false) ? 'checked' : ''}> ${t}</label>`).join('')}
        <p class="hint" style="margin:4px 0 0">⚠ 這些表格每次同步都會整頁重寫，請不要直接在試算表裡改；要自己整理請另開分頁或複製一份。取消勾選後，試算表裡的舊分頁不會自動刪除。</p>
        ${cl ? '<p class="hint">委託者帳的工作表名稱前面會加上「委託者｜」，可以和繪師帳放在同一份試算表。</p>' : ''}
      </section>
      ${cl ? '' : `<section class="panel col" style="gap:4px">
        <h2 style="margin:0 0 6px">公開排單</h2>
        <label class="f">繪師名稱（標題）<input type="text" data-chg="artistName" value="${esc(S.db.settings.artistName)}" placeholder="你的名字"></label>
        <label class="f mt">接單狀態<input type="text" data-chg="statusText" value="${esc(s.statusText)}" placeholder="例：接單中（剩 2 個名額）"></label>
        <label class="chk mt"><input type="checkbox" data-chg="maskNames" ${s.maskNames ? 'checked' : ''}> 暱稱打碼（例：星○）</label>
        <p class="hint">只會公開暱稱、項目、進度、預計交付和「公開排單備註」，不會放本名、金額和聯繫方式。個別委託可以在「編輯委託」設成匿名或不公開。</p>
      </section>
      <section class="panel col">
        <h2>公開排單網頁</h2>
        <label class="f">預設檢視<select data-chg="ppView"><option value="list"${pp.view === 'list' ? ' selected' : ''}>清單（依狀態分組）</option><option value="board"${pp.view === 'board' ? ' selected' : ''}>看板（依進度分欄）</option></select></label>
        <label class="f">同一組裡的排列<select data-chg="ppSort"><option value="due"${pp.sort === 'due' ? ' selected' : ''}>預計交付日早的在前</option><option value="start"${pp.sort === 'start' ? ' selected' : ''}>接單日早的在前</option></select></label>
        <label class="f">委託洽詢方式<input type="text" data-chg="ppContact" value="${esc(pp.contact)}" placeholder="例：X 私訊 @你的帳號"></label>
        <label class="f">公告（顯示在最上方，可留空）<textarea data-chg="ppNote" placeholder="例：12 月開放 3 個名額，1/5 前交付">${esc(pp.note)}</textarea></label>
        <label class="chk"><input type="checkbox" data-chg="ppShowDelivered" ${pp.showDelivered ? 'checked' : ''}> 顯示最近已交付的委託</label>
        <label class="f">已結案的委託保留幾天<input type="number" min="0" max="365" data-chg="ppDays" value="${pp.deliveredDays}"></label>
        <div class="row"><button class="btn" data-act="openPublic">在瀏覽器預覽</button><button class="btn" data-act="exportPublic">匯出 HTML 檔</button></div>
        <div class="f"><span>公開網址（同步後就會更新）</span>
          ${s.url ? `<div class="row" style="flex-wrap:nowrap"><input type="text" readonly class="mono" value="${esc(s.url)}" aria-label="公開網址"><button class="btn sm" data-act="copyPublicUrl">複製</button><button class="btn sm pri" data-act="copyShort" data-url="${esc(s.url)}">複製縮網址</button><button class="btn sm" data-act="customShort" data-url="${esc(s.url)}">自訂縮網址</button></div>
          <span class="hint">這個 Apps Script 網址打開就是排單網頁，可以放在 X 個人簡介。網址太長就按「複製縮網址」，會產生 is.gd 短網址；想要好記的名字可以按「自訂縮網址」${shortOf(s.url) ? `（${esc(shortOf(s.url))}）` : ''}。</span>`
          : '<span class="hint">完成上方的「開始使用 Google 同步」後，就會有公開網址。</span>'}</div>
        <p class="hint" style="margin:0">想讓委託人查進度：同一個 <span class="mono">/exec</span> 網址直接打開就是公開排單網頁（清單／看板可切換），把它貼到 X 置頂或委託頁就好。</p>
      </section>`}
    </div>
    <div class="main">
      ${cl ? '' : `<section class="panel">
        <h2>公開排單表預覽</h2>
        ${pv ? `<div class="mt" style="border:1px solid var(--line3);border-radius:8px;overflow:hidden">
          <div style="padding:10px 14px;background:var(--side);color:#fff;font-weight:700">${esc(pv.title)}</div>
          <div class="scroll-x"><table class="t"><thead><tr>${pv.header.map((hh) => `<th style="padding-left:12px">${esc(hh)}</th>`).join('')}</tr></thead>
          <tbody>${pv.rows.map((r) => `<tr>${r.map((x) => `<td style="padding-left:12px">${esc(x)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${pv.header.length}" class="sub" style="padding-left:12px">目前沒有進行中的委託</td></tr>`}</tbody></table></div></div>` : '<div class="sub">載入中…</div>'}
      </section>`}
    </div>
  </div>`;
}

// 手機掉了怎麼辦（連線代碼外流時也照這個做）
const LOST_HELP = `<details class="casehelp"><summary>手機掉了怎麼辦？</summary>
  <ol>
    <li>在電腦版「Google 同步」頁，同步密碼旁按「重新產生」。</li>
    <li>按「複製同步腳本」，回到 Apps Script 全部刪掉後貼上。</li>
    <li>在 Apps Script 按「部署 › 管理部署作業」，按鉛筆圖示「編輯」，版本選「新版本」，按「部署」（網址不會變）。</li>
    <li>其他還要用的裝置，重新掃 QR code 或輸入新的連線代碼。</li>
  </ol>
  <p>完成後，掉的那支手機就再也不能讀取或修改你的帳本。代碼不小心傳出去或被截圖時，也照這個步驟換掉。</p>
</details>`;
// ───────── Apps Script 圖解（模擬畫面，標出要按的地方）─────────
// 畫面上的 Google 介面文字照使用者的語言顯示（用 esc 包起來，不再經過翻譯）
const GL_JA = {"Google 尚未驗證": "Google はこのアプリを", "不要按「新增部署作業」": "「新しいデプロイ」は押さない", "偵錯": "デバッグ", "允許": "許可", "允許存取你的帳戶": "アカウントへのアクセスを許可", "前往「未命名的專案」(不安全)": "無題のプロジェクト（安全ではないページ）に移動", "原本是「版本 1」，改成「新版本」": "「バージョン 1」→「新バージョン」", "執行": "実行", "執行作業記錄": "実行ログ", "執行身分": "次のユーザーとして実行", "審查權限": "権限を確認", "我": "自分", "所有人": "全員", "才能存取資料。": "アクセスするには承認が必要です。", "新增部署作業": "新しいデプロイ", "新版本": "新バージョン", "未命名": "無題", "未命名的專案": "無題のプロジェクト", "查看、編輯雲端硬碟…": "Google ドライブの表示と編集…", "檔案": "ファイル", "測試部署作業": "デプロイをテスト", "版本": "バージョン", "程式碼.gs": "コード.gs", "管理部署作業": "デプロイを管理", "網址（不會變）": "URL（変わりません）", "網頁應用程式": "ウェブアプリ", "設定": "設定", "誰可以存取": "アクセスできるユーザー", "這個專案需要你的授權": "このプロジェクトがデータに", "這個應用程式": "確認していません", "連線到外部服務": "外部サービスへの接続", "進行中": "有効", "進階": "詳細", "選取類型": "種類の選択", "部署 ▾": "デプロイ ▾", "部署": "デプロイ", "需要授權": "承認が必要です", "（網址會變）": "（URLが変わります）"};
const GL_CN = {"Google 尚未驗證": "Google 尚未验证", "不要按「新增部署作業」": "不要点“新建部署”", "偵錯": "调试", "允許": "允许", "允許存取你的帳戶": "允许访问您的账号", "前往「未命名的專案」(不安全)": "转至“无标题项目”（不安全）", "原本是「版本 1」，改成「新版本」": "原本是“版本 1”，改成“新版本”", "執行": "运行", "執行作業記錄": "执行日志", "執行身分": "执行身份", "審查權限": "查看权限", "我": "我", "所有人": "任何人", "才能存取資料。": "才能访问数据。", "新增部署作業": "新建部署", "新版本": "新版本", "未命名": "无标题", "未命名的專案": "无标题项目", "查看、編輯雲端硬碟…": "查看、编辑云端硬盘…", "檔案": "文件", "測試部署作業": "测试部署", "版本": "版本", "程式碼.gs": "代码.gs", "管理部署作業": "管理部署", "網址（不會變）": "网址（不会变）", "網頁應用程式": "Web 应用", "設定": "配置", "誰可以存取": "谁可以访问", "這個專案需要你的授權": "此项目需要您的授权", "這個應用程式": "此应用", "連線到外部服務": "连接到外部服务", "進行中": "有效", "進階": "高级", "選取類型": "选择类型", "部署 ▾": "部署 ▾", "部署": "部署", "需要授權": "需要授权", "（網址會變）": "（网址会变）"};
const GL = (zh, en) => esc(I18N.isEn() ? en : I18N.isJa() ? (GL_JA[zh] || en) : I18N.isCn() ? (GL_CN[zh] || I18N.toCn(zh)) : zh);
const HL = '#E8710A';
function gsMark(x, y, w, h, n) {
  return `<rect x="${x - 3}" y="${y - 3}" width="${w + 6}" height="${h + 6}" rx="7" fill="none" stroke="${HL}" stroke-width="3"/>` +
    (n ? `<circle cx="${x + w + 3}" cy="${y - 3}" r="11" fill="${HL}"/><text x="${x + w + 3}" y="${y + 1}" font-size="13" font-weight="700" fill="#fff" text-anchor="middle">${n}</text>` : '');
}
const gsSvg = (h, body) => `<svg class="gsvg" viewBox="0 0 640 ${h}" role="img" aria-hidden="true" font-family="Segoe UI,'Microsoft JhengHei',sans-serif">${body}</svg>`;
// Apps Script 編輯器：marks = ['paste','save','func','run','deploy']
function gsEditor(marks, funcName) {
  const m = (k) => marks.indexOf(k) + 1;
  let s = `<rect x="1" y="1" width="638" height="238" rx="10" fill="#fff" stroke="#c9ced6"/>
    <rect x="1" y="1" width="638" height="44" rx="10" fill="#f1f3f4"/><rect x="1" y="34" width="638" height="11" fill="#f1f3f4"/>
    <circle cx="26" cy="23" r="10" fill="#4285F4"/><text x="44" y="28" font-size="15" fill="#3c4043">Apps Script</text>
    <text x="140" y="28" font-size="13" fill="#5f6368">${GL('未命名的專案', 'Untitled project')}</text>
    <rect x="540" y="10" width="84" height="28" rx="6" fill="#1a73e8"/><text x="582" y="29" font-size="13" fill="#fff" text-anchor="middle">${GL('部署 ▾', 'Deploy ▾')}</text>
    <rect x="1" y="45" width="120" height="194" fill="#f8f9fa"/><text x="14" y="72" font-size="12" fill="#5f6368">${GL('檔案', 'Files')}</text>
    <rect x="8" y="80" width="106" height="24" rx="4" fill="#e8f0fe"/><text x="16" y="96" font-size="12" fill="#1a73e8">${GL('程式碼.gs', 'Code.gs')}</text>
    <line x1="121" y1="84" x2="639" y2="84" stroke="#e3e5e8"/>
    <text x="138" y="70" font-size="15" fill="#5f6368">↶  ↷</text>
    <text x="186" y="70" font-size="15" fill="#5f6368">💾</text>
    <text x="222" y="70" font-size="13" fill="#3c4043">▷ ${GL('執行', 'Run')}</text>
    <text x="290" y="70" font-size="13" fill="#3c4043">${GL('偵錯', 'Debug')}</text>
    <rect x="336" y="54" width="158" height="24" rx="4" fill="#fff" stroke="#c9ced6"/><text x="344" y="70" font-size="12" fill="#3c4043">${esc(funcName || 'doPost')}</text><text x="484" y="70" font-size="11" fill="#5f6368" text-anchor="end">▾</text>
    <text x="508" y="70" font-size="12" fill="#5f6368">${GL('執行作業記錄', 'Execution log')}</text>`;
  for (let i = 0; i < 6; i++) s += `<rect x="140" y="${100 + i * 20}" width="${[300, 420, 360, 250, 390, 200][i]}" height="8" rx="4" fill="#e8eaed"/>`;
  if (m('paste')) s += gsMark(132, 94, 494, 126, m('paste'));
  if (m('save')) s += gsMark(184, 54, 22, 22, m('save'));
  if (m('func')) s += gsMark(336, 54, 158, 24, m('func'));
  if (m('run')) s += gsMark(218, 54, 58, 22, m('run'));
  if (m('deploy')) s += gsMark(540, 10, 84, 28, m('deploy'));
  return gsSvg(240, s);
}
// 部署選單＋管理部署作業對話框
function gsManage() {
  // 依照實際的「管理部署作業」畫面：左邊選「進行中」的部署作業，右上角鉛筆編輯，版本改「新版本」
  return gsSvg(300, `<rect x="1" y="1" width="250" height="118" rx="8" fill="#fff" stroke="#c9ced6"/>
    <text x="18" y="32" font-size="13" fill="#3c4043">${GL('新增部署作業', 'New deployment')}</text>
    <text x="18" y="66" font-size="13" fill="#3c4043">${GL('管理部署作業', 'Manage deployments')}</text>
    <text x="18" y="100" font-size="13" fill="#3c4043">${GL('測試部署作業', 'Test deployments')}</text>
    ${gsMark(10, 48, 200, 26, 1)}
    <text x="18" y="146" font-size="11" fill="#c5221f">${GL('不要按「新增部署作業」', 'Not "New deployment"')}</text>
    <text x="18" y="162" font-size="11" fill="#c5221f">${GL('（網址會變）', '(the URL would change)')}</text>
    <text x="262" y="66" font-size="22" fill="${HL}">→</text>
    <rect x="292" y="1" width="346" height="296" rx="8" fill="#fff" stroke="#c9ced6"/>
    <text x="306" y="28" font-size="14" font-weight="600" fill="#3c4043">${GL('管理部署作業', 'Manage deployments')}</text>
    <line x1="292" y1="40" x2="638" y2="40" stroke="#e8eaed"/><line x1="410" y1="40" x2="410" y2="297" stroke="#e8eaed"/>
    <text x="302" y="60" font-size="11" fill="#5f6368">${GL('進行中', 'Active')}</text>
    <rect x="296" y="68" width="110" height="26" rx="4" fill="#e8f0fe"/><text x="304" y="86" font-size="12" fill="#1967d2">${GL('未命名', 'Untitled')}</text>
    ${gsMark(296, 68, 110, 26, 2)}
    <text x="420" y="60" font-size="11" fill="#5f6368">${GL('設定', 'Configuration')}</text>
    <text x="596" y="62" font-size="15" fill="#5f6368">✏️</text>${gsMark(590, 46, 26, 24, 3)}
    <text x="420" y="94" font-size="11" fill="#5f6368">${GL('版本', 'Version')}</text>
    <rect x="420" y="102" width="206" height="30" rx="4" fill="#fff" stroke="#c9ced6"/><text x="430" y="122" font-size="13" fill="#3c4043">${GL('新版本', 'New version')}</text><text x="618" y="122" font-size="11" fill="#5f6368" text-anchor="end">▾</text>
    ${gsMark(420, 102, 206, 30, 4)}
    <text x="420" y="150" font-size="11" fill="#5f6368">${GL('原本是「版本 1」，改成「新版本」', 'Was "Version 1" → "New version"')}</text>
    <text x="420" y="186" font-size="11" fill="#5f6368">${GL('網址（不會變）', 'URL (stays the same)')}</text>
    <rect x="420" y="194" width="206" height="24" rx="4" fill="#f1f3f4"/><text x="428" y="210" font-size="11" fill="#5f6368">https://script.google.com/…/exec</text>
    <rect x="538" y="250" width="88" height="30" rx="6" fill="#1a73e8"/><text x="582" y="270" font-size="13" fill="#fff" text-anchor="middle">${GL('部署', 'Deploy')}</text>
    ${gsMark(538, 250, 88, 30, 5)}`);
}
// 新增部署作業對話框
function gsNewDeploy() {
  return gsSvg(250, `<rect x="1" y="1" width="638" height="246" rx="8" fill="#fff" stroke="#c9ced6"/>
    <text x="20" y="32" font-size="14" font-weight="600" fill="#3c4043">${GL('新增部署作業', 'New deployment')}</text>
    <text x="20" y="70" font-size="12" fill="#5f6368">${GL('選取類型', 'Select type')}</text><text x="104" y="71" font-size="15" fill="#5f6368">⚙</text>${gsMark(100, 56, 20, 20, 1)}
    <text x="20" y="98" font-size="13" fill="#3c4043">${GL('網頁應用程式', 'Web app')}</text>${gsMark(16, 84, 110, 20, 2)}
    <text x="250" y="70" font-size="12" fill="#5f6368">${GL('執行身分', 'Execute as')}</text>
    <rect x="250" y="78" width="250" height="28" rx="4" fill="#fff" stroke="#c9ced6"/><text x="260" y="97" font-size="13" fill="#3c4043">${GL('我', 'Me')}</text>${gsMark(250, 78, 250, 28, 3)}
    <text x="250" y="132" font-size="12" fill="#5f6368">${GL('誰可以存取', 'Who has access')}</text>
    <rect x="250" y="140" width="250" height="28" rx="4" fill="#fff" stroke="#c9ced6"/><text x="260" y="159" font-size="13" fill="#3c4043">${GL('所有人', 'Anyone')}</text>${gsMark(250, 140, 250, 28, 4)}
    <rect x="530" y="200" width="88" height="30" rx="6" fill="#1a73e8"/><text x="574" y="220" font-size="13" fill="#fff" text-anchor="middle">${GL('部署', 'Deploy')}</text>${gsMark(530, 200, 88, 30, 5)}`);
}
// 授權畫面：需要授權 → 進階 → 前往（不安全）→ 允許
function gsAuth() {
  const box = (x, title, lines, btn, mark) => `<rect x="${x}" y="1" width="200" height="168" rx="8" fill="#fff" stroke="#c9ced6"/>
    <text x="${x + 14}" y="28" font-size="13" font-weight="600" fill="#3c4043">${title}</text>
    ${lines.map((l, i) => `<text x="${x + 14}" y="${56 + i * 20}" font-size="11" fill="#5f6368">${l}</text>`).join('')}
    ${btn}${mark}`;
  return gsSvg(172, box(1, GL('需要授權', 'Authorization required'), [GL('這個專案需要你的授權', 'This project needs your'), GL('才能存取資料。', 'permission to access data.')],
    `<rect x="95" y="128" width="94" height="28" rx="6" fill="#1a73e8"/><text x="142" y="147" font-size="12" fill="#fff" text-anchor="middle">${GL('審查權限', 'Review permissions')}</text>`, gsMark(95, 128, 94, 28, 1)) +
    box(220, GL('Google 尚未驗證', 'Google hasn’t verified'), [GL('這個應用程式', 'this app'), '', `<tspan fill="#1a73e8">${GL('進階', 'Advanced')}</tspan>`, `<tspan fill="#1a73e8">${GL('前往「未命名的專案」(不安全)', 'Go to Untitled project (unsafe)')}</tspan>`],
      '', gsMark(230, 82, 40, 18, 2) + gsMark(230, 102, 180, 18, 3)) +
    box(439, GL('允許存取你的帳戶', 'Allow access to your account'), [GL('查看、編輯雲端硬碟…', 'See and edit Drive files…'), GL('連線到外部服務', 'Connect to external services')],
      `<rect x="555" y="128" width="70" height="28" rx="6" fill="#1a73e8"/><text x="590" y="147" font-size="12" fill="#fff" text-anchor="middle">${GL('允許', 'Allow')}</text>`, gsMark(555, 128, 70, 28, 4)));
}
const gStep = (n, title, body, svg) => `<li class="gstep"><div class="gtitle"><span class="snum">${n}</span><b>${title}</b></div>${body ? `<div class="sbody">${body}</div>` : ''}${svg ? `<div class="gimg">${svg}</div>` : ''}</li>`;
// 剪貼簿一次貼不完整時：把腳本在函式之間切成幾段，分別貼到不同的 .gs 檔（Apps Script 的檔案共用同一個範圍）
function splitScript(code, n) {
  const lines = code.replace(/\n+$/, '').split('\n');
  const cuts = [0];
  for (let k = 1; k < n; k++) {
    let at = Math.round(lines.length * k / n);
    while (at < lines.length && !/^(function |var |\/\/ ──|\/\*\*)/.test(lines[at])) at++;
    if (at > cuts[cuts.length - 1] && at < lines.length) cuts.push(at);
  }
  cuts.push(lines.length);
  const total = cuts.length - 1;
  const out = [];
  for (let k = 0; k < total; k++) out.push(`// ===== 繪師委託帳本同步腳本：第 ${k + 1}／${total} 段 =====\n` + lines.slice(cuts[k], cuts[k + 1]).join('\n').replace(/\n\/\/ ===== 繪師委託帳本同步腳本 v\d+ 到這裡結束.*$/, '') + `\n// ===== 第 ${k + 1}／${total} 段到這裡結束 =====\n`);
  return out;
}
const splitBox = (n) => `<div class="gtrouble" style="margin-top:8px"><b>分段貼上的做法</b><ol>
  <li>在 Apps Script 點進「程式碼.gs」，按 Ctrl+A、Delete 清空。左側如果還有其他 .gs 檔，按 ⋮ › 刪除。</li>
  <li>按下面「複製第 1 段」，貼到「程式碼.gs」。</li>
  <li>在左側「檔案」旁按 <b>＋ › 指令碼</b>，新增一個檔案（名字隨意，例如「第2段」），按「複製第 2 段」貼上；其他段照做，每段一個檔案。</li>
  <li>每段貼完捲到最下面，最後一行要是「第 N／${n} 段到這裡結束」。</li>
  <li>按 Ctrl+S 存檔，上方不再顯示「尚未儲存變更」就成功了，再接著下一步。</li>
</ol><div class="row mt">${Array.from({ length: n }, (_, i) => `<button type="button" class="btn sm pri" data-act="copyPart" data-i="${i}">複製第 ${i + 1} 段</button>`).join('')}</div></div>`;
const scriptAlt = () => `<div class="row" style="margin-top:6px"><button type="button" class="btn sm" data-act="saveScript">存成檔案</button><button type="button" class="btn sm ghost" data-act="scriptSplit">貼上後不完整、存不了檔？改成分段複製</button></div><div data-splitbox></div>`;
// 更新同步腳本（雲端硬碟備份需要第 5 版）
function scriptUpdateGuide(reason, retry) {
  openModal(`<h2>更新同步腳本（圖解）</h2>
    ${reason ? `<p class="sub" style="margin:4px 0 0;white-space:pre-line">${escT(reason)}</p>` : ''}
    <p class="hint" style="margin:6px 0 0">下圖是 Apps Script 的示意畫面，<b style="color:${HL}">橘色框</b>是要按的地方。只要做一次，大約 3 分鐘。</p>
    <ol class="ssteps gsteps">
      ${gStep(1, '複製新的同步腳本', '<button class="btn sm pri" data-act="copyScript">複製同步腳本</button>' + scriptAlt(), '')}
      ${gStep(2, '打開 Apps Script，貼上並儲存', `打開你原本的 Apps Script 專案：從同步用試算表上方選單 <b>擴充功能 › Apps Script</b>，或到 <b>script.google.com</b> 的「我的專案」點開它（不要新建專案）。在程式碼區按 <b>Ctrl+A</b> 全選、<b>Ctrl+V</b> 貼上取代，再按 💾 儲存。${S.db.meta.sheetUrl ? ' <button class="btn sm" data-act="ext" data-url="' + esc(S.db.meta.sheetUrl) + '">開啟試算表 ↗</button>' : ''}`, gsEditor(['paste', 'save']))}
      ${gStep(3, '選 setupDriveBackup，按「執行」', `工具列「執行」右邊有一個<b>下拉選單</b>（平常顯示 doPost 之類的名稱），點開選 <span class="mono">setupDriveBackup</span>，再按左邊的 <b>▷ 執行</b>。`, gsEditor(['func', 'run'], 'setupDriveBackup'))}
      <li class="gstep"><details class="gtrouble"><summary>執行時出現「曾嘗試執行 setupDriveBackup，但無法順利儲存」？</summary>
        <div class="sbody">這代表程式碼沒有存檔成功，照順序試：
          <ol>
            <li><b>檢查有沒有貼完整：</b>捲到程式碼最下面，最後一行應該是「<span class="mono">// ===== 繪師委託帳本同步腳本 v${SCRIPT_VER} 到這裡結束</span>…」。不是的話，回到第 1 步重新複製，再 Ctrl+A、Ctrl+V 貼一次。</li>
            <li><b>只留一個程式檔：</b>左側「檔案」如果除了「程式碼.gs」還有其他 .gs 檔（例如之前貼過的舊版），把其他檔案按 ⋮ › 刪除，只留一個。</li>
            <li><b>先存檔再執行：</b>按 💾（或 Ctrl+S），等上方顯示已儲存、沒有紅色錯誤列，再選 setupDriveBackup 按執行。</li>
            <li><b>同時登入多個 Google 帳號：</b>瀏覽器登入好幾個 Google 帳號時，Apps Script 常常存不了檔。開一個<b>無痕視窗</b>，只登入放試算表的那個帳號，再打開 Apps Script 做一次。</li>
            <li>還是不行就重新整理 Apps Script 頁面，再從第 2 步做一次。</li>
          </ol></div></details></li>
      ${gStep(4, '允許存取雲端硬碟', '第一次會跳出授權視窗：按「審查權限」並選你的 Google 帳號；出現「Google 尚未驗證」時按「進階」，再按「前往…（不安全）」；最後按「允許」。這是你自己的腳本，可以放心。', gsAuth())}
      ${gStep(5, '部署新版本（最容易漏掉）', '<b>存檔不會更新已部署的腳本</b>：部署作業會停在當時的版本，所以每次換腳本都要做這步。右上角 <b>部署 › 管理部署作業</b>，左邊點「進行中」的那一個，右上角按鉛筆 ✏️ 編輯，「版本」從「版本 1」之類<b>改選「新版本」</b>，再按「部署」。網址不會變，不用重新貼。', gsEditor(['deploy']) + gsManage())}
      ${gStep(6, '回到這裡再試一次', retry === 'sync' ? '<button class="btn sm pri" data-act="retrySync">再試一次：更新工作表</button>' : retry === 'oc' ? '<button class="btn sm pri" data-act="retryOc">再試一次：發布設定網頁</button>' : '<button class="btn sm pri" data-act="retryDrive">再試一次：＋ Google 雲端</button>', '')}
    </ol>
    <form><div class="foot"><button class="btn" type="submit">關閉</button></div></form>`, { wide: true });
}
// 試算表看起來是空白的原因（同步頁的說明，第一次建立試算表時也會跳出來）
const sheetTabsHelp = (cl) => `<ul class="guide" style="margin:8px 0 0;line-height:1.8">
    <li>最前面的「工作表1」是 Google 建立試算表時自帶的空白頁，<b>資料在下方的其他分頁</b>：${cl ? '「委託者｜內部進度總表」「委託者｜收款明細」等' : '「公開排單表」「內部進度總表」「收款明細」「統計」等'}，點畫面最下面的分頁名稱就能切換。「工作表1」可以自己刪掉（新版腳本會自動刪）。</li>
    <li><b>⚠ 這些表格每次同步都會整頁重寫</b>，直接在試算表裡改的內容會被蓋掉。要自己整理或加註記，請另開一個分頁，或「檔案 › 建立副本」複製一份。每個表格上方的更新時間那一行也有這個提醒。</li>
    <li>電腦和手機同步用的整本帳存在<b>隱藏的</b>「_帳本同步_」分頁（程式專用的文字資料，不是給人看的），所以在試算表裡看不到。</li>
    <li>上面那些表格是資料有變動後約 20 秒、或按「更新工作表」才會寫入；只做過「電腦與手機同步」還沒寫過的話，表格會是空的。</li>
    <li>如果腳本是在 script.google.com 另外建立的（不是從試算表的「擴充功能 › Apps Script」開的），資料會寫到另一份自動建立的「繪師委託帳本（同步）」。請用這頁的「開啟 Google 表格」按鈕打開，才會是正確的那一份。</li>
  </ul>`;
function sheetFirstTip() {
  const url = S.db.meta.sheetUrl;
  openModal(`<h2>✓ 已連上你的 Google 試算表</h2><p class="sub" style="margin:4px 0 0">打開試算表時看到空白頁是正常的，資料在其他分頁：</p>${sheetTabsHelp(CLIENT())}
    <form><div class="foot">${url ? `<button type="button" class="btn" data-act="ext" data-url="${esc(url)}">開啟試算表 ↗</button>` : ''}<button class="btn pri" type="submit">知道了</button></div></form>`, { onSubmit: () => true });
}
// 同步頁上方：還沒連線時是「設定精靈」，連線後是「已連線＋連接其他裝置」
const SHEETS_NEW = 'https://sheets.new';
// 貼上連線代碼的表單（初次連線、和連線代碼過期要重貼時共用）
const codeForm = () => `<form class="row" data-form="cloudCode" style="flex-wrap:nowrap"><input type="text" name="code" data-code-in placeholder="AL1- 開頭的連線代碼" aria-label="貼上連線代碼" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" class="btn" data-act="pasteCode">貼上</button><button class="btn pri" type="submit" data-code-go disabled>連線</button></form>
        <div class="sub" data-code-hint style="margin-top:4px">${escT('建議按「貼上」或掃 QR code，不要用手打：代碼很長，打錯一個字就連不上。')}</div>
        <span class="keywarn">連線代碼等於你的帳本鑰匙：請直接在自己的裝置之間複製貼上，不要用 LINE 或 Email 傳送。</span>`;
// 電腦與手機同步回「同步密碼不正確」：分清楚是連線代碼舊了（重貼新代碼），還是腳本裡的密碼舊了（重新複製腳本部署）
function cloudTokenHelp() {
  const c = S.cloud || {};
  const fromCode = !!(c.url && c.token);
  const sameBook = Object.values(c.books || {}).some((b) => b.url && b.token && b.token === c.token && Sheets.checkExecUrl(b.url).url === Sheets.checkExecUrl(c.url).url);
  let body;
  if (WEB()) body = `<b>這支手機的連線代碼是舊的。</b>電腦那邊按過「重新產生」同步密碼，腳本已經換成新密碼，手機還拿著舊的。<br>請打開電腦版「Google 同步」頁，按「顯示 QR code」用下面的按鈕重新掃描，或複製新的連線代碼貼在下面：
      <div class="row mt"><button class="btn sm pri" data-act="qrScan">重新掃描 QR code</button></div><div class="mt">${codeForm()}</div>`;
  else if (fromCode && !sameBook) body = `<b>這台電腦的連線代碼是舊的。</b>這台電腦是用連線代碼接上的，設定同步的那台電腦後來重新產生過同步密碼。請到那台電腦的「Google 同步」頁複製新的連線代碼，貼在下面：<div class="mt">${codeForm()}</div>`;
  else body = `<b>Apps Script 裡的同步密碼和這台電腦的不一樣。</b>如果剛按過「重新產生」，請按「複製同步腳本」，在 Apps Script 全部貼上取代並儲存，再用「部署 › 管理部署作業 › 編輯 › 版本：新版本」重新部署。<br>部署好之後，<b>手機要重新貼一次這台電腦的新連線代碼</b>（或重新掃描下面的 QR code）。<div class="row mt"><button class="btn sm pri" data-act="copyScript">複製同步腳本</button></div>`;
  return `<div class="warnpanel synchelp" style="padding:12px 16px;line-height:1.75">${body}</div>`;
}
// 繪師帳和委託者帳的表格同步網址不一樣：電腦與手機同步只會用一個腳本，提醒一下
function bookUrlMismatch() {
  const bk = (S.cloud || {}).books || {}, me = bk[BOOK()] || {}, otherB = BOOK() === 'artist' ? 'client' : 'artist', ot = bk[otherB] || {};
  if (!me.url || !ot.url) return '';
  const a = Sheets.checkExecUrl(me.url).url, b = Sheets.checkExecUrl(ot.url).url;
  if (!a || !b || a === b) return '';
  const tail = (u) => '…' + u.replace(/\/exec$/, '').slice(-8) + '/exec';
  return `<div class="warnpanel mt" style="padding:10px 14px;line-height:1.7"><b>${escT('繪師帳和委託者帳的同步網址不一樣')}</b>（${escT('這一本')}：<span class="mono">${esc(tail(a))}</span>，${escT(otherB === 'artist' ? '繪師帳' : '委託者帳')}：<span class="mono">${esc(tail(b))}</span>）。${escT('電腦與手機同步只會用連線代碼裡的那一個腳本；如果不是刻意分成兩份試算表，建議兩本帳用同一個網址，不然很容易一邊更新了密碼、另一邊還是舊的。')}
    <div class="row mt"><button class="btn sm" data-act="syncUseOther">${escT(otherB === 'artist' ? '改用繪師帳的網址' : '改用委託者帳的網址')}</button></div></div>`;
}
function setupPanel() {
  const path = S.view.syncPath || '';
  const s = S.db.settings.sync;
  const card = (v, title, desc) => `<button type="button" class="pathcard ${path === v ? 'on' : ''}" data-act="syncPath" data-v="${v}" aria-pressed="${path === v}"><b>${title}</b><span>${desc}</span></button>`;
  const step = (n, done, title, body) => `<li class="sstep ${done ? 'done' : ''}"><span class="snum">${done ? '✓' : n}</span><div class="grow"><b>${title}</b>${body ? `<div class="sbody">${body}</div>` : ''}</div></li>`;
  return `<section class="panel mt col setup">
    <h2>開始使用 Google 同步</h2>
    <p class="hint" style="margin:0">資料會存到<b>你自己的</b> Google 試算表，不經過其他伺服器。設定好之後，電腦和手機的帳本會自動同步，也能產生給委託人看的公開排單網頁。</p>
    <div class="pathcards">
      ${card('new', '① 這是我第一台設定的裝置', '還沒有同步用的 Google 試算表，現在建立一份（約 5 分鐘）')}
      ${card('join', '② 另一台裝置已經設定好了', '已經有一台電腦或手機在同步，把這台接上去（約 1 分鐘）')}
    </div>
    ${path === 'new' ? `<ol class="ssteps">
      ${WEB() ? '<li class="hint" style="list-style:none">建議用電腦設定這一段（要在 Google 試算表裡貼程式碼），設定好再用手機掃 QR code 接上。</li>' : ''}
      ${step(1, S.view.scriptCopied, '複製同步腳本', `<button class="btn sm pri" data-act="copyScript">複製同步腳本</button> <span class="hint">裡面已經放好你的同步密碼，不用另外輸入。</span>${scriptAlt()}`)}
      ${step(2, S.view.sheetOpened, '開一份新的 Google 試算表', `<button class="btn sm" data-act="openNewSheet">開啟新的 Google 試算表 ↗</button> <span class="hint">名稱隨意，例如「委託進度」。</span>`)}
      ${step(3, false, '把腳本貼進試算表', '在試算表上方選單點 <b>擴充功能 › Apps Script</b>，把原本的程式碼<b>全部刪掉</b>，貼上剛剛複製的腳本，按儲存（磁片圖示）。<div class="gimg">' + gsEditor(['paste', 'save']) + '</div>')}
      ${step(4, false, '部署成網頁應用程式', `右上角按 <b>部署 › 新增部署作業</b>，左邊齒輪選 <b>網頁應用程式</b>：
        <ul><li>「執行身分」選 <b>我</b></li><li>「誰可以存取」選 <b>所有人</b></li><li>按「部署」，再按「授予存取權」登入你的 Google 帳號。出現「Google 尚未驗證這個應用程式」時，點「進階」再點「前往（不安全）」，這是你自己的腳本，可以放心。</li></ul>
        <div class="gimg">${gsEditor(['deploy'])}${gsNewDeploy()}${gsAuth()}</div>`)}
      ${step(5, !!s.url, '貼上網頁應用程式網址', `部署完成後會顯示一個 <span class="mono">/exec</span> 結尾的網址，按「複製」後，在下面的輸入框按右鍵「貼上」或 Ctrl+V（不要手打）：
        <form class="row mt" data-form="syncSetup" style="flex-wrap:nowrap"><input type="url" name="url" value="${esc(s.url)}" data-chg="syncUrl" placeholder="https://script.google.com/macros/s/……/exec" aria-label="網頁應用程式網址"><button class="btn pri" type="submit" ${S.syncRunning ? 'disabled' : ''}>${S.syncRunning ? '連線中…' : '連線並同步'}</button></form>
        <div class="sub mt" data-url-hint>${syncUrlHint(s.url)}</div>`)}
    </ol>
    <p class="hint" style="margin:0">「所有人」的意思是知道網址的人可以呼叫這個腳本，但沒有同步密碼就不能寫入你的資料。</p>` : ''}
    ${path === 'join' ? `<ol class="ssteps">
      ${step(1, false, '在已經設定好的那台裝置找到連線代碼', '打開那台電腦的<b>「Google 同步」</b>頁，最上方「已連上你的 Google 試算表」區塊裡有<b>連線代碼</b>（<span class="mono">AL1-</span> 開頭）和 QR code。')}
      ${WEB() ? step(2, false, '用這支手機掃 QR code', '<button class="btn sm pri" data-act="qrScan">掃描 QR code 連線</button> <span class="hint">或用手機相機直接掃電腦上的 QR code。</span>') : ''}
      ${step(WEB() ? 3 : 2, false, WEB() ? '或貼上連線代碼' : '把連線代碼貼到這裡', codeForm())}
    </ol>` : ''}
    ${WEB() ? `<p class="hint" style="margin:0">${escT(IMG_SYNC_TIP)}</p>` : ''}
  </section>`;
}

function connectedPanel() {
  const c = S.cloud || {}, eff = c.effective || {};
  const s = S.db.settings.sync, sm = S.db.meta;
  const m = sm.cloud || {};
  const status = S.cloudRunning ? '同步中…' : m.error ? `<span class="badc">同步失敗</span>：${escT(m.error)}` : m.at ? `✓ 上次同步：${esc(new Date(m.at).toLocaleString(LOC(), { hour12: false }))}` : '還沒同步過';
  const codeRow = (label) => `<div class="f"><span>${label}</span>
      <div class="row" style="flex-wrap:nowrap"><input type="text" readonly class="mono" value="${PV() ? '（隱私模式中不顯示）' : esc(c.code || '')}" aria-label="連線代碼"><button class="btn sm" data-act="copyCode" ${PV() ? 'disabled' : ''}>複製</button></div>
      <span class="keywarn">這組代碼等於你的帳本鑰匙，請不要用 LINE 或 Email 傳送，也不要截圖。</span></div>`;
  return `<section class="panel mt col">
    <div class="between"><h2>✓ 已連上你的 Google 試算表</h2><div class="row">${sm.sheetUrl ? `<button class="btn" data-act="ext" data-url="${esc(sm.sheetUrl)}">開啟試算表 ↗</button>` : ''}<button class="btn pri" data-act="runCloud" ${eff.url && !S.cloudRunning ? '' : 'disabled'}>立即同步</button></div></div>
    <div class="sub">${status}</div>
    ${eff.url && !PV() ? `<div class="sub">${escT('目前連到')}：<span class="mono">…${esc(String(Sheets.checkExecUrl(eff.url).url || eff.url).replace(/\/exec$/, '').slice(-8))}/exec</span>，${escT('同步密碼末四碼')}：<span class="mono">${esc(String(eff.token || '').slice(-4) || '—')}</span>${escT('（電腦和手機這兩個要一樣）')}</div>` : ''}
    ${m.error && /同步密碼/.test(m.error) && !S.cloudRunning ? cloudTokenHelp() : c.relinkAt && !WEB() ? `<div class="warnpanel" style="padding:10px 14px;line-height:1.7">${escT('這台電腦的同步密碼已經換新，連線代碼也跟著變了。手機或其他電腦如果顯示「同步密碼不正確」，請重新掃描下面的 QR code，或貼上新的連線代碼。')} <button class="btn sm" data-act="relinkOk">知道了</button></div>` : ''}
    <p class="hint" style="margin:0">繪師帳和委託者帳都會同步：打開時自動拉取，修改後約 15 秒自動上傳。手機加的圖片會自動傳到你的 Google 雲端硬碟，電腦再自動下載；電腦加的圖片，要先在電腦版「設定與備份」把「Google 雲端」加進備份位置，手機才下載得到。</p>
    ${imgPanel()}
    <label class="chk"><input type="checkbox" data-chg="cloudAuto" ${c.auto !== false ? 'checked' : ''}> 自動同步</label>
    ${!WEB() ? `<div class="qrbox col">
      <h3 style="margin:0">連接手機或另一台電腦</h3>
      <ol class="guide" style="margin:0">
        <li><b>手機</b>：用手機瀏覽器打開 <span class="mono">${esc((S.info && S.info.webUrl) || 'https://leihutw.github.io/artist_ledger/')}</span>，到「Google 同步」選「另一台裝置已經設定好了」，按「掃描 QR code 連線」掃下面的 QR code（也可以直接用手機相機掃）。</li>
        <li><b>另一台電腦</b>：在那台電腦的這一頁選「另一台裝置已經設定好了」，貼上下面的連線代碼。</li>
      </ol>
      ${PV() ? '<div class="sub">隱私模式中不顯示 QR code 和連線代碼（避免直播或截圖外流）</div>' : `${codeRow('這台電腦的連線代碼')}
      ${S.qrShow ? `<div class="row" style="align-items:flex-start;gap:18px"><div class="qr" aria-label="連線 QR code">${linkQr(c.code)}</div>
        <div class="col" style="flex:1;min-width:220px;gap:8px"><div class="hint" style="margin:0"><b>iPhone 已經把手機版加到主畫面的話</b>：請打開主畫面的 App 再掃，資料才會存在那個 App 裡。</div>
        <div class="sub">2 分鐘後會自動隱藏。<button class="btn sm" data-act="qrHide">現在隱藏</button></div></div></div>`
        : '<button class="btn" data-act="qrShow" style="width:max-content">顯示 QR code（給手機掃）</button>'}`}
      ${LOST_HELP}
    </div>` : `<details class="f"><summary class="sub">這支手機的連線代碼（要接另一台裝置時用）</summary>${codeRow('連線代碼')}</details>${LOST_HELP}`}
    ${!s.url && !WEB() ? '<p class="hint" style="margin:0">這台電腦是用連線代碼接上的。想在這台電腦也更新 Google 表格的工作表與公開排單，可以在下方「進階設定」填入同一個 Apps Script 網址。</p>' : ''}
  </section>`;
}

const GDRIVE = 'gdrive:'; // 備份位置清單裡代表 Google 雲端
// ───────── 設定與備份 ─────────
// 設定頁的分類：網址 #/settings/分類；沒寫就用上次看的那一類
const SET_TABS = [['gen', '一般'], ['work', '委託與進度'], ['money', '收款'], ['data', '備份與資料'], ['about', '版本與關於']];
function setTab() {
  const id = route().id;
  if (SET_TABS.some(([k]) => k === id)) S.view.setTab = id;
  return S.view.setTab || 'gen';
}
function vSettings() {
  const set = S.db.settings, lb = S.db.meta.lastBackup, info = S.info || {};
  const hasGd = set.backupFolders.includes(GDRIVE);
  const used = (sid) => S.db.commissions.filter((c) => c.stageId === sid).length;
  const tab = setTab(), at = (c) => (c === tab ? '' : ' hidden');
  return `<h1>設定與備份</h1>
  <div class="seg settabs mt" role="group" aria-label="設定分類">${SET_TABS.map(([k, t]) => `<button type="button" data-act="setTab" data-v="${k}" class="${k === tab ? 'on' : ''}" aria-pressed="${k === tab}">${t}</button>`).join('')}</div>
  <div class="split mt setpage">
    <div class="main">
      <section class="panel col" data-cat="gen"${at('gen')}>
        <h2>外觀</h2>
        <div class="seg" role="group" aria-label="語言 Language" style="max-width:440px">${Object.entries(LANGS).map(([k, v]) => `<button type="button" data-act="lang" data-v="${k}" class="${langPref() === k ? 'on' : ''}" aria-pressed="${langPref() === k}">${esc(v)}</button>`).join('')}</div>
        <div class="seg theme-seg" role="group" aria-label="外觀">${Object.entries(THEMES).map(([k, v]) => `<button type="button" data-act="theme" data-v="${k}" class="${themePref() === k ? 'on' : ''}" aria-pressed="${themePref() === k}">${v}</button>`).join('')}</div>
        <h3 class="sub" style="font-weight:500;margin:4px 0 0">畫面大小</h3>
        <div class="seg" role="group" aria-label="畫面大小" style="max-width:560px">${ZOOM_LIST.map(([k, v]) => `<button type="button" data-act="zoom" data-v="${k}" class="${zoomPref() === k ? 'on' : ''}" aria-pressed="${zoomPref() === k}">${v}</button>`).join('')}</div>
      </section>
      ${WEB() ? `<section class="panel col" data-cat="data"${at('data')}>
        <h2>備份</h2>
        <p class="hint" style="margin:0">手機版的資料存在這支手機的瀏覽器裡。建議設定「電腦與手機同步」（在 Google 同步頁），文字資料就會存一份在你的 Google 試算表。圖片會透過你的 Google 雲端硬碟和電腦互相同步（見下方）；也可以定期匯出備份檔存到雲端硬碟。</p>
        ${imgPanel()}
        <div class="row"><button class="btn pri" data-act="runBackup">匯出備份檔（含圖片）</button><button class="btn" data-act="mobileDrive" ${S.backupRunning ? 'disabled' : ''}>${S.backupRunning ? '上傳中…' : '備份到 Google 雲端'}</button><button class="btn" data-act="restore">從備份檔還原…</button><button class="btn" data-act="checkMissing">檢查遺失的附件</button></div>
        <p class="hint" style="margin:0">「備份到 Google 雲端」會把備份檔（含圖片）上傳到你的雲端硬碟「ArtistLedger 備份 › 手機備份」，需要先設定電腦與手機同步。要還原時，從雲端硬碟下載那個檔案，再按「從備份檔還原」。</p>
        ${S.db.meta.lastBackup ? `<div class="sub">上次匯出：${esc(new Date(S.db.meta.lastBackup.at).toLocaleString(LOC(), { hour12: false }))}</div>` : ''}
      </section>` : `<section class="panel col" data-cat="data"${at('data')}>
        <div class="between"><h2>備份</h2><div class="row"><button class="btn" data-act="addBackup">＋ 本機資料夾</button>${hasGd ? '' : '<button class="btn" data-act="addDriveBackup">＋ Google 雲端</button>'}<button class="btn pri" data-act="runBackup" ${set.backupFolders.length && !S.backupRunning ? '' : 'disabled'}>${S.backupRunning ? '備份中…' : '立即備份'}</button></div></div>
        <p class="hint">備份會複製全部資料、修改過程圖、成品圖、設定圖和繪圖原檔。建議設兩個位置：<br>
          ① <b>Google 雲端</b>：直接上傳到你的雲端硬碟（我的雲端硬碟 › ArtistLedger 備份），用的是「Google 同步」同一個腳本，不用另外裝軟體；<br>
          ② 外接硬碟或另一顆硬碟（也可以選 Google 雲端硬碟電腦版的資料夾）。<br>每次修改資料一分鐘後、開機時、和每 6 小時會自動備份；只複製有變動的檔案。</p>
        ${set.backupFolders.map((f) => {
          const r = lb && lb.results.find((x) => x.folder === f);
          const gd = f === GDRIVE;
          const pg = S.backupProgress;
          const prog = gd && S.backupRunning && pg && pg.where === 'gdrive' ? `上傳中 ${pg.done + 1}／${pg.total}` : '';
          return `<div class="file-row"><span class="file-ico">${gd ? '☁️' : '📁'}</span><div class="grow" style="min-width:0"><div style="word-break:break-all">${gd ? `Google 雲端（我的雲端硬碟 › ArtistLedger 備份）${S.driveUrl ? ' <a href="#" data-act="openDrive">打開</a>' : ''}` : esc(f)}</div>
            <div class="sub" style="font-size:12px">${prog || (r ? (r.ok ? `✓ ${new Date(lb.at).toLocaleString(LOC(), { hour12: false })} 備份成功（${gd ? '新上傳' : '新複製'} ${r.copied} 個檔案）` : `<span class="badc">失敗：${escT(r.error)}</span>`) : '尚未備份')}</div></div>
            <button class="btn sm ghost danger" data-act="rmBackup" data-v="${esc(f)}">移除</button></div>`;
        }).join('') || '<div class="warnpanel" style="padding:12px">⚠ 還沒有設定備份位置，電腦壞掉時資料和原檔都救不回來。</div>'}
        <label class="chk"><input type="checkbox" data-chg="autoBackup" ${set.autoBackup ? 'checked' : ''}> 自動備份</label>
        <div class="row"><button class="btn" data-act="restore">從備份還原…</button>${hasGd ? '<button class="btn" data-act="restoreDrive">從 Google 雲端還原…</button>' : ''}<button class="btn" data-act="checkMissing">檢查遺失的附件</button></div>
        <p class="hint" style="margin:0">繪師帳和委託者帳會一起備份到同一個位置。</p>
      </section>`}

      <section class="panel col" data-cat="work"${at('work')}>
        <div class="between"><h2>進度階段</h2><button class="btn" data-act="addStage">＋ 新增階段</button></div>
        <p class="hint">${CLIENT() ? '可以改名、調整順序、增減。設為「已交付」的階段代表已經收到完稿，不會再跳交稿提醒。這裡是預設順序；某位繪師的流程不一樣，到他的資料卡或委託頁按「↕ 調整」另外排。' : '可以改名、調整順序、增減。「公開分組」決定這個階段在公開排單上歸類為準備中、製作中或已交付；設為「已交付」的階段不會再跳死線提醒。'}</p>
        ${set.stages.map((s, i) => `<div class="row strow" style="flex-wrap:nowrap">
          <span class="sub" style="width:22px">${i + 1}</span>
          <div class="stnm"><input type="text" value="${esc(s.name)}" data-chg="stageName" data-id="${s.id}" aria-label="階段名稱">${used(s.id) ? `<span class="stcnt">案件數量：${used(s.id)}</span>` : ''}</div>
          <select data-chg="stageGroup" data-id="${s.id}" aria-label="${esc(s.name)} 的公開分組" style="width:120px"><option value="prep"${s.group === 'prep' ? ' selected' : ''}>準備中</option><option value="work"${s.group === 'work' ? ' selected' : ''}>製作中</option><option value="done"${s.group === 'done' ? ' selected' : ''}>已交付</option></select>
          <button class="btn sm" data-act="moveStage" data-id="${s.id}" data-v="-1" ${i === 0 ? 'disabled' : ''} aria-label="上移">↑</button>
          <button class="btn sm" data-act="moveStage" data-id="${s.id}" data-v="1" ${i === set.stages.length - 1 ? 'disabled' : ''} aria-label="下移">↓</button>
          <button class="btn sm ghost danger" style="min-width:56px" data-act="delStage" data-id="${s.id}" ${set.stages.length <= 1 ? 'disabled' : ''}>刪除</button></div>`).join('')}
      </section>

      ${CLIENT() ? '' : `<section class="panel col" data-cat="work"${at('work')}>
        <div class="between"><h2>價目表（方案範本）</h2><button class="btn" data-act="addTpl">＋ 新增方案</button></div>
        <p class="hint" style="margin:0">新增委託時選一個方案，就會自動帶入類型、價格、免費修改次數、規格、授權和公開方式；填了「製作天數」還會自動算出死線。也可以在單筆委託按「存成方案」。</p>
        ${set.priceTemplates.map((t) => `<div class="tpl">
          <div class="fgrid" style="grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">
            <label class="f">方案名稱<input type="text" value="${esc(t.name)}" data-chg="tpl" data-f="name" data-id="${t.id}"></label>
            <label class="f">類型<input type="text" value="${esc(t.type)}" data-chg="tpl" data-f="type" data-id="${t.id}" list="tpl-types"></label>
            <label class="f">價格<input type="number" min="0" value="${esc(t.price)}" data-chg="tpl" data-f="price" data-id="${t.id}"></label>
            <label class="f">免費修改次數<input type="number" min="0" value="${esc(t.freeRevisions)}" data-chg="tpl" data-f="freeRevisions" data-id="${t.id}"></label>
            <label class="f">製作天數<input type="number" min="0" value="${esc(t.days)}" data-chg="tpl" data-f="days" data-id="${t.id}"></label>
            <label class="f">公開方式<select data-chg="tpl" data-f="publicMode" data-id="${t.id}"><option value="nick"${t.publicMode === 'nick' ? ' selected' : ''}>顯示暱稱</option><option value="anon"${t.publicMode === 'anon' ? ' selected' : ''}>匿名</option><option value="hidden"${t.publicMode === 'hidden' ? ' selected' : ''}>不公開</option></select></label>
            <label class="f" style="grid-column:span 2">授權範圍<input type="text" value="${esc(t.license)}" data-chg="tpl" data-f="license" data-id="${t.id}"></label>
            <label class="f" style="grid-column:1/-1">規格<input type="text" value="${esc(t.spec)}" data-chg="tpl" data-f="spec" data-id="${t.id}"></label>
          </div>
          <div style="text-align:right"><button class="btn sm ghost danger" data-act="rmTpl" data-id="${t.id}">刪除方案</button></div>
        </div>`).join('') || '<div class="sub">還沒有方案</div>'}
        <datalist id="tpl-types">${set.commissionTypes.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
      </section>`}
    </div>
    <div class="aside">
      <section class="panel col" data-cat="gen"${at('gen')}>
        <h2>死線與提醒</h2>
        <label class="f">「即將到期」的範圍（天）<input type="number" min="1" max="120" data-chg="upcomingDays" value="${set.upcomingDays}"></label>
        <label class="f">提前幾天跳通知（用逗號分隔）<input type="text" data-chg="reminderDays" value="${esc(set.reminderDays.join(', '))}"></label>
        <label class="f">交付後幾天還沒收齊尾款就提醒（0＝不提醒）<input type="number" min="0" max="90" data-chg="unpaidRemindDays" value="${set.unpaidRemindDays}"></label>
        <label class="f">預設免費修改次數<input type="number" min="0" max="50" data-chg="freeRevisions" value="${set.freeRevisions}"></label>
        <div class="f">委託類型選項<span class="hint" style="margin:0">點一下可以改名，按 × 刪除，按 ＋ 新增</span>${chipEditor('commissionTypes', set.commissionTypes, '新增類型')}</div>
        ${(() => {
          const known = !S.view.customCur && CURRENCIES.some(([v]) => v === set.currency);
          return `<label class="f">貨幣符號<select data-chg="currencySel">${CURRENCIES.map(([v, n]) => `<option value="${esc(v)}"${v === set.currency ? ' selected' : ''}>${esc(v)}｜${escT(n)}</option>`).join('')}<option value="__c"${known ? '' : ' selected'}>自訂…</option></select>
          ${known ? '' : `<input type="text" data-chg="currency" value="${esc(set.currency)}" placeholder="輸入貨幣符號" aria-label="自訂貨幣符號" style="margin-top:6px">`}</label>`;
        })()}
      </section>
      <section class="panel col" data-cat="money"${at('money')}>
        <h2>收款帳戶</h2>
        <p class="hint" style="margin:0">記錄錢收到哪裡，方便對帳。<b>建議只寫銀行名稱和末五碼</b>，不要存完整帳號。</p>
        ${set.payAccounts.map((a) => `<div class="row" style="flex-wrap:nowrap">
          <input type="text" value="${esc(a.label)}" data-chg="accLabel" data-id="${a.id}" aria-label="帳戶名稱" placeholder="名稱" style="flex:1">
          <input type="text" value="${esc(a.detail)}" data-chg="accDetail" data-id="${a.id}" aria-label="帳戶說明" placeholder="說明" style="flex:1">
          <button class="btn sm ghost danger" data-act="rmAccount" data-id="${a.id}" aria-label="刪除帳戶">×</button></div>`).join('') || '<div class="sub">還沒有收款帳戶</div>'}
        <form class="row" data-form="addAccount" style="flex-wrap:nowrap">
          <input type="text" name="label" placeholder="名稱" title="例：中信 末五碼 12345（不要填完整帳號）" aria-label="帳戶名稱" style="flex:1">
          <input type="text" name="detail" placeholder="說明" title="例：委託專用" aria-label="帳戶說明" style="flex:1">
          <button class="btn sm" type="submit">新增</button></form>
        <div class="f">收款方式選項<span class="hint" style="margin:0">${CLIENT() ? '你會用哪些方式付錢給繪師' : '你接受哪些方式收款'}，例：銀行轉帳、LINE Pay、PayPal。點一下可以改名，按 × 刪除，按 ＋ 新增</span>${chipEditor('payMethods', set.payMethods, '新增方式')}</div>
        <div class="f">款項來源選項<span class="hint" style="margin:0">點一下可以改名，按 × 刪除，按 ＋ 新增</span>${chipEditor('paySources', set.paySources, '新增來源')}</div>
        <div class="f"><span>其他外幣</span><span class="hint" style="margin:0">內建美元、日幣、人民幣、歐元、英鎊、港幣。勾選後，記${CLIENT() ? '付' : '收'}款時也能選這些幣別（匯率一樣抓臺灣銀行牌告）。</span>
          <div class="row" style="gap:4px 14px;flex-wrap:wrap">${M.FX_EXTRA.map((c) => `<label class="chk"><input type="checkbox" data-chg="fxExtra" data-cur="${c}" ${(set.fxExtra || []).includes(c) ? 'checked' : ''}> ${escT(M.FX_NAMES[c])}</label>`).join('')}</div></div>
        ${CLIENT() ? '' : (() => { const pc = M.paypalCfg(set); return `<div class="f"><span>PayPal 手續費（收款方式是 PayPal 時會幫你算）</span>
          <div class="row" style="gap:8px;flex-wrap:wrap"><label class="f" style="width:110px">費率 %<input type="number" min="0" step="0.01" data-chg="ppPct" value="${pc.pct}"></label><label class="f" style="width:110px">換匯匯差 %<input type="number" min="0" step="0.01" data-chg="ppConvPct" value="${pc.conv}"></label>
          ${[...M.fxCurs(set).filter((c) => c in M.PAYPAL_DEFAULT.fixed), 'TWD'].map((c) => `<label class="f" style="width:110px">固定費 ${FX_SYM[c]}<input type="number" min="0" step="0.01" data-chg="ppFixed" data-cur="${c}" value="${pc.fixed[c] || 0}"></label>`).join('')}</div>
          <span class="hint" style="margin:0">預設是 PayPal 台灣商家跨境收款：4.4% ＋ 固定費（US$0.30、¥40、€0.35、£0.20、HK$2.35、NT$10），收到後換成台幣再扣約 4% 匯差（2026-05-28 公布）。人民幣 PayPal 沒有公布固定費，需要的話自己填。</span></div>`; })()}
        <div class="f">款項項目選項<span class="hint" style="margin:0">記一筆時可以直接點選。小費、修圖費、加購、急件費、修改加價會自動算成「額外加收」，加到總額。</span>${chipEditor('payLabels', set.payLabels, '新增項目')}</div>
      </section>
      <section class="panel col" style="gap:4px" data-cat="gen"${at('gen')}>
        <h2 style="margin-bottom:6px">${CLIENT() || WEB() ? '顯示' : '小工具與啟動'}</h2>
        ${CLIENT() || WEB() ? '' : `<label class="chk"><input type="checkbox" data-chg="widgetOnTop" ${set.widgetOnTop ? 'checked' : ''}> 小工具固定在最上層</label>
        <label class="chk"><input type="checkbox" data-chg="autostart" ${set.autostart ? 'checked' : ''}> 開機時自動開啟小工具</label>`}
        ${WEB() ? '' : `<label class="chk"><input type="checkbox" data-chg="closeToTray" ${set.closeToTray ? 'checked' : ''}> 關閉視窗時縮到右下角系統匣（才收得到提醒）</label>`}
        <label class="chk"><input type="checkbox" data-chg="privacyMode" ${set.privacyMode ? 'checked' : ''}> 隱私模式（直播、截圖時把名字、金額、圖片打碼，通知也會打碼）</label>
        ${CLIENT() ? '' : `<label class="chk"><input type="checkbox" data-chg="noFileTips" ${set.noFileTips ? 'checked' : ''}> 不提醒放圖檔（看板和清單不顯示「缺繪圖原檔」，交付、結案時也不提醒放原檔和完成作品）</label>`}
      </section>
      ${info.portable ? `<section class="panel col" data-cat="data"${at('data')}>
        <h2>免安裝版</h2>
        <p class="hint" style="margin:0">資料存在程式資料夾裡的 <span class="mono">data</span>。整個資料夾複製到隨身碟或其他電腦就能直接用，資料會跟著走。</p>
        <p class="hint" style="margin:0">免安裝版沒有開始功能表捷徑，Windows 可能不會顯示死線通知。按下面的按鈕建立捷徑就能收到通知（搬移資料夾後要再按一次）。</p>
        <button class="btn" data-act="createShortcuts">建立桌面與開始功能表捷徑</button>
      </section>` : ''}
      ${WEB() ? '' : `<section class="panel col" data-cat="data"${at('data')}>
        <h2>資料位置</h2>
        <div class="mono" style="word-break:break-all">${esc(info.dataDir || '')}</div>
        <div class="row"><button class="btn" data-act="openDataDir">開啟資料夾</button><button class="btn" data-act="changeDataDir">搬移到其他位置…</button></div>
      </section>`}
      ${WEB() || !api.trashInfo ? '' : `<section class="panel col" data-cat="data"${at('data')}>
        <h2>已刪除的檔案</h2>
        <p class="hint" style="margin:0">在程式裡刪除的圖和附件，會先移到資料夾裡的 <span class="mono">_removed</span>（依刪除日期分資料夾），<b>30 天後自動清掉</b>。沒有任何委託或名冊用到的附件，放了 7 天也會自動移到這裡。刪錯了可以在這裡找回來；想馬上釋放空間就按「永久清空」。之後備份時，備份資料夾裡的同一個檔也會一起刪掉。</p>
        <div id="trashInfo" class="mono" style="word-break:break-all">${trashInfoHtml()}</div>
        <div class="row"><button class="btn" data-act="openTrash">開啟已刪除的檔案</button><button class="btn danger" data-act="emptyTrash">永久清空</button></div>
      </section>`}
      <section class="panel" style="line-height:1.8" data-cat="about"${at('about')}>
        <h2>關於</h2>
        <div class="mt">繪師委託帳本 v${esc(info.version || '')}${WEB() ? '（手機版）' : ''}｜目前：${CLIENT() ? '委託者帳' : '繪師帳'}</div>
        <div>製作人 肯茲｜<a href="#/about">關於開發者 →</a></div>
        <div>問題回報與功能建議：<a href="mailto:leihustore@gmail.com" data-act="ext" data-url="mailto:leihustore@gmail.com">leihustore@gmail.com</a></div>
        <div class="row mt"><button class="btn sm" data-act="exportDiag">匯出診斷資訊</button><button class="btn sm" data-act="runWizard">重新執行首次設定</button></div>
        <p class="hint" style="margin:6px 0 0">回報問題時請寄「診斷資訊」檔，裡面只有版本、設定和錯誤紀錄，不含委託人資料。<b>請不要直接寄整個資料夾。</b></p>
      </section>
      ${WEB() ? `<section class="panel col" data-cat="about"${at('about')}><h2>版本更新</h2><p class="hint" style="margin:0">手機版打開時會自動更新到最新版本，不用重新安裝。</p></section>` : `<section class="panel col" data-cat="about"${at('about')}>
        <h2>版本更新</h2>
        ${(() => {
          const u = S.db.meta.update || {}; const L = u.latest;
          const head = `<div>目前版本 v${esc(info.version || '')}${u.checkedAt ? `｜上次檢查 ${new Date(u.checkedAt).toLocaleString(LOC(), { hour12: false })}` : ''}</div>`;
          if (u.error) return head + `<div class="badc">檢查失敗：${escT(u.error)}</div>`;
          if (u.newer && L) return head + `<div class="warnpanel" style="padding:12px 14px;line-height:1.7"><b>有新版本 v${esc(L.version)}</b>${L.date ? `（${esc(L.date)}）` : ''}
            ${L.notes.length ? `<ul style="margin:6px 0;padding-left:20px">${L.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
            ${L.files.length ? `<details><summary>檔案檢查碼（SHA-256）</summary>${L.files.map((f) => `<div class="mono" style="word-break:break-all;margin-top:4px">${esc(f.name)}<br>${esc(f.sha256)}</div>`).join('')}<p class="hint">下載後可以在 PowerShell 輸入 <span class="mono">Get-FileHash 檔名</span> 比對，數字一樣就代表檔案沒被改過。</p></details>` : ''}
            <div class="mt row" style="gap:6px">${updButtons(L)}<button class="btn sm" data-act="openUpdate" ${L.page ? '' : 'disabled'}>開啟下載頁</button></div>${updNote()}</div>`;
          return head + (L ? '<div style="color:var(--ok)">✓ 已是最新版本</div>' : '');
        })()}
        <div class="row"><button class="btn sm" data-act="checkUpdate">立即檢查更新</button></div>
        <label class="f">有新版本時<select data-chg="updateMode">
          <option value="off"${!set.autoUpdateCheck ? ' selected' : ''}>不自動檢查（自己按「立即檢查更新」）</option>
          <option value="notify"${set.autoUpdateCheck && set.updateMode !== 'auto' ? ' selected' : ''}>自動檢查，只通知我（自己決定要不要更新）</option>
          <option value="auto"${set.autoUpdateCheck && set.updateMode === 'auto' ? ' selected' : ''}>自動下載，關閉程式時更新</option>
        </select><span class="hint" style="margin:0">自動更新只換程式檔，帳本資料不會動；更新前會檢查檔案的 SHA-256 檢查碼。</span></label>
        <details><summary class="sub">進階：版本資訊網址</summary>
          <label class="f mt">${info.hasBuiltinUpdateUrl ? '留空就使用內建網址' : '這一版沒有內建網址，請填入開發者提供的連結'}<input type="url" data-chg="updateUrl" value="${esc(set.updateUrl)}" placeholder="Google 雲端硬碟的分享連結或 https 網址"></label>
        </details>
      </section>`}
    </div>
  </div>`;
}

// 關於開發者（和雷虎練唱台相同的資訊）
const TWITCH = 'https://www.twitch.tv/leihustore';
function vAbout() {
  return `<h1>關於開發者</h1>
  <div class="about mt">
    <section class="panel about-card">
      <img src="img/kenzi.png" alt="雷虎 KENZI 的頭像" class="about-avatar" width="160" height="160">
      <div>
        <h2>雷虎</h2>
        <p>一隻喜歡唱歌的毛毛雷虎，每天 19:00 在 Twitch 進行以歌回為主的直播。</p>
        <p><a href="${TWITCH}" data-act="ext" data-url="${TWITCH}" class="about-link">${TWITCH}</a></p>
      </div>
    </section>
    <section class="panel about-card about-support">
      <p>如果這個委託帳本有確實幫到您，可以透過 LINEPAY 請雷虎喝杯飲料或延續開發。</p>
      <img src="img/linepay.png" alt="LINE Pay 斗內 QR Code" class="about-pay" width="600" height="300">
    </section>
    <p class="hint">問題回報與功能建議：<a href="mailto:leihustore@gmail.com" data-act="ext" data-url="mailto:leihustore@gmail.com">leihustore@gmail.com</a></p>
  </div>`;
}

// 手機版「更多」：放不進底部分頁列的頁面
function vMore() {
  return `<h1>更多</h1>
  <div class="more-list mt">
    <a href="#/friends">同好名冊</a>
    <a href="#/mycard">我的資料卡（分享給別人）</a>
    <a href="#/gallery">作品圖庫</a>
    <a href="#/sync">Google 同步・電腦與手機同步</a>
    <a href="#/settings">設定與備份・深色模式</a>
    <a href="#/about">關於開發者</a>
    <a href="#" data-act="exportXlsx">匯出 Excel</a>
    <a href="#" data-act="exportCsv">匯出 CSV</a>
    <a href="#" data-act="importTable">從表格匯入委託</a>
  </div>
  <p class="hint mt">製作人 肯茲｜問題回報 leihustore@gmail.com</p>`;
}

// ───────── 對話框 ─────────
function openModal(html, opts = {}) {
  closeModal(true);
  // 每次開視窗都換一個新的容器：舊視窗在 onOpen 綁的事件會一起丟掉。
  // 以前容器共用，開過幾次同一個視窗後，按一下會觸發好幾次（例：作品集按 × 連後面的一起刪）
  const old = $('#modal-root'), root = old.cloneNode(false);
  old.replaceWith(root);
  const note = PV() && /<form/.test(html) && /<input|<textarea/.test(html) ? '<div class="priv-note">隱私模式中：表單裡的資料不會打碼，直播或截圖時請注意。</div>' : '';
  root.innerHTML = tr(`<div class="modal-bg" data-bg="1"><div class="modal ${opts.wide ? 'wide' : ''} ${opts.cls || ''}" role="dialog" aria-modal="true">${note}${html}</div></div>`);
  S.modal = opts;
  const f = root.querySelector('form');
  if (f) { opts.hasForm = true; f.addEventListener('input', () => { opts.dirty = true; }); f.addEventListener('change', () => { opts.dirty = true; }); }
  if (f) f.addEventListener('submit', async (e) => {
    e.preventDefault();
    // 只有「關閉」按鈕的說明視窗沒有 onSubmit，按了直接關掉（以前會出錯、按了沒反應）
    const ok = opts.onSubmit ? await opts.onSubmit(new FormData(f), f) : true;
    if (ok !== false) closeModal();
  });
  const first = root.querySelector('input:not([type=hidden]),select,textarea,button');
  if (first) first.focus();
  if (opts.onOpen) opts.onOpen(root);
}
function closeModal(silent) {
  $('#modal-root').innerHTML = '';
  const had = S.modal; S.modal = null;
  if (had && had.onClose) had.onClose();
  if (S.pendingDb && !silent) { adopt(S.pendingDb); render(); }
}
function alertBox(msg, detail) {
  return new Promise((resolve) => {
    openModal(`<h2>${escT(msg)}</h2>${detail ? `<p class="sub" style="line-height:1.7;white-space:pre-line">${escT(detail)}</p>` : ''}
      <form><div class="foot"><button class="btn pri" type="submit">知道了</button></div></form>`,
    { onSubmit: () => { resolve(true); }, onClose: () => resolve(false) });
  });
}
function confirmBox(msg, detail, okText = '確定') {
  return new Promise((resolve) => {
    openModal(`<h2>${escT(msg)}</h2>${detail ? `<p class="sub" style="line-height:1.7;white-space:pre-line">${escT(detail)}</p>` : ''}
      <form><div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">${escT(okText)}</button></div></form>`,
    { onSubmit: () => { resolve(true); }, onClose: () => resolve(false) });
  });
}

// 新增委託不填名字時用的共用名冊卡
const NONAME_CLIENT = '未填委託人', NONAME_ARTIST = '未填繪師';
// 常用項目：價目表方案在前，再來是以前記過最多次的項目名稱（附上次的金額）
function quickTitles() {
  const out = [], seen = new Set();
  if (!CLIENT()) for (const t of S.db.settings.priceTemplates || []) { const n = (t.name || '').trim(); if (n && !seen.has(n)) { seen.add(n); out.push({ title: n, tpl: t.id, price: Number(t.price) || 0 }); } }
  const cnt = new Map();
  for (const c of S.db.commissions) {
    const n = (c.title || '').trim(); if (!n || seen.has(n)) continue;
    const x = cnt.get(n) || { title: n, n: 0, at: '', price: 0 };
    x.n++; if (String(c.startDate || '') >= x.at) { x.at = String(c.startDate || ''); x.price = Number(c.price) || 0; }
    cnt.set(n, x);
  }
  out.push(...[...cnt.values()].sort((a, b) => (b.n - a.n) || b.at.localeCompare(a.at)).slice(0, Math.max(0, 10 - out.length)));
  return out;
}
// 合委的一列：對象、分攤金額、備註（例：付款狀況、聯絡方式）
const collabRow = (x) => `<div class="collab-row"><input type="hidden" name="cbid" value="${esc(x.id || '')}"><input type="hidden" name="cbcid" value="${esc(x.clientId || '')}"><input type="text" name="cbname" value="${esc(x.name || '')}" maxlength="40" placeholder="合委對象" aria-label="合委對象" list="cb-dl"><input type="number" min="0" name="cbamt" value="${esc(x.amount || '')}" placeholder="分攤金額" aria-label="分攤金額"><input type="text" name="cbnote" value="${esc(x.note || '')}" maxlength="100" placeholder="備註（選填）" aria-label="備註"><button type="button" class="btn sm ghost danger" data-cbrm aria-label="移除這位">×</button></div>`;
function formCommission(c, presetClient) {
  const isNew = !c;
  const set = S.db.settings;
  c = c || { title: '', type: '', clientId: presetClient || '', startDate: M.today(), deadline: '', price: '', freeRevisions: set.freeRevisions, spec: '', license: '個人使用', portfolioOk: false, publicNote: '', notes: '', stageId: set.stages[0].id };
  const clients = S.db.clients.filter((x) => !isFriend(x) || x.id === c.clientId).sort((a, b) => nickOf(a).localeCompare(nickOf(b), 'zh-Hant'));
  const tpls = CLIENT() ? [] : set.priceTemplates;
  // 新增委託：「快速記錄」只填必要的，「完整」才顯示全部欄位（繪師帳、委託者帳都有）
  const canQuick = isNew;
  const picks = isNew ? quickTitles() : [];
  const quick = canQuick && set.entryMode !== 'full';
  openModal(`<h2>${isNew ? '新增委託' : '編輯委託'}</h2>
  ${canQuick ? `<div class="seg mt" role="group" aria-label="輸入方式"><button type="button" data-entry="quick" aria-pressed="${quick}" class="${quick ? 'on' : ''}">快速記錄</button><button type="button" data-entry="full" aria-pressed="${!quick}" class="${quick ? '' : 'on'}">完整</button></div>
  <p class="hint" data-entry-hint style="margin:6px 0 0">${quick ? '只填必要的，其他之後在單筆委託裡補。會記住你上次選的方式。' : '所有欄位都在這裡；已經填的內容切換時會保留。'}</p>` : ''}
  <form class="fgrid mt ${quick ? 'qmode' : ''}">
    ${isNew && tpls.length ? `<label class="f full">套用價目表方案<select data-tpl><option value="">（不套用）</option>${tpls.map((t) => `<option value="${t.id}">${esc(t.name)}${Number(t.price) ? `｜${money(t.price)}` : ''}</option>`).join('')}</select></label>` : ''}
    ${isNew && !tpls.length && !CLIENT() ? '<p class="hint full" style="margin:0">小提示：在「設定與備份 › 價目表」建立方案後，新增委託時就能自動帶入價格、規格與授權。</p>' : ''}
    <label class="f" data-q>委託人
      <select name="clientId" data-newclient>${clients.map((cl) => `<option value="${cl.id}"${cl.id === c.clientId ? ' selected' : ''}>${esc(nickOf(cl))}${cl.name && cl.nickname ? `（${esc(cl.name)}）` : ''}</option>`).join('')}
      <option value="__new"${!c.clientId ? ' selected' : ''}>＋ 新委託人…</option></select></label>
    <label class="f" data-newclient-box data-q>新委託人暱稱（可不填）<input type="text" name="newClient" placeholder="${CLIENT() ? '輸入名字就會建立一張繪師資料卡' : '之後可以再補完整資料'}"><span class="hint" style="margin:0">不填的話會記在「${CLIENT() ? NONAME_ARTIST : NONAME_CLIENT}」底下，之後可以再改。</span></label>
    <label class="f full" data-q>${CLIENT() ? '委託什麼' : '項目名稱'}<input type="text" name="title" value="${esc(c.title)}" placeholder="例：VTuber 立繪拆件" required>
      ${picks.length ? `<span class="row titlepicks" style="gap:6px;margin-top:4px" aria-label="常用項目">${picks.map((x) => `<button type="button" class="tchip sm" data-titlepick="${esc(x.title)}"${x.tpl ? ` data-tplid="${esc(x.tpl)}"` : ''}>${esc(x.title)}${x.price ? ` <span class="sub">${money(x.price)}</span>` : ''}</button>`).join('')}</span>` : ''}</label>
    ${(() => {
      // 類型用一般下拉選單（不會因為已經有值就只剩篩選結果）；選「其他…」才自己輸入
      const opts = [...new Set([...set.commissionTypes, ...(c.type ? [c.type] : [])])];
      return `<label class="f">類型<select name="type" data-typesel><option value="">（不分類）</option>${opts.map((t) => `<option value="${esc(t)}"${t === c.type ? ' selected' : ''}>${esc(t)}</option>`).join('')}<option value="__c">其他（自己輸入）…</option></select>
      <input type="text" name="typeCustom" data-typecustom placeholder="輸入類型名稱" aria-label="自訂類型" style="display:none;margin-top:6px"></label>`;
    })()}
    <label class="f" data-q>接單日<input type="date" name="startDate" value="${esc(c.startDate)}"></label>
    <label class="f" data-q>死線${CLIENT() ? '（可不填）' : ''}<input type="date" name="deadline" value="${esc(c.deadline)}"></label>
    <label class="f" data-q>報價金額<input type="number" min="0" name="price" value="${esc(c.price)}"></label>
    ${canQuick ? `<label class="f" data-q>${CLIENT() ? '已付訂金（沒付就留空）' : '已收訂金（沒收就留空）'}<input type="number" min="0" name="paidNow" placeholder="例：2000"></label>` : ''}
    <label class="f">免費修改次數<input type="number" min="0" name="freeRevisions" value="${esc(c.freeRevisions)}"></label>
    ${isNew ? `<label class="f" data-q>目前進度<select name="stageId">${set.stages.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
    <label class="chk full" data-q><input type="checkbox" name="doneAll"> 已經完成、款項也${CLIENT() ? '付' : '收'}清了（補登以前的委託，直接記成結案）</label>` : ''}
    <label class="f full">規格<input type="text" name="spec" value="${esc(c.spec)}" placeholder="例：全身、PSD 拆件約 60 層、4000×6000 px"></label>
    <label class="f full">授權範圍<input type="text" name="license" value="${esc(c.license)}" list="lic-dl" placeholder="例：個人使用，商用另議"><datalist id="lic-dl"><option value="個人使用"><option value="個人直播使用，商用需另議"><option value="商業使用（含周邊）"><option value="買斷"></datalist></label>
    <label class="chk full"><input type="checkbox" name="portfolioOk" ${c.portfolioOk ? 'checked' : ''}> 委託人同意完稿後放作品集</label>
    <div class="f full" data-q><span>角色設定（這次畫哪個，可多選）</span><div class="col" style="gap:6px" data-charbox>${charPickHtml(charSources(c.clientId, (c.collab || []).map((x) => x.clientId)), new Set((c.chars || []).map((r) => `${r.o}/${r.id}`)), true)}</div></div>
    <div class="f full" data-qhide><span>合委（多人一起出錢委託）</span>
      <span class="hint" style="margin:0">${CLIENT() ? '和別人一起委託時，記下其他合委的人和各自分攤的金額，剩下的就是你要付的。' : '幾個人一起委託同一張時，記下其他合委的人和各自分攤的金額，剩下的算上面選的委託人。'}</span>
      <div class="col" style="gap:6px" data-cbrows>${(c.collab || []).map(collabRow).join('')}</div>
      <datalist id="cb-dl">${clients.map((cl) => `<option value="${esc(nickOf(cl))}">`).join('')}</datalist>
      <div class="row" style="gap:6px"><button type="button" class="btn sm" data-cbadd>＋ 新增合委對象</button>${clients.length ? `<button type="button" class="btn sm" data-cbpick>從${CLIENT() ? '繪師名冊' : '委託人名冊'}選多位…</button>` : ''}</div>
      <div class="cbpick" data-cbpicker hidden>
        <input type="search" data-cbq placeholder="搜尋名字" aria-label="搜尋名字">
        <div class="cbpick-list">${clients.map((cl) => `<label class="chk" data-cbn="${esc(nickOf(cl).toLowerCase())}"><input type="checkbox" data-cbc="${cl.id}"> ${esc(nickOf(cl))}${cl.name && cl.nickname ? `（${esc(cl.name)}）` : ''}</label>`).join('')}</div>
        <div class="row" style="gap:6px"><button type="button" class="btn sm pri" data-cbaddsel>加入勾選的人</button><button type="button" class="btn sm" data-cbpick>收起</button></div>
      </div></div>
    ${CLIENT() ? '' : `<label class="f">公開排單顯示方式<select name="publicMode">
      <option value="nick"${(c.publicMode || 'nick') === 'nick' ? ' selected' : ''}>顯示委託人暱稱</option>
      <option value="anon"${c.publicMode === 'anon' ? ' selected' : ''}>匿名（顯示為「保密委託」）</option>
      <option value="hidden"${c.publicMode === 'hidden' ? ' selected' : ''}>不放上公開排單</option></select><span class="hint" data-pm-hint></span></label>
    <label class="f">公開排單備註<input type="text" name="publicNote" value="${esc(c.publicNote)}" placeholder="會顯示在公開排單上"></label>`}
    <label class="f full" data-q>${CLIENT() ? '備註（可不填）' : '私人備註'}<textarea name="notes" placeholder="${CLIENT() ? '例：Discord 談的，要加手勢' : ''}">${esc(c.notes)}</textarea></label>
    <div class="foot full"><button type="button" class="btn" data-act="close">取消</button>${isNew ? '<button class="btn" type="submit" data-more title="建立後清空表單，馬上記下一筆">建立並再記一筆</button>' : ''}<button class="btn pri" type="submit">${isNew ? '建立' : '儲存'}</button></div>
  </form>`, {
    wide: false,
    onOpen: (root) => {
      const picker = root.querySelector('[data-cbpicker]');
      root.querySelectorAll('[data-cbpick]').forEach((b) => b.addEventListener('click', () => { picker.hidden = !picker.hidden; if (!picker.hidden) picker.querySelector('[data-cbq]').focus(); }));
      if (picker) {
        picker.querySelector('[data-cbq]').addEventListener('input', (e) => { const q = e.target.value.trim().toLowerCase(); picker.querySelectorAll('[data-cbn]').forEach((l) => { l.hidden = !!q && !l.dataset.cbn.includes(q); }); });
        picker.querySelector('[data-cbaddsel]').addEventListener('click', () => {
          const w = root.querySelector('[data-cbrows]'), main = root.querySelector('[name=clientId]').value;
          const have = new Set([...w.querySelectorAll('[name=cbcid]')].map((x) => x.value).filter(Boolean));
          const names = new Set([...w.querySelectorAll('[name=cbname]')].map((x) => x.value.trim()));
          let n = 0;
          picker.querySelectorAll('[data-cbc]:checked').forEach((cb) => {
            const cl = client(cb.dataset.cbc); cb.checked = false;
            if (!cl || cl.id === main || have.has(cl.id) || names.has(nickOf(cl))) return;
            w.insertAdjacentHTML('beforeend', tr(collabRow({ clientId: cl.id, name: nickOf(cl) }))); n++;
          });
          picker.hidden = true;
          toast(n ? `已加入 ${n} 位，記得填分攤金額` : '勾選的人已經在名單裡了');
        });
      }
      root.querySelector('[data-cbadd]').addEventListener('click', () => { const w = root.querySelector('[data-cbrows]'); w.insertAdjacentHTML('beforeend', tr(collabRow({}))); w.lastElementChild.querySelector('input').focus(); });
      root.querySelector('[data-cbrows]').addEventListener('click', (e) => { const b = e.target.closest('[data-cbrm]'); if (b) b.closest('.collab-row').remove(); });
      const sel = root.querySelector('[data-newclient]'), box = root.querySelector('[data-newclient-box]');
      const upd = () => { box.style.display = sel.value === '__new' ? '' : 'none'; };
      sel.addEventListener('change', upd); upd();
      // 角色設定：換委託人或合委對象時，重列可以選的設定（已勾的保留）
      const cbox = root.querySelector('[data-charbox]');
      const refreshChars = () => {
        const picked = new Set([...cbox.querySelectorAll('[name=charSel]:checked')].map((x) => x.value));
        const typed = (cbox.querySelector('[name=charNew]') || {}).value || '';
        const main = sel.value === '__new' ? '' : sel.value;
        const cids = [...root.querySelectorAll('.collab-row')].map((r) => { const id = r.querySelector('[name=cbcid]').value, nm = r.querySelector('[name=cbname]').value.trim(); return id || (S.db.clients.find((x) => nickOf(x) === nm) || {}).id; });
        cbox.innerHTML = tr(charPickHtml(charSources(main, cids), picked, true));
        const ni = cbox.querySelector('[name=charNew]'); if (ni) ni.value = typed;
      };
      cbox.addEventListener('change', (e) => { const l = e.target.closest('.charopt'); if (l) l.classList.toggle('on', e.target.checked); });
      if (!CLIENT()) {
        sel.addEventListener('change', refreshChars);
        root.querySelector('[data-cbrows]').addEventListener('change', refreshChars);
        root.querySelector('[data-cbrows]').addEventListener('click', (e) => { if (e.target.closest('[data-cbrm]')) setTimeout(refreshChars, 0); });
        const addSel = root.querySelector('[data-cbaddsel]'); if (addSel) addSel.addEventListener('click', () => setTimeout(refreshChars, 0));
      }
      const f = root.querySelector('form');
      root.querySelectorAll('[data-entry]').forEach((b) => b.addEventListener('click', () => {
        const q = b.dataset.entry === 'quick';
        f.classList.toggle('qmode', q);
        root.querySelectorAll('[data-entry]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
        root.querySelector('[data-entry-hint]').textContent = tr(q ? '只填必要的，其他之後在單筆委託裡補。會記住你上次選的方式。' : '所有欄位都在這裡；已經填的內容切換時會保留。');
        set.entryMode = q ? 'quick' : 'full';
      }));
      const pm = f.publicMode || { value: 'nick' }, hint = root.querySelector('[data-pm-hint]') || {};
      const tSel = f.type, tCus = f.typeCustom;
      const getType = () => (tSel.value === '__c' ? tCus.value : tSel.value).trim();
      const showCus = () => { const on = tSel.value === '__c'; tCus.style.display = on ? '' : 'none'; if (on) tCus.focus(); };
      const setType = (v) => {
        if (!v) { tSel.value = ''; } else if ([...tSel.options].some((o) => o.value === v && v !== '__c')) { tSel.value = v; } else { tSel.value = '__c'; tCus.value = v; }
        tCus.style.display = tSel.value === '__c' ? '' : 'none';
      };
      const onType = () => {
        if (['商業案', 'Commercial'].includes(getType()) && pm.value === 'nick' && f.publicMode) { pm.value = 'anon'; hint.textContent = tr('商業案已自動改為匿名顯示，可以再自己調整'); }
      };
      tSel.addEventListener('change', () => { showCus(); onType(); }); tCus.addEventListener('input', onType);
      const moreBtn = root.querySelector('[data-more]');
      if (moreBtn) { moreBtn.addEventListener('click', () => { f.dataset.more = '1'; }); root.querySelector('.foot .btn.pri').addEventListener('click', () => { delete f.dataset.more; }); }
      // 常用項目：點一下填進項目名稱；是價目表方案就套用方案，否則沿用上次同名委託的類型和金額
      root.querySelectorAll('[data-titlepick]').forEach((b) => b.addEventListener('click', () => {
        const tp = b.dataset.tplid && root.querySelector('[data-tpl]');
        f.title.value = b.dataset.titlepick;
        if (tp) { tp.value = b.dataset.tplid; tp.dispatchEvent(new Event('change')); return; }
        const last = S.db.commissions.filter((x) => (x.title || '').trim() === b.dataset.titlepick).sort((a, b2) => String(b2.startDate || '').localeCompare(String(a.startDate || '')))[0];
        if (last) { if (last.type && !getType()) setType(last.type); if (last.price && !f.price.value) f.price.value = last.price; onType(); }
        root.querySelectorAll('[data-titlepick]').forEach((x) => x.classList.toggle('on', x === b));
      }));
      const tsel = root.querySelector('[data-tpl]');
      if (tsel) tsel.addEventListener('change', () => {
        const t = tpls.find((x) => x.id === tsel.value); if (!t) return;
        if (t.type) setType(t.type);
        if (!f.title.value.trim()) f.title.value = t.type || t.name;
        if (t.price !== '' && t.price !== undefined) f.price.value = t.price;
        if (t.freeRevisions !== '' && t.freeRevisions !== undefined) f.freeRevisions.value = t.freeRevisions;
        if (t.spec) f.spec.value = t.spec;
        if (t.license) f.license.value = t.license;
        if (t.publicMode) pm.value = t.publicMode;
        if (Number(t.days) > 0 && !f.deadline.value) {
          const base = M.parseDate(f.startDate.value) || new Date();
          f.deadline.value = M.fmtDate(new Date(base.getFullYear(), base.getMonth(), base.getDate() + Number(t.days)));
        }
        onType();
        toast(`已套用「${t.name}」`);
      });
    },
    onSubmit: async (fd, form) => {
      let clientId = fd.get('clientId');
      if (clientId === '__new') {
        const nick = String(fd.get('newClient') || '').trim();
        // 不填名字：記在共用的「未填委託人」底下（只建一次）
        const noName = CLIENT() ? NONAME_ARTIST : NONAME_CLIENT;
        const same = !nick && S.db.clients.find((x) => x.noName && x.nickname === noName && !x.name && !isFriend(x));
        if (same) clientId = same.id;
        else {
          const cl = { id: uid(), name: '', nickname: nick || noName, tags: [], socials: [], contacts: [], replyTime: '', notes: '', refs: [], refItems: [], logs: [], createdAt: M.today(), queueUrl: '', priceUrl: '', terms: '', payMethods: [], openStatus: '' };
          if (!nick) cl.noName = true;
          S.db.clients.push(cl); clientId = cl.id;
        }
      }
      const more = isNew && !!(form && form.dataset.more);
      const target = isNew ? { id: uid(), code: await api.nextCode(), milestones: [], payments: [], revisions: [], refs: [], refItems: [], finals: [], sourceFiles: [], closed: false, createdAt: M.today() } : c;
      Object.assign(target, {
        clientId, title: String(fd.get('title') || '').trim(), type: String((fd.get('type') === '__c' ? fd.get('typeCustom') : fd.get('type')) || '').trim(),
        startDate: fd.get('startDate') || '', deadline: fd.get('deadline') || '', price: Number(fd.get('price')) || 0,
        freeRevisions: Number(fd.get('freeRevisions')) || 0, spec: fd.get('spec') || '', license: fd.get('license') || '',
        portfolioOk: !!fd.get('portfolioOk'), publicNote: fd.get('publicNote') || '', publicMode: fd.get('publicMode') || 'nick', notes: fd.get('notes') || '',
        chars: M.normCharRefs([...charRefsFrom(fd, CLIENT() ? 'me' : clientId), ...(isNew ? [] : (c.chars || []).filter((r) => !M.charOf(S.db, r)))]),
        collab: (() => { const am = fd.getAll('cbamt'), nt = fd.getAll('cbnote'), ids = fd.getAll('cbid'), cids = fd.getAll('cbcid'); return fd.getAll('cbname').map((n, i) => { const name = String(n || '').trim(), cl = S.db.clients.find((x) => x.id === cids[i]) || S.db.clients.find((x) => nickOf(x) === name); return Object.assign({ id: ids[i] || uid(), name, amount: Number(am[i]) || 0, note: String(nt[i] || '').trim() }, cl && nickOf(cl) === name ? { clientId: cl.id } : {}); }).filter((x) => x.name || x.amount); })()
      });
      if (isNew) {
        target.stageId = fd.get('stageId') || set.stages[0].id;
        if (target.type && !set.commissionTypes.includes(target.type)) set.commissionTypes.push(target.type);
        // 快速記錄：順手記下已付的訂金，進度也跟著推到「已付訂金」
        const paidNow = Number(fd.get('paidNow')) || 0;
        if (paidNow > 0) {
          target.payments.push({ id: uid(), label: '訂金', amount: paidNow, method: '', date: M.today(), status: 'paid', proof: null, source: '', account: '', payer: '', note: '' });
          const ds = M.depositStage(S.db);
          const fl = M.stagesFor(S.db, target);
          if (ds && fl.indexOf(ds) > fl.findIndex((x) => x.id === target.stageId)) target.stageId = ds.id;
        }
        // 補登以前的委託：剩下的款項記成已收、直接結案（日期用死線或接單日）
        if (fd.get('doneAll')) {
          const when = target.deadline || target.startDate || M.today();
          const rest = M.unpaid(target);
          if (rest > 0) target.payments.push({ id: uid(), label: paidNow > 0 ? '尾款' : '全額', amount: rest, method: '', date: when, status: 'paid', proof: null, source: '', account: '', payer: '', note: '' });
          if (paidNow > 0) target.payments[0].date = target.startDate || when;
          const last = M.stagesFor(S.db, target).filter((x) => x.done).pop() || set.stages.filter((x) => x.done).pop(); if (last) target.stageId = last.id;
          target.closed = true; target.closedAt = when; target.deliveredAt = when;
        }
        S.db.commissions.push(target);
      }
      touch(target);
      S.modal = null;
      await commit(isNew ? '已建立委託' : '已儲存');
      if (more) { formCommission(null, clientId); toast(`已建立「${target.title}」，可以接著記下一筆`); return false; }
      if (isNew) { S.cEdit = target.id; go(`#/c/${target.id}`); } // 剛建立的委託通常還要補資料，直接進編輯
    }
  });
}

const PLATFORMS = ['X', 'Facebook', 'Instagram', 'Threads', 'Bluesky', '噗浪', 'Twitch', 'YouTube', 'Pixiv', 'Discord', '網站', '其他'];
const CONTACTS = ['Discord', 'LINE', 'Email', 'X 私訊', 'FB 私訊', 'IG 私訊', 'Telegram', '電話', '其他'];

// 對方的身分：決定放在哪個名冊
function groupPick(g) {
  return `<div class="f full"><span>對方的身分</span><div class="row" style="gap:16px">
    <label class="chk"><input type="radio" name="group" value="" ${g === 'friend' ? '' : 'checked'}> 委託人（放進委託人名冊）</label>
    <label class="chk"><input type="radio" name="group" value="friend" ${g === 'friend' ? 'checked' : ''}> 同好（放進同好名冊）</label></div></div>`;
}
function formClient(cl, group) {
  const isNew = !cl;
  cl = cl || { group: group === 'friend' ? 'friend' : '', name: '', nickname: '', tags: [], socials: [], contacts: [], replyTime: '', notes: '', queueUrl: '', priceUrl: '', terms: '', payMethods: [], openStatus: '' };
  const pmText = (cl.payMethods || []).map((x) => [x.label, x.detail].filter(Boolean).join('｜')).join('\n');
  const socials = cl.socials.length ? cl.socials : [{ platform: 'X', url: '' }, { platform: 'Facebook', url: '' }];
  const contacts = cl.contacts.length ? cl.contacts : [{ type: 'Discord', value: '', primary: true }];
  const sRow = (s) => `<div class="subrow"><select name="sp">${optListT(PLATFORMS, s.platform)}</select><input type="text" name="su" value="${esc(s.url)}" placeholder="網址或帳號"><button type="button" class="btn sm ghost" data-rmrow aria-label="移除">×</button></div>`;
  const cRow = (x, i) => `<div class="subrow" style="grid-template-columns:140px 1fr 70px 36px"><select name="ct">${optListT(CONTACTS, x.type)}</select><input type="text" name="cv" value="${esc(x.value)}" placeholder="帳號、ID 或信箱">
    <label class="chk sub"><input type="radio" name="cprimary" value="${i}" ${x.primary ? 'checked' : ''}> 主要</label><button type="button" class="btn sm ghost" data-rmrow aria-label="移除">×</button></div>`;
  const fr = isFriend(cl);
  openModal(`<h2>${isNew ? (fr ? '新增同好' : '新增委託人') : (fr ? '編輯同好' : '編輯委託人')}</h2>
  <form class="fgrid mt">
    ${groupPick(cl.group)}
    <label class="f">姓名<input type="text" name="name" value="${esc(cl.name)}"></label>
    <label class="f">暱稱<input type="text" name="nickname" value="${esc(cl.nickname)}"></label>
    <label class="f full">標籤（用逗號分隔）<input type="text" name="tags" value="${esc(cl.tags.join(', '))}" placeholder="例：回頭客, 付款準時, VTuber">
      ${allTags().length ? `<span class="row" style="gap:6px;margin-top:4px">${allTags().slice(0, 12).map(([t]) => `<button type="button" class="tchip sm" data-tagpick="${esc(t)}">#${esc(t)}</button>`).join('')}</span>` : ''}</label>
    <div class="f full"><span>社群連結</span><div data-rows="s">${socials.map(sRow).join('')}</div><button type="button" class="btn sm" data-addrow="s" style="width:max-content">＋ 新增社群</button></div>
    <div class="f full"><span>聯繫管道</span><div data-rows="c">${contacts.map(cRow).join('')}</div><button type="button" class="btn sm" data-addrow="c" style="width:max-content">＋ 新增聯繫方式</button></div>
    <label class="f full">回覆時段<input type="text" name="replyTime" value="${esc(cl.replyTime)}" placeholder="例：平日晚上"></label>
    ${CLIENT() ? `<label class="f">接單狀態<select name="openStatus"><option value="">（未填）</option>${optListT(['開放接單', '暫停接單', '只接熟客'], cl.openStatus || '')}</select></label><span></span>
    <label class="f">排單頁網址<input type="url" name="queueUrl" value="${esc(cl.queueUrl)}" placeholder="https://"></label>
    <label class="f">價目表網址<input type="url" name="priceUrl" value="${esc(cl.priceUrl)}" placeholder="https://"></label>
    <label class="f full">委託須知<textarea name="terms" placeholder="例：訂金 50%，草稿後不退款；修改 3 次內免費">${esc(cl.terms)}</textarea></label>
    <label class="f full">繪師的收款方式（一行一個，第一行是主要；「｜」後面可寫說明）<textarea name="payMethods" placeholder="郵局轉帳 末五碼 12345｜戶名 王小明&#10;VGen">${esc(pmText)}</textarea><span class="hint">建議只寫銀行和末五碼，不要存完整帳號。</span></label>` : ''}
    <label class="f full">私人備註（喜好、雷點、注意事項，不會出現在公開排單和表格）<textarea name="notes">${esc(cl.notes)}</textarea></label>
    <div class="foot full"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">${isNew ? '建立' : '儲存'}</button></div>
  </form>`, {
    onOpen: (root) => {
      root.addEventListener('click', (e) => {
        const rm = e.target.closest('[data-rmrow]'); if (rm) { rm.parentElement.remove(); return; }
        const add = e.target.closest('[data-addrow]');
        if (add) {
          const box = root.querySelector(`[data-rows="${add.dataset.addrow}"]`);
          box.insertAdjacentHTML('beforeend', tr(add.dataset.addrow === 's' ? sRow({ platform: 'X', url: '' }) : cRow({ type: 'Discord', value: '' }, box.children.length)));
          box.querySelectorAll('input[name=cprimary]').forEach((r, i) => { r.value = i; });
        }
      });
    },
    onSubmit: async (fd, form) => {
      const sp = fd.getAll('sp'), su = fd.getAll('su'), ct = fd.getAll('ct'), cv = fd.getAll('cv');
      const pri = Number(fd.get('cprimary') ?? 0);
      const normUrl = (p, u) => {
        u = u.trim(); if (!u) return '';
        if (/^https?:\/\//i.test(u)) return u;
        const h = u.replace(/^@/, '');
        const map = { X: 'https://x.com/', Instagram: 'https://instagram.com/', Threads: 'https://threads.net/@', Twitch: 'https://twitch.tv/', 噗浪: 'https://plurk.com/', Facebook: 'https://facebook.com/', Bluesky: 'https://bsky.app/profile/' };
        if (map[p] && !h.includes('.')) return map[p] + h;
        return /\./.test(h) ? 'https://' + h.replace(/^\/+/, '') : (map[p] ? map[p] + h : u);
      };
      const data = {
        name: String(fd.get('name') || '').trim(), nickname: String(fd.get('nickname') || '').trim(),
        tags: String(fd.get('tags') || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean),
        socials: sp.map((p, i) => ({ platform: p, url: normUrl(p, su[i] || '') })).filter((s) => s.url),
        contacts: ct.map((t, i) => ({ type: t, value: String(cv[i] || '').trim(), primary: i === pri })).filter((x) => x.value),
        replyTime: fd.get('replyTime') || '', notes: fd.get('notes') || '',
        group: fd.get('group') === 'friend' ? 'friend' : ''
      };
      if (CLIENT()) {
        Object.assign(data, {
          openStatus: fd.get('openStatus') || '', queueUrl: String(fd.get('queueUrl') || '').trim(), priceUrl: String(fd.get('priceUrl') || '').trim(), terms: fd.get('terms') || '',
          payMethods: String(fd.get('payMethods') || '').split(/\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const [label, ...rest] = l.split('｜'); return { label: label.trim(), detail: rest.join('｜').trim() }; })
        });
      }
      if (!data.name && !data.nickname) { toast('姓名或暱稱至少填一個'); return false; }
      if (data.contacts.length && !data.contacts.some((x) => x.primary)) data.contacts[0].primary = true;
      let target = cl;
      if (isNew) { target = { id: uid(), refs: [], refItems: [], logs: [], createdAt: M.today() }; S.db.clients.push(target); }
      Object.assign(target, data);
      S.modal = null;
      const moved = !isNew && isFriend(cl) !== (data.group === 'friend');
      await commit(isNew ? (data.group ? '已建立同好' : '已建立委託人') : moved ? (data.group ? '已移到同好名冊' : '已移到委託人名冊') : '已儲存');
      if (isNew) go(`#/client/${target.id}`); else if (moved) render();
    }
  });
}

const PAY_LABELS = () => S.db.settings.payLabels || [];
const PAY_METHODS = () => S.db.settings.payMethods || [];
const isExtraLabel = (l) => M.EXTRA_LABELS.includes(String(l || '').trim());
// 單筆委託的合委分攤
function collabPanel(c, price) {
  const list = (c.collab || []).filter((x) => x.name || x.amount); if (!list.length) return '';
  const out = M.collabOut(c), main = CLIENT() ? '我' : nickOf(clientOf(c) || {}) || '委託人';
  return `<div class="cbbox mt"><div class="between"><b>合委分攤</b><button class="btn sm ghost" data-act="editC" data-id="${c.id}">編輯</button></div>
    <table class="t" style="margin-top:4px"><tbody>
      <tr><td>${esc(main)}${CLIENT() ? '' : '（主委託人）'}</td><td>${money(price - out)}</td><td class="sub"></td></tr>
      ${list.map((x) => `<tr><td>${x.clientId && client(x.clientId) ? `<a href="#/client/${x.clientId}">${esc(x.name)}</a>` : esc(x.name || '—')}</td><td>${money(x.amount)}</td><td class="sub" style="font-size:12px">${esc(x.note)}</td></tr>`).join('')}
    </tbody></table>${out > price ? '<div class="hint badc">其他人分攤的合計比總價還多，請檢查金額。</div>' : ''}</div>`;
}
// ───────── 外幣換算（臺灣銀行牌告）與 PayPal 手續費 ─────────
const FX_SYM = { TWD: 'NT$', USD: 'US$', JPY: '¥', CNY: 'CN¥', EUR: '€', GBP: '£', HKD: 'HK$', AUD: 'A$', CAD: 'C$', SGD: 'S$', KRW: '₩', THB: '฿', MYR: 'RM', NZD: 'NZ$', CHF: 'CHF', SEK: 'kr', PHP: '₱', IDR: 'Rp', VND: '₫', ZAR: 'R' };
const fxNum = (n, cur) => (['JPY', 'KRW', 'IDR', 'VND'].includes(cur) ? Math.round(n).toLocaleString() : (Math.round(n * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fxMoney = (n, cur) => `${FX_SYM[cur] || cur} ${fxNum(n, cur)}`;
// 匯率來源：臺銀牌告，或臺銀抓不到時用的國際參考匯率（fxAt 以「國際參考 」開頭）
const fxIntl = (at) => /^國際參考\s*/.test(String(at || ''));
const fxAtDate = (at) => String(at || '').replace(/^國際參考\s*/, '');
const fxSrc = (at, short) => fxIntl(at) ? `${I18N.L(short ? '國際參考' : '國際參考匯率（中間價，不是臺銀牌告）')} ${fxAtDate(at)}` : `${I18N.L(short ? '臺銀' : '臺灣銀行牌告')} ${at || ''}`;
// 收付款清單上的小字：外幣原額、匯率、手續費
function fxLine(p) {
  const bits = [];
  if (p.currency && p.currency !== 'TWD' && p.fxAmount) bits.push(`${fxMoney(p.fxAmount, p.currency)} × ${p.fxRate}${p.fxAt ? `（${esc(fxSrc(p.fxAt, true))}）` : ''}`);
  if (p.fee) bits.push(`${I18N.L('PayPal 手續費')} ${p.feeFx && p.currency !== 'TWD' ? fxMoney(p.feeFx, p.currency) + ' ≈ ' : ''}${money(p.fee)}${p.net ? `｜${I18N.L('實收約')} ${money(p.net)}` : ''}`);
  return bits.length ? `<div class="sub" style="font-size:12px">${bits.join('｜')}</div>` : '';
}
function fxBox(p) {
  const cur = p.currency || 'TWD', kind = p.fxKind || (CLIENT() ? 'spotSell' : 'spotBuy');
  const cfg = M.paypalCfg(S.db.settings);
  return `<div class="f full fxbox" data-q>
    <span>幣別</span>
    <div class="seg fxseg" role="group" aria-label="幣別">${['TWD', ...M.fxCurs(S.db.settings, cur)].map((c) => `<button type="button" data-fxcur="${c}" class="${c === cur ? 'on' : ''}" aria-pressed="${c === cur}">${escT(M.FX_NAMES[c])}</button>`).join('')}</div>
    <input type="hidden" name="currency" value="${cur}">
    <div class="fxrow" data-fxrow ${cur === 'TWD' ? 'hidden' : ''}>
      <label class="f">外幣金額<input type="number" min="0" step="any" name="fxAmount" value="${esc(p.fxAmount || '')}" placeholder="例：100"></label>
      <label class="f">匯率（1 外幣＝幾元台幣）<span class="row" style="flex-wrap:nowrap;gap:6px"><select name="fxKind" aria-label="匯率種類">${M.FX_KINDS.map(([k, n]) => `<option value="${k}"${k === kind ? ' selected' : ''}>${escT(n)}</option>`).join('')}</select><input type="number" min="0" step="any" name="fxRate" value="${esc(p.fxRate || '')}" aria-label="匯率" style="min-width:90px"><button type="button" class="btn sm" data-fxget>${escT('抓臺銀匯率')}</button></span></label>
      <input type="hidden" name="fxAt" value="${esc(p.fxAt || '')}">
      <span class="hint" data-fxinfo>${p.fxAt ? esc(fxSrc(p.fxAt)) : escT('會自動抓臺灣銀行今天的牌告匯率，也可以自己改。收外幣用「即期買入」，付外幣用「即期賣出」。')}</span>
    </div>
    ${CLIENT() ? '' : `<div class="fxpp" data-ppbox hidden>
      <label class="chk"><input type="checkbox" name="ppFee" ${p.fee || p.fee == null ? 'checked' : ''}> ${escT('計算 PayPal 手續費')}（${cfg.pct}% ＋ ${escT('固定費')}）</label>
      <label class="chk"><input type="checkbox" name="ppConv" ${p.ppConv === false ? '' : 'checked'}> ${escT('在 PayPal 換成台幣（多扣約')} ${cfg.conv}% ${escT('匯差')}）</label>
      <div class="hint" data-ppcalc></div>
    </div>`}
  </div>`;
}
function fxBind(root, f) {
  const q = (n) => f.querySelector(`[name=${n}]`);
  const curEl = q('currency'), row = root.querySelector('[data-fxrow]'), info = root.querySelector('[data-fxinfo]'), pp = root.querySelector('[data-ppbox]');
  let rates = null, touchedRate = !!(q('fxRate') && q('fxRate').value);
  const fill = () => {
    const cur = curEl.value, k = q('fxKind').value;
    if (cur === 'TWD' || !rates || !rates.rates[cur]) return;
    const v = rates.rates[cur][k] || rates.rates[cur][k.startsWith('cash') ? k.replace('cash', 'spot') : k.replace('spot', 'cash')] || 0;
    if (v) { q('fxRate').value = v; q('fxAt').value = rates.at || M.today(); info.textContent = fxIntl(rates.at) ? `${I18N.L('臺灣銀行暫時抓不到，先用國際參考匯率（中間價，沒有分買入賣出）')} ${fxAtDate(rates.at)}｜${I18N.L('可以自己改')}` : `${fxSrc(rates.at)}｜${I18N.L(M.FX_KINDS.find((x) => x[0] === k)[1])}`; }
  };
  const get = async (force) => {
    const b = root.querySelector('[data-fxget]'); if (!api.fxRates) { info.textContent = I18N.L('這個版本不能抓匯率，請自己填'); return; }
    b.disabled = true; info.textContent = I18N.L('正在抓臺灣銀行匯率…');
    const r = await api.fxRates(force).catch((e) => ({ ok: false, error: e.message }));
    b.disabled = false;
    if (r && r.ok) { rates = r; touchedRate = false; fill(); calc(); } else info.textContent = I18N.L((r && r.error) || '臺灣銀行匯率暫時抓不到，可以自己填匯率');
  };
  const calc = () => {
    const cur = curEl.value, fxA = Number(q('fxAmount').value) || 0, rate = Number(q('fxRate').value) || 0;
    if (cur !== 'TWD' && fxA && rate) q('amount').value = Math.round(fxA * rate);
    if (!pp) return;
    const on = M.isPaypal(q('method').value); pp.hidden = !on; if (!on) return;
    const cfg = M.paypalCfg(S.db.settings), out = pp.querySelector('[data-ppcalc]');
    q('ppConv').closest('label').hidden = cur === 'TWD';
    if (!q('ppFee').checked) { out.textContent = ''; return; }
    const gross = cur === 'TWD' ? Number(q('amount').value) || 0 : fxA;
    const fee = M.paypalFee(gross, cur, cfg);
    if (!gross) { out.textContent = I18N.L('填好金額就會算手續費'); return; }
    const feeTw = cur === 'TWD' ? Math.round(fee) : Math.round(fee * rate);
    const net = cur === 'TWD' ? gross - fee : Math.round((gross - fee) * rate * (q('ppConv').checked ? 1 - cfg.conv / 100 : 1));
    out.innerHTML = `${escT('手續費')} ${fxMoney(fee, cur)}${cur === 'TWD' ? '' : ` ≈ ${money(feeTw)}`}｜<b>${escT('實收約')} ${money(net)}</b>${cfg.fixed[cur] ? '' : `<br>${escT('PayPal 沒有公布這個幣別的固定費，只算百分比；可以到「設定 › PayPal 手續費」補上。')}`}`;
  };
  root.querySelectorAll('[data-fxcur]').forEach((b) => b.addEventListener('click', () => {
    curEl.value = b.dataset.fxcur;
    root.querySelectorAll('[data-fxcur]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    row.hidden = curEl.value === 'TWD';
    if (curEl.value !== 'TWD') { if (rates) fill(); else get(false); }
    calc();
  }));
  root.querySelector('[data-fxget]').addEventListener('click', () => get(true));
  q('fxKind').addEventListener('change', () => { if (rates) fill(); else get(false); calc(); });
  q('fxRate').addEventListener('input', () => { touchedRate = true; q('fxAt').value = ''; info.textContent = I18N.L('自己填的匯率'); calc(); });
  ['fxAmount', 'method', 'amount'].forEach((n) => q(n).addEventListener('input', calc));
  if (pp) pp.addEventListener('change', calc);
  if (curEl.value !== 'TWD' && !touchedRate) get(false);
  calc();
  return { calc };
}
// 存檔時從表單拿外幣與手續費資料
function fxData(fd) {
  const cur = fd.get('currency') || 'TWD', o = { currency: cur, fxAmount: 0, fxRate: 0, fxKind: '', fxAt: '', fee: 0, feeFx: 0, net: 0, ppConv: true };
  if (cur !== 'TWD') Object.assign(o, { fxAmount: Number(fd.get('fxAmount')) || 0, fxRate: Number(fd.get('fxRate')) || 0, fxKind: fd.get('fxKind') || '', fxAt: fd.get('fxAt') || '' });
  if (!CLIENT() && M.isPaypal(fd.get('method')) && fd.get('ppFee') === 'on') {
    const cfg = M.paypalCfg(S.db.settings), gross = cur === 'TWD' ? Number(fd.get('amount')) || 0 : o.fxAmount;
    const fee = M.paypalFee(gross, cur, cfg), conv = cur !== 'TWD' && fd.get('ppConv') === 'on';
    o.feeFx = cur === 'TWD' ? 0 : fee; o.ppConv = conv;
    o.fee = cur === 'TWD' ? Math.round(fee) : Math.round(fee * o.fxRate);
    o.net = cur === 'TWD' ? Math.round(gross - fee) : Math.round((gross - fee) * o.fxRate * (conv ? 1 - cfg.conv / 100 : 1));
  }
  if (cur === 'TWD') delete o.ppConv;
  return o;
}
function formPayment(c, p) {
  const isNew = !p;
  const unpaidNow = M.unpaid(c);
  const lastP = c.payments[c.payments.length - 1];
  p = p || { label: c.payments.length ? '尾款' : '訂金', amount: c.payments.length ? unpaidNow : Math.round((Number(c.price) || 0) / 2), method: lastP ? lastP.method : (PAY_METHODS()[0] || ''), status: 'paid', date: M.today(), proof: null,
    source: lastP ? lastP.source : '', account: lastP ? lastP.account : (S.db.settings.payAccounts[0] || {}).id || '', payer: lastP ? lastP.payer : '', note: '' };
  let proof = p.proof;
  // 委託者帳：繪師的收款方式帶進「付到繪師的哪個帳戶」；也有快速／完整兩種輸入
  const artist = CLIENT() ? clientOf(c) : null;
  const artistPay = artist ? artist.payMethods.filter((x) => x.label).map((x) => x.label) : [];
  if (CLIENT() && isNew && !p.payer && artistPay[0]) p.payer = artistPay[0];
  const canQuick = CLIENT() && isNew;
  const quick = canQuick && S.db.settings.entryMode !== 'full';
  openModal(`<h2>${isNew ? '記一筆收款' : '編輯收款'}｜${esc(c.title)}</h2>
  ${canQuick ? `<div class="seg mt" role="group" aria-label="輸入方式"><button type="button" data-entry="quick" aria-pressed="${quick}" class="${quick ? 'on' : ''}">快速記錄</button><button type="button" data-entry="full" aria-pressed="${!quick}" class="${quick ? '' : 'on'}">完整</button></div>` : ''}
  <form class="fgrid mt ${quick ? 'qmode' : ''}">
    <label class="f" data-q>款項<input type="text" name="label" value="${esc(p.label)}" list="pl-dl"><datalist id="pl-dl">${PAY_LABELS().map((x) => `<option value="${esc(x)}">`).join('')}</datalist></label>
    <label class="f" data-q>金額（台幣）<input type="number" min="0" name="amount" value="${esc(p.amount)}" required></label>
    ${fxBox(p)}
    <div class="f full payquick" data-q>${PAY_LABELS().map((x) => `<button type="button" class="tchip sm" data-plpick="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <label class="chk full" data-q><input type="checkbox" name="extra" ${p.extra ? 'checked' : ''}> 額外加收（小費、修圖費等）：金額加到總額，不從報價裡扣</label>
    ${isNew ? `<div class="f full" data-q><div class="col" style="gap:6px" data-xrows></div><button type="button" class="btn sm" data-addx style="align-self:flex-start">＋ 同時再加一筆（小費、修圖費…）</button></div>` : ''}
    <label class="f">${CLIENT() ? '給款方式' : '收款方式'}<input type="text" name="method" value="${esc(p.method)}" list="pm-dl"><datalist id="pm-dl">${PAY_METHODS().map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <span class="payquick">${PAY_METHODS().map((x) => `<button type="button" class="tchip sm" data-pmpick="${esc(x)}">${esc(x)}</button>`).join('')}</span></label>
    <label class="f" data-q>日期<input type="date" name="date" value="${esc(p.date)}"></label>
    <label class="f" data-q>狀態<select name="status"><option value="paid"${p.status === 'paid' ? ' selected' : ''}>已收</option><option value="pending"${p.status !== 'paid' ? ' selected' : ''}>未收（預計收款）</option></select></label>
    <label class="f">款項來源<input type="text" name="source" value="${esc(p.source)}" list="ps-dl" placeholder="例：委託人本人、代付、Skeb"><datalist id="ps-dl">${S.db.settings.paySources.map((x) => `<option value="${esc(x)}">`).join('')}</datalist></label>
    <label class="f">收款帳戶<select name="account"><option value="">（未指定）</option>${S.db.settings.payAccounts.map((a) => `<option value="${a.id}"${a.id === p.account ? ' selected' : ''}>${esc(a.label)}</option>`).join('')}</select>
      ${S.db.settings.payAccounts.length ? '' : '<span class="hint">到「設定與備份 › 收款帳戶」新增後就能選</span>'}</label>
    <label class="f">付款人／轉帳後五碼<input type="text" name="payer" value="${esc(p.payer)}" list="payer-dl" placeholder="${CLIENT() ? '例：郵局 末五碼 12345（繪師資料卡填了就能直接選）' : '對帳用，例：王小明、末五碼 12345'}"><datalist id="payer-dl">${artistPay.map((x) => `<option value="${esc(x)}">`).join('')}</datalist></label>
    <div class="f"><span>匯款截圖</span><div class="row"><button type="button" class="btn sm" data-pickproof>選擇圖片</button><span class="sub" data-proofname>${escT(proof ? proof.name : '未附')}</span></div></div>
    <label class="f full">備註<textarea name="note" placeholder="例：分兩次匯、平台手續費 10%、對方用公司名義付款">${esc(p.note)}</textarea></label>
    <div class="foot full">${!isNew ? '<button type="button" class="btn danger" data-delpay style="margin-right:auto">刪除這筆</button>' : ''}<button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">儲存</button></div>
  </form>`, {
    onOpen: (root) => {
      const f = root.querySelector('form');
      root.querySelectorAll('[data-entry]').forEach((b) => b.addEventListener('click', () => {
        const q = b.dataset.entry === 'quick';
        f.classList.toggle('qmode', q);
        root.querySelectorAll('[data-entry]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
        S.db.settings.entryMode = q ? 'quick' : 'full';
      }));
      // 款項：點泡泡直接填；小費、修圖費這類自動勾「額外加收」
      const lab = f.querySelector('[name=label]'), xchk = f.querySelector('[name=extra]');
      const syncX = () => { if (isExtraLabel(lab.value)) xchk.checked = true; };
      lab.addEventListener('change', syncX);
      root.querySelectorAll('[data-pmpick]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); f.querySelector('[name=method]').value = b.dataset.pmpick; fx.calc(); }));
      const fx = fxBind(root, f);
      root.querySelectorAll('[data-plpick]').forEach((b) => b.addEventListener('click', () => { lab.value = b.dataset.plpick; xchk.checked = isExtraLabel(lab.value); }));
      const addx = root.querySelector('[data-addx]');
      if (addx) addx.addEventListener('click', () => {
        const row = document.createElement('div'); row.className = 'row xrow'; row.style.flexWrap = 'nowrap';
        row.innerHTML = tr(`<input type="text" name="xlabel" list="pl-dl" value="${esc(PAY_LABELS().find(isExtraLabel) || '小費')}" aria-label="款項" style="flex:1"><input type="number" min="0" name="xamount" placeholder="金額" aria-label="金額" style="flex:1"><button type="button" class="btn sm ghost danger" aria-label="移除這筆">×</button>`);
        row.querySelector('button').addEventListener('click', () => row.remove());
        root.querySelector('[data-xrows]').appendChild(row); row.querySelector('[name=xamount]').focus();
      });
      root.querySelector('[data-pickproof]').addEventListener('click', async () => {
        const r = await api.pickFiles('proof', { images: true, single: true });
        if (r[0]) { proof = r[0]; root.querySelector('[data-proofname]').textContent = proof.name; }
      });
      const del = root.querySelector('[data-delpay]');
      if (del) del.addEventListener('click', async () => {
        c.payments = c.payments.filter((x) => x.id !== p.id); touch(c);
        S.modal = null; closeModal(); await commit('已刪除');
      });
    },
    onSubmit: async (fd) => {
      const data = {
        label: fd.get('label') || '款項', amount: Number(fd.get('amount')) || 0, method: fd.get('method') || '', date: fd.get('date') || '', status: fd.get('status'), proof,
        source: String(fd.get('source') || '').trim(), account: fd.get('account') || '', payer: String(fd.get('payer') || '').trim(), note: fd.get('note') || '',
        extra: fd.get('extra') === 'on', ...fxData(fd)
      };
      // 同時加的其他款項：共用日期、方式、狀態、來源、帳戶
      const xl = fd.getAll('xlabel'), xa = fd.getAll('xamount');
      const more = xl.map((l, i) => ({ label: String(l || '').trim() || '額外', amount: Number(xa[i]) || 0 })).filter((x) => x.amount > 0);
      for (const st of [['payLabels', [data.label, ...more.map((x) => x.label)]], ['payMethods', [data.method]]]) for (const v of st[1]) { const t = String(v || '').trim(); if (t && t !== '款項' && !S.db.settings[st[0]].includes(t)) S.db.settings[st[0]].push(t); }
      if (data.source && !S.db.settings.paySources.includes(data.source)) S.db.settings.paySources.push(data.source);
      if (isNew) c.payments.push({ id: uid(), ...data }); else Object.assign(p, data);
      if (isNew) for (const x of more) c.payments.push({ id: uid(), ...data, ...x, proof: null, note: '', extra: true, currency: 'TWD', fxAmount: 0, fxRate: 0, fxKind: '', fxAt: '', fee: 0, feeFx: 0, net: 0 });
      touch(c);
      S.modal = null;
      await commit('已記錄收款');
      const cid = c.id, paidNow = data.status === 'paid';
      setTimeout(() => afterPayment(cid, paidNow), 0);
    }
  });
}

// 圖片同步：經過使用者自己的雲端硬碟（ArtistLedger 備份）
const IMG_SYNC_TIP = '這支手機加的圖片會自動傳到你的 Google 雲端硬碟，電腦同步時會自動下載。要在手機看到電腦裡的圖片，請在電腦版「設定與備份 › 備份」按「＋ Google 雲端」。';
const IMG_MSG = {
  nobackup: '雲端備份裡還沒有圖片。請在電腦版「設定與備份 › 備份」按「＋ Google 雲端」，備份完成後，手機就會自動下載圖片。',
  notyet: '有些圖片雲端還沒有：可能是加圖片的那支手機還沒上傳完，或電腦還沒備份到 Google 雲端。之後會自動再試。',
  big: '有圖片超過 30 MB，沒有自動同步。',
  error: '圖片同步失敗',
  ok: '圖片都同步好了。'
};
function imgPanel() {
  const x = WEB() ? (api.imageState ? api.imageState() : null) : S.imgState;
  if (!x || !(WEB() || scriptUrl())) return '';
  const msg = x.running ? `${escT('正在同步圖片…')} ${x.sent ? `↑ ${x.sent}　` : ''}${x.got ? `↓ ${x.got}` : ''}`
    : x.status ? escT(IMG_MSG[x.status] || '') + (x.status === 'error' && x.error ? `：${escT(x.error)}` : '')
      : escT(WEB() ? '同步完成後，這支手機加的圖片會自動上傳，缺的圖片會自動下載。' : '同步完成後，會自動下載手機加的圖片。');
  return `<div class="infobox col" style="gap:6px"><b>${escT('圖片')}</b><span class="sub" style="font-size:13px">${msg}</span><button class="btn sm" data-act="pullImages" style="width:max-content" ${x.running || !scriptUrl() ? 'disabled' : ''}>${escT('立即同步圖片')}</button></div>`;
}
// 版本更新：一鍵下載並更新（電腦版）
function updButtons(L) {
  const u = S.upd || {};
  if (!u.can || !u.can.ok) return '';
  if (u.ver === L.version) return `<button class="btn pri sm" data-act="updRestart">立即重新開啟並更新</button>`;
  return `<button class="btn pri sm" data-act="updDownload" ${u.busy ? 'disabled' : ''}>${u.busy ? I18N.L(`下載中… ${u.progress || 0}%`) : escT('下載並更新')}</button>`;
}
function updNote() {
  const u = S.upd || {};
  if (u.error) return `<div class="badc mt">${escT(u.error)}</div>`;
  if (u.can && !u.can.ok && u.can.why) return `<div class="hint mt">${escT(u.can.why)}</div>`;
  if (u.ver) return `<div class="hint mt">${escT('新版本已下載好。關閉程式後會自動換成新版，也可以按「立即重新開啟並更新」。')}</div>`;
  return '';
}
function setupWizard() {
  const set = S.db.settings;
  openModal(`<div class="seg" role="group" aria-label="語言 Language" style="max-width:440px;margin-bottom:10px">${Object.entries(LANGS).map(([k, v]) => `<button type="button" data-wz="lang" data-v="${k}" class="${langPref() === k ? 'on' : ''}" aria-pressed="${langPref() === k}">${esc(v)}</button>`).join('')}</div>
  <h2>歡迎使用繪師委託帳本</h2>
  <p class="sub" style="line-height:1.7">先花一分鐘設定幾個項目，之後都可以在「設定與備份」修改。</p>
  <form class="col mt" style="gap:16px">
    <div class="f"><span>你主要用來記什麼？（兩本帳分開存，之後隨時可以在左上角切換）</span>
      <label class="chk"><input type="radio" name="book" value="artist" ${BOOK() === 'artist' ? 'checked' : ''}> 我是繪師：記錄接到的委託、收款、死線</label>
      <label class="chk"><input type="radio" name="book" value="client" ${BOOK() === 'client' ? 'checked' : ''}> 我是委託者：記錄我委託繪師的進度、付款、交稿日</label></div>
    <label class="f" data-wz-artist>繪師名稱（公開排單的標題）<input type="text" name="artistName" value="${esc(set.artistName)}" placeholder="你的名字"></label>
    ${WEB() ? '' : `<div class="f"><span>備份位置（強烈建議）</span>
      <span class="hint">選 Google 雲端硬碟電腦版的資料夾或外接硬碟，資料、圖片和繪圖原檔都會自動備份過去，電腦壞掉也救得回來。</span>
      <div class="row"><button type="button" class="btn sm" data-wz="backup">選擇備份資料夾</button><span class="sub" data-wz-bk>${set.backupFolders.length ? `已設定 ${set.backupFolders.length} 個` : '尚未設定'}</span></div></div>`}
    <label class="f">收款帳戶（選填）<input type="text" name="account" placeholder="例：中信 末五碼 12345（不要填完整帳號）"></label>
    ${WEB() ? '' : `<label class="chk" data-wz-artist><input type="checkbox" name="autostart" ${set.autostart ? 'checked' : ''}> 開機時自動開啟桌面小工具</label>`}
    <p class="hint" style="margin:0">價目表、Google 同步和公開排單網頁，之後可以在「設定與備份」與「Google 同步」頁設定。</p>
    <div class="foot"><button type="button" class="btn" data-wz="later">稍後再說</button><button class="btn pri" type="submit">完成</button></div>
  </form>`, {
    onOpen: (root) => {
      const showArtist = () => { const v = (root.querySelector('input[name=book]:checked') || {}).value; root.querySelectorAll('[data-wz-artist]').forEach((x) => { x.hidden = v === 'client'; }); };
      root.querySelectorAll('input[name=book]').forEach((r) => r.addEventListener('change', showArtist)); showArtist();
      root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-wz]'); if (!b) return;
      if (b.dataset.wz === 'lang') { await setLangUi(b.dataset.v, true); S.modal = null; setupWizard(); return; }
      if (b.dataset.wz === 'backup') {
        const r = await api.addBackupFolder();
        if (r && r.error) toast(r.error);
        else if (r) {
          const fresh = await api.getDb();
          S.db.settings.backupFolders = fresh.settings.backupFolders;
          root.querySelector('[data-wz-bk]').textContent = tr(`已設定 ${S.db.settings.backupFolders.length} 個`);
        }
      }
      if (b.dataset.wz === 'later') {
        S.db.settings.setupDone = true; S.modal = null; closeModal();
        await commit('之後可以在「設定與備份」重新執行首次設定');
      }
    });
    },
    onSubmit: async (fd) => {
      const want = fd.get('book') || BOOK();
      if (want !== BOOK()) {
        // 選了另一本帳：兩本帳都標記完成，切過去
        S.db.settings.setupDone = true; await commit();
        await switchBook(want, true);
      }
      const st = S.db.settings;
      st.artistName = String(fd.get('artistName') || '').trim();
      const acc = String(fd.get('account') || '').trim();
      if (acc && !st.payAccounts.some((a) => a.label === acc)) st.payAccounts.push({ id: 'acc_' + uid().slice(0, 8), label: acc, detail: '' });
      const auto = !!fd.get('autostart');
      st.autostart = auto;
      st.setupDone = true;
      S.modal = null;
      await commit(WEB() ? '設定完成。記得到「Google 同步」設定電腦與手機同步' : st.backupFolders.length ? '設定完成' : '設定完成。記得之後到「設定與備份」設定備份位置');
      if (!CLIENT()) await api.setAutostart(auto);
    }
  });
}

function pickCommission(title, then) {
  const list = S.db.commissions.filter((c) => !c.closed).sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
  if (!list.length) { toast('目前沒有進行中的委託'); return; }
  openModal(`<h2>${esc(title)}：選擇委託</h2><form class="col mt">
    <select name="cid" size="8" style="height:auto" required>${list.map((c, i) => `<option value="${c.id}"${i === 0 ? ' selected' : ''}>${esc(nickOf(clientOf(c)))}｜${esc(c.title)}（${esc(c.code)}）</option>`).join('')}</select>
    <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">下一步</button></div></form>`, {
    onSubmit: (fd) => { const c = comm(fd.get('cid')); S.modal = null; closeModal(); setTimeout(() => then(c), 0); return false; }
  });
}

function viewer(items, index) {
  let i = index;
  const draw = () => {
    const it = items[i];
    openModal(`<div class="between"><b>${esc(it.title || it.f.name)}</b><div class="row">
      <span class="sub" style="color:#aaa">${i + 1} / ${items.length}</span>
      <button class="btn sm" data-v="prev" ${i === 0 ? 'disabled' : ''}>←</button><button class="btn sm" data-v="next" ${i === items.length - 1 ? 'disabled' : ''}>→</button>
      ${isImg(it.f) ? `<button class="btn sm${it.f.nsfw ? ' danger' : ''}" data-v="nsfw" aria-pressed="${!!it.f.nsfw}">${it.f.nsfw ? 'NSFW ✓' : '標記 NSFW'}</button>` : ''}<button class="btn sm" data-v="open">用預設程式開啟</button><button class="btn sm" data-v="show">在資料夾中顯示</button><button class="btn sm" data-act="close">關閉</button></div></div>
      <div class="mt">${isImg(it.f) ? `<img src="${imgUrl(it.f.file)}" alt="${esc(it.f.name)}">` : `<div class="empty">這個檔案無法預覽：${esc(it.f.name)}</div>`}</div>
      ${it.note ? `<p style="color:#ddd;white-space:pre-wrap">${esc(it.note)}</p>` : ''}`, {
      cls: 'viewer wide',
      onOpen: (root) => root.querySelector('.modal').addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]'); if (!b) return;
        if (b.dataset.v === 'prev' && i > 0) { i--; draw(); }
        if (b.dataset.v === 'next' && i < items.length - 1) { i++; draw(); }
        if (b.dataset.v === 'nsfw') { it.f.nsfw = !it.f.nsfw; if (!it.f.nsfw) delete it.f.nsfw; commit(it.f.nsfw ? '已標記 NSFW' : '已取消 NSFW'); draw(); }
        if (b.dataset.v === 'open') api.openFile(it.f.file);
        if (b.dataset.v === 'show') api.showFile(it.f.file);
      })
    });
    S.modal.viewer = { prev: () => { if (i > 0) { i--; draw(); } }, next: () => { if (i < items.length - 1) { i++; draw(); } } };
  };
  draw();
}

// ───────── 動作 ─────────
async function switchBook(b, silent) {
  if (b === BOOK()) return;
  closeModal(true);
  await putChain; adopt(await api.switchBook(b), true);
  S.syncPreview = null;
  S.view = Object.assign(S.view, { q: '', type: '', payAccount: '', paySource: '', cmp: [], ctag: '', gtag: '' });
  // 切到另一本帳時不再跳首次設定（備份位置兩本帳共用）
  if (!S.db.settings.setupDone) { S.db.settings.setupDone = true; await saveDb(); }
  if (location.hash === '#/overview') render(); else location.hash = '#/overview';
  if (!silent) toast(b === 'client' ? '已切換到委託者帳：記錄你委託繪師的進度與付款' : '已切換到繪師帳：記錄你接的委託');
}

// 參考資料的網址與文字紀錄（圖片以外的參考：Pinterest、雲端資料夾、文字設定）
const isUrl = (t) => /^https?:\/\/\S+$/i.test(t);
function refItemsBlock(kind, owner, items) {
  const rows = (items || []).map((r) => {
    const body = PV() ? '<span class="sub">（隱私模式中不顯示）</span>'
      : r.url ? `<a href="#" data-act="ext" data-url="${esc(r.url)}">🔗 ${esc(r.title || r.url.replace(/^https?:\/\/(www\.)?/, ''))} ↗</a>`
        : `<div style="white-space:pre-wrap">${esc(r.text)}</div>`;
    return `<div class="refitem">${r.url ? '' : '<span class="ri-ico" aria-hidden="true">📝</span>'}<div style="flex:1;min-width:0;word-break:break-all">${body}${r.url && r.text && !PV() ? `<div class="sub" style="white-space:pre-wrap">${esc(r.text)}</div>` : ''}</div>
      <button class="btn sm ghost" data-act="delRefItem" data-kind="${kind}" data-owner="${owner}" data-rid="${r.id}" aria-label="刪除這筆參考">×</button></div>`;
  }).join('');
  return `<div class="refitems mt">${rows}</div>
  <form class="row mt" data-form="addRefItem" data-kind="${kind}" data-owner="${owner}" style="flex-wrap:nowrap;align-items:flex-start">
    <textarea name="v" rows="1" placeholder="貼上網址，或輸入文字說明（例：髮色 #3B2A4F、左眼有痣）" aria-label="新增網址或文字參考" style="flex:1;min-height:38px"></textarea>
    <button class="btn sm" type="submit">加入</button></form>`;
}
const refOwner = (kind, id) => (kind === 'client' ? client(id) : comm(id));

// ───────── 我的資料卡（可分享：圖片＋名片代碼）─────────
const ROLE_NAME = () => (CLIENT() ? '委託者' : '繪師');
function myProfile() {
  const set = S.db.settings;
  const p = Object.assign(Card.emptyProfile(), set.profile || {});
  if (!set.profile) { p.nickname = CLIENT() ? '' : (set.artistName || ''); p.types = CLIENT() ? [] : set.commissionTypes.slice(0, 6); }
  return p;
}
function vMyCard() {
  const p = myProfile(), role = CLIENT() ? 'client' : 'artist';
  const filled = !!(S.db.settings.profile && p.nickname);
  return `<div class="between"><h1>我的資料卡</h1><div class="row">
    <button class="btn" data-act="cardPull" title="${CLIENT() ? '把繪師帳「我的資料卡」的內容帶進來' : '把委託者帳「我的資料卡」的內容帶進來'}">${CLIENT() ? '從繪師帳帶入' : '從委託者帳帶入'}</button>
    <button class="btn" data-act="cardEdit">${filled ? '編輯資料卡' : '開始填寫'}</button>
    <button class="btn" data-act="cardCopy" ${filled ? '' : 'disabled'}>複製名片代碼</button>
    <button class="btn pri" data-act="cardImage" ${filled ? '' : 'disabled'}>${WEB() ? '分享／下載圖片' : '下載圖片'}</button></div></div>
  <p class="hint">做一張${ROLE_NAME()}資料卡傳給對方，${CLIENT() ? '繪師' : '委託人'}一看就知道怎麼聯絡你${CLIENT() ? '' : '、接哪些委託'}。圖片可以貼到社群或私訊；對方如果也用繪師委託帳本，到名冊按「貼上名片代碼」就會直接建立一張資料卡。</p>
  ${filled ? cardCodePanel(p) : ''}
  <div class="warnpanel mt" style="padding:10px 14px;line-height:1.7">資料卡會給別人看，<b>不要放完整銀行帳號、地址或電話</b>。收款方式只寫名稱（例：郵局轉帳、VGen），帳號等成交後再私下給。</div>
  <div class="mt cardprev-wrap">${filled ? (PV() ? '<div class="panel empty">隱私模式中不顯示資料卡預覽</div>' : `<div class="cardprev-box"><canvas id="cardprev" aria-label="資料卡預覽" role="img"></canvas></div>`) : `<div class="panel empty">還沒有填寫資料卡。按「開始填寫」，填好就能產生圖片和名片代碼。<br>${CLIENT() ? '繪師帳' : '委託者帳'}已經填過的話，可以按「${CLIENT() ? '從繪師帳帶入' : '從委託者帳帶入'}」直接帶過來。</div>`}</div>
  ${filled ? ocPanel() : ''}
  ${filled && CLIENT() ? recsPanel() : ''}
  <section class="panel col mt">
    <h2>收到別人的名片代碼？</h2>
    <p class="hint" style="margin:0">到「委託人名冊」按「貼上名片代碼」，或直接在這裡貼上。</p>
    <form class="row" data-form="cardImport" style="flex-wrap:nowrap"><input type="text" name="code" placeholder="貼上 ALCARD 開頭的代碼" aria-label="貼上名片代碼" style="flex:1"><button class="btn sm" type="submit">加入名冊</button></form>
  </section>`;
}
function afterRenderCard() {
  const cv = $('#cardprev'); if (!cv) return;
  const p = Card.clean(myProfile(), CLIENT() ? 'client' : 'artist');
  drawCard(cv, p);
  const had = avMiniOf(myProfile());
  ensureAvMini().then((d) => { if (d && d !== had && location.hash === '#/mycard') render(); }).catch(() => {});
  Promise.all([loadAvatar(), cardFonts(p)]).then(([img]) => { if (cv.isConnected) { drawCard(cv, p, img); cardGifAv(cv); } });
}
// 頭像是 GIF：預覽上用原圖蓋在圓框位置，才看得到動畫（下載的圖片仍是靜態）
function cardGifAv(cv) {
  const box = cv.parentElement; if (!box) return;
  box.querySelectorAll('.cardgif').forEach((x) => x.remove());
  const a = myProfile().avatar;
  if (!a || !a.file || !/\.gif$/i.test(a.file) || PV()) return;
  const im = new Image();
  im.onload = () => {
    if (!cv.isConnected) return;
    const { sx, sy, side } = avRect(im, avCropOf(a)), H = cv.height || 1;
    const d = document.createElement('div'); d.className = 'cardgif';
    d.style.cssText = `left:${(72 / 1080) * 100}%;top:${(80 / H) * 100}%;width:${(140 / 1080) * 100}%`;
    im.style.cssText = `width:${(im.naturalWidth / side) * 100}%;left:${-(sx / side) * 100}%;top:${-(sy / side) * 100}%`;
    d.appendChild(im); box.appendChild(d);
  };
  im.src = imgUrl(a.file);
}
// 粉圓體是分段載入的，畫布要先把用得到的字載好才畫得出來
function cardFonts(p) {
  try {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    const text = JSON.stringify(p) + '繪師委託帳本・用 App 的「貼上名片代碼」可直接加入名冊接的委託風格聯繫方式社群排單與價目收款方式委託須知回覆時段資料卡開放接單…#';
    return Promise.race([document.fonts.load('30px "Huninn"', text), new Promise((r) => setTimeout(r, 2500))]).catch(() => {});
  } catch (e) { return Promise.resolve(); }
}
// ───────── 繪師帳／委託者帳的資料卡互相帶入 ─────────
// 兩本帳的附件資料夾共用，頭像和設定圖直接沿用同一個檔案；排單、價目、收款方式、TAG 這些只有繪師帳有的欄位不帶
const PULL_ITEMS = [
  ['avatar', '頭像'], ['nickname', '顯示名稱'], ['intro', '一句話介紹'], ['contacts', '聯繫方式'],
  ['socials', '社群連結'], ['replyTime', '回覆時段'], ['oc', ''], ['look', '網頁樣式和底色']
];
function pullHas(p, k) {
  if (k === 'avatar') return !!(p.avatar && p.avatar.file);
  if (k === 'contacts' || k === 'socials') return (p[k] || []).length > 0;
  if (k === 'oc') return OcPage.cleanSets(p.oc).length > 0;
  if (k === 'look') return !!(p.ocStyle || p.ocBg);
  return !!String(p[k] || '').trim();
}
function pullShow(p, k) {
  if (k === 'contacts') return p.contacts.map((c) => `${c.type}：${c.value}`).join('、');
  if (k === 'socials') return p.socials.map((x) => x.platform || x.url).join('、');
  if (k === 'oc') return OcPage.cleanSets(p.oc).map((x) => x.name || '（未命名）').join('、');
  return String(p[k] || '');
}
// 把另一本帳的欄位合進目前這本：文字和頭像直接取代；聯繫方式、社群連結、設定只加還沒有的
function pullMerge(cur, src, keys) {
  const out = JSON.parse(JSON.stringify(cur || {}));
  for (const k of keys) {
    if (k === 'avatar') out.avatar = JSON.parse(JSON.stringify(src.avatar));
    else if (k === 'contacts') { out.contacts = out.contacts || []; for (const c of src.contacts) if (!out.contacts.some((x) => x.type === c.type && x.value === c.value)) out.contacts.push({ type: c.type, value: c.value }); }
    else if (k === 'socials') { out.socials = out.socials || []; for (const x of src.socials) if (!out.socials.some((y) => y.url === x.url)) out.socials.push({ platform: x.platform, url: x.url }); }
    else if (k === 'oc') {
      const have = OcPage.cleanSets(out.oc), names = new Set(have.map((x) => x.name).filter(Boolean));
      for (const set of OcPage.cleanSets(src.oc)) { if (have.length >= OC_MAX) break; if (set.name && names.has(set.name)) continue; have.push(Object.assign(JSON.parse(JSON.stringify(set)), { id: OcPage.emptySet().id })); }
      out.oc = have;
    } else if (k === 'look') { if (src.ocStyle) out.ocStyle = src.ocStyle; if (src.ocBg) out.ocBg = src.ocBg; }
    else out[k] = src[k];
  }
  return out;
}
async function formCardPull() {
  const fromWho = CLIENT() ? '繪師帳' : '委託者帳';
  let r = null; try { r = api.otherProfile ? await api.otherProfile() : null; } catch (e) { r = null; }
  const raw = r && (r.profile || (r.book === 'artist' && r.artistName ? { nickname: r.artistName } : null));
  const src = raw ? Object.assign(Card.emptyProfile(), raw) : null;
  const items = src ? PULL_ITEMS.filter(([k]) => pullHas(src, k)) : [];
  if (!items.length) { toast(CLIENT() ? '繪師帳的「我的資料卡」還沒有填寫，沒有東西可以帶入' : '委託者帳的「我的資料卡」還沒有填寫，沒有東西可以帶入', 5000); return; }
  const cur = myProfile(), filled = !!(S.db.settings.profile && cur.nickname);
  const ocLabel = r.book === 'artist' ? '作品集（會變成這裡的設定）' : '我的設定（會變成這裡的作品集分類）';
  const row = ([k, label]) => {
    const on = k !== 'oc' && k !== 'look' && (!filled || !pullHas(cur, k) || k === 'contacts' || k === 'socials');
    const st = OcPage.STYLES.find((x) => x.id === src.ocStyle), bg = OcPage.okHex(src.ocBg);
    const show = k === 'avatar' ? `<img class="pull-av" src="${imgUrl(src.avatar.file)}" alt="">`
      : k === 'look' ? `<span class="sub">${st ? st.name : ''}${bg ? `<i class="pull-bg" style="background:${bg}"></i>` : ''}</span>`
        : `<span class="sub">${esc(pullShow(src, k).slice(0, 120))}</span>`;
    return `<label class="chk pull-row"><input type="checkbox" name="k" value="${k}" ${on ? 'checked' : ''}> <b>${k === 'oc' ? ocLabel : label}</b>${PV() && k !== 'avatar' ? '' : show}</label>`;
  };
  openModal(`<h2>從${fromWho}帶入資料卡</h2>
  <form class="col mt">
    <p class="hint" style="margin:0">勾選要帶過來的項目。${filled ? '文字和頭像會取代這裡原本的；聯繫方式、社群連結和設定只會加上這裡還沒有的。' : ''}只有繪師才有的接單狀態、排單與價目、收款方式、委託須知和 TAG 不會帶。</p>
    <div class="col pull-list">${items.map(row).join('')}</div>
    <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">帶入</button></div>
  </form>`, {
    onSubmit: async (fd) => {
      const keys = fd.getAll('k'); if (!keys.length) { toast('請至少勾選一項'); return false; }
      const base = S.db.settings.profile || myProfile();
      const next = pullMerge(base, src, keys);
      if (!String(next.nickname || '').trim()) { toast('還沒有顯示名稱：請一起勾選「顯示名稱」，或先自己填好'); return false; }
      S.db.settings.profile = next;
      S.modal = null;
      await commit(CLIENT() ? '已從繪師帳帶入資料卡' : '已從委託者帳帶入資料卡');
      if (next.ocUrl) ocAutoPublish();
    }
  });
}
// ───────── 推薦繪師（委託者的資料卡／設定網頁）─────────
const REC_MAX = 5;
// 設定裡存 { cid 委託, fid 完稿 }，這裡換成圖檔和繪師；委託或圖刪掉了就略過
function myRecs(p) {
  return (Array.isArray(p.recs) ? p.recs : []).map((r) => {
    const c = r && comm(r.cid); const f = c && c.finals.find((x) => x.id === r.fid); const artist = c && clientOf(c);
    return f && artist && isImg(f) ? { cid: r.cid, fid: r.fid, note: r.note || '', nsfw: !!r.nsfw, c, f, artist } : null;
  }).filter(Boolean).slice(0, REC_MAX);
}
// 繪師的名片代碼：只帶公開資訊（暱稱、社群、排單與價目網址、接單狀態、頭像），不帶聯繫方式、標籤、備註
async function artistCardCode(cl) {
  let avatar = '';
  if (cl.avatar && cl.avatar.file) { try { avatar = await api.imageData(cl.avatar.file, 64); } catch (e) { avatar = ''; } }
  try { return Card.encode({ nickname: nickOf(cl), socials: cl.socials, queueUrl: cl.queueUrl, priceUrl: cl.priceUrl, openStatus: cl.openStatus, avatar }, 'artist'); } catch (e) { return ''; }
}
function recsPanel() {
  const list = myRecs(myProfile());
  return `<section class="panel col mt"><div class="between"><h2 style="margin:0">推薦繪師</h2><button class="btn" data-act="recsEdit">${list.length ? '修改推薦' : '從收稿圖庫選圖'}</button></div>
    <p class="hint" style="margin:0">從收稿圖庫選最多 ${REC_MAX} 張圖，附上那位繪師的名片代碼，放在設定網頁的最下面，看的人可以一鍵把繪師加進名冊。只會帶繪師的暱稱、社群、排單與價目網址和頭像，不帶你記的聯繫方式、標籤和備註。</p>
    ${list.length ? `<div class="recmine">${list.map((r) => `<figure${r.nsfw ? ' class="nsfw" data-act="nsfwPeek" title="點一下顯示"' : ''}><div class="rm-img"><img src="${imgUrl(r.f.file)}" alt="">${r.nsfw ? '<span class="nsfw-veil">NSFW<small>點一下顯示</small></span>' : ''}</div><figcaption>${esc(nickOf(r.artist))}${r.note ? `<div class="sub">${esc(r.note)}</div>` : ''}</figcaption></figure>`).join('')}</div>` : ''}
    ${list.length && !OcPage.cleanSets(myProfile().oc).length ? '<p class="hint warnc" style="margin:0">推薦繪師會出現在設定網頁上；先在「編輯資料卡」加入至少一組設定，才能產生網頁。</p>' : ''}
  </section>`;
}
function formRecs() {
  const items = [];
  for (const c of S.db.commissions) { const artist = clientOf(c); if (!artist) continue; for (const f of c.finals) if (isImg(f)) items.push({ c, f, artist }); }
  items.sort((a, b) => (b.f.addedAt || '').localeCompare(a.f.addedAt || ''));
  S.recsDraft = myRecs(myProfile()).map((r) => ({ cid: r.cid, fid: r.fid, note: r.note, nsfw: r.nsfw }));
  const grid = () => items.map(({ c, f, artist }) => { const i = S.recsDraft.findIndex((r) => r.fid === f.id); return `<button type="button" class="recpick${i >= 0 ? ' on' : ''}${i >= 0 && S.recsDraft[i].nsfw ? ' nsfw' : ''}" data-rp-c="${c.id}" data-rp-f="${f.id}" aria-pressed="${i >= 0}"><img src="${imgUrl(f.file)}" alt="" loading="lazy">${i >= 0 ? `<span class="rp-k">${i + 1}</span>` : ''}<span class="rp-n">${esc(nickOf(artist))}｜${esc(c.title)}</span></button>`; }).join('');
  const notes = () => S.recsDraft.map((r, i) => { const it = items.find((x) => x.f.id === r.fid); return it ? `<label class="f">${i + 1}. ${esc(nickOf(it.artist))} 的推薦語（選填）<input type="text" data-rp-note="${r.fid}" maxlength="60" value="${esc(r.note || '')}" placeholder="例：線條乾淨、溝通很順"><span class="chk" style="margin-top:4px"><input type="checkbox" data-rp-nsfw="${r.fid}" ${r.nsfw ? 'checked' : ''}> 這張是 NSFW（網頁上先霧化，點一下才顯示）</span></label>` : ''; }).join('');
  openModal(`<h2>推薦繪師</h2>
    <p class="hint" style="margin:4px 0 0">點圖片選擇或取消，最多 ${REC_MAX} 張，順序就是網頁上的順序。</p>
    <form class="col mt" style="gap:12px">
      ${items.length ? `<div class="recpicks" data-rp-grid>${grid()}</div>` : '<div class="panel empty">收稿圖庫還沒有圖。在單筆委託的「收到的完稿」放圖，或在繪師資料頁按「匯入圖片」。</div>'}
      <div class="col" style="gap:8px" data-rp-notes>${notes()}</div>
      <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">儲存</button></div>
    </form>`, {
    wide: true,
    onOpen: (root) => {
      root.addEventListener('input', (e) => { const n = e.target.closest('[data-rp-note]'); if (n) { const r = S.recsDraft.find((x) => x.fid === n.dataset.rpNote); if (r) r.note = n.value; } });
      root.addEventListener('change', (e) => { const n = e.target.closest('[data-rp-nsfw]'); if (!n) return; const r = S.recsDraft.find((x) => x.fid === n.dataset.rpNsfw); if (r) r.nsfw = n.checked; root.querySelector('[data-rp-grid]').innerHTML = tr(grid()); S.modal.dirty = true; });
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-rp-f]'); if (!b) return;
        const i = S.recsDraft.findIndex((r) => r.fid === b.dataset.rpF);
        if (i >= 0) S.recsDraft.splice(i, 1);
        else if (S.recsDraft.length >= REC_MAX) { toast(`最多推薦 ${REC_MAX} 張`); return; }
        else { const fc = comm(b.dataset.rpC), ff = fc && fc.finals.find((x) => x.id === b.dataset.rpF); S.recsDraft.push({ cid: b.dataset.rpC, fid: b.dataset.rpF, note: '', nsfw: !!(ff && ff.nsfw) }); }
        root.querySelector('[data-rp-grid]').innerHTML = tr(grid());
        root.querySelector('[data-rp-notes]').innerHTML = tr(notes());
        S.modal.dirty = true;
      });
    },
    onSubmit: async () => {
      S.db.settings.profile = Object.assign({}, S.db.settings.profile, { recs: S.recsDraft.map((r) => ({ cid: r.cid, fid: r.fid, note: String(r.note || '').trim().slice(0, 60), nsfw: !!r.nsfw })) });
      S.recsDraft = null; S.modal = null;
      await commit('已更新推薦繪師；記得按「更新網路上的網頁」');
    }
  });
}
// 名片代碼兩種：長代碼（資料全在代碼裡，離線也能加）、短代碼（只記網頁在哪，對方貼上時從已發布的設定網頁讀資料）
function shortCardCode(p) { p = p || myProfile(); return p.ocUrl ? Card.shortCode(p.ocUrl, shortOf(p.ocUrl)) : ''; }
function cardCodePanel(p) {
  let long = ''; try { long = myCardCode(); } catch (e) { long = ''; }
  const sc = shortCardCode(p), W = OCW();
  const row = (val, act, label) => `<div class="row mt" style="flex-wrap:nowrap"><input type="text" readonly value="${esc(PV() ? '••••••' : val)}" aria-label="${label}" data-act="selectAll" class="mono" style="flex:1;min-width:0"><button class="btn sm pri" data-act="${act}">複製</button></div>`;
  const shortPart = !p.ocUrl
    ? `<p class="hint" style="margin:6px 0 0">短代碼要先把${W.page}「發布到網路」，對方貼上時會從網頁讀資料。</p>`
    : `${row(sc, 'cardShortCopy', '我的短代碼')}
      ${/^ALCARD3-g/.test(sc) ? `<p class="hint" style="margin:6px 0 0">還沒有縮網址，所以短代碼還有 ${sc.length} 字。<button class="btn sm" data-act="cardShortMake">產生更短的代碼（約 15 字）</button></p>` : ''}
      <p class="hint" style="margin:6px 0 0">對方要連得上網路才能加入；內容是你發布的${W.page}裡的資料卡和圖片，存好資料卡會自動更新網頁。</p>`;
  return `<section class="panel mt cardcode"><h2 style="margin:0">我的名片代碼</h2>
    <div class="between mt"><b>短代碼</b><span class="hint" style="margin:0">${sc ? sc.length + ' 字' : ''}</span></div>
    ${shortPart}
    <div class="between mt"><b>長代碼</b><span class="hint" style="margin:0">${long.length} 字</span></div>
    ${row(long, 'cardCodeOnly', '我的名片代碼')}
    <p class="hint" style="margin:6px 0 0">資料全部在代碼裡，對方不用連網路、你也不用發布網頁就能加入。發布的網頁上也會附上這串代碼。</p>
    ${p.avatar && p.avatar.file ? `<label class="chk mt"><input type="checkbox" data-act="cardAvT" ${p.cardAv === false ? '' : 'checked'}> 代碼附上頭像（裁切好的小圖，長代碼會多約 1,500 字）</label>` : ''}</section>`;
}
// 取得（或產生）縮網址；失敗回傳空字串
async function ensureShort(long) {
  const have = shortOf(long); if (have || !long || !api.shorten) return have;
  try {
    const r = await api.shorten(long);
    if (!r || !r.ok || !r.short) return '';
    const map = Object.assign({}, S.db.settings.shortUrls || {}); map[long] = r.short;
    const keys = Object.keys(map); keys.slice(0, Math.max(0, keys.length - 10)).forEach((k) => delete map[k]);
    S.db.settings.shortUrls = map; await commit();
    return r.short;
  } catch (e) { return ''; }
}
function myCardCode() {
  const p = myProfile();
  return Card.encode(Object.assign({}, p, { ocCard: ocCardOf(p), avatar: p.cardAv === false ? '' : avMiniOf(p) }), CLIENT() ? 'client' : 'artist');
}
// 名片代碼裡的小頭像：依裁切結果縮成 56px，先存在記憶體
const avKey = (a) => (a && a.file ? `${a.file}|${JSON.stringify(avCropOf(a))}` : '');
const avMiniOf = (p) => { const k = avKey(p.avatar); return k && S.avMini && S.avMini.key === k ? S.avMini.data : ''; };
async function ensureAvMini() {
  const p = myProfile(), k = avKey(p.avatar);
  if (!k) return '';
  if (S.avMini && S.avMini.key === k) return S.avMini.data;
  const img = await avImage(p.avatar.file, 400); if (!img) return '';
  const cv = document.createElement('canvas'); cv.width = cv.height = 56;
  const { sx, sy, side } = avRect(img, avCropOf(p.avatar));
  cv.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, 56, 56);
  let d = cv.toDataURL('image/webp', 0.6);
  if (!/^data:image\/webp/.test(d)) d = cv.toDataURL('image/jpeg', 0.6);
  S.avMini = { key: k, data: d };
  return d;
}
// 頭像轉成 data: 圖片再畫，匯出圖片時畫布才不會被擋
async function loadAvatar() {
  const a = myProfile().avatar; if (!a || !a.file) return null;
  const img = await avImage(a.file, 1200); if (img) img._crop = avCropOf(a);
  return img;
}

// 以 canvas 畫資料卡（1080 寬，高度依內容）
function drawCard(cv, p, avImg) {
  const W = 1080, PAD = 72, FONT = '"Huninn","Noto Sans TC","Microsoft JhengHei","PingFang TC","Heiti TC",sans-serif';
  const ctx0 = cv.getContext('2d');
  const wrap = (ctx, text, max) => {
    const lines = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (const ch of para) { if (ctx.measureText(line + ch).width > max && line) { lines.push(line); line = ch; } else line += ch; }
      lines.push(line);
    }
    return lines;
  };
  const sections = [];
  if (p.role === 'artist' && p.types.length) sections.push({ h: '接的委託', chips: p.types });
  if (p.role === 'artist' && (p.tags || []).length) sections.push({ h: '風格 TAG', chips: p.tags.map((t) => '#' + t) });
  if (p.contacts.length) sections.push({ h: '聯繫方式', rows: p.contacts.map((c) => [c.type, c.value]) });
  if (p.socials.length) sections.push({ h: '社群', rows: p.socials.map((s) => [s.platform, s.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')]) });
  if (p.role === 'artist') {
    const links = [p.queueUrl && ['排單', p.queueUrl.replace(/^https?:\/\/(www\.)?/, '')], p.priceUrl && ['價目表', p.priceUrl.replace(/^https?:\/\/(www\.)?/, '')]].filter(Boolean);
    if (links.length) sections.push({ h: '排單與價目', rows: links });
    if (p.payMethods.length) sections.push({ h: '收款方式', chips: p.payMethods });
    if (p.terms) sections.push({ h: '委託須知', text: p.terms, maxLines: 9 });
  }
  if (p.replyTime) sections.push({ h: '回覆時段', text: p.replyTime, maxLines: 2 });
  // 先量高度再畫
  const layout = (ctx, draw) => {
    let y = 0;
    const header = 300;
    if (draw) {
      ctx.fillStyle = '#F7F5EF'; ctx.fillRect(0, 0, W, cv.height);
      ctx.fillStyle = '#1E3F3B'; ctx.fillRect(0, 0, W, header);
      ctx.fillStyle = '#2A6B60'; ctx.beginPath(); ctx.arc(PAD + 70, 150, 70, 0, Math.PI * 2); ctx.fill();
      if (avImg) {
        // 置中裁成正方形再塞進圓形
        drawAvatar(ctx, avImg, avImg._crop, PAD + 70, 150, 70);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(PAD + 70, 150, 70, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.fillStyle = '#fff'; ctx.font = `700 64px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText([...p.nickname][0] || '?', PAD + 70, 154); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      }
      ctx.fillStyle = '#fff';
      ctx.font = `700 60px ${FONT}`; ctx.fillText(p.nickname.slice(0, 16), PAD + 170, 140);
      ctx.font = `400 30px ${FONT}`; ctx.fillStyle = '#A9C2BD';
      ctx.fillText(p.role === 'artist' ? '繪師資料卡' : '委託者資料卡', PAD + 172, 196);
      if (p.openStatus) {
        ctx.font = `700 28px ${FONT}`; const tw = ctx.measureText(p.openStatus).width + 44;
        const x = W - PAD - tw; ctx.fillStyle = p.openStatus === '開放接單' ? '#3FA37A' : '#C9822B';
        ctx.beginPath(); ctx.roundRect(x, 64, tw, 52, 26); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(p.openStatus, x + 22, 100);
      }
    }
    y = header + 56;
    if (p.intro) {
      ctx.font = `400 36px ${FONT}`; const ls = wrap(ctx, p.intro, W - PAD * 2).slice(0, 5);
      ls.forEach((l, i) => { if (draw) { ctx.fillStyle = '#26302E'; ctx.fillText(l, PAD, y + 36 + i * 54); } });
      y += ls.length * 54 + 30;
    }
    for (const s of sections) {
      y += 24;
      if (draw) { ctx.fillStyle = '#2A6B60'; ctx.font = `700 30px ${FONT}`; ctx.fillText(s.h, PAD, y + 30); ctx.fillStyle = '#E2DED3'; ctx.fillRect(PAD, y + 50, W - PAD * 2, 2); }
      y += 76;
      if (s.chips) {
        ctx.font = `400 30px ${FONT}`; let x = PAD;
        for (const c of s.chips) {
          const w = ctx.measureText(c).width + 40;
          if (x + w > W - PAD) { x = PAD; y += 64; }
          if (draw) { ctx.fillStyle = '#E6EFEC'; ctx.beginPath(); ctx.roundRect(x, y, w, 50, 25); ctx.fill(); ctx.fillStyle = '#1E3F3B'; ctx.fillText(c, x + 20, y + 36); }
          x += w + 14;
        }
        y += 64;
      }
      if (s.rows) {
        for (const [k, v] of s.rows) {
          ctx.font = `700 30px ${FONT}`;
          if (draw) { ctx.fillStyle = '#6B746F'; ctx.fillText(k, PAD, y + 34); }
          ctx.font = `400 32px ${FONT}`;
          const ls = wrap(ctx, v, W - PAD * 2 - 200).slice(0, 2);
          ls.forEach((l, i) => { if (draw) { ctx.fillStyle = '#26302E'; ctx.fillText(l, PAD + 200, y + 34 + i * 44); } });
          y += Math.max(1, ls.length) * 44 + 14;
        }
      }
      if (s.text) {
        ctx.font = `400 30px ${FONT}`; let ls = wrap(ctx, s.text, W - PAD * 2);
        if (ls.length > s.maxLines) { ls = ls.slice(0, s.maxLines); ls[ls.length - 1] += '…'; }
        ls.forEach((l, i) => { if (draw) { ctx.fillStyle = '#26302E'; ctx.fillText(l, PAD, y + 34 + i * 46); } });
        y += ls.length * 46 + 14;
      }
    }
    y += 40;
    if (draw) {
      ctx.fillStyle = '#E2DED3'; ctx.fillRect(0, y, W, 2);
      ctx.fillStyle = '#8A918D'; ctx.font = `400 24px ${FONT}`;
      ctx.fillText('繪師委託帳本・用 App 的「貼上名片代碼」可直接加入名冊', PAD, y + 52);
    }
    return y + 90;
  };
  cv.width = W; cv.height = 10;
  const h = layout(ctx0, false);
  cv.height = h;
  layout(cv.getContext('2d'), true);
}

// ───────── 我的設定（資料卡裡的設定圖，可做成網頁）─────────
const OC_MAX = OcPage.MAX_SETS;
// 委託者：我的設定（角色設定）；繪師：我的作品集（依分類放作品）＋自己的 TAG
const OCW = () => (CLIENT() ? {
  set: '設定', name: '設定名', namePh: '例：米可（本家設定）', img: '設定圖', pickImg: '選擇設定圖', extra: '補充資訊（文字或圖片）',
  extraImgPh: '圖片說明（選填，例：背面、表情）', extraTxtPh: '例：身高 160cm；髮色 #3B2A4F；左眼下有痣', add: '新增一組設定', head: '我的設定',
  hint: '放你的角色設定：設定名、設定圖，以及補充資訊（文字或圖片，按 + 增加）。可以做成網頁分享，對方也能直接匯入。', page: '設定網頁', of: '的設定', edit: '編輯設定', addBtn: '加入設定'
} : {
  set: '作品集', name: '分類名稱', namePh: '例：立繪、頭像、Q版', img: '代表作品', pickImg: '選擇代表作品', extra: '更多作品（圖片或說明）',
  extraImgPh: '作品說明（選填，例：VTuber 立繪、2025 委託）', extraTxtPh: '例：這類作品的價位、交期或風格說明', add: '新增一組作品集', head: '我的作品集',
  hint: '依分類放你的作品：分類名稱、代表作品，以及更多作品圖或說明（按 + 增加）。可以做成作品集網頁分享，委託人也能直接匯入。', page: '作品集網頁', of: '的作品集', edit: '編輯作品集', addBtn: '加入作品集'
});
function ocEditor() {
  const d = S.ocDraft || [], W = OCW();
  const nsfwBox = (ref, k) => `<label class="chk nsfwc"><input type="checkbox" data-oc-nsfw="${k}" ${ref.nsfw ? 'checked' : ''}> NSFW</label>`;
  const img = (ref, act) => `<div class="ocimg"><img src="${esc(imgUrl(ref.file))}" alt=""><div class="row"><button type="button" class="btn sm" data-oc-act="${act}">更換</button><button type="button" class="btn sm ghost danger" data-oc-act="${act}Rm">移除</button>${nsfwBox(ref, 'main')}</div></div>`;
  return `<div class="col ocsets" data-dl="ocs">` + d.map((s, i) => `<div class="ocset" data-i="${i}" data-dg="ocs" data-si="${i}">
    <div class="between"><b class="row" style="gap:6px;align-items:center">${d.length > 1 ? dragHandle('拖曳這組') : ''}${W.set} ${i + 1}</b>${d.length > 1 ? '<button type="button" class="btn sm ghost danger" data-oc-act="rmSet">移除這組</button>' : ''}</div>
    <label class="f">${W.name}<input type="text" data-oc-f="name" value="${esc(s.name)}" maxlength="40" placeholder="${W.namePh}"></label>
    <div class="f"><span>${W.img}</span>${s.image ? img(s.image, 'pickMain') : `<button type="button" class="btn sm" data-oc-act="pickMain" style="width:max-content">${W.pickImg}</button>`}</div>
    <div class="f"><span>${W.extra}</span>
      <div class="ocx" data-dl="ocx" data-si="${i}">${s.extras.map((x, j) => `<div class="ocxrow" data-j="${j}" data-dg="ocx" data-si="${i}" data-xi="${j}">${dragHandle('拖曳這則')}${x.kind === 'image'
        ? `<img src="${esc(imgUrl(x.image.file))}" alt=""><input type="text" data-oc-x="text" value="${esc(x.text)}" maxlength="200" placeholder="${W.extraImgPh}">${nsfwBox(x.image, 'x')}`
        : `<textarea data-oc-x="text" maxlength="1500" rows="2" placeholder="${W.extraTxtPh}">${esc(x.text)}</textarea>`}
        <button type="button" class="btn sm ghost" data-oc-act="rmX" aria-label="移除這則補充">×</button></div>`).join('')}</div>
      ${s.extras.length < OcPage.MAX_EXTRAS ? '<div class="row"><button type="button" class="btn sm" data-oc-act="addText">＋ 文字</button><button type="button" class="btn sm" data-oc-act="addImage">＋ 圖片</button></div>' : ''}</div>
  </div>`).join('') + '</div>' + (d.length < OC_MAX ? `<button type="button" class="btn" data-oc-act="addSet" style="width:max-content">＋ ${W.add}（還可以加 ${OC_MAX - d.length} 組）</button>` : `<div class="sub">已經 ${OC_MAX} 組，最多 ${OC_MAX} 組</div>`);
}
// 把輸入框裡的字存回草稿（重畫之前先做）
function ocSync(root) {
  root.querySelectorAll('.ocset').forEach((el) => {
    const s = S.ocDraft[+el.dataset.i]; if (!s) return;
    s.name = el.querySelector('[data-oc-f=name]').value;
    const mn = el.querySelector('.ocimg [data-oc-nsfw=main]'); if (s.image && mn) { if (mn.checked) s.image.nsfw = true; else delete s.image.nsfw; }
    el.querySelectorAll('.ocxrow').forEach((r) => { const x = s.extras[+r.dataset.j]; const inp = r.querySelector('[data-oc-x=text]'); if (x && inp) x.text = inp.value; const nb = r.querySelector('[data-oc-nsfw=x]'); if (x && x.image && nb) { if (nb.checked) x.image.nsfw = true; else delete x.image.nsfw; } });
  });
}
async function ocEditorClick(root, e) {
  const b = e.target.closest('[data-oc-act]'); if (!b) return false;
  ocSync(root);
  const setEl = b.closest('.ocset'), s = setEl ? S.ocDraft[+setEl.dataset.i] : null;
  const row = b.closest('.ocxrow'), j = row ? +row.dataset.j : -1;
  const pickOne = async () => { const r = await api.pickFiles('refs', { images: true, single: true }); return r && r[0] ? { file: r[0].file, name: r[0].name } : null; };
  switch (b.dataset.ocAct) {
    case 'addSet': if (S.ocDraft.length < OC_MAX) S.ocDraft.push(Object.assign(OcPage.emptySet(), { extras: [{ id: 'x' + uid().slice(0, 8), kind: 'text', text: '' }] })); break;
    case 'rmSet': S.ocDraft.splice(+setEl.dataset.i, 1); break;
    case 'pickMain': { const r = await pickOne(); if (r) s.image = r; break; }
    case 'pickMainRm': s.image = null; break;
    case 'addText': s.extras.push({ id: 'x' + uid().slice(0, 8), kind: 'text', text: '' }); break;
    case 'addImage': { const r = await pickOne(); if (r) s.extras.push({ id: 'x' + uid().slice(0, 8), kind: 'image', image: r, text: '' }); break; }
    case 'rmX': s.extras.splice(j, 1); break;
    default: return false;
  }
  root.querySelector('[data-oc]').innerHTML = tr(ocEditor());
  return true;
}

// 做網頁用的資料；pub=true 時把圖片上傳到雲端硬碟（設成公開）換成網址
async function ocBuild(pub, onStep, ov) {
  await ensureAvMini().catch(() => '');
  const p = myProfile(), sets = OcPage.cleanSets(ov && ov.sets ? ov.sets : p.oc);
  // 完整版型（個人連結頁）的區塊；ov＝編輯中的草稿（預覽用：連結頁區塊 links，或簡易版型的排版 sets＋order）
  const full = ov ? !!ov.links : p.ocLayout === 'full';
  const lks = !full ? [] : OcPage.cleanBlocks(ov ? ov.links : linkBlocksOf(p), CLIENT() ? 'client' : 'artist');
  const urls = {};
  const recList = CLIENT() ? myRecs(p) : [];
  const all = []; if (p.avatar && p.avatar.file) all.push('avatar'); recList.forEach((r) => all.push(r.f.file)); sets.forEach((s) => { if (s.image) all.push(s.image.file); s.extras.forEach((x) => { if (x.kind === 'image') all.push(x.image.file); }); });
  lks.forEach((b) => { if (!b.hidden) (b.items || []).forEach((x) => { if (x.image) all.push(x.image.file); }); });
  // 發布的網頁連同圖片要在 2MB 內（同步腳本的上限），依張數分配每張大小；頭像另外很小
  // GIF：放得下就原檔放進網頁（保留動畫），太大的才變成靜態 JPEG
  // 同步腳本第 12 版起網頁上限 20MB（第 11 版 9MB、更舊 2MB），GIF 才放得進去
  const sv = pub ? (S.ocVer || 0) : 0, big = sv >= 11, huge = sv >= 12;
  const LIM = huge ? { page: 19500000, one: 10500000, gifs: 17000000, av: 3000000, max: 21000000 }
    : big ? { page: 8400000, one: 4500000, gifs: 7000000, av: 1500000, max: 9000000 } : { page: 1700000, one: 700000, gifs: 950000, av: 450000, max: 2000000 };
  const raw = {}, rels = [...new Set(all.filter((x) => x !== 'avatar'))];
  let n = 0;
  for (const rel of rels) { if (onStep) onStep(++n, all.length); raw[rel] = await api.imageData(rel, 1600); }
  const isGif = (d) => /^data:image\/gif;/.test(d || '');
  let avatar = '', avatarCrop = null, avGifKept = 0, stilled = 0;
  const avKey0 = p.avatar && p.avatar.file ? (() => { const c = avCropOf(p.avatar); return `avatar:${p.avatar.file}:${c.z.toFixed(2)}:${c.x.toFixed(3)}:${c.y.toFixed(3)}`; })() : '';
  if (avKey0) {
    if (onStep) onStep(++n, all.length);
    const c = avCropOf(p.avatar);
    const img = await avImage(p.avatar.file, 1200);
    const gifData = /\.gif$/i.test(p.avatar.file) && img ? await api.imageData(p.avatar.file, 1200) : '';
    if (isGif(gifData) && (!pub || gifData.length <= LIM.av)) {
      const { sx, sy, side } = avRect(img, c), w = img.naturalWidth || img.width;
      avatar = gifData; avatarCrop = { w: (w / side) * 100, l: (sx / side) * 100, t: (sy / side) * 100 };
      if (pub) avGifKept = gifData.length;
    } else { avatar = img ? avCropped(img, c, pub ? 240 : 400) : ''; if (isGif(gifData)) stilled++; }
    urls[avKey0] = avatar;
  }
  const kept = new Set();
  let keptSum = avGifKept;
  if (pub) {
    for (const rel of rels.filter((r) => isGif(raw[r])).sort((a, b) => raw[a].length - raw[b].length)) {
      if (raw[rel].length > LIM.one || keptSum + raw[rel].length > LIM.gifs) { stilled++; continue; }
      kept.add(rel); keptSum += raw[rel].length;
    }
  }
  const budget = Math.max(20000, Math.floor((LIM.page - keptSum) / Math.max(1, rels.length - kept.size + (avatar && !avGifKept ? 1 : 0))));
  const src = async (rel) => {
    if (urls[rel]) return urls[rel];
    const data = raw[rel];
    if (!data) return '';
    if (!pub || kept.has(rel)) return (urls[rel] = data);
    return (urls[rel] = await jpegUnder(data, budget));
  };
  const out = [];
  for (const s of sets) {
    out.push({ name: s.name, img: s.image ? await src(s.image.file) : '', nsfw: !!(s.image && s.image.nsfw), extras: await Promise.all(s.extras.map(async (x) => (x.kind === 'image' ? { kind: 'image', text: x.text, img: await src(x.image.file), nsfw: !!x.image.nsfw } : { kind: 'text', text: x.text }))) });
  }
  const recs = [];
  for (const r of recList) recs.push({ img: await src(r.f.file), name: nickOf(r.artist), code: await artistCardCode(r.artist), note: r.note || '', nsfw: !!r.nsfw || !!r.f.nsfw });
  const links = [];
  for (const b of lks) links.push(b.hidden ? b : await linkResolve(b, p, src));
  return { data: { links, wide: ov && ov.links ? ov.wide : (p.linkWide || 'two'), order: ov && ov.order ? ov.order : (p.ocOrder || []), recs, nickname: p.nickname, avatar, avatarCrop, intro: p.intro, socials: p.socials, role: CLIENT() ? 'client' : 'artist', tags: CLIENT() ? [] : (p.tags || []), status: CLIENT() ? '' : (p.openStatus || ''), sets: out, avatarNsfw: !!(p.avatar && p.avatar.nsfw) }, urls, stilled, big: huge, max: LIM.max };
}
const OC_OLD = '同步腳本需要更新到新版，才能發布設定網頁。';
// 資料卡或網頁樣式改了：已經發布過的網頁自動更新（沒網路或腳本有問題時只跳提示）
function ocAutoPublish() { if (A.ocPublish) A.ocPublish(null, true); }
// 發布前先問腳本：用的是哪個網址、第幾版、有沒有雲端硬碟權限；有問題就說清楚是哪一種
async function ocCheckScript() {
  let r = await api.ocCall({ action: 'info' });
  if (!r.ok || !r.info || (r.ver || 0) < 9) {
    // 常見情況：Google 同步已經換成新專案的網址，電腦與手機同步還連著舊網址 → 換成新的再試一次
    const c = await api.cloudGet(), su = S.db.settings.sync.url;
    if (c && c.url && su && c.url !== su && c.token === S.db.settings.sync.token) { S.cloud = await api.cloudSet({ url: su }); r = await api.ocCall({ action: 'info' }); }
  }
  S.ocVer = (r && r.ver) || 0;
  const url = (r && r.base) || (S.cloud && S.cloud.effective && S.cloud.effective.url) || S.db.settings.sync.url || '';
  const where = `${I18N.L('目前連到的網址')}：${url}`;
  if (!r.ok) {
    const m = String(r.error || '');
    if (/同步密碼/.test(m)) { await alertBox('同步密碼對不上', `${where}\n\n${I18N.L('這個網址的腳本裡的同步密碼，和程式裡的不一樣。請按「複製同步腳本」重新貼到 Apps Script，存檔後用「部署 › 管理部署作業 › 編輯 › 版本：新版本」重新部署。')}\n\n${I18N.L('如果這台電腦是用連線代碼接上的，可能是代碼裡的密碼舊了：請到設定同步的那台電腦複製新的連線代碼，在「Google 同步」頁重新貼上。')}`); return false; }
    if (Sheets.needsScriptUpdate(m)) { scriptUpdateGuide(`${where}\n${I18N.L('這個網址上還是沒綁定試算表的舊版腳本（第 6 版以前）。如果你已經在新的專案部署了新版，請把新的 /exec 網址貼到「Google 同步」的網址欄；否則照下面步驟更新。')}`, 'oc'); return false; }
    if (/JSON|exec|ENOTFOUND|fetch|ERR_/i.test(m)) { await alertBox('連不上同步腳本', `${where}\n\n${I18N.L('這個網址沒有回應正確的結果，常見原因是舊的 Apps Script 專案已經刪掉或停用。請到 Apps Script「部署 › 管理部署作業」複製新的「網頁應用程式」網址（/exec 結尾），貼到「Google 同步」的網址欄。')}\n\n${I18N.L('錯誤訊息')}：${m}`); return false; }
    throw new Error(m || '發布失敗');
  }
  if (!r.info || (r.ver || 0) < 9) { scriptUpdateGuide(`${where}\n${I18N.L('這個網址實際執行的是舊版腳本')}（v${r.ver || '?'}）。${I18N.L('就算程式碼已經貼好新版、也存檔了，部署作業還是會停在當初部署的版本。請直接做下面第 5 步：部署 › 管理部署作業 › 點進行中的部署 › 鉛筆 ✏️ › 版本改「新版本」› 部署。')}`, 'oc'); return false; }
  return true;
}
// 改了 Google 同步的網址：電腦與手機同步如果還連著同一個腳本的舊網址，一起換成新的
async function followSyncUrl(old) {
  let c = await api.cloudGet();
  const now = S.db.settings.sync.url;
  if (c && c.url && now && c.url !== now && (c.url === old || c.token === S.db.settings.sync.token)) c = await api.cloudSet({ url: now });
  return c;
}
// 已經產生過的縮網址（記在設定裡，會跟著同步）
const shortOf = (long) => { const m = S.db.settings.shortUrls; return (m && long && /^https:\/\/(is\.gd|tinyurl\.com)\//.test(m[long] || '')) ? m[long] : ''; };
const ocStyleOf = () => myProfile().ocStyle || 'gallery';
const ocBgOf = () => OcPage.okHex(myProfile().ocBg);
// 網頁附上名片代碼；代碼產生失敗（例如資料卡還沒填）就不附
const ocOpts = (bg, code) => { let card = code || ''; try { if (!card) card = myCardCode(); } catch (e) { card = ''; } return { bg: bg === undefined ? ocBgOf() : bg, kind: CLIENT() ? 'client' : 'artist', card, webUrl: (S.info && S.info.webUrl) || OcPage.WEB_APP, shareUrl: (() => { const u = myProfile().ocUrl; return u ? shortOf(u) || u : ''; })() }; };
// 預覽框不能跑程式：不放語言選單（發布、匯出網頁才有）
async function ocHtml(style, bg, preview) { const { data } = await ocBuild(false); return ocRender(data, Object.assign(ocOpts(bg), preview ? { langSwitch: false } : {}), style); }
// 簡易版型＝原本的作品集／設定網頁；完整版型＝個人連結頁
const ocLayoutOf = () => (myProfile().ocLayout === 'full' ? 'full' : 'simple');
const ocRender = (data, opts, style) => (ocLayoutOf() === 'full' ? OcPage.renderLinks(data, opts) : OcPage.render(data, style || ocStyleOf(), opts));
const linkBlocksOf = (p) => (Array.isArray(p.links) && p.links.length ? p.links : OcPage.defaultBlocks(CLIENT() ? 'client' : 'artist', p));
// 自動區塊：從帳本算出要顯示的內容；圖片換成網址
async function linkResolve(b, p, src) {
  const o = Object.assign({}, b);
  if (b.type === 'status') {
    const db = S.db; let work = 0, queue = 0;
    for (const c of db.commissions) { if (!M.isWorking(db, c)) continue; if (M.stageOf(db, c).group === 'work') work++; else queue++; }
    Object.assign(o, { open: p.openStatus || '', work, queue, url: p.queueUrl || '' });
  }
  if (b.type === 'price') {
    const all = S.db.settings.priceTemplates || [];
    const pick = b.ids && b.ids.length ? b.ids.map((id) => all.find((t) => t.id === id)).filter(Boolean) : all.slice(0, 3);
    o.items = pick.map((t) => ({ name: t.name || t.type || '方案', spec: t.spec || '', price: t.price ? money(t.price) : '另議' }));
    o.url = p.priceUrl || '';
  }
  if (b.type === 'cards') o.items = await Promise.all((b.items || []).map(async (x) => Object.assign({}, x, { img: x.image ? await src(x.image.file) : '' })));
  return o;
}
// 底色選單：預設色塊＋自訂顏色
function ocBgPicker(cur, act) {
  const sw = OcPage.BG_PRESETS.map((b) => `<button type="button" class="ocbg ${cur === b.v ? 'on' : ''}" ${act}="${b.v}" aria-pressed="${cur === b.v}" title="${escT(b.name)}" aria-label="${escT(b.name)}" style="${b.v ? `background:${b.v}` : ''}">${b.v ? '' : '<span>預設</span>'}</button>`).join('');
  const custom = cur && !OcPage.BG_PRESETS.some((b) => b.v === cur);
  return `<div class="ocbgs" role="group" aria-label="網頁底色">${sw}<label class="ocbg ocbg-c ${custom ? 'on' : ''}" title="自訂顏色" style="${custom ? `background:${cur}` : ''}"><input type="color" value="${cur || '#F6F2EA'}" data-ocbgc ${act.startsWith('data-act') ? 'data-chg="ocBgC"' : ''} aria-label="自訂底色"><span>${custom ? '' : '自訂'}</span></label></div>`;
}
// 名片代碼裡附上的設定：只放文字（圖片包在網頁裡，不放雲端硬碟網址，避免被反查帳號）
function ocCardOf(p) {
  if (!p.ocUrl) return null;
  return OcPage.cleanSets(p.oc).map((s) => ({ name: s.name, img: '', extras: s.extras.filter((x) => x.kind !== 'image').map((x) => ({ text: x.text })) }));
}
// 發布用：把圖片壓縮成 JPEG 直接放進網頁。整頁要在 1.8MB 內，依圖片張數分配每張的大小
function jpegUnder(dataUrl, budget) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      for (const max of [1400, 1200, 1000, 800, 640, 480, 360]) {
        for (const q of [0.82, 0.7, 0.58]) {
          const sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
          const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(img.naturalWidth * sc)); cv.height = Math.max(1, Math.round(img.naturalHeight * sc));
          const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
          const out = cv.toDataURL('image/jpeg', q);
          if (out.length <= budget || (max === 360 && q === 0.58)) { res(out); return; }
        }
      }
    };
    img.onerror = () => res('');
    img.src = dataUrl;
  });
}
const OC_SWATCH = {
  gallery: '<span class="sw sw-g"><i></i><i></i><i></i></span>',
  tabs: '<span class="sw sw-t"><b></b><b></b><b></b><i></i></span>',
  magazine: '<span class="sw sw-m"><i></i><b></b><i></i></span>',
  wall: '<span class="sw sw-w"><i></i><i></i><i></i><i></i><i></i><i></i></span>',
  sidebar: '<span class="sw sw-s"><b></b><i></i></span>',
  scrap: '<span class="sw sw-p"><i></i><i></i><b></b></span>',
  exhibit: '<span class="sw sw-e"><i></i></span>',
  film: '<span class="sw sw-f"><i></i><i></i><i></i></span>'
};
function ocPanel() {
  const p = myProfile(), sets = OcPage.cleanSets(p.oc), st = ocStyleOf(), W = OCW(), lay = ocLayoutOf();
  const nb = OcPage.cleanBlocks(linkBlocksOf(p), CLIENT() ? 'client' : 'artist').filter((b) => !b.hidden).length;
  return `<section class="panel col mt">
    <div class="between"><h2>我的${W.page}</h2><button class="btn" data-act="cardEdit">${sets.length ? W.edit : W.addBtn}</button></div>
    <div class="f"><span>版型</span><div class="seg oclay" role="group" aria-label="版型">${OcPage.LAYOUTS.map((l) => `<button type="button" class="${lay === l.id ? 'on' : ''}" data-act="ocLayout" data-v="${l.id}" aria-pressed="${lay === l.id}">${l.name}</button>`).join('')}</div>
      <span class="hint">${lay === 'full' ? '完整：個人連結頁，用區塊整合委託狀態、委託表單、價目、商店、贊助和作品集，同一個網址。' : `簡易：原本的${W.page}，${OcPage.STYLES.length} 種樣式可選。`}</span></div>
    ${lay === 'full' ? `
    <div class="between lkpanel"><p class="hint" style="margin:0">目前有 ${nb} 個顯示中的區塊。可以拖曳排序、暫時隱藏，委託狀態、價目表和${W.set}會從帳本自動帶入。</p><button class="btn pri" data-act="linkEdit">編輯區塊</button></div>
    <div class="f"><span>網頁底色</span>${ocBgPicker(ocBgOf(), 'data-act="ocBg" data-v')}<span class="hint">選「預設」用米白；文字和卡片顏色會依底色深淺自動調整。</span></div>
    ${ocActions(p)}` : !sets.length ? (CLIENT() ? `<p class="hint" style="margin:0">在「編輯資料卡」最下面可以加入最多 ${OC_MAX} 組設定（設定名、設定圖、補充資訊），做成一頁網頁分享給繪師；對方也能把設定直接匯入名冊。</p>`
      : `<p class="hint" style="margin:0">在「編輯資料卡」最下面可以依分類加入最多 ${OC_MAX} 組作品集（分類名稱、代表作品、更多作品），做成作品集網頁分享給委託人；網頁上也會顯示你的 TAG 和名片代碼。</p>`) : `
    <div class="between lkpanel"><p class="hint" style="margin:0">把 ${sets.length} 組${W.set}做成一頁網頁。選一個樣式，可以先預覽，再匯出成網頁檔或發布到網路。</p><button class="btn pri" data-act="ocArrange">調整排版</button></div>
    <div class="ocstyles">${OcPage.STYLES.map((s) => `<button type="button" class="ocstyle ${st === s.id ? 'on' : ''}" data-act="ocStyle" data-v="${s.id}" aria-pressed="${st === s.id}">${OC_SWATCH[s.id]}<b>${s.name}</b><span>${s.desc}</span></button>`).join('')}</div>
    <div class="f"><span>網頁底色</span>${ocBgPicker(ocBgOf(), 'data-act="ocBg" data-v')}<span class="hint">選「預設」會用樣式本身的顏色；文字和卡片顏色會依底色深淺自動調整。</span></div>
    ${ocActions(p)}`}
  </section>`;
}
// 預覽、匯出、發布按鈕＋公開網址（兩種版型共用）
function ocActions(p) {
  const W = OCW();
  return `<div class="row"><button class="btn pri" data-act="ocPreview">預覽網頁</button><button class="btn" data-act="ocOpen">在瀏覽器打開</button><button class="btn" data-act="ocExport">匯出網頁檔</button><button class="btn" data-act="ocSaveAs" data-kind="pdf" ${S.ocSaving ? 'disabled' : ''}>${S.ocSaving === 'pdf' ? '產生中…' : '下載 PDF'}</button><button class="btn" data-act="ocSaveAs" data-kind="png" ${S.ocSaving ? 'disabled' : ''}>${S.ocSaving === 'png' ? '產生中…' : '下載 PNG'}</button><button class="btn" data-act="ocQr">QR code</button><button class="btn" data-act="ocPublish" ${S.ocBusy ? 'disabled' : ''}>${S.ocBusy ? escT(S.ocBusy) : p.ocUrl ? '更新網路上的網頁' : '發布到網路'}</button></div>
    ${p.ocUrl ? `<div class="f"><span>公開網址（任何人打開都能看）</span><div class="row" style="flex-wrap:nowrap"><input type="text" readonly class="mono" value="${esc(p.ocUrl)}" aria-label="${W.page}網址"><button class="btn sm" data-act="ocCopyUrl">複製</button><button class="btn sm pri" data-act="copyShort" data-url="${esc(p.ocUrl)}">複製縮網址</button><button class="btn sm" data-act="customShort" data-url="${esc(p.ocUrl)}">自訂縮網址</button><button class="btn sm" data-act="ext" data-url="${esc(p.ocUrl)}">開啟 ↗</button></div>
      ${shortOf(p.ocUrl) ? `<span class="hint">縮網址：<span class="mono">${esc(shortOf(p.ocUrl))}</span></span>` : ''}
      <span class="hint">${CLIENT() ? '存好資料卡後會自動更新網路上的網頁。名片代碼會附上設定的文字和網頁網址，圖片請對方到網頁上看。' : '存好資料卡後會自動更新網路上的網頁。對方用長代碼或短代碼匯入時，都會從這個網頁抓你的作品圖，依分類放進名冊的「作品集」（GIF 也會保留動畫）。'}</span></div>`
      : '<p class="hint" style="margin:0">「發布到網路」會用「Google 同步」同一個腳本放網頁，不用另外架網站。圖片會壓縮後直接包在網頁裡，不會放到雲端硬碟，別人也查不到你的 Google 帳號。</p>'}`;
}
// ───────── 拖曳排序（滑鼠、觸控都能用；連結頁區塊、作品集、網頁排版共用） ─────────
// 拖 handle（按鈕）；項目有 data-dg="群組"，可以放進同群組的清單 data-dl="群組"（可以跨清單，例如作品換分類）
// 放開時呼叫 onDrop(項目, 目標清單, 新位置)；handle 按 ↑↓ 鍵也能移動
function dragSort(root, onDrop) {
  const itemsIn = (L, g, skip) => [...L.children].filter((c) => c.dataset && c.dataset.dg === g && c !== skip);
  root.addEventListener('keydown', (e) => {
    const hd = e.target.closest && e.target.closest('[data-dh]'); if (!hd || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const el = hd.closest('[data-dg]'), L = el && el.parentNode; if (!L) return;
    const all = itemsIn(L, el.dataset.dg), i = all.indexOf(el), to = i + (e.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= all.length) return;
    e.preventDefault(); onDrop(el, L, to, true);
  });
  root.addEventListener('pointerdown', (e) => {
    const hd = e.target.closest && e.target.closest('[data-dh]'); if (!hd || e.button > 0) return;
    const el = hd.closest('[data-dg]'); if (!el) return;
    e.preventDefault();
    const g = el.dataset.dg, r = el.getBoundingClientRect(), dy = e.clientY - r.top;
    const scroller = el.closest('[data-dscroll]') || el.closest('.modal');
    const ph = document.createElement('div'); ph.className = 'dgph'; ph.style.height = r.height + 'px';
    let ghost = null, moved = false;
    const begin = () => {
      moved = true;
      ghost = el.cloneNode(true); ghost.classList.add('dgghost');
      Object.assign(ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', pointerEvents: 'none', zIndex: 9999, margin: 0 });
      document.body.appendChild(ghost);
      el.after(ph); el.classList.add('dghide');
      document.body.classList.add('dragging-now');
    };
    const move = (ev) => {
      if (!moved) { if (Math.abs(ev.clientY - e.clientY) < 4 && Math.abs(ev.clientX - e.clientX) < 4) return; begin(); }
      ghost.style.top = (ev.clientY - dy) + 'px';
      if (scroller) { const b = scroller.getBoundingClientRect(); if (ev.clientY < b.top + 40) scroller.scrollTop -= 14; else if (ev.clientY > b.bottom - 40) scroller.scrollTop += 14; }
      // 找滑鼠下面的清單（巢狀時取最裡面那層）
      const lists = [...(root.matches(`[data-dl="${g}"]`) ? [root] : []), ...root.querySelectorAll(`[data-dl="${g}"]`)].filter((L) => !el.contains(L)).filter((L) => { const b = L.getBoundingClientRect(); return ev.clientX >= b.left - 6 && ev.clientX <= b.right + 6 && ev.clientY >= b.top - 10 && ev.clientY <= b.bottom + 10; });
      const L = lists[lists.length - 1]; if (!L) return;
      const kids = itemsIn(L, g, el);
      const next = kids.find((c) => { const b = c.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
      if (next) { if (next.previousSibling !== ph) L.insertBefore(ph, next); }
      else if (kids.length) { const last = kids[kids.length - 1]; if (last.nextSibling !== ph) last.after(ph); }
      else if (ph.parentNode !== L) L.prepend(ph);
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (!moved) return;
      ghost.remove(); document.body.classList.remove('dragging-now');
      const L = ph.parentNode, to = L ? itemsIn(L, g, el).filter((c) => c.compareDocumentPosition(ph) & Node.DOCUMENT_POSITION_FOLLOWING).length : -1;
      ph.remove(); el.classList.remove('dghide');
      if (L && to >= 0) onDrop(el, L, to, false);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });
}
const dragHandle = (label) => `<button type="button" class="dgh" data-dh title="拖曳排序（也可以按 ↑↓ 鍵）" aria-label="${label || '拖曳排序'}">⠿</button>`;
// 作品集草稿：把分類或作品移到新位置（作品可以換到別的分類）
function ocDragMove(sets, el, L, to) {
  if (el.dataset.dg === 'ocs') {
    const from = +el.dataset.si; if (!sets[from]) return false;
    const [x] = sets.splice(from, 1); sets.splice(Math.min(to, sets.length), 0, x); return true;
  }
  if (el.dataset.dg === 'ocx') {
    const a = sets[+el.dataset.si], b = sets[+L.dataset.si]; if (!a || !b) return false;
    const xi = +el.dataset.xi; if (!a.extras[xi]) return false;
    if (a !== b && b.extras.length >= OcPage.MAX_EXTRAS) { toast(`那一組已經滿了（最多 ${OcPage.MAX_EXTRAS} 則）`); return false; }
    const [x] = a.extras.splice(xi, 1); b.extras.splice(Math.min(to, b.extras.length), 0, x); return true;
  }
  return false;
}

// ───────── 簡易版型：網頁排版（拖曳區塊、分類、文字和圖片，右邊即時預覽） ─────────
function arPartSummary(id, p) {
  const cut = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
  switch (id) {
    case 'intro': return p.intro ? esc(cut(p.intro, 30)) : '（資料卡沒填，不會顯示）';
    case 'meta': { const l = [p.openStatus, ...(p.tags || []).map((t) => '#' + t)].filter(Boolean); return l.length ? esc(cut(l.join(' '), 30)) : '（沒有接單狀態和 TAG，不會顯示）'; }
    case 'links': { const l = (p.socials || []).filter((s) => s.url).map((s) => s.platform || s.url); return l.length ? esc(cut(l.join('、'), 30)) : '（沒有社群連結，不會顯示）'; }
    case 'card': return '對方一鍵把你加進名冊';
    case 'recs': { const n = myRecs(p).length; return n ? `${n} 位繪師` : '（還沒有推薦繪師，不會顯示）'; }
    case 'share': return '網頁網址和「複製網址」按鈕（發布後才有）';
    default: return '';
  }
}
function arList() {
  const d = S.arDraft, p = myProfile(), W = OCW();
  const xRow = (x, si, xi) => `<div class="arx" data-dg="ocx" data-si="${si}" data-xi="${xi}">${dragHandle('拖曳這則')}${x.kind === 'image'
    ? `<img src="${esc(imgUrl(x.image.file))}" alt=""><span class="grow">${x.text ? esc(x.text) : '<span class="sub">（圖片）</span>'}</span>`
    : `<span class="arxt" aria-hidden="true">Aa</span><span class="grow">${x.text ? esc(x.text.replace(/\s+/g, ' ').slice(0, 60)) : '<span class="sub">（空白文字）</span>'}</span>`}</div>`;
  const setRow = (s, si) => `<div class="arset" data-dg="ocs" data-si="${si}"><div class="arsh">${dragHandle('拖曳這組')}${s.image ? `<img src="${esc(imgUrl(s.image.file))}" alt="">` : '<span class="arnoimg">—</span>'}<b class="grow">${esc(s.name || `${W.set} ${si + 1}`)}</b><span class="sub">${s.extras.length} 則</span></div>
    <div class="arxs" data-dl="ocx" data-si="${si}">${s.extras.map((x, xi) => xRow(x, si, xi)).join('')}</div></div>`;
  return d.order.map((o, i) => { const inf = OcPage.PARTS.find((x) => x.id === o.id) || { name: o.id, icon: '▫' };
    const name = o.id === 'works' ? (CLIENT() ? '設定' : '作品分類') : inf.name;
    return `<div class="lkit arit ${o.hidden ? 'off' : ''}" data-dg="part" data-i="${i}">
    <div class="lkhead">${dragHandle('拖曳這個區塊')}<span class="lkic" aria-hidden="true">${inf.icon}</span>
      <span class="lkt"><b>${escT(name)}${o.hidden ? ' <span class="tag">已隱藏</span>' : ''}</b><span class="sub">${o.id === 'works' ? `${d.sets.length} 組，可以拖曳換順序；文字和圖片可以拖到別組` : arPartSummary(o.id, p)}</span></span>
      ${inf.fixed ? '' : `<span class="lkbtns"><button type="button" class="btn sm ghost" data-ar="hide" aria-label="${o.hidden ? '顯示' : '隱藏'}" title="${o.hidden ? '顯示' : '暫時隱藏'}">${o.hidden ? '◌' : '👁'}</button></span>`}</div>
    ${o.id === 'works' ? `<div class="arsets" data-dl="ocs">${d.sets.map(setRow).join('')}</div>` : ''}</div>`; }).join('');
}
function ocArrange() {
  const p = myProfile(), kind = CLIENT() ? 'client' : 'artist';
  S.arDraft = { order: OcPage.cleanOrder(p.ocOrder, kind), sets: JSON.parse(JSON.stringify(OcPage.cleanSets(p.oc))), style: ocStyleOf() };
  openModal(`<div class="between"><h2>調整網頁排版</h2><div class="seg ocsty" role="group" aria-label="樣式">${OcPage.STYLES.map((s) => `<button type="button" data-arst="${s.id}" class="${S.arDraft.style === s.id ? 'on' : ''}" aria-pressed="${S.arDraft.style === s.id}">${s.name}</button>`).join('')}</div></div>
    <div class="lked mt">
      <div class="lkleft col" data-dscroll><p class="hint" style="margin:0">拿 ⠿ 拖曳排序（也可以點 ⠿ 後按 ↑↓ 鍵）。頭像和名字固定在最上面；${CLIENT() ? '設定' : '作品分類'}裡的文字和圖片可以穿插排列，也可以拖到別組。內容請到「編輯資料卡」修改。</p>
        <div class="col lklist" data-dl="part" data-arlist>${arList()}</div></div>
      <div class="ocframe-wrap lkright"><div class="ocdev" role="group" aria-label="畫面寬度"><button type="button" data-ocw="100%" class="on">電腦</button><button type="button" data-ocw="390px">手機</button></div><iframe class="ocframe" title="網頁排版預覽" sandbox></iframe></div>
    </div>
    <form><div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">儲存</button></div></form>`, {
    wide: true, cls: 'lkmodal armodal',
    onOpen: (root) => {
      const fr = root.querySelector('.ocframe'), list = root.querySelector('[data-arlist]');
      let seq = 0, timer = 0;
      const load = async () => { if (!S.arDraft) return; const my = ++seq; const { data } = await ocBuild(false, null, { sets: S.arDraft.sets, order: S.arDraft.order }); if (my === seq && S.arDraft) fr.srcdoc = OcPage.render(data, S.arDraft.style, Object.assign({ langSwitch: false }, ocOpts())); };
      const later = () => { clearTimeout(timer); timer = setTimeout(load, 350); };
      const redraw = (focusSel) => { list.innerHTML = tr(arList()); later(); if (focusSel) { const f = list.querySelector(focusSel); if (f) f.focus(); } };
      root.addEventListener('click', (e) => {
        const w = e.target.closest('[data-ocw]');
        if (w) { fr.style.width = w.dataset.ocw; root.querySelectorAll('[data-ocw]').forEach((x) => x.classList.toggle('on', x === w)); return; }
        const st = e.target.closest('[data-arst]');
        if (st) { S.arDraft.style = st.dataset.arst; root.querySelectorAll('[data-arst]').forEach((x) => { x.classList.toggle('on', x === st); x.setAttribute('aria-pressed', x === st); }); later(); return; }
        const b = e.target.closest('[data-ar]'); if (!b) return;
        const it = b.closest('.arit'), o = it && S.arDraft.order[+it.dataset.i]; if (!o) return;
        if (o.hidden) delete o.hidden; else o.hidden = true;
        redraw();
      });
      dragSort(list, (el, L, to, kb) => {
        let sel = '';
        if (el.dataset.dg === 'part') { const a = S.arDraft.order, from = +el.dataset.i; const [x] = a.splice(from, 1); a.splice(to, 0, x); sel = `.arit[data-i="${to}"] > .lkhead [data-dh]`; }
        else if (!ocDragMove(S.arDraft.sets, el, L, to)) return;
        else sel = el.dataset.dg === 'ocs' ? `.arset[data-si="${to}"] > .arsh [data-dh]` : `.arx[data-si="${L.dataset.si}"][data-xi="${to}"] [data-dh]`;
        redraw(kb ? sel : '');
      });
      fr.srcdoc = '<p style="font-family:sans-serif;padding:24px;color:#888">載入中…</p>';
      load();
    },
    onSubmit: async () => {
      const kind = CLIENT() ? 'client' : 'artist', prev = myProfile();
      const order = OcPage.cleanOrder(S.arDraft.order, kind), sets = OcPage.cleanSets(S.arDraft.sets);
      const before = JSON.stringify([OcPage.cleanOrder(prev.ocOrder, kind), OcPage.cleanSets(prev.oc), ocStyleOf()]);
      S.db.settings.profile = Object.assign({}, S.db.settings.profile || prev, { ocOrder: order, oc: sets, ocStyle: S.arDraft.style });
      S.arDraft = null; S.modal = null;
      await commit('已儲存網頁排版');
      if (before !== JSON.stringify([order, sets, ocStyleOf()]) && myProfile().ocUrl && ocLayoutOf() === 'simple') ocAutoPublish();
    }
  });
}
// ───────── 完整版型：區塊編輯器（左邊區塊清單，右邊即時預覽） ─────────
const LK_INFO = (t) => OcPage.BLOCKS.find((b) => b.id === t) || { name: t, icon: '▫' };
const lkFixUrl = (u) => { u = String(u || '').trim(); return !u || /^https?:\/\//i.test(u) ? u : 'https://' + u.replace(/^\/+/, ''); };
function lkSummary(b) {
  const cut = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
  const p = myProfile();
  switch (b.type) {
    case 'note': case 'heading': return b.text ? esc(cut(b.text, 28)) : '（還沒填）';
    case 'status': return `${p.openStatus ? esc(p.openStatus) : '接單狀態未設定'}・${b.cap ? `名額 ${b.cap}` : '不顯示名額'}`;
    case 'buttons': { const l = (b.items || []).map((x) => x.label).filter(Boolean); return l.length ? esc(cut(l.join('、'), 32)) : '（還沒有按鈕）'; }
    case 'cards': { const l = (b.items || []).map((x) => x.title).filter(Boolean); return `${{ two: '兩欄', one: '一欄', wide: '橫向' }[b.layout || 'two']}・${l.length ? esc(cut(l.join('、'), 26)) : '還沒有卡片'}`; }
    case 'price': { const all = S.db.settings.priceTemplates || []; if (!all.length) return '還沒有價目表方案'; const l = (b.ids && b.ids.length ? b.ids.map((id) => all.find((t) => t.id === id)).filter(Boolean) : all.slice(0, 3)).map((t) => t.name); return esc(cut(l.join('、'), 32)); }
    case 'works': { const n = OcPage.cleanSets(p.oc).length; return n ? `${n} 組${OCW().set}` : `還沒有${OCW().set}（在「編輯資料卡」加入）`; }
    case 'card': return '對方一鍵把你加進名冊';
    default: return '';
  }
}
function lkForm(b) {
  const i = (f, v, ph, max) => `<input type="text" data-lkf="${f}" value="${esc(v || '')}" placeholder="${ph || ''}" maxlength="${max || 80}">`;
  const it = (j, f, v, ph, max) => `<input type="text" data-lki="${j}" data-lkf="${f}" value="${esc(v || '')}" placeholder="${ph || ''}" maxlength="${max || 80}">`;
  switch (b.type) {
    case 'note': return `<label class="f">公告內容<textarea data-lkf="text" rows="3" maxlength="600" placeholder="例：12 月檔期已滿，1 月名額 12/10 晚上 8 點開放">${esc(b.text || '')}</textarea></label>`;
    case 'heading': return `<label class="f">小標題${i('text', b.text, '例：商店與贊助', 60)}</label>`;
    case 'status': return `<label class="f">每月名額（0＝不顯示名額，只顯示件數）<input type="number" min="0" max="99" data-lkf="cap" value="${b.cap || 0}"></label>
      <p class="hint" style="margin:0">接單狀態和「看排單」連結用資料卡的「接單狀態」「排單頁網址」；製作中、排隊的件數會從帳本自動算（不會顯示委託人名字）。</p>`;
    case 'price': { const all = S.db.settings.priceTemplates || [];
      return `<label class="f">標題${i('title', b.title, '價目表', 30)}</label>
      ${all.length ? `<div class="f"><span>要顯示的方案（都不勾＝前 3 個）</span><div class="lkchk">${all.map((t) => `<label class="chk"><input type="checkbox" data-lkid="${esc(t.id)}" ${(b.ids || []).includes(t.id) ? 'checked' : ''}> ${esc(t.name || t.type || '方案')}（${t.price ? money(t.price) : '另議'}）</label>`).join('')}</div></div>` : '<p class="hint warnc" style="margin:0">還沒有價目表方案，請到「設定與備份 › 價目表（方案範本）」新增。</p>'}
      <p class="hint" style="margin:0">「完整價目」連結用資料卡的「價目表網址」。</p>`; }
    case 'works': return `<label class="f">標題${i('title', b.title, CLIENT() ? '我的設定' : '作品集', 30)}</label><p class="hint" style="margin:0">內容來自「編輯資料卡」的${OCW().set}：每組顯示一張代表圖，點「看全部」展開全部圖片和說明。名片代碼匯入時也是從這裡抓圖。</p>`;
    case 'card': return '<p class="hint" style="margin:0">顯示你的名片代碼，對方按一下就能用「繪師委託帳本」把你加進名冊。</p>';
    case 'buttons': return `<label class="chk"><input type="checkbox" data-lkf="main" ${b.main !== false ? 'checked' : ''}> 第一個按鈕用主色（最醒目）</label>
      ${(b.items || []).map((x, j) => `<div class="lkrow" data-j="${j}">${it(j, 'label', x.label, '按鈕文字，例：填寫委託表單', 40)}${it(j, 'sub', x.sub, '小字說明（選填）', 60)}${it(j, 'url', x.url, 'https:// 網址', 600)}<button type="button" class="btn sm ghost" data-lk="rmItem" aria-label="移除這個按鈕">×</button></div>`).join('')}
      ${(b.items || []).length < OcPage.MAX_ITEMS ? '<button type="button" class="btn sm" data-lk="addItem" style="width:max-content">＋ 新增按鈕</button>' : ''}
      <p class="hint" style="margin:0">沒填網址的按鈕不會顯示在網頁上。</p>`;
    case 'cards': return `<label class="f">排列<select data-lkf="layout"><option value="two" ${b.layout === 'two' ? 'selected' : ''}>兩欄（適合商店、圖包）</option><option value="one" ${b.layout === 'one' ? 'selected' : ''}>一欄大圖</option><option value="wide" ${b.layout === 'wide' ? 'selected' : ''}>橫向（圖在左，適合贊助方案）</option></select></label>
      ${(b.items || []).map((x, j) => `<div class="lkcard" data-j="${j}"><div class="lkimg">${x.image ? `<img src="${esc(imgUrl(x.image.file))}" alt=""><button type="button" class="btn sm ghost" data-lk="rmImg">移除圖</button>` : '<button type="button" class="btn sm" data-lk="pickImg">選擇封面圖</button>'}</div>
        <div class="lkcf">${it(j, 'title', x.title, '標題，例：周邊小舖', 40)}${it(j, 'tag', x.tag, '小標籤（選填，例：新品）', 12)}${it(j, 'sub', x.sub, '說明（選填）', 120)}${it(j, 'url', x.url, 'https:// 網址（商店、Patreon…）', 600)}</div>
        <button type="button" class="btn sm ghost" data-lk="rmItem" aria-label="移除這張卡片">×</button></div>`).join('')}
      ${(b.items || []).length < OcPage.MAX_ITEMS ? '<button type="button" class="btn sm" data-lk="addItem" style="width:max-content">＋ 新增卡片</button>' : ''}`;
    default: return '';
  }
}
function lkList() {
  const d = S.linkDraft || [];
  return d.map((b, i) => { const inf = LK_INFO(b.type); return `<div class="lkit ${b.hidden ? 'off' : ''} ${S.linkOpen === b.id ? 'open' : ''}" data-dg="lk" data-i="${i}">
    <div class="lkhead">${dragHandle('拖曳這個區塊')}<span class="lkic" aria-hidden="true">${inf.icon}</span>
      <button type="button" class="lkt" data-lk="edit" aria-expanded="${S.linkOpen === b.id}"><b>${escT(inf.name)}${inf.auto ? ' <span class="tag pri">自動</span>' : ''}${b.hidden ? ' <span class="tag">已隱藏</span>' : ''}</b><span class="sub">${lkSummary(b)}</span></button>
      <span class="lkbtns"><button type="button" class="btn sm ghost" data-lk="up" ${i === 0 ? 'disabled' : ''} aria-label="上移">↑</button><button type="button" class="btn sm ghost" data-lk="down" ${i === d.length - 1 ? 'disabled' : ''} aria-label="下移">↓</button><button type="button" class="btn sm ghost" data-lk="hide" aria-label="${b.hidden ? '顯示' : '隱藏'}" title="${b.hidden ? '顯示' : '暫時隱藏'}">${b.hidden ? '◌' : '👁'}</button><button type="button" class="btn sm ghost danger" data-lk="rm" aria-label="刪除區塊">🗑</button></span></div>
    ${S.linkOpen === b.id ? `<div class="lkform col">${lkForm(b)}</div>` : ''}</div>`; }).join('') || '<div class="sub">還沒有區塊，從下面新增。</div>';
}
function lkAddMenu() {
  const kinds = OcPage.BLOCKS.filter((b) => !(CLIENT() && b.artist));
  const btn = (b) => `<button type="button" class="lkadd" data-lkadd="${b.id}"><b>${b.icon} ${escT(b.name)}</b><span>${escT(b.desc)}</span></button>`;
  return `<div class="lkmenu"><div class="sub">一般</div><div class="lkgrid">${kinds.filter((b) => !b.auto).map(btn).join('')}</div><div class="sub">從帳本自動帶入</div><div class="lkgrid">${kinds.filter((b) => b.auto).map(btn).join('')}</div></div>`;
}
function linkEditor() {
  const p = myProfile(), kind = CLIENT() ? 'client' : 'artist';
  S.linkDraft = JSON.parse(JSON.stringify(OcPage.cleanBlocks(linkBlocksOf(p), kind)));
  S.linkWideDraft = p.linkWide === 'one' ? 'one' : 'two';
  S.linkOpen = '';
  openModal(`<div class="between"><h2>編輯連結頁區塊</h2><label class="row" style="gap:8px;align-items:center"><span class="sub">電腦版版面</span><select data-lkwide><option value="two" ${S.linkWideDraft === 'two' ? 'selected' : ''}>左右兩欄</option><option value="one" ${S.linkWideDraft === 'one' ? 'selected' : ''}>單欄置中</option></select></label></div>
    <div class="lked mt">
      <div class="lkleft col" data-dscroll><p class="hint" style="margin:0">拖曳 ⠿ 或按 ↑↓ 排序，點區塊名稱編輯內容。頭像、名字、介紹和社群連結用資料卡的內容，固定在最上面。</p>
        <div class="col lklist" data-lklist data-dl="lk">${lkList()}</div>
        <details class="lkmore"><summary class="btn">＋ 新增區塊</summary>${lkAddMenu()}</details></div>
      <div class="ocframe-wrap lkright"><div class="ocdev" role="group" aria-label="畫面寬度"><button type="button" data-ocw="390px" class="on">手機</button><button type="button" data-ocw="100%">電腦</button></div><iframe class="ocframe" title="個人連結頁預覽" sandbox style="width:390px"></iframe></div>
    </div>
    <form><div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">儲存</button></div></form>`, {
    wide: true, cls: 'lkmodal',
    onOpen: (root) => {
      const fr = root.querySelector('.ocframe'), list = root.querySelector('[data-lklist]');
      let seq = 0, timer = 0;
      const load = async () => { const my = ++seq; const { data } = await ocBuild(false, null, { links: S.linkDraft, wide: S.linkWideDraft }); if (my === seq) fr.srcdoc = OcPage.renderLinks(data, Object.assign(ocOpts(), { langSwitch: false })); };
      const later = () => { clearTimeout(timer); timer = setTimeout(load, 450); };
      const redraw = () => { list.innerHTML = tr(lkList()); later(); };
      const at = (el) => { const it = el.closest('.lkit'); return it ? +it.dataset.i : -1; };
      const move = (a, b) => { if (b < 0 || b >= S.linkDraft.length || a === b) return; const [x] = S.linkDraft.splice(a, 1); S.linkDraft.splice(b, 0, x); };
      root.addEventListener('click', async (e) => {
        const w = e.target.closest('[data-ocw]');
        if (w) { fr.style.width = w.dataset.ocw; root.querySelectorAll('[data-ocw]').forEach((x) => x.classList.toggle('on', x === w)); return; }
        const add = e.target.closest('[data-lkadd]');
        if (add) {
          const t = add.dataset.lkadd, nb = { id: 'b' + uid().slice(0, 8), type: t };
          if (t === 'buttons') Object.assign(nb, { main: !S.linkDraft.some((b) => b.type === 'buttons'), items: [{ label: '', sub: '', url: '' }] });
          if (t === 'cards') Object.assign(nb, { layout: 'two', items: [{ title: '', sub: '', tag: '', url: '' }] });
          if (t === 'status') nb.cap = 0;
          if (t === 'price') nb.ids = [];
          if (S.linkDraft.length >= OcPage.MAX_BLOCKS) { toast(`最多 ${OcPage.MAX_BLOCKS} 個區塊`); return; }
          S.linkDraft.push(nb); S.linkOpen = nb.id; root.querySelector('.lkmore').open = false; redraw();
          const el = list.lastElementChild; if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
          return;
        }
        const b = e.target.closest('[data-lk]'); if (!b) return;
        const i = at(b), blk = S.linkDraft[i]; if (!blk) return;
        const row = b.closest('[data-j]'), j = row ? +row.dataset.j : -1;
        switch (b.dataset.lk) {
          case 'edit': S.linkOpen = S.linkOpen === blk.id ? '' : blk.id; break;
          case 'up': move(i, i - 1); break;
          case 'down': move(i, i + 1); break;
          case 'hide': if (blk.hidden) delete blk.hidden; else blk.hidden = true; break;
          case 'rm': if (!confirm(`刪除「${LK_INFO(blk.type).name}」區塊？`)) return; S.linkDraft.splice(i, 1); break;
          case 'addItem': blk.items = blk.items || []; blk.items.push(blk.type === 'cards' ? { title: '', sub: '', tag: '', url: '' } : { label: '', sub: '', url: '' }); break;
          case 'rmItem': blk.items.splice(j, 1); break;
          case 'pickImg': { const r = await api.pickFiles('refs', { images: true, single: true }); if (r && r[0] && blk.items[j]) blk.items[j].image = { file: r[0].file, name: r[0].name }; break; }
          case 'rmImg': if (blk.items[j]) delete blk.items[j].image; break;
          default: return;
        }
        redraw();
      });
      // 打字：只改草稿和預覽，不重畫清單（游標才不會跑掉）
      const onInput = (e) => {
        const t = e.target;
        if (t.matches('[data-lkwide]')) { S.linkWideDraft = t.value === 'one' ? 'one' : 'two'; later(); return; }
        const i = at(t), blk = S.linkDraft[i]; if (!blk) return;
        if (t.matches('[data-lkid]')) { const id = t.dataset.lkid; blk.ids = (blk.ids || []).filter((x) => x !== id); if (t.checked) blk.ids.push(id); }
        else if (t.matches('[data-lki]')) { const x = blk.items[+t.dataset.lki]; if (x) x[t.dataset.lkf] = t.value; }
        else if (t.matches('[data-lkf]')) { const f = t.dataset.lkf; blk[f] = t.type === 'checkbox' ? t.checked : f === 'cap' ? Math.max(0, Math.min(99, Math.floor(+t.value || 0))) : t.value; }
        else return;
        const sm = t.closest('.lkit').querySelector('.lkt .sub'); if (sm) sm.innerHTML = tr(lkSummary(blk));
        later();
      };
      root.addEventListener('input', onInput);
      root.addEventListener('change', (e) => { onInput(e); if (e.target.matches('[data-lkf=layout]')) redraw(); });
      // 拖曳排序（拿 ⠿ 拖，觸控也可以）
      dragSort(list, (el, L, to, kb) => { move(+el.dataset.i, to); redraw(); if (kb) { const f = list.querySelector(`.lkit[data-i="${to}"] [data-dh]`); if (f) f.focus(); } });
      fr.srcdoc = '<p style="font-family:sans-serif;padding:24px;color:#888">載入中…</p>';
      load();
    },
    onSubmit: async () => {
      const kind = CLIENT() ? 'client' : 'artist';
      const blocks = OcPage.cleanBlocks(S.linkDraft, kind).map((b) => (b.items ? Object.assign(b, { items: b.items.map((x) => Object.assign(x, { url: lkFixUrl(x.url) })) }) : b));
      const prev = myProfile(), before = JSON.stringify([prev.links || [], prev.linkWide || 'two']);
      S.db.settings.profile = Object.assign({}, S.db.settings.profile || prev, { links: blocks, linkWide: S.linkWideDraft });
      S.linkDraft = null; S.modal = null;
      await commit('已儲存連結頁區塊');
      if (before !== JSON.stringify([blocks, S.linkWideDraft]) && myProfile().ocUrl && ocLayoutOf() === 'full') ocAutoPublish();
    }
  });
}
function ocPreviewModal(style) {
  S.ocPrevStyle = style || ocStyleOf();
  S.ocPrevBg = ocBgOf();
  const full = ocLayoutOf() === 'full';
  openModal(`<div class="between"><h2>${full ? '個人連結頁' : OCW().page}預覽</h2><div class="seg ocsty" role="group" aria-label="樣式" ${full ? 'hidden' : ''}>${OcPage.STYLES.map((s) => `<button type="button" data-ocprev="${s.id}" class="${S.ocPrevStyle === s.id ? 'on' : ''}" aria-pressed="${S.ocPrevStyle === s.id}">${s.name}</button>`).join('')}</div></div>
    <div class="row mt" style="align-items:center;gap:10px"><span class="sub">底色</span><div data-ocbgwrap>${ocBgPicker(S.ocPrevBg, 'data-ocbg')}</div></div>
    <div class="ocframe-wrap mt"><div class="ocdev" role="group" aria-label="畫面寬度"><button type="button" data-ocw="100%" class="on">電腦</button><button type="button" data-ocw="390px">手機</button></div><iframe class="ocframe" title="設定網頁預覽" sandbox></iframe></div>
    <p class="hint" style="margin:6px 0 0">發布後的網頁右下角有語言選單，訪客可以自己換成繁中、簡中、英文或日文。</p>
    <form><div class="foot"><button type="button" class="btn" data-act="close">關閉</button><button class="btn pri" type="submit">${full ? '用這個底色' : '用這個樣式和底色'}</button></div></form>`, {
    wide: true,
    onOpen: async (root) => {
      const fr = root.querySelector('.ocframe');
      let seq = 0;
      const load = async () => { const my = ++seq; const html = await ocHtml(S.ocPrevStyle, S.ocPrevBg, true); if (my === seq) fr.srcdoc = html; };
      const setBg = (v) => { S.ocPrevBg = OcPage.okHex(v); root.querySelector('[data-ocbgwrap]').innerHTML = tr(ocBgPicker(S.ocPrevBg, 'data-ocbg')); load(); };
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-ocprev]');
        if (b) { S.ocPrevStyle = b.dataset.ocprev; root.querySelectorAll('[data-ocprev]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); load(); }
        const g = e.target.closest('[data-ocbg]');
        if (g) setBg(g.dataset.ocbg);
        const w = e.target.closest('[data-ocw]');
        if (w) { fr.style.width = w.dataset.ocw; root.querySelectorAll('[data-ocw]').forEach((x) => x.classList.toggle('on', x === w)); }
      });
      root.addEventListener('change', (e) => { if (e.target.matches('[data-ocbgc]')) setBg(e.target.value); });
      fr.srcdoc = '<p style="font-family:sans-serif;padding:24px;color:#888">載入中…</p>';
      load();
    },
    onSubmit: async () => {
      const before = myProfile(), changed = before.ocStyle !== S.ocPrevStyle || OcPage.okHex(before.ocBg) !== S.ocPrevBg;
      S.db.settings.profile = Object.assign({}, S.db.settings.profile || myProfile(), { ocStyle: S.ocPrevStyle, ocBg: S.ocPrevBg }); S.modal = null; await commit('已套用樣式和底色');
      if (changed && myProfile().ocUrl) ocAutoPublish();
    }
  });
}

// 資料卡頭像：選一張圖，可縮放、拖曳調整位置，顯示時裁成圓形
// 裁切方式：z＝放大倍率（1～4），x、y＝裁切框在圖上的位置（0～1，0.5 是置中）
const avCropOf = (a) => ({ z: Math.min(4, Math.max(1, +a.z || 1)), x: Math.min(1, Math.max(0, a.x == null ? 0.5 : +a.x)), y: Math.min(1, Math.max(0, a.y == null ? 0.5 : +a.y)) });
function avRect(img, a) {
  const { z, x, y } = avCropOf(a || {});
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const side = Math.min(w, h) / z;
  return { sx: (w - side) * x, sy: (h - side) * y, side };
}
// 把頭像畫在 ctx 的圓形裡（cx, cy 是圓心，r 是半徑）
function drawAvatar(ctx, img, a, cx, cy, r) {
  const { sx, sy, side } = avRect(img, a);
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.drawImage(img, sx, sy, side, side, cx - r, cy - r, r * 2, r * 2); ctx.restore();
}
async function avImage(file, max) {
  try { const data = await api.imageData(file, max || 800); if (!data) return null; const img = new Image(); img.src = data; await img.decode(); return img; } catch (e) { return null; }
}
// 依裁切設定做成正方形 JPEG（設定網頁用）
function avCropped(img, a, size) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size || 400;
  const { sx, sy, side } = avRect(img, a);
  const ctx = cv.getContext('2d'); ctx.drawImage(img, sx, sy, side, side, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', 0.9);
}
function avPick(nick) {
  const a = S.avatarDraft;
  if (!a) return `<div class="av lg" aria-hidden="true">${esc(([...String(nick || '')][0] || '?').toUpperCase())}</div>
    <div class="col" style="gap:6px"><div class="row"><button type="button" class="btn sm" data-av-act="pick">選擇頭像</button></div>
    <span class="hint">沒選就顯示名字的第一個字。</span></div>`;
  const c = avCropOf(a);
  return `<canvas class="avcrop" width="280" height="280" tabindex="0" role="img" aria-label="頭像裁切預覽：拖曳或用方向鍵移動，滑鼠滾輪或 + − 鍵縮放"></canvas>
    <div class="col avctl" style="gap:8px">
      <label class="avz">縮放<input type="range" min="1" max="4" step="0.01" value="${c.z}" data-av-z aria-label="頭像縮放"><output data-av-zv>${Math.round(c.z * 100)}%</output></label>
      <label class="avz">左右<input type="range" min="0" max="1" step="0.005" value="${c.x}" data-av-x aria-label="頭像左右位置"></label>
      <label class="avz">上下<input type="range" min="0" max="1" step="0.005" value="${c.y}" data-av-y aria-label="頭像上下位置"></label>
      <label class="chk nsfwc"><input type="checkbox" data-av-nsfw ${a.nsfw ? 'checked' : ''}> 頭像是 NSFW（成人向）</label>
      <div class="row"><button type="button" class="btn sm" data-av-act="pick">更換頭像</button><button type="button" class="btn sm ghost" data-av-act="reset">置中還原</button><button type="button" class="btn sm ghost danger" data-av-act="rm">移除</button></div>
      <span class="hint">在圓圈上拖曳可以移動位置，滑鼠滾輪可以縮放。</span></div>`;
}
// 頭像編輯器：畫預覽、拖曳、滾輪、方向鍵、滑桿
async function avBind(root) {
  const wrap = root.querySelector('[data-avwrap]'), cv = wrap.querySelector('.avcrop');
  if (!cv || !S.avatarDraft) return;
  const file = S.avatarDraft.file;
  const img = await avImage(file, 1200); if (!img || !S.avatarDraft || S.avatarDraft.file !== file) return;
  const ctx = cv.getContext('2d');
  const draw = () => {
    const c = avCropOf(S.avatarDraft);
    ctx.clearRect(0, 0, 280, 280);
    // 圓外淡淡顯示整張圖的這一塊，方便知道裁到哪
    const { sx, sy, side } = avRect(img, c);
    ctx.globalAlpha = 0.25; ctx.drawImage(img, sx, sy, side, side, 0, 0, 280, 280); ctx.globalAlpha = 1;
    drawAvatar(ctx, img, c, 140, 140, 130);
    ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(140, 140, 130, 0, Math.PI * 2); ctx.stroke();
    wrap.querySelector('[data-av-z]').value = c.z; wrap.querySelector('[data-av-x]').value = c.x; wrap.querySelector('[data-av-y]').value = c.y;
    wrap.querySelector('[data-av-zv]').textContent = Math.round(c.z * 100) + '%';
  };
  const set = (o) => { Object.assign(S.avatarDraft, avCropOf(Object.assign({}, S.avatarDraft, o))); draw(); };
  // 拖曳：滑鼠往右拖，圖往右跑（裁切框往左）
  let drag = null;
  cv.addEventListener('pointerdown', (e) => { drag = { px: e.clientX, py: e.clientY, x: S.avatarDraft.x == null ? 0.5 : S.avatarDraft.x, y: S.avatarDraft.y == null ? 0.5 : S.avatarDraft.y }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const c = avCropOf(S.avatarDraft), w = img.naturalWidth, h = img.naturalHeight, side = Math.min(w, h) / c.z;
    const scale = side / cv.getBoundingClientRect().width; // 畫面 1px 對應原圖幾 px
    const fx = w - side > 0 ? (drag.px - e.clientX) * scale / (w - side) : 0, fy = h - side > 0 ? (drag.py - e.clientY) * scale / (h - side) : 0;
    set({ x: drag.x + fx, y: drag.y + fy });
  });
  const end = () => { drag = null; };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); set({ z: avCropOf(S.avatarDraft).z * (e.deltaY < 0 ? 1.08 : 1 / 1.08) }); }, { passive: false });
  cv.addEventListener('keydown', (e) => {
    const c = avCropOf(S.avatarDraft), st = 0.02;
    const k = { ArrowLeft: { x: c.x - st }, ArrowRight: { x: c.x + st }, ArrowUp: { y: c.y - st }, ArrowDown: { y: c.y + st }, '+': { z: c.z * 1.08 }, '=': { z: c.z * 1.08 }, '-': { z: c.z / 1.08 } }[e.key];
    if (k) { e.preventDefault(); set(k); }
  });
  wrap.querySelector('[data-av-z]').addEventListener('input', (e) => set({ z: +e.target.value }));
  wrap.querySelector('[data-av-x]').addEventListener('input', (e) => set({ x: +e.target.value }));
  wrap.querySelector('[data-av-y]').addEventListener('input', (e) => set({ y: +e.target.value }));
  draw();
}
function formMyCard() {
  const p = myProfile(), artist = !CLIENT();
  S.avatarDraft = p.avatar && p.avatar.file ? Object.assign({ file: p.avatar.file, name: p.avatar.name || '' }, avCropOf(p.avatar)) : null;
  const socials = p.socials.length ? p.socials : [{ platform: 'X', url: '' }];
  const contacts = p.contacts.length ? p.contacts : [{ type: 'Discord', value: '' }];
  const sRow = (s) => `<div class="subrow"><select name="sp">${optListT(PLATFORMS, s.platform)}</select><input type="text" name="su" value="${esc(s.url)}" placeholder="https:// 網址"><button type="button" class="btn sm ghost" data-rmrow aria-label="移除">×</button></div>`;
  const cRow = (x) => `<div class="subrow"><select name="ct">${optListT(CONTACTS, x.type)}</select><input type="text" name="cv" value="${esc(x.value)}" placeholder="帳號、ID 或信箱"><button type="button" class="btn sm ghost" data-rmrow aria-label="移除">×</button></div>`;
  S.ocDraft = JSON.parse(JSON.stringify(p.oc && p.oc.length ? p.oc : [Object.assign(OcPage.emptySet(), { extras: [{ id: 'x' + uid().slice(0, 8), kind: 'text', text: '' }] })]));
  openModal(`<h2>編輯我的資料卡</h2>
  <form class="fgrid mt">
    <div class="f full"><span>頭像</span><div class="avpick" data-avwrap>${avPick(p.nickname)}</div></div>
    <label class="f">顯示名稱<input type="text" name="nickname" value="${esc(p.nickname)}" maxlength="60" required></label>
    ${artist ? `<label class="f">接單狀態<select name="openStatus"><option value="">（不顯示）</option>${optListT(['開放接單', '暫停接單', '只接熟客'], p.openStatus)}</select></label>` : '<span></span>'}
    <label class="f full">一句話介紹<textarea name="intro" maxlength="200" placeholder="${artist ? '例：擅長日系厚塗、VTuber 立繪，接急件' : '例：VTuber，喜歡可愛風格，常委託頭像和表符'}">${esc(p.intro)}</textarea></label>
    ${artist ? `<label class="f full">接的委託（用逗號分隔）<input type="text" name="types" value="${esc(p.types.join(', '))}"></label>
    <label class="f">排單頁網址<input type="text" inputmode="url" name="queueUrl" value="${esc(p.queueUrl)}" placeholder="https://"></label>
    <label class="f">價目表網址<input type="text" inputmode="url" name="priceUrl" value="${esc(p.priceUrl)}" placeholder="https://"></label>
    <label class="f full">收款方式（只寫名稱，用逗號分隔）<input type="text" name="payMethods" value="${esc(p.payMethods.join(', '))}" placeholder="例：郵局轉帳, LINE Pay, VGen"></label>
    <label class="f full">委託須知<textarea name="terms" maxlength="1500" placeholder="例：訂金 50%，草稿後不退款；修改 3 次內免費">${esc(p.terms)}</textarea></label>` : ''}
    <div class="f full"><span>聯繫方式</span><div data-rows="c">${contacts.map(cRow).join('')}</div><button type="button" class="btn sm" data-addrow="c" style="width:max-content">＋ 新增聯繫方式</button></div>
    <div class="f full"><span>社群連結</span><div data-rows="s">${socials.map(sRow).join('')}</div><button type="button" class="btn sm" data-addrow="s" style="width:max-content">＋ 新增社群</button></div>
    <label class="f full">回覆時段<input type="text" name="replyTime" value="${esc(p.replyTime)}" placeholder="例：平日晚上 8 點後"></label>
    ${artist ? `<label class="f full">我的 TAG（風格、題材，用逗號分隔）<input type="text" name="tags" value="${esc((p.tags || []).join(', '))}" placeholder="例：厚塗, 日系, 奇幻, 可愛, VTuber"></label>` : ''}
    <div class="f full ocwrap"><span class="ochead">${OCW().head}（最多 ${OC_MAX} 組）</span>
      <span class="hint">${OCW().hint}</span>
      <div class="col" data-oc>${ocEditor()}</div></div>
    <div class="foot full"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">儲存</button></div>
  </form>`, {
    wide: true,
    onOpen: (root) => { avBind(root);
      dragSort(root.querySelector('[data-oc]'), (el, L, to) => { ocSync(root); if (ocDragMove(S.ocDraft, el, L, to)) root.querySelector('[data-oc]').innerHTML = tr(ocEditor()); });
      root.addEventListener('click', async (e) => {
      if (e.target.matches('[data-av-nsfw]')) { if (S.avatarDraft) { if (e.target.checked) S.avatarDraft.nsfw = true; else delete S.avatarDraft.nsfw; } return; }
      if (await ocEditorClick(root, e)) return;
      const av = e.target.closest('[data-av-act]');
      if (av) {
        if (av.dataset.avAct === 'rm') S.avatarDraft = null;
        else if (av.dataset.avAct === 'reset') { if (S.avatarDraft) Object.assign(S.avatarDraft, { z: 1, x: 0.5, y: 0.5 }); }
        else { const r = await api.pickFiles('refs', { images: true, single: true }); if (r && r[0]) S.avatarDraft = { file: r[0].file, name: r[0].name, z: 1, x: 0.5, y: 0.5 }; }
        root.querySelector('[data-avwrap]').innerHTML = tr(avPick(root.querySelector('[name=nickname]').value));
        avBind(root);
        return;
      }
      const rm = e.target.closest('[data-rmrow]'); if (rm) { rm.parentElement.remove(); return; }
      const add = e.target.closest('[data-addrow]');
      if (add) root.querySelector(`[data-rows="${add.dataset.addrow}"]`).insertAdjacentHTML('beforeend', tr(add.dataset.addrow === 's' ? sRow({ platform: 'X', url: '' }) : cRow({ type: 'Discord', value: '' })));
    }); },
    onSubmit: async (fd) => {
      const list = (k) => String(fd.get(k) || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
      const su = fd.getAll('su'), cv = fd.getAll('cv');
      const fixUrl = (u) => { u = String(u || '').trim(); return !u || /^https?:\/\//i.test(u) ? u : 'https://' + u.replace(/^\/+/, ''); };
      const raw = {
        nickname: fd.get('nickname'), intro: fd.get('intro'), replyTime: fd.get('replyTime'),
        socials: fd.getAll('sp').map((pl, i) => ({ platform: pl, url: fixUrl(su[i]) })),
        contacts: fd.getAll('ct').map((t, i) => ({ type: t, value: cv[i] })),
        openStatus: fd.get('openStatus') || '', types: list('types'), queueUrl: fixUrl(fd.get('queueUrl')), priceUrl: fixUrl(fd.get('priceUrl')),
        payMethods: list('payMethods'), terms: fd.get('terms') || '', tags: list('tags').map((t) => t.replace(/^#+/, ''))
      };
      const clean = Card.clean(raw, CLIENT() ? 'client' : 'artist');
      if (!clean.nickname) { toast('請填顯示名稱'); return false; }
      if (/\d{10,}/.test([clean.terms || "", ...(clean.payMethods || []), ...clean.contacts.map((c) => c.value)].join(' ').replace(/[\s-]/g, ''))) {
        if (!confirm('資料卡裡好像有一長串數字（帳號或電話？）。資料卡會給別人看，確定要放嗎？')) return false;
      }
      delete clean.role;
      ocSync(document.getElementById('modal-root'));
      const prev = S.db.settings.profile || {};
      clean.oc = OcPage.cleanSets(S.ocDraft);
      clean.ocStyle = prev.ocStyle || 'gallery'; clean.ocBg = prev.ocBg || ''; clean.ocUrl = prev.ocUrl || ''; clean.ocPub = prev.ocPub || {};
      clean.ocLayout = prev.ocLayout === 'full' ? 'full' : 'simple'; clean.ocOrder = prev.ocOrder || []; clean.links = prev.links || []; clean.linkWide = prev.linkWide === 'one' ? 'one' : 'two';
      clean.avatar = S.avatarDraft;
      const strip = (o) => JSON.stringify(Object.assign({}, o, { ocPub: null }));
      const changed = strip(prev) !== strip(clean);
      S.db.settings.profile = clean;
      S.modal = null;
      await commit('已儲存資料卡');
      // 已經發布過網頁：資料卡有改就自動更新網路上的網頁；還沒發布就提醒怎麼設定
      if (changed && clean.ocUrl) ocAutoPublish();
      else if (!clean.ocUrl && !S.db.settings.cardSyncTipOff) setTimeout(cardSyncTip, 60);
    }
  });
}

// 資料卡存好、但網頁還沒發布：提醒要先完成 Apps Script 網頁應用程式（Google 同步），對方才拿得到圖
function cardSyncTip() {
  const hasSync = !!scriptUrl(), W = OCW();
  const st = (n, done, title, body) => `<li class="sstep ${done ? 'done' : ''}"><span class="snum">${done ? '✓' : n}</span><div class="grow"><b>${title}</b>${body ? `<div class="sbody">${body}</div>` : ''}</div></li>`;
  openModal(`<h2>資料卡存好了！還差一步，對方才拿得到圖片</h2>
    <p class="hint" style="margin:6px 0 0">名片代碼只放文字，圖片和頭像要放在你自己的<b>${W.page}</b>上，對方貼上長代碼或短代碼時，程式會到這個網頁抓圖。網頁是用你自己的 <b>Apps Script 網頁應用程式</b>（Google 同步用的同一個）發布的，所以要先完成同步設定。</p>
    <ol class="ssteps mt">
      ${st(1, hasSync, '完成 Google 同步（Apps Script 網頁應用程式）', hasSync ? '已經設定好了。' : '到「Google 同步」選「① 這是我第一台設定的裝置」，照著做：複製同步腳本 › 開新的 Google 試算表 › 擴充功能 › Apps Script 貼上存檔 › <b>部署 › 新增部署作業 › 網頁應用程式</b>（執行身分「我」、存取「所有人」）› 把 /exec 結尾的網址貼回來。約 5 分鐘。<div class="row mt"><button type="button" class="btn sm pri" data-tipgo="sync">前往設定同步</button></div>')}
      ${st(2, false, '放上圖片，發布網頁', `在「編輯資料卡」最下面加入圖片（可以放 GIF 動圖），回到「我的資料卡」按「發布到網路」。${hasSync ? '<div class="row mt"><button type="button" class="btn sm pri" data-tipgo="pub">現在發布</button></div>' : ''}`)}
      ${st(3, false, '之後全自動', '發布過一次後，每次存好資料卡都會自動更新網路上的網頁；把名片代碼傳給對方，對方匯入時就會一起拿到圖。')}
    </ol>
    <form><label class="chk mt"><input type="checkbox" name="off"> 不要再提醒</label>
    <div class="foot"><button class="btn" type="submit">知道了</button></div></form>`, {
    onOpen: (root) => root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-tipgo]'); if (!b) return;
      const off = root.querySelector('[name=off]').checked;
      closeModal(true);
      if (off) { S.db.settings.cardSyncTipOff = true; await commit(); }
      if (b.dataset.tipgo === 'sync') { S.view.syncPath = 'new'; go('#/sync'); } else A.ocPublish();
    }),
    onSubmit: async (fd) => { if (fd.get('off')) { S.db.settings.cardSyncTipOff = true; S.modal = null; await commit(); } }
  });
}
// 貼上名片代碼 → 加進名冊
async function importCard(text, prefGroup) {
  let r = Card.decode(text);
  if (r.error) { toast(r.error, 4000); return false; }
  // 短代碼：到對方發布的設定網頁讀資料卡
  if (r.ref) {
    toast('正在從對方的網頁讀取資料卡…', 3000);
    const x = api.cardResolve ? await api.cardResolve(r.ref) : { error: '這個版本不支援短代碼，請對方改給長代碼' };
    if (!x || !x.code) { toast((x && x.error) || '讀不到對方的資料卡，請稍後再試，或請對方改給長代碼', 6000); return false; }
    r = Card.decode(x.code);
    if (r.error) { toast(r.error, 4000); return false; }
    if (!r.profile.ocUrl && x.url) r.profile.ocUrl = x.url;
  }
  const p = r.profile;
  // 先選對方的身分（放哪個名冊）和要加的 TAG
  const mine = CLIENT() ? 'artist' : 'client';
  const defGroup = prefGroup === 'friend' || prefGroup === '' ? prefGroup : (p.role === mine ? '' : 'friend');
  const roleName = p.role === 'artist' ? '繪師' : '委託者';
  openModal(`<h2>加入「${esc(p.nickname)}」</h2>
    <p class="sub" style="margin:4px 0 0">這是${roleName}的資料卡。</p>
    <form class="fgrid mt">
      ${groupPick(defGroup)}
      <label class="f full">TAG（選填，用逗號分隔）<input type="text" name="tags" placeholder="例：同社團, 合作過, 常一起出場">
        ${allTags().length ? `<span class="row" style="gap:6px;margin-top:4px">${allTags().slice(0, 12).map(([t]) => `<button type="button" class="tchip sm" data-tagpick="${esc(t)}">#${esc(t)}</button>`).join('')}</span>` : ''}</label>
      <div class="foot full"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">加入名冊</button></div>
    </form>`, {
    onSubmit: async (fd) => {
      const group = fd.get('group') === 'friend' ? 'friend' : '';
      const tags = String(fd.get('tags') || '').split(/[,，、]/).map((x) => x.trim().replace(/^#+/, '').trim()).filter(Boolean);
      await importCardAs(p, group, tags);
      return false;
    }
  });
  return true;
}
async function importCardAs(p, group, addTags) {
  closeModal(true);
  const { fields, note, ocItems, avatar } = Card.toClientFields(p);
  const same = S.db.clients.find((cl) => (cl.nickname || cl.name) === p.nickname);
  const apply = async (target, isNew) => {
    if (isNew) { target = Object.assign({ id: uid(), name: '', tags: [], refs: [], refItems: [], logs: [], notes: '', createdAt: M.today(), queueUrl: '', priceUrl: '', terms: '', payMethods: [], openStatus: '' }, fields); S.db.clients.push(target); }
    else {
      // 更新：對方給的欄位蓋過去，自己的標籤、備註、紀錄保留
      for (const [k, v] of Object.entries(fields)) { if (k === 'name') continue; if (k === 'tags') { target.tags = [...new Set([...(target.tags || []), ...v])]; continue; } if (Array.isArray(v) ? v.length : v) target[k] = v; }
    }
    target.group = group === 'friend' ? 'friend' : '';
    if (avatar && api.importDataUrl) { const ref = await api.importDataUrl(avatar, `${p.nickname}-頭像`, 'refs'); if (ref) { if (target.avatar && target.avatar.file) api.trashFile(target.avatar.file); target.avatar = ref; } }
    if (addTags && addTags.length) target.tags = [...new Set([...(target.tags || []), ...addTags])];
    if (note) target.logs.push({ id: uid(), date: M.today(), channel: '名片代碼', text: note });
    // 繪師的作品集：作品圖依分類放進「作品集」（從對方發布的作品集網頁抓圖，長代碼、短代碼都一樣）
    if (p.role === 'artist' && (p.ocUrl || (p.ocCard || []).length)) await fillWorks(target, p);
    // 對方的設定：文字變成參考資料；設定圖下載到自己的資料夾，下載不了就存成網址
    else if (ocItems && ocItems.length) {
      toast('正在加入對方的設定…');
      target.refItems = target.refItems || []; target.refs = target.refs || [];
      const have = new Set(target.refItems.map((x) => x.url || x.text));
      // 新版的名片代碼不帶圖片：到對方發布的網頁取圖（對方的同步腳本要第 9 版）
      const link = ocItems.find((x) => x.kind === 'link');
      const got = link && api.ocFetchPageImages ? await api.ocFetchPageImages(link.url) : [];
      const haveImg = new Set((target.refs || []).map((f) => f.caption || f.name));
      for (const g of got) { if (!g.ref) continue; if (haveImg.has(g.name)) { api.trashFile(g.ref.file); continue; } g.ref.caption = g.name; target.refs.push(g.ref); }
      for (const it of ocItems) {
        if (it.kind === 'image' && got.length) continue;
        if (it.kind === 'image') {
          const ref = await api.ocFetchImage(it.url, it.name);
          if (ref) { ref.caption = it.name; target.refs.push(ref); continue; }
        }
        const item = it.kind === 'text' ? { id: uid(), url: '', text: it.text } : { id: uid(), url: it.url, text: it.kind === 'link' ? it.text : it.name };
        if (have.has(item.url || item.text)) continue;
        item.addedAt = new Date().toISOString(); target.refItems.push(item);
      }
    }
    S.modal = null;
    closeModal(true);
    await commit(isNew ? `已加入「${p.nickname}」到${target.group ? '同好名冊' : '委託人名冊'}` : `已更新「${p.nickname}」的資料卡`);
    go(`#/client/${target.id}`);
  };
  if (!same) { await apply(null, true); return true; }
  openModal(`<h2>名冊裡已經有「${esc(p.nickname)}」</h2>
    <p>要用名片代碼更新這張資料卡，還是另外新增一張？更新時，你自己加的標籤、備註和聯繫紀錄都會保留。</p>
    <div class="foot"><button class="btn" data-act="close">取消</button><button class="btn" data-cardnew>另外新增</button><button class="btn pri" data-cardupd>更新資料卡</button></div>`, {
    onOpen: (root) => {
      root.querySelector('[data-cardnew]').addEventListener('click', () => apply(null, true));
      root.querySelector('[data-cardupd]').addEventListener('click', () => apply(same, false));
    }
  });
  return true;
}
// ───────── 從表格匯入委託 ─────────
// 第 1 步：說明＋選檔／貼上／下載範例檔；第 2 步：確認欄位對應與預覽；匯入後可以復原這一次
function formImport() {
  const who = CLIENT() ? '繪師' : '委託人';
  openModal(`<h2>從表格匯入委託</h2>
    <p class="hint" style="margin:6px 0 0;line-height:1.8">手邊有一堆以前的委託記在 Google 表格或 Excel 裡，可以一次匯進來：</p>
    <ol class="guide" style="line-height:1.8;margin:6px 0">
      <li>第一列放欄位名稱，一列一筆委託。欄位名稱不用完全一樣，程式會自動猜，猜錯可以改。可以有：<b>${who}、項目、類型、報價、已${CLIENT() ? '付' : '收'}金額、接單日、死線、進度、備註、編號</b>。只有「項目」一定要填。</li>
      <li>不知道怎麼排的話，先<b>下載範例檔</b>，照著改，或把你的資料貼進去。</li>
      <li>在 Google 表格或 Excel 選取整個範圍（含第一列）按 Ctrl+C，回到這裡在下面的框框按 Ctrl+V；也可以直接選 Excel／CSV 檔。</li>
    </ol>
    <div class="row" style="gap:8px"><button type="button" class="btn" data-impsample>⬇ 下載範例檔（Excel）</button><button type="button" class="btn pri" data-impfile>選擇 Excel／CSV 檔…</button></div>
    <form class="col mt" style="gap:8px">
      <label class="f">或貼上表格內容<textarea name="paste" rows="6" placeholder="${who}	項目	報價	接單日
阿柚	頭像	1800	2026/3/2" style="font-family:inherit"></textarea></label>
      <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">下一步</button></div>
    </form>`, {
    onOpen: (root) => {
      const ta = root.querySelector('[name=paste]');
      ta.addEventListener('paste', () => setTimeout(() => { if (Sheets.parseDelimited(ta.value).length > 1) impStep2(Sheets.parseDelimited(ta.value)); }, 30));
      root.querySelector('[data-impsample]').addEventListener('click', async () => { const r = await api.importSample(); if (r && r.ok && r.path) toast('已存好範例檔，改好後回來選檔或貼上', 5000); });
      root.querySelector('[data-impfile]').addEventListener('click', async () => {
        const r = await api.importTable();
        if (!r || !r.ok) { if (r && r.error) toast(r.error, 5000); return; }
        const rows = r.rows ? r.rows.map((x) => x.map((v) => String(v == null ? '' : v).trim())).filter((x) => x.some(Boolean)) : Sheets.parseDelimited(r.text);
        if (rows.length < 2) { toast('檔案裡至少要有欄位名稱和一筆資料'); return; }
        impStep2(rows, r.name);
      });
    },
    onSubmit: (fd) => {
      const rows = Sheets.parseDelimited(fd.get('paste'));
      if (rows.length < 2) { toast('請貼上含第一列欄位名稱的表格（至少兩列）'); return false; }
      setTimeout(() => impStep2(rows), 0);
    }
  });
}
function impStep2(rows, fileName) {
  const head = rows[0], body = rows.slice(1);
  const st = S.imp = { head, body, fileName, map: Sheets.guessImportMap(head), opts: { noName: CLIENT() ? NONAME_ARTIST : NONAME_CLIENT, doneIfPaid: true, skipDup: true } };
  impRender(st);
}
function impRender(st) {
  const who = CLIENT() ? '繪師' : '委託人';
  const plan = Sheets.planImport(S.db, st.body, st.map, st.opts);
  const fields = Sheets.IMPORT_FIELDS.map(([k, n]) => [k, k === 'client' ? `${who}暱稱` : n]);
  const letter = (i) => (i < 26 ? String.fromCharCode(65 + i) : 'A' + String.fromCharCode(65 + i - 26));
  const sample = (i) => [...new Set(st.body.map((r) => r[i]).filter(Boolean))].slice(0, 3).join('、');
  const stName = (id) => (S.db.settings.stages.find((x) => x.id === id) || S.db.settings.stages[0]).name;
  const after = (x) => x.skip ? `<span class="warnc">${escT(x.skip)}，會跳過</span>` : `${x.closed ? '結案' : esc(stName(x.stageId || ''))}・${x.paid ? `已${CLIENT() ? '付' : '收'} ${money(x.paid)}` : `未${CLIENT() ? '付' : '收'}`}`;
  const tag = (x) => x.skip ? '' : x.noName ? `<span class="tag">${esc(x.nick)}</span>` : x.newClient ? '<span class="tag warn">新增</span>' : '<span class="tag pri">已有</span>';
  const noTitle = !st.map.includes('title') && !st.map.includes('type');
  openModal(`<h2>從表格匯入委託</h2>
    <p class="sub" style="margin:4px 0 0">${st.fileName ? `${esc(st.fileName)}｜` : ''}讀到 ${st.body.length} 列、${st.head.length} 個欄位。第一列當成欄位名稱。</p>
    <h3 style="margin:14px 0 6px">每一欄對應到</h3>
    <div class="impmap">${st.head.map((h, i) => `<div class="impcol"><b>${letter(i)}｜${esc(h || '（空白）')}</b><span class="sub">${esc(sample(i)) || '—'}</span>
      <select data-impmap="${i}" aria-label="${esc(h)} 對應到"><option value="">（不匯入）</option>${fields.map(([k, n]) => `<option value="${k}"${st.map[i] === k ? ' selected' : ''}>${escT(n)}</option>`).join('')}</select></div>`).join('')}</div>
    ${noTitle ? '<div class="warnpanel mt" style="padding:8px 12px">至少要有一欄對應到「項目名稱」。</div>' : ''}
    <div class="row mt" style="gap:6px 18px;flex-wrap:wrap">
      <label class="chk"><input type="checkbox" data-impopt="noNameOn" ${st.opts.noName ? 'checked' : ''}> 沒填${who}的，記在「${esc(CLIENT() ? NONAME_ARTIST : NONAME_CLIENT)}」</label>
      <label class="chk"><input type="checkbox" data-impopt="doneIfPaid" ${st.opts.doneIfPaid ? 'checked' : ''}> 款項${CLIENT() ? '付' : '收'}清的直接記成結案（補登以前的委託）</label>
      <label class="chk"><input type="checkbox" data-impopt="skipDup" ${st.opts.skipDup ? 'checked' : ''}> 跳過看起來重複的（同${who}＋同項目＋同接單日）</label>
    </div>
    <h3 style="margin:14px 0 6px">預覽${plan.items.length > 8 ? '（前 8 筆）' : ''}</h3>
    <div class="scroll-x"><table class="t" style="min-width:620px"><thead><tr><th>${who}</th><th>項目</th><th>報價</th><th>接單日</th><th>匯入後</th><th>名冊</th></tr></thead><tbody>
      ${plan.items.slice(0, 8).map((x) => `<tr><td>${x.noName ? '<span class="sub">（未填）</span>' : esc(x.nick)}</td><td>${x.title ? esc(x.title) : '<span class="sub">—</span>'}</td><td>${x.price ? money(x.price) : '—'}</td><td>${x.start ? esc(x.start) : `<span class="sub">${escT('（今天）')}</span>`}</td><td>${after(x)}</td><td>${tag(x)}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="hint">共 ${plan.items.length} 筆：會新增 ${plan.count} 筆委託${plan.skipped ? `、跳過 ${plan.skipped} 筆` : ''}${plan.newClients ? `；名冊會新增 ${plan.newClients} 位${who}` : ''}。匯入後如果發現不對，可以馬上按「復原這次匯入」。</p>
    <form><div class="foot"><button type="button" class="btn" data-impback>上一步</button><button class="btn pri" type="submit" ${plan.count && !noTitle ? '' : 'disabled'}>匯入 ${plan.count} 筆委託</button></div></form>`, {
    wide: true,
    onOpen: (root) => {
      root.querySelectorAll('[data-impmap]').forEach((sel) => sel.addEventListener('change', () => {
        const i = Number(sel.dataset.impmap);
        if (sel.value) st.map = st.map.map((k, j) => (j !== i && k === sel.value ? '' : k));
        st.map[i] = sel.value; impRender(st);
      }));
      root.querySelectorAll('[data-impopt]').forEach((cb) => cb.addEventListener('change', () => {
        if (cb.dataset.impopt === 'noNameOn') st.opts.noName = cb.checked ? (CLIENT() ? NONAME_ARTIST : NONAME_CLIENT) : '';
        else st.opts[cb.dataset.impopt] = cb.checked;
        impRender(st);
      }));
      root.querySelector('[data-impback]').addEventListener('click', () => formImport());
    },
    onSubmit: async () => { await impApply(st); return false; }
  });
}
async function impApply(st) {
  const plan = Sheets.planImport(S.db, st.body, st.map, st.opts);
  const set = S.db.settings;
  const added = { comms: [], clients: [] };
  const findClient = (x) => x.noName
    ? S.db.clients.find((c) => c.noName && c.nickname === x.nick && !c.name && !isFriend(c))
    : S.db.clients.find((c) => (c.nickname || c.name || '').trim() === x.nick);
  for (const x of plan.items) {
    if (x.skip) continue;
    if (!x.nick) continue;
    let cl = findClient(x);
    if (!cl) {
      cl = { id: uid(), name: '', nickname: x.nick, tags: [], socials: [], contacts: [], replyTime: '', notes: '', refs: [], refItems: [], logs: [], createdAt: M.today(), queueUrl: '', priceUrl: '', terms: '', payMethods: [], openStatus: '' };
      if (x.noName) cl.noName = true;
      S.db.clients.push(cl); added.clients.push(cl.id);
    }
    const code = x.code || M.nextCode(S.db);
    const c = M.normalizeDb({ commissions: [{ id: uid(), code, clientId: cl.id, title: x.title, type: x.type, startDate: x.start || M.today(), deadline: x.deadline, price: x.price, freeRevisions: set.freeRevisions, notes: x.notes, license: '', stageId: x.stageId || set.stages[0].id, createdAt: M.today() }] }, S.db.book).commissions[0];
    if (x.paid > 0) {
      const full = x.paid >= x.price && x.price > 0;
      c.payments.push({ id: uid(), label: full ? '全額' : '訂金', amount: x.paid, method: '', date: c.startDate, status: 'paid', proof: null, source: '', account: '', payer: '', note: '' });
    }
    if (x.closed) { const when = x.deadline || c.startDate; c.closed = true; c.closedAt = when; c.deliveredAt = when; }
    if (x.type && !set.commissionTypes.includes(x.type)) set.commissionTypes.push(x.type);
    touch(c); S.db.commissions.push(c); added.comms.push(c.id);
  }
  S.lastImport = added;
  S.modal = null;
  await commit(`已匯入 ${added.comms.length} 筆委託`);
  openModal(`<h2>✓ 已匯入 ${added.comms.length} 筆委託</h2>
    <p class="sub" style="line-height:1.7">${added.clients.length ? `名冊新增了 ${added.clients.length} 位。` : ''}沒填${CLIENT() ? '繪師' : '委託人'}的委託可以之後到名冊的「${esc(CLIENT() ? NONAME_ARTIST : NONAME_CLIENT)}」按「把委託改給別人…」整理。</p>
    <form><div class="foot"><button type="button" class="btn danger" data-impundo style="margin-right:auto">復原這次匯入</button><button class="btn pri" type="submit">完成</button></div></form>`, {
    onOpen: (root) => root.querySelector('[data-impundo]').addEventListener('click', async () => {
      const a = S.lastImport; if (!a) return;
      if (!(await confirmBox('要復原這次匯入嗎？', `會刪掉剛剛匯入的 ${a.comms.length} 筆委託${a.clients.length ? `和新增的 ${a.clients.length} 位` : ''}。`, '復原'))) return;
      const cs = new Set(a.comms), ks = new Set(a.clients.filter((id) => !S.db.commissions.some((c) => c.clientId === id && !cs.has(c.id))));
      S.db.commissions = S.db.commissions.filter((c) => !cs.has(c.id));
      S.db.clients = S.db.clients.filter((c) => !ks.has(c.id));
      S.lastImport = null; S.modal = null; closeModal();
      await commit('已復原這次匯入');
    }),
    onSubmit: () => { go('#/overview'); }
  });
}
// 某位繪師自己的進度順序（委託者帳）：每位繪師的流程不一樣，可以另外排順序、拿掉用不到的階段
function formFlow(cl) {
  const all = S.db.settings.stages;
  const skip = new Set((cl.flow && cl.flow.skip) || []);
  let list = M.flowStages(all, cl.flow && { order: cl.flow.order, skip: [] }).map((s) => ({ s, on: !skip.has(s.id) }));
  openModal(`<h2>${esc(nickOf(cl))} 的進度順序</h2>
    <p class="sub" style="line-height:1.7;margin:8px 0 0">每位繪師的流程不太一樣（例如先上色再細修、沒有線稿階段）。這裡排的順序只用在 ${esc(nickOf(cl))} 的委託；取消勾選的階段在他的委託裡不會出現。其他繪師照「設定 › 進度階段」的預設順序。</p>
    <form class="col mt" style="gap:6px"><div data-fl class="col" style="gap:6px"></div>
      <div class="foot"><button type="button" class="btn ghost" data-flreset>恢復預設順序</button><span class="grow"></span><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">儲存</button></div>
    </form>`, {
    onOpen: (root) => {
      const box = root.querySelector('[data-fl]');
      const draw = () => {
        box.innerHTML = list.map((x, i) => `<div class="row strow" style="flex-wrap:nowrap;gap:8px">
          <span class="sub" style="width:22px">${i + 1}</span>
          <label class="chk grow" style="min-width:0"><input type="checkbox" data-flon="${i}" ${x.on ? 'checked' : ''}> <span${x.on ? '' : ' class="sub" style="text-decoration:line-through"'}>${escT(x.s.name)}</span>${x.s.done ? ' <span class="tag">已交付</span>' : ''}</label>
          <button type="button" class="btn sm" data-flmv="${i}" data-v="-1" ${i === 0 ? 'disabled' : ''} aria-label="上移 ${escT(x.s.name)}">↑</button>
          <button type="button" class="btn sm" data-flmv="${i}" data-v="1" ${i === list.length - 1 ? 'disabled' : ''} aria-label="下移 ${escT(x.s.name)}">↓</button></div>`).join('');
      };
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-flmv]'); if (!b) return;
        const i = Number(b.dataset.flmv), j = i + Number(b.dataset.v);
        if (j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]]; draw();
        const nb = box.querySelector(`[data-flmv="${j}"][data-v="${b.dataset.v}"]`) || box.querySelector(`[data-flmv="${j}"]`); if (nb) nb.focus();
      });
      box.addEventListener('change', (e) => { const c = e.target.closest('[data-flon]'); if (!c) return; list[Number(c.dataset.flon)].on = c.checked; draw(); });
      root.querySelector('[data-flreset]').addEventListener('click', () => { list = all.map((s) => ({ s, on: true })); draw(); });
      draw();
    },
    onSubmit: async () => {
      if (!list.some((x) => x.on)) { toast('至少要留一個階段'); return false; }
      const order = list.map((x) => x.s.id), sk = list.filter((x) => !x.on).map((x) => x.s.id);
      const same = !sk.length && order.join() === all.map((s) => s.id).join();
      cl.flow = same ? null : { order, skip: sk };
      S.modal = null;
      await commit(same ? `${nickOf(cl)} 改回預設順序` : `已儲存 ${nickOf(cl)} 的進度順序`);
    }
  });
}
// 刪除還有委託的階段：每筆各別選要移到哪個階段，也可以勾選後一次移到同一個階段
function formDelStage(s) {
  const st = S.db.settings.stages, i = st.indexOf(s), others = st.filter((x) => x.id !== s.id);
  const def = (st[i - 1] || st[i + 1]).id;
  const cs = S.db.commissions.filter((c) => c.stageId === s.id)
    .sort((a, b) => String(a.deadline || '9999').localeCompare(String(b.deadline || '9999')));
  const chips = (name, on) => `<div class="dschips" role="radiogroup">${others.map((x) => `<button type="button" class="pill${x.id === on ? ' on' : ''}" data-ds="${name}" data-v="${x.id}" role="radio" aria-checked="${x.id === on}">${esc(x.name)}</button>`).join('')}</div>`;
  openModal(`<h2>刪除階段「${esc(s.name)}」</h2>
    <p class="sub" style="line-height:1.7;margin:8px 0 0">這個階段還有 ${cs.length} 筆委託，可以全選後一次移到同一個階段，也可以替每一筆各別點選。</p>
    <form class="col mt" style="gap:0">
      <div class="dsall"><div class="row" style="gap:12px"><label class="chk"><input type="checkbox" data-dsall checked> 全選</label><span class="sub" data-dsn></span></div>${chips('__all', '')}</div>
      ${cs.map((c) => { const cl = client(c.clientId); return `<div class="dsrow">
        <label class="chk dswho"><input type="checkbox" name="c" value="${c.id}" checked><b>${esc(cl ? nickOf(cl) : '')}</b><span class="sub">${esc(c.title || c.type || '（未命名）')}${c.deadline ? `　·　死線 ${md(c.deadline)}` : ''}</span></label>
        ${chips(c.id, def)}</div>`; }).join('')}
      <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">移好並刪除「${esc(s.name)}」</button></div>
    </form>`, {
    onOpen: (root) => {
      const boxes = () => [...root.querySelectorAll('[name=c]')], all = root.querySelector('[data-dsall]');
      const setOn = (name, v) => root.querySelectorAll(`[data-ds="${name}"]`).forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
      const cnt = () => { const n = boxes().filter((b) => b.checked).length; all.checked = n === boxes().length; all.indeterminate = n > 0 && n < boxes().length; root.querySelector('[data-dsn]').textContent = tr(n ? `已勾選 ${n} 筆，點下方階段就把勾選的全部移過去：` : '先勾選要一起移的委託'); };
      all.addEventListener('change', () => { boxes().forEach((b) => { b.checked = all.checked; }); cnt(); });
      boxes().forEach((b) => b.addEventListener('change', cnt)); cnt();
      root.querySelectorAll('[data-ds]').forEach((b) => b.addEventListener('click', () => {
        const name = b.dataset.ds, v = b.dataset.v;
        if (name !== '__all') { setOn(name, v); setOn('__all', ''); return; }
        const picked = boxes().filter((x) => x.checked);
        if (!picked.length) { toast('請先勾選要移的委託'); return; }
        picked.forEach((x) => setOn(x.value, v)); setOn('__all', v);
      }));
    },
    onSubmit: async (_fd, f) => {
      const pick = {};
      f.querySelectorAll('[data-ds].on').forEach((b) => { if (b.dataset.ds !== '__all') pick[b.dataset.ds] = b.dataset.v; });
      for (const c of S.db.commissions) if (c.stageId === s.id) { c.stageId = pick[c.id] || def; touch(c); }
      S.db.settings.stages = S.db.settings.stages.filter((x) => x.id !== s.id);
      S.modal = null;
      await commit(`已刪除階段「${s.name}」，${cs.length} 筆委託已移好`);
    }
  });
}
// 名冊：勾選幾筆委託，一次改到別的委託人底下（例：整理「未填委託人」）
function formMoveComms(id) {
  const from = client(id); if (!from) return;
  const cs = S.db.commissions.filter((c) => c.clientId === id).sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')));
  const others = S.db.clients.filter((x) => x.id !== id && !isFriend(x)).sort((a, b) => nickOf(a).localeCompare(nickOf(b), 'zh-Hant'));
  const who = CLIENT() ? '繪師' : '委託人';
  openModal(`<h2>把「${esc(nickOf(from))}」的委託改給別人</h2>
    <form class="col mt" style="gap:10px">
      <div class="between"><b>勾選要改的委託</b><label class="chk"><input type="checkbox" data-mvall> 全選</label></div>
      <div class="mvlist">${cs.map((c) => `<label class="chk"><input type="checkbox" name="c" value="${c.id}"> <span class="grow">${esc(c.title || c.type || '（未命名）')}</span> <span class="sub">${esc(c.startDate || '')}｜${money(M.totalDue(c))}${c.closed ? '｜結案' : ''}</span></label>`).join('')}</div>
      <label class="f">改給哪一位${who}<select name="to" data-mvto>${others.map((x) => `<option value="${x.id}">${esc(nickOf(x))}${x.name && x.nickname ? `（${esc(x.name)}）` : ''}</option>`).join('')}<option value="__new"${others.length ? '' : ' selected'}>＋ 新${who}…</option></select></label>
      <label class="f" data-mvnew>新${who}暱稱<input type="text" name="nick" maxlength="40"></label>
      <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">改過去</button></div>
    </form>`, {
    onOpen: (root) => {
      const all = root.querySelector('[data-mvall]'), boxes = () => [...root.querySelectorAll('[name=c]')];
      all.addEventListener('change', () => boxes().forEach((b) => { b.checked = all.checked; }));
      const sel = root.querySelector('[data-mvto]'), nb = root.querySelector('[data-mvnew]');
      const upd = () => { nb.style.display = sel.value === '__new' ? '' : 'none'; }; sel.addEventListener('change', upd); upd();
    },
    onSubmit: async (fd) => {
      const ids = fd.getAll('c'); if (!ids.length) { toast('請先勾選要改的委託'); return false; }
      let to = fd.get('to');
      if (to === '__new') {
        const nick = String(fd.get('nick') || '').trim(); if (!nick) { toast(`請填新${who}的暱稱`); return false; }
        const cl = { id: uid(), name: '', nickname: nick, tags: [], socials: [], contacts: [], replyTime: '', notes: '', refs: [], refItems: [], logs: [], createdAt: M.today(), queueUrl: '', priceUrl: '', terms: '', payMethods: [], openStatus: '' };
        S.db.clients.push(cl); to = cl.id;
      }
      for (const c of S.db.commissions) if (ids.includes(c.id)) { c.clientId = to; touch(c); }
      S.modal = null;
      await commit(`已把 ${ids.length} 筆委託改給「${nickOf(client(to))}」`);
    }
  });
}
// 名冊：把一筆的資料搬到另一筆（例：先手動建了 A，後來又用 A 的名片代碼匯入一筆）
function formMergeClient(id) {
  const from = client(id); if (!from) return;
  const others = S.db.clients.filter((x) => x.id !== id).sort((a, b) => nickOf(a).localeCompare(nickOf(b), 'zh-Hant'));
  const cs = S.db.commissions.filter((c) => c.clientId === id);
  const paid = cs.reduce((a, c) => a + c.payments.length, 0);
  const guess = others.find((x) => x.nickname && (x.nickname === from.nickname || x.nickname === from.name)) || others.find((x) => nickOf(x) === nickOf(from));
  const who = CLIENT() ? '繪師' : '委託人';
  openModal(`<h2>把「${esc(nickOf(from))}」的資料搬到另一筆</h2>
    <p class="hint" style="margin:6px 0 0">會搬過去：委託歷史 ${cs.length} 筆（含款項紀錄 ${paid} 筆）、委託記錄 ${(from.records || []).length} 筆、設定圖與作品 ${from.refs.length + (from.works || []).length} 張、聯繫紀錄 ${from.logs.length} 則，還有標籤和私人備註。對方那筆原本的資料不會被蓋掉。</p>
    <form class="col mt" style="gap:12px">
      <label class="f">搬到哪一筆${who}<select name="to" required>${others.map((x) => `<option value="${x.id}"${guess && x.id === guess.id ? ' selected' : ''}>${esc(nickOf(x))}${x.name && x.nickname ? `（${esc(x.name)}）` : ''}${isFriend(x) ? '｜同好' : ''}｜委託 ${S.db.commissions.filter((c) => c.clientId === x.id).length} 筆${x.createdAt ? `｜建立 ${esc(x.createdAt)}` : ''}</option>`).join('')}</select></label>
      <label class="chk"><input type="checkbox" name="fill" checked> 對方那筆空著的欄位（本名、聯繫方式、社群）用這筆的補上</label>
      <label class="chk"><input type="checkbox" name="del" checked> 搬完刪除「${esc(nickOf(from))}」這筆</label>
      <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">搬過去</button></div>
    </form>`, {
    onSubmit: async (fd) => {
      const to = client(fd.get('to')); if (!to) return false;
      mergeClientInto(from, to, { fill: !!fd.get('fill'), del: !!fd.get('del') });
      S.modal = null;
      await commit(`已把「${nickOf(from)}」的資料搬到「${nickOf(to)}」`);
      go(`#/client/${to.id}`);
    }
  });
}
function mergeClientInto(from, to, opt) {
  for (const c of S.db.commissions) if (c.clientId === from.id) { c.clientId = to.id; touch(c); }
  const uniq = (arr, key) => { const seen = new Set(); return arr.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; }); };
  to.records = [...(to.records || []), ...(from.records || [])];
  to.refs = [...(to.refs || []), ...(from.refs || [])];
  to.works = [...(to.works || []), ...(from.works || [])];
  to.refItems = uniq([...(to.refItems || []), ...(from.refItems || [])], (x) => x.url || x.text);
  to.logs = [...(to.logs || []), ...(from.logs || [])];
  to.tags = [...new Set([...(to.tags || []), ...(from.tags || [])])];
  // 角色設定：同名的併成一個，委託上選的設定改指到新的那筆
  to.chars = to.chars || [];
  for (const ch of from.chars || []) {
    const same = to.chars.find((x) => x.name === ch.name);
    const dest = same || ch; if (!same) to.chars.push(ch); else if (!same.image && ch.image) same.image = ch.image;
    for (const c of S.db.commissions) for (const r of c.chars || []) if (r.o === from.id && r.id === ch.id) { r.o = to.id; r.id = dest.id; touch(c); }
  }
  if (from.notes && from.notes !== to.notes) to.notes = [to.notes, from.notes].filter(Boolean).join('\n');
  // 推薦繪師（委託者帳）指向的委託不變，只是換了繪師
  if (opt.fill) {
    if (!to.name && from.name) to.name = from.name;
    if (!to.nickname && from.nickname) to.nickname = from.nickname;
    to.contacts = uniq([...(to.contacts || []), ...(from.contacts || []).map((x) => Object.assign({}, x, { primary: false }))], (x) => `${x.type}|${x.value}`);
    if (to.contacts.length && !to.contacts.some((x) => x.primary)) to.contacts[0].primary = true;
    to.socials = uniq([...(to.socials || []), ...(from.socials || [])], (x) => x.url);
    for (const k of ['replyTime', 'queueUrl', 'priceUrl', 'terms', 'openStatus']) if (!to[k] && from[k]) to[k] = from[k];
    if (!(to.payMethods || []).length && (from.payMethods || []).length) to.payMethods = from.payMethods;
    if (!to.avatar && from.avatar) { to.avatar = from.avatar; from.avatar = null; }
  }
  if (opt.del) {
    if (from.avatar && from.avatar.file) api.trashFile(from.avatar.file);
    S.db.clients = S.db.clients.filter((x) => x.id !== from.id);
  } else { from.records = []; from.refs = []; from.works = []; from.logs = []; from.chars = []; }
}
// 名冊裡繪師的作品集：cl.works（圖檔，set＝分類名稱）、cl.workSets（分類與說明）、cl.worksFrom（來源網頁與抓取日期）
async function fillWorks(target, p) {
  const sets = (p.ocCard || []).map((s, i) => ({ name: s.name || `作品 ${i + 1}`, text: (s.extras || []).filter((x) => !x.img && x.text).map((x) => x.text).join('\n') }));
  toast('正在加入對方的作品集…', 4000);
  const got = p.ocUrl && api.ocFetchPageImages ? (await api.ocFetchPageImages(p.ocUrl)).filter((g) => g && g.ref) : [];
  if (got.length) {
    // 新版網頁的圖片標了第幾組；舊網頁依出現順序，遇到分類名稱就換組
    let curSet = sets[0] ? sets[0].name : '';
    const works = got.map((g) => {
      const byIdx = g.set && sets[g.set - 1] ? sets[g.set - 1].name : '';
      if (byIdx) curSet = byIdx; else { const hit = sets.find((s) => s.name === g.name); if (hit) curSet = hit.name; }
      return Object.assign(g.ref, { caption: g.name && g.name !== curSet ? g.name : '', set: curSet }, g.nsfw ? { nsfw: true } : {});
    });
    (target.works || []).forEach((f) => api.trashFile(f.file));
    target.works = works;
  } else target.works = target.works || [];
  target.workSets = sets.length ? sets : (target.workSets || []);
  target.worksFrom = { url: p.ocUrl || '', at: M.today(), got: got.length };
  return got.length;
}
function worksPanel(cl) {
  const works = cl.works || [], sets = cl.workSets || [], from = cl.worksFrom || null;
  if (!works.length && !from && !CLIENT()) return '';
  const names = sets.map((s) => s.name);
  const groups = sets.map((s) => ({ name: s.name, text: s.text, list: works.filter((f) => f.set === s.name) }));
  const other = works.filter((f) => !names.includes(f.set));
  if (other.length) groups.push({ name: groups.length ? '其他作品' : '', text: '', list: other });
  const shown = groups.filter((g) => g.list.length || g.text);
  const lay = imgLayout('al-wlay');
  return `<section class="panel"><div class="between"><h2 style="margin:0">作品集</h2><div class="row" style="gap:6px">${works.length ? layoutSeg('al-wlay') : ''}${from && from.url ? `<button class="btn sm" data-act="ext" data-url="${esc(from.url)}">作品集網頁 ↗</button><button class="btn sm" data-act="worksRefresh" data-id="${cl.id}" ${S.worksBusy ? 'disabled' : ''}>${S.worksBusy === cl.id ? '抓取中…' : '重新抓取'}</button>` : ''}</div></div>
    ${shown.map((g) => `<div class="wset mt">${g.name ? `<h3>${esc(g.name)}</h3>` : ''}${g.text ? `<p class="wtext">${esc(g.text)}</p>` : ''}${thumbs(g.list, 'clientWorks', cl.id, lay === 'mas' ? 'mas' : '')}</div>`).join('')}
    ${!works.length ? `<p class="hint">${from && from.url && !from.got ? '對方的作品集網頁暫時讀不到圖片（可能還沒發布，或對方的同步腳本要更新），稍後按「重新抓取」再試。' : from && !from.url ? '對方還沒有發布作品集網頁，所以沒有作品圖。請對方在「我的資料卡」發布作品集網頁後，再給你一次名片代碼。' : '匯入繪師的名片代碼時，對方作品集網頁上的作品圖會依分類放在這裡；也可以自己拖曳收藏的作品圖進來。'}</p>` : ''}
    ${from && from.at ? `<div class="sub">${esc(from.at)} 從對方的作品集網頁取得</div>` : ''}
    ${CLIENT() ? dropZone('clientWorks', cl.id, '＋ 拖曳這位繪師的作品圖到這裡（GIF 動圖也可以）') : ''}</section>`;
}
// 從網頁打開的名片代碼：繪師的資料卡加到委託者帳、委託者的加到繪師帳，需要時先切換帳本
function openCardLink(text) {
  const d = Card.decode(text);
  if (d.error) { toast(d.error, 4000); return; }
  if (d.ref) { importCard(text); return; }
  const p = d.profile, want = p.role === 'artist' ? 'client' : 'artist', who = p.role === 'artist' ? '繪師' : '委託者';
  const bookName = want === 'client' ? '委託者帳' : '繪師帳';
  openModal(`<h2>${who}「${esc(p.nickname)}」的名片代碼</h2>
    <p>${want !== BOOK() ? `${who}的資料卡會加進「${bookName}」的名冊，按「加入名冊」會先切換過去。` : '要把這張資料卡加進名冊嗎？'}</p>
    <div class="foot"><button class="btn" data-act="close">取消</button><button class="btn pri" data-cardgo>加入名冊</button></div>`, {
    onOpen: (root) => root.querySelector('[data-cardgo]').addEventListener('click', async () => {
      closeModal(true);
      if (want !== BOOK()) await switchBook(want, true);
      await importCard(text);
    })
  });
}
function formCardImport(group) {
  openModal(`<h2>貼上名片代碼</h2>
  <form class="col mt" style="gap:10px">
    <p class="hint" style="margin:0">對方在「我的資料卡」按「複製名片代碼」後傳給你，整段貼上就好（多貼到其他文字也沒關係）。</p>
    <textarea name="code" rows="4" placeholder="ALCARD2-…… 或 ALCARD3-……" aria-label="名片代碼" required></textarea>
    <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">加入名冊</button></div>
  </form>`, { onSubmit: async (fd) => { await importCard(fd.get('code'), group); return false; } });
}

// ───────── 共享個案頁與雙方同步 ─────────
function newCaseKey() {
  const b = new Uint8Array(18); crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const scriptUrl = () => ((S.cloud && S.cloud.effective && S.cloud.effective.url) || S.db.settings.sync.url || '');
const CASE_HELP_EN = (other) => `<details class="casehelp"><summary>How do shared cases work?</summary>
  <ol>
    <li>Click "Turn on sharing". After it syncs, click "Copy" and send the link to the ${other}.</li>
    <li><b>If the ${other} only uses a browser</b>: they open the link to see progress, the due date, stage dates and your note, and can leave a message at the bottom of the page. Messages show up in the chat below on your next sync and are added to the contact log.</li>
    <li><b>If the ${other} also uses ArtistLedger</b>: ask them to click "Join shared case" on the Overview and paste the link. Your progress and due date changes then sync to their ledger, and messages sent here reach both sides. They don't need to set up sync.</li>
  </ol>
  <p><b>Visible</b>: commission title, number, your name, progress, due date, stage dates, the note for them and the chat; amount and paid only if checked.<br>
  <b>Not visible</b>: real names, contact info, private notes, payout accounts, payment details, images and source files, and your other commissions.<br>
  Anyone with the link can see it, so send it only to that person. After "Stop sharing", the link stops working.</p>
  <p>Before first use: on "Google Sync", click "Copy sync script", replace everything in Apps Script, then redeploy via "Deploy › Manage deployments › Edit › Version: New version". "Who has access" must be "Anyone".</p>
</details>`;
const CASE_HELP = (other) => EN() ? CASE_HELP_EN(other === '繪師' ? 'artist' : 'client') : `<details class="casehelp"><summary>共享個案怎麼用？</summary>
  <ol>
    <li>按「開啟共享」，同步完成後按「複製」，把網址傳給${other}。</li>
    <li><b>${other}只用瀏覽器</b>：打開網址就能看進度、交稿日、階段日期和你寫的備註，也能在網頁最下面留言。留言會在你下次同步時出現在下方的對話裡，也會記進聯繫紀錄。</li>
    <li><b>${other}也用繪師委託帳本</b>：請他在「委託總覽」按「加入共享個案」貼上網址。之後你改的進度、交稿日會自動同步到他的帳本，兩邊在這裡傳的訊息都會互相收到。他不需要設定同步。</li>
  </ol>
  <p><b>會被看到</b>：委託名稱、編號、你的名字、進度、交稿日、階段日期、給對方看的備註、對話；勾選時才有金額和已付款。<br>
  <b>不會被看到</b>：真實姓名、聯繫方式、私人備註、收款帳戶、付款明細、圖片和原檔、其他委託。<br>
  拿到網址的人都能看，請只傳給對方本人。按「停止共享」後網址就打不開了。</p>
  <p>第一次使用前：在「Google 同步」頁按「複製同步腳本」，貼到 Apps Script 全部取代，再到「部署 › 管理部署作業 › 編輯 › 版本：新版本」重新部署；「誰可以存取」要選「所有人」。</p>
</details>`;
function caseConvo(c) {
  const other = CLIENT() ? '繪師' : '委託人';
  const thread = (c.thread || []);
  return `<div class="thread mt" aria-label="對話">${thread.length ? thread.slice(-50).map((m) => `<div class="tmsg ${m.from === 'me' ? 'me' : ''}">
      <div class="tn">${esc(m.from === 'me' ? '我' : (m.name || other))}・${esc(String(m.at || '').slice(5, 16).replace('T', ' '))}${m.from === 'me' && !m.sent ? '・<span style="color:var(--warn,#B4501A)">等待同步送出</span>' : ''}</div>
      <div class="tb">${PV() ? '（隱私模式）' : esc(m.text)}</div></div>`).join('') : '<div class="sub">還沒有訊息</div>'}</div>
    <form class="col mt" data-form="caseMsg" data-id="${c.id}" style="gap:6px"><textarea name="text" rows="2" maxlength="1000" placeholder="傳訊息給${other}（下次同步時送出）" aria-label="傳訊息"></textarea>
      <div class="row" style="justify-content:flex-end"><button class="btn sm" type="button" data-act="runCloud">立即同步</button><button class="btn sm pri" type="submit">送出</button></div></form>`;
}
function caseFollowInfo(c) {
  const fo = c.follow, d = c.followData, other = CLIENT() ? '繪師' : '委託人';
  return `${fo.error ? `<div class="badc">${escT(fo.error)}</div>` : ''}
      ${d ? `<div class="sub">${esc(d.owner || other)} 分享的進度${d.updated ? `｜更新於 ${esc(d.updated.slice(5, 16).replace('T', ' '))}` : ''}</div>
        <div><b>${d.closed ? '已結案' : esc(d.stages[d.stage] || '')}</b>${d.deadline ? `｜交稿日 ${esc(d.deadline)}` : ''}</div>
        ${d.pay ? `<div class="sub">金額 ${esc(d.pay.currency)} ${amt(d.pay.price)}｜已付 ${esc(d.pay.currency)} ${amt(d.pay.paid)}</div>` : ''}
        ${d.milestones.length ? `<div class="sub">${d.milestones.map((m) => `${m.done ? '✓' : '○'} ${esc(m.name)} ${esc(m.date)}`).join('<br>')}</div>` : ''}
        ${d.note ? `<div style="white-space:pre-wrap;font-size:14px" class="refitem">${PV() ? '（隱私模式）' : esc(d.note)}</div>` : ''}` : '<div class="sub">同步後就會顯示對方的進度</div>'}`;
}
function casePanel(c) {
  const sh = c.share, fo = c.follow, other = CLIENT() ? '繪師' : '委託人';
  const thread = c.thread || [], convo = caseConvo(c);
  if (fo) {
    const d = c.followData;
    return `<section class="panel col"><div class="between"><h2>共享個案（雙方同步）</h2><button class="btn sm ghost" data-act="caseUnfollow" data-id="${c.id}">停止追蹤</button></div>
      ${caseFollowInfo(c)}
      <p class="hint" style="margin:0">這一單是${esc(d && d.owner || other)}分享的。對方更新進度、交稿日時，這裡會自動跟著改；在下面傳的訊息對方也會收到。你自己記的付款、備註只存在你的帳本。</p>
      ${convo}</section>`;
  }
  if (!sh || !sh.on) {
    return `<section class="panel col"><h2>共享個案頁</h2>
      <p class="hint" style="margin:0">${EN() ? `Create a link to send to ${CLIENT() ? 'the artist' : 'the client'}. They can open it in a browser to see this commission’s progress, due date and your note, and leave a message. If they also use ArtistLedger, pasting the link turns on two-way sync.` : `產生一個網址傳給${other}。${other}用瀏覽器打開就能看這一單的進度、交稿日和你寫的備註，也能直接留言；${other}如果也用繪師委託帳本，貼上網址就能雙方同步。`}</p>
      ${CASE_HELP(other)}
      ${scriptUrl() ? `<button class="btn" data-act="caseShare" data-id="${c.id}">開啟共享</button>` : `<div class="sub">要先在「<a href="#/sync">Google 同步</a>」設定好你的 Apps Script。</div>`}
      ${thread.length ? convo : ''}</section>`;
  }
  const link = Cloud.caseLink(scriptUrl(), sh.key);
  return `<section class="panel col"><div class="between"><h2>共享個案頁</h2><button class="btn sm ghost" data-act="caseStop" data-id="${c.id}">停止共享</button></div>
    ${S.db.meta.caseError ? `<div class="badc">${esc(S.db.meta.caseError)}</div>` : ''}
    <div class="row" style="flex-wrap:nowrap"><input type="text" readonly value="${esc(link)}" aria-label="共享網址" style="flex:1;font-size:12px"><button class="btn sm" data-act="caseCopy" data-id="${c.id}">複製</button></div>
    <label class="f">給對方看的備註<textarea data-chg="caseNote" data-id="${c.id}" rows="3" placeholder="例：草稿預計週五給你看；顏色有想改的可以直接留言">${esc(sh.note || '')}</textarea></label>
    <label class="chk"><input type="checkbox" data-chg="casePay" data-id="${c.id}" ${sh.showPay ? 'checked' : ''}> 顯示金額與已付款</label>
    <p class="hint" style="margin:0">把網址傳給${other}就好。${other}只看得到進度、交稿日、階段日期、這裡的備註和對話（勾選時才有金額）。你改的內容和訊息會在同步時更新。</p>
    ${CASE_HELP(other)}
    ${convo}</section>`;
}
function formFollowCase() {
  openModal(`<h2>加入對方分享的個案</h2>
  <form class="col mt" style="gap:10px">
    <p class="hint" style="margin:0">對方在繪師委託帳本的某一單按「開啟共享」後，會傳給你一個網址（https://script.google.com/… 開頭）。貼在下面，連同其他文字一起貼也沒關係。</p>
    <p class="hint" style="margin:0">加入後，帳本會建立這一單和對方的資料卡。對方改進度、交稿日時會自動同步；你們在這一單的對話框傳的訊息會互相收到。你不需要設定 Google 同步。</p>
    <textarea name="link" rows="3" placeholder="https://script.google.com/macros/s/……/exec?c=……" aria-label="共享網址" required></textarea>
    <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">加入</button></div>
  </form>`, {
    onSubmit: async (fd) => {
      const lk = Cloud.parseCaseLink(fd.get('link'));
      if (!lk) { toast('網址不正確，請確認是對方給的共享個案網址（含 ?c=）', 4000); return false; }
      const dup = S.db.commissions.find((x) => x.follow && x.follow.key === lk.key);
      if (dup) { S.modal = null; go(`#/c/${dup.id}`); toast('這一單已經在追蹤了'); return; }
      const c = { id: uid(), code: await api.nextCode(), clientId: '', title: '共享個案（同步中…）', milestones: [], payments: [], revisions: [], refs: [], refItems: [], finals: [], sourceFiles: [], thread: [], closed: false, createdAt: M.today(), stageId: S.db.settings.stages[0].id, follow: { url: lk.url, key: lk.key } };
      S.db.commissions.push(c); touch(c);
      S.modal = null;
      await commit('已加入，正在同步…');
      go(`#/c/${c.id}`);
      await A.runCloud();
      // 第一次同步後補上標題與委託人（找不到就建立一張資料卡）
      adopt(await api.getDb());
      const c2 = comm(c.id);
      if (c2 && c2.followData) {
        const d = c2.followData;
        if (c2.title.startsWith('共享個案')) c2.title = d.title || c2.title;
        if (!c2.clientId && d.owner) {
          let cl = S.db.clients.find((x) => (x.nickname || x.name) === d.owner);
          if (!cl) { cl = { id: uid(), name: '', nickname: d.owner, tags: [], socials: [], contacts: [], replyTime: '', notes: '', refs: [], refItems: [], logs: [], createdAt: M.today(), queueUrl: '', priceUrl: '', terms: '', payMethods: [], openStatus: '' }; S.db.clients.push(cl); }
          c2.clientId = cl.id;
        }
        touch(c2); await commit();
      } else render();
    }
  });
}

// ───────── 用 QR code 連線電腦與手機 ─────────
const linkUrl = (code) => `${(S.info && S.info.webUrl) || 'https://leihutw.github.io/artist_ledger/'}#/link/${code}`;
function linkQr(code) {
  if (typeof qrcode !== 'function' || !code) return '<div class="sub">無法產生 QR code，請改用下方的連線代碼</div>';
  const q = qrcode(0, 'M'); q.addData(linkUrl(code)); q.make();
  return q.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
}
// 作品集／設定網頁的 QR code：畫成 PNG（白底、四周留白、下面寫標題）
function qrCanvas(text, caption) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), cell = Math.max(8, Math.floor(640 / n)), pad = cell * 4, size = n * cell + pad * 2;
  const capH = caption ? 96 : 0;
  const cv = document.createElement('canvas'); cv.width = size; cv.height = size + capH;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(pad + c * cell, pad + r * cell, cell, cell);
  if (caption) {
    const ff = getComputedStyle(document.body).fontFamily || 'sans-serif';
    let fs = 40; g.font = `${fs}px ${ff}`;
    while (fs > 18 && g.measureText(caption).width > size - pad * 2) { fs -= 2; g.font = `${fs}px ${ff}`; }
    g.fillStyle = '#222'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(caption, size / 2, size + capH / 2 - pad / 2);
  }
  return cv;
}
async function ocQrModal() {
  const p = myProfile(), W = OCW();
  if (!p.ocUrl) { await alertBox(`先把${W.page}發布到網路`, `QR code 是用網頁的公開網址做的。請先按「發布到網路」，發布好之後再按「QR code」。`); return; }
  if (typeof qrcode !== 'function') { toast('這個版本無法產生 QR code', 5000); return; }
  // 兩種：縮網址（格子少、好掃，但靠 is.gd／tinyurl 轉址）、原始網址（不經第三方，只要腳本部署還在就有效，適合印刷）
  toast('產生 QR code 中…', 2000);
  const short = await ensureShort(p.ocUrl);
  const caption = `${p.nickname || '我'}${W.of}`;
  let mode = short && myProfile().qrMode !== 'long' ? 'short' : 'long';
  const pngOf = () => qrCanvas(mode === 'short' ? short : p.ocUrl, caption).toDataURL('image/png');
  const urlOf = () => (mode === 'short' ? short : p.ocUrl);
  const body = () => `<div class="qrout"><img src="${pngOf()}" alt="QR code"></div>
    <p class="hint" style="text-align:center;margin:6px 0 0;word-break:break-all">掃描後會打開：<span class="mono">${esc(urlOf())}</span></p>`;
  openModal(`<h2>${W.page}的 QR code</h2>
    ${short ? `<div class="seg mt" role="group" aria-label="QR code 網址"><button type="button" data-qrm="short" aria-pressed="${mode === 'short'}" class="${mode === 'short' ? 'on' : ''}">縮網址（好掃）</button><button type="button" data-qrm="long" aria-pressed="${mode === 'long'}" class="${mode === 'long' ? 'on' : ''}">原始網址（適合印刷）</button></div>` : ''}
    <div data-qrbody>${body()}</div>
    <p class="hint" style="margin:6px 0 0">改了${W.set}只要按「更新網路上的網頁」，QR code 不用重做。<b>要印在實體卡片上</b>，建議用「原始網址」：不經過縮網址服務，只要同步腳本的部署還在就一直有效；更新腳本時請用「管理部署作業 › 編輯 › 新版本」，不要按「新增部署作業」，網址才不會變。</p>
    <div class="foot"><button class="btn" data-act="close">關閉</button><button class="btn" data-qrcopy>複製網址</button><button class="btn pri" data-qrsave>下載 QR code 圖片</button></div>`, {
    onOpen: (root) => {
      root.addEventListener('click', async (e) => {
        const m = e.target.closest('[data-qrm]'); if (!m || m.dataset.qrm === mode) return;
        mode = m.dataset.qrm;
        root.querySelectorAll('[data-qrm]').forEach((b) => { const on = b.dataset.qrm === mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
        root.querySelector('[data-qrbody]').innerHTML = tr(body());
        S.db.settings.profile = Object.assign({}, S.db.settings.profile, { qrMode: mode }); await commit();
      });
      root.querySelector('[data-qrcopy]').addEventListener('click', async () => { await api.copyText(urlOf()); toast('已複製網址'); });
      root.querySelector('[data-qrsave]').addEventListener('click', async () => {
        const r = await api.saveImage(`${caption}-QRcode${mode === 'long' ? '-原始網址' : ''}.png`, pngOf());
        if (r && r.ok) toast(r.shared ? '已開啟分享' : '已存好 QR code 圖片');
      });
    }
  });
}
// 掃到的文字（網址或代碼）裡找出 AL1- 連線代碼
const findLinkCode = (t) => { const m = String(t || '').match(/AL1-[A-Za-z0-9_-]+/); return m && Cloud.readCode(m[0]) ? m[0] : ''; };
function confirmLink(code) {
  openModal(`<h2>連線到電腦的同步？</h2>
    <p>連線後，這支手機的繪師帳和委託者帳會和電腦自動同步。手機裡原本的資料會和電腦的合併，不會被刪掉。</p>
    <p class="hint">只有你自己的電腦產生的 QR code 才要連線。別人給你的 QR code 請不要按連線。</p>
    <div class="foot"><button class="btn" data-act="close">取消</button><button class="btn pri" data-linkgo>連線</button></div>`, {
    onOpen: (root) => root.querySelector('[data-linkgo]').addEventListener('click', async () => {
      const r = await api.cloudSet({ code });
      if (r.error) { toast(r.error, 4000); return; }
      closeModal(); S.cloud = r; go('#/sync'); toast('已連線，開始同步…'); A.runCloud();
    })
  });
}
function loadJsQR() {
  if (window.jsQR) return Promise.resolve();
  return new Promise((ok, bad) => { const sc = document.createElement('script'); sc.src = 'jsQR.js'; sc.onload = ok; sc.onerror = () => bad(new Error('掃描元件載入失敗')); document.head.appendChild(sc); });
}
async function scanQr() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('這個瀏覽器不能用相機，請改用手機相機掃描，或貼上連線代碼', 5000); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); }
  catch (e) { toast('沒有相機權限：請在瀏覽器設定允許使用相機，或改貼連線代碼', 5000); return; }
  let stop = false;
  const end = () => { stop = true; stream.getTracks().forEach((t) => t.stop()); };
  openModal(`<h2>掃描 QR code</h2>
    <p class="hint" style="margin:0">對準電腦版「Google 同步 › 電腦與手機同步」顯示的 QR code。</p>
    <video class="qrvideo mt" playsinline muted></video><canvas hidden></canvas>
    <div class="foot"><button class="btn" data-act="close">取消</button></div>`, {
    onClose: end,
    onOpen: async (root) => {
      const v = root.querySelector('video'), cv = root.querySelector('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true });
      v.srcObject = stream; try { await v.play(); } catch (e) { /* 有些瀏覽器要等使用者點一下 */ }
      let det = null;
      if ('BarcodeDetector' in window) { try { det = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { det = null; } }
      if (!det) { try { await loadJsQR(); } catch (e) { toast(e.message); } }
      const tick = async () => {
        if (stop) return;
        if (v.readyState >= 2 && v.videoWidth) {
          let text = '';
          try {
            if (det) { const r = await det.detect(v); text = r[0] && r[0].rawValue; }
            else if (window.jsQR) { const w = Math.min(640, v.videoWidth), h = Math.round(v.videoHeight * w / v.videoWidth); cv.width = w; cv.height = h; ctx.drawImage(v, 0, 0, w, h); const r = window.jsQR(ctx.getImageData(0, 0, w, h).data, w, h); text = r && r.data; }
          } catch (e) { /* 這一格沒掃到 */ }
          const code = text && findLinkCode(text);
          if (code) { closeModal(); confirmLink(code); return; }
          if (text) toast('這不是繪師委託帳本的連線 QR code');
        }
        setTimeout(tick, 200);
      };
      tick();
    }
  });
}

// ───────── 排程：單純記事與場次活動 ─────────
const evOf = (id) => (S.db.events || []).find((e) => e.id === id);
const EV_FMT = [['size', '尺寸', '例：A4、B5、182×257 mm'], ['dpi', '解析度', '例：350 dpi'], ['bleed', '出血', '例：四邊各 3 mm'], ['color', '色彩模式', '例：CMYK'], ['fileType', '檔案格式', '例：PSD、TIFF、PDF/X-1a']];
const evRange = (e) => (e.endDate && e.endDate !== e.date ? `${md(e.date)}～${md(e.endDate)}` : e.date ? `${md(e.date)}（${wk(e.date)}）` : '未定日期');
function evLeftTxt(dateStr) {
  const l = M.daysLeft(dateStr);
  if (l === null) return { txt: '', cls: '' };
  if (l < 0) return { txt: `已過 ${-l} 天`, cls: 'badc' };
  if (l === 0) return { txt: '今天', cls: 'warnc' };
  return { txt: `剩 ${l} 天`, cls: l <= 3 ? 'warnc' : '' };
}
// 行事曆下方的清單
function eventList() {
  const f = S.view.evFilter || 'all', showPast = !!S.view.evPast, today = M.today();
  const list = (S.db.events || []).filter((e) => (f === 'all' || e.kind === f) && (showPast || !e.done && (!e.date || (e.endDate || e.date) >= today || (e.submitBy && !e.submitted))))
;
  const sortKey = (e) => [e.submitBy && !e.submitted ? e.submitBy : '', e.date || '9999'].filter(Boolean).sort()[0];
  list.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  return `<section class="panel mt col">
    <div class="between"><h2>活動與記事</h2><div class="row">
      <div class="seg" role="group" aria-label="篩選">${[['all', '全部'], ['event', '場次活動'], ['note', '記事']].map(([k, v]) => `<button type="button" data-act="evFilter" data-v="${k}" class="${f === k ? 'on' : ''}" aria-pressed="${f === k}">${v}</button>`).join('')}</div>
      <label class="chk"><input type="checkbox" data-chg="evPast" ${showPast ? 'checked' : ''}> 顯示已結束</label></div></div>
    ${list.map((e) => {
      const sb = e.kind === 'event' && e.submitBy ? evLeftTxt(e.submitBy) : null;
      return `<div class="evrow ${e.done ? 'done' : ''}">
        <button class="evmain" data-act="evOpen" data-id="${e.id}">
          <span class="evtag ${e.kind}">${e.kind === 'event' ? '活動' : '記事'}</span>
          <span class="evtitle">${PV() ? '（隱私模式）' : esc(e.title || '（未命名）')}</span>
          <span class="sub">${evRange(e)}${e.time ? ` ${esc(e.time)}` : ''}${e.kind === 'event' && e.place && !PV() ? `｜${esc(e.place)}` : ''}${e.booth && !PV() ? `｜攤位 ${esc(e.booth)}` : ''}</span>
          ${sb ? `<span class="sub">送稿截止 ${md(e.submitBy)}　${e.submitted ? '<span style="color:var(--ok)">✓ 已送稿</span>' : `<span class="${sb.cls}">${sb.txt}</span>`}</span>` : ''}
        </button>
        ${e.kind === 'event' && e.submitBy ? `<label class="chk sub"><input type="checkbox" data-chg="evSubmitted" data-id="${e.id}" ${e.submitted ? 'checked' : ''}> 已送稿</label>` : ''}
        <label class="chk sub"><input type="checkbox" data-chg="evDone" data-id="${e.id}" ${e.done ? 'checked' : ''}> ${e.kind === 'event' ? '已結束' : '完成'}</label>
      </div>`;
    }).join('') || '<div class="sub">還沒有記事或活動。按上面的「＋ 記事」或「＋ 場次活動」新增。</div>'}
  </section>`;
}
// 總覽下方：即將到來的活動、送稿截止、記事
function eventPanel() {
  const up = M.upcomingEvents(S.db).slice(0, 6);
  if (!up.length) return '';
  return `<section class="panel mt"><div class="between"><h2>排程：活動與記事</h2><a href="#/calendar" class="sub">看行事曆 →</a></div><div class="mt">${up.map((x) => {
    const lt = evLeftTxt(x.date);
    const what = x.what === 'submit' ? '送稿截止' : x.what === 'start' ? '活動' : '記事';
    return `<a class="between plist" href="#" data-act="evOpen" data-id="${x.e.id}"><span><span class="evtag ${x.e.kind}">${what}</span> ${PV() ? '（隱私模式）' : esc(x.e.title)}</span><span class="${lt.cls}">${md(x.date)}・${lt.txt}</span></a>`;
  }).join('')}</div></section>`;
}

function formEvent(e, kind, date) {
  const isNew = !e;
  e = e || M.normEvent({ kind: kind || 'note', date: date || '' });
  const ev = e.kind === 'event';
  const comms = S.db.commissions.filter((c) => !c.closed || e.commissionIds.includes(c.id));
  openModal(`<h2>${isNew ? (ev ? '新增場次活動' : '新增記事') : (ev ? '場次活動' : '記事')}</h2>
  <form class="fgrid mt">
    <label class="f full">${ev ? '活動名稱' : '標題'}<input type="text" name="title" value="${esc(e.title)}" required maxlength="120" placeholder="${ev ? '例：FF43 開拓動漫祭、創作市集' : '例：寄出明信片、買新的繪圖板筆尖'}"></label>
    <label class="f">${ev ? '活動開始日' : '日期'}<input type="date" name="date" value="${esc(e.date)}"></label>
    ${ev ? `<label class="f">活動結束日（一天就留空）<input type="date" name="endDate" value="${esc(e.endDate)}"></label>
    <label class="f">活動時間<input type="text" name="time" value="${esc(e.time)}" placeholder="例：10:00–17:00"></label>
    <label class="f">場地<input type="text" name="place" value="${esc(e.place)}" placeholder="例：台大體育館"></label>
    <label class="f">攤位編號<input type="text" name="booth" value="${esc(e.booth)}" placeholder="例：A12"></label>
    <span></span>
    <label class="f">送稿截止日<input type="date" name="submitBy" value="${esc(e.submitBy)}"></label>
    <label class="chk" style="align-self:end"><input type="checkbox" name="submitted" ${e.submitted ? 'checked' : ''}> 已送稿</label>
    <h3 class="full fh">廠商資訊</h3>
    <label class="f">廠商名稱<input type="text" name="vName" value="${esc(e.vendor.name)}" placeholder="例：○○印刷、主辦單位"></label>
    <label class="f">聯絡方式<input type="text" name="vContact" value="${esc(e.vendor.contact)}" placeholder="例：窗口 王小姐、LINE、Email"></label>
    <label class="f full">網址（送稿說明、報名頁）<input type="text" inputmode="url" name="vUrl" value="${esc(e.vendor.url)}" placeholder="https://"></label>
    <h3 class="full fh">格式備註</h3>
    ${EV_FMT.map(([k, n, ph]) => `<label class="f">${n}<input type="text" name="fmt_${k}" value="${esc(e.format[k])}" placeholder="${ph}"></label>`).join('')}
    <span></span>
    <label class="f full">其他格式要求<textarea name="fmt_other" placeholder="例：文字轉外框、黑色用 K100、檔名「攤位號_作品名」">${esc(e.format.other)}</textarea></label>
    ${comms.length ? `<div class="f full"><span>相關委託（例如場刊稿、周邊委託）</span><div class="evcomms">${comms.map((c) => `<label class="chk"><input type="checkbox" name="cids" value="${c.id}" ${e.commissionIds.includes(c.id) ? 'checked' : ''}> ${esc(c.title || c.type)}・${esc(nickOf(clientOf(c)))}</label>`).join('')}</div></div>` : ''}` : `
    <label class="chk" style="align-self:end"><input type="checkbox" name="remind" ${e.remind ? 'checked' : ''}> 當天提醒我</label>`}
    <label class="f full">${ev ? '其他備註' : '內容'}<textarea name="notes" rows="${ev ? 3 : 5}">${esc(e.notes)}</textarea></label>
    ${ev ? '<p class="hint full" style="margin:0">送稿截止日會照「設定與備份 › 提前幾天跳通知」提醒，活動前一天也會提醒。</p>' : ''}
    <div class="foot full">
      ${isNew ? '' : `<button type="button" class="btn danger" data-evdel>刪除</button>${ev ? '<button type="button" class="btn" data-evdup title="下次參加同一個活動時，複製格式與廠商資訊">複製成新活動</button>' : ''}<span class="grow"></span>`}
      <button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">${isNew ? '建立' : '儲存'}</button></div>
  </form>`, {
    onOpen: (root) => {
      const del = root.querySelector('[data-evdel]');
      if (del) del.addEventListener('click', async () => {
        if (!confirm(`「${e.title}」會從排程裡刪除，確定嗎？`)) return;
        S.db.events = S.db.events.filter((x) => x.id !== e.id); S.modal = null; await commit('已刪除');
      });
      const dup = root.querySelector('[data-evdup]');
      if (dup) dup.addEventListener('click', () => {
        const copy = M.normEvent(JSON.parse(JSON.stringify(e)));
        Object.assign(copy, { id: '', date: '', endDate: '', submitBy: '', submitted: false, done: false, booth: '', commissionIds: [] });
        closeModal(true); formEvent(null, 'event'); // 先開空白表單再填入
        const f = $('#modal-root form');
        f.title.value = e.title; f.time.value = e.time; f.place.value = e.place;
        f.vName.value = e.vendor.name; f.vContact.value = e.vendor.contact; f.vUrl.value = e.vendor.url; f.notes.value = e.notes;
        for (const [k] of EV_FMT) f['fmt_' + k].value = e.format[k];
        f.fmt_other.value = e.format.other;
        toast('已複製格式與廠商資訊，填上新的日期就好');
      });
    },
    onSubmit: async (fd) => {
      const g = (k) => String(fd.get(k) || '').trim();
      const fixUrl = (u) => (!u || /^https?:\/\//i.test(u) ? u : 'https://' + u.replace(/^\/+/, ''));
      const data = { title: g('title'), date: g('date'), notes: String(fd.get('notes') || '') };
      if (!data.title) { toast('請填標題'); return false; }
      if (ev) {
        Object.assign(data, {
          endDate: g('endDate') && g('endDate') >= data.date ? g('endDate') : '', time: g('time'), place: g('place'), booth: g('booth'),
          submitBy: g('submitBy'), submitted: !!fd.get('submitted'),
          vendor: { name: g('vName'), contact: g('vContact'), url: fixUrl(g('vUrl')) },
          format: Object.assign({}, ...EV_FMT.map(([k]) => ({ [k]: g('fmt_' + k) })), { other: String(fd.get('fmt_other') || '') }),
          commissionIds: fd.getAll('cids').map(String)
        });
      } else data.remind = !!fd.get('remind');
      if (isNew) { S.db.events = S.db.events || []; S.db.events.push(Object.assign(e, data, { id: uid(), createdAt: M.today() })); } else Object.assign(e, data);
      S.modal = null;
      await commit(isNew ? '已加入排程' : '已儲存');
    }
  });
}

// ───────── 泡泡標籤編輯（委託類型、款項來源）─────────
const CHIP_LISTS = {
  commissionTypes: { rename: (from, to) => S.db.commissions.forEach((c) => { if (c.type === from) { c.type = to; touch(c); } }) },
  paySources: { rename: (from, to) => S.db.commissions.forEach((c) => { let hit = false; c.payments.forEach((p) => { if (p.source === from) { p.source = to; hit = true; } }); if (hit) touch(c); }) },
  payMethods: { rename: (from, to) => S.db.commissions.forEach((c) => { let hit = false; c.payments.forEach((p) => { if (p.method === from) { p.method = to; hit = true; } }); if (hit) touch(c); }) },
  payLabels: { rename: (from, to) => S.db.commissions.forEach((c) => { let hit = false; c.payments.forEach((p) => { if (p.label === from) { p.label = to; hit = true; } }); if (hit) touch(c); }) }
};
function chipEditor(key, list, addLabel) {
  return `<div class="chipedit" data-chipkey="${key}">${list.map((t, i) => `<span class="tchip tagx ce"><button type="button" data-act="ceEdit" data-key="${key}" data-i="${i}" title="點一下改名">${esc(t)}</button><button type="button" class="tdel" data-act="ceDel" data-key="${key}" data-i="${i}" aria-label="刪除">×</button></span>`).join('')}
    <button type="button" class="tchip ce-add" data-act="ceAdd" data-key="${key}" aria-label="${addLabel}" title="${addLabel}">＋</button></div>`;
}
// 把泡泡換成輸入框；Enter 或點別處就儲存，Esc 取消
function chipInput(anchor, key, i) {
  const list = S.db.settings[key];
  const inp = document.createElement('input');
  inp.type = 'text'; inp.className = 'ce-input'; inp.value = i >= 0 ? list[i] : '';
  inp.setAttribute('aria-label', i >= 0 ? '修改名稱' : '新增名稱');
  anchor.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const finish = async (save) => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (!save) { render(); return; }
    if (i >= 0) {
      const old = list[i];
      if (!v) { list.splice(i, 1); await commit(`已刪除「${old}」`); return; }
      if (v === old) { render(); return; }
      if (list.includes(v)) { toast(`「${v}」已經有了`); render(); return; }
      list[i] = v; CHIP_LISTS[key].rename(old, v);
      await commit(`已改成「${v}」`); return;
    }
    if (!v) { render(); return; }
    if (list.includes(v)) { toast(`「${v}」已經有了`); render(); return; }
    list.push(v); await commit(`已新增「${v}」`);
    // 連續新增：再開一個輸入框
    const add = $(`[data-chipkey="${key}"] .ce-add`); if (add && save === 'enter') chipInput(add, key, -1);
  };
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish('enter'); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  inp.addEventListener('blur', () => finish(true));
}

const A = {
  close: () => closeModal(),
  setTab: (el) => go('#/settings/' + el.dataset.v),
  overMore: (el) => { const m = el.nextElementSibling, on = m.hidden; m.hidden = !on; el.setAttribute('aria-expanded', String(on)); },
  book: (el) => switchBook(el.dataset.book),
  runCloud: async () => {
    S.cloudRunning = true; render();
    const r = await api.runCloud();
    S.cloudRunning = false; adopt(await api.getDb()); S.cloud = await api.cloudGet(); render();
    const rs = Object.values(r || {}).filter((x) => x && !(x.ok === false && /還沒有設定同步/.test(x.error || '')));
    const bad = rs.find((x) => !x.ok), inc = rs.reduce((a, x) => a + (x.incoming || 0), 0);
    toast(bad ? `同步失敗：${bad.error}` : !rs.length ? '還沒有設定同步' : `${rs.every((x) => x.casesOnly) ? '共享個案已更新' : '電腦與手機已同步'}${inc ? `，收到 ${inc} 則新訊息` : ''}`, 5000);
  },
  relinkOk: async () => { S.cloud = await api.cloudSet({ relinkDone: true }); render(); },
  syncUseOther: async () => {
    const bk = (S.cloud || {}).books || {}, ot = bk[BOOK() === 'artist' ? 'client' : 'artist'] || {};
    if (!ot.url) return;
    if (!(await confirmBox('改用另一本帳的同步網址？', '這本帳的 Google 同步會改寫到另一本帳用的那份試算表（同一個 Apps Script），兩本帳的同步密碼也會一致。原本這個網址的試算表不會被刪掉。', '改用同一個網址'))) return;
    const old = S.db.settings.sync.url;
    S.db.settings.sync.url = ot.url; S.db.settings.sync.token = ot.token; await commit('已改用同一個同步網址');
    S.cloud = await followSyncUrl(old); render(); A.runSync();
  },
  pasteCode: async (el) => {
    const inp = el.closest('form').querySelector('[data-code-in]');
    let t = '';
    try { t = await api.readText(); } catch (e) { t = ''; }
    if (!t) { inp.focus(); toast('讀不到剪貼簿：請在輸入框長按（或按右鍵）選「貼上」', 4500); return; }
    inp.value = t; updCodeHint(inp);
    if (Cloud.checkCode(t).kind !== 'ok') inp.focus();
  },
  copyCode: async () => { await api.copyText((S.cloud || {}).code || ''); toast('已複製連線代碼。請直接貼到另一台裝置，不要用 LINE 或 Email 傳送', 5000); },
  openWidget: () => api.openWidget(),
  cMode: (el) => { S.cEdit = el.dataset.m === 'edit' ? el.dataset.id : ''; render(); $('#view').scrollTop = 0; window.scrollTo(0, 0); },
  newCommission: () => formCommission(),
  newCommissionFor: (el) => formCommission(null, el.dataset.id),
  editC: (el) => formCommission(comm(el.dataset.id)),
  openC: (el) => go(`#/c/${el.dataset.id}`),
  openClient: (el) => go(`#/client/${el.dataset.id}`),
  zoom: (el) => { try { localStorage.setItem('al-zoom', el.dataset.v); } catch (e) { /* 忽略 */ } applyZoom(); render(); },
  cardEdit: () => formMyCard(),
  cardPull: () => formCardPull(),
  ocStyle: async (el) => { S.db.settings.profile = Object.assign({}, S.db.settings.profile, { ocStyle: el.dataset.v }); await commit(); },
  ocPreview: () => ocPreviewModal(),
  ocArrange: () => ocArrange(),
  ocLayout: async (el) => {
    const v = el.dataset.v === 'full' ? 'full' : 'simple', p = myProfile();
    if (ocLayoutOf() === v) return;
    const patch = { ocLayout: v };
    if (v === 'full' && !(Array.isArray(p.links) && p.links.length)) patch.links = OcPage.defaultBlocks(CLIENT() ? 'client' : 'artist', p);
    S.db.settings.profile = Object.assign({}, S.db.settings.profile || p, patch);
    await commit(v === 'full' ? '已切換成完整版型（個人連結頁）' : '已切換成簡易版型');
    if (p.ocUrl) ocAutoPublish();
  },
  linkEdit: () => linkEditor(),
  ocBgC: async (el) => { S.db.settings.profile = Object.assign({}, S.db.settings.profile, { ocBg: OcPage.okHex(el.value) }); await commit(); },
  ocBg: async (el) => { S.db.settings.profile = Object.assign({}, S.db.settings.profile, { ocBg: OcPage.okHex(el.dataset.v) }); await commit(); },
  ocOpen: async () => { await api.ocOpenHtml(await ocHtml()); },
  ocExport: async () => { const r = await api.ocSaveHtml(await ocHtml(), `${myProfile().nickname || '我'}${OCW().of}`); if (r && r.ok) toast('已匯出網頁（圖片都包在檔案裡，可以直接傳給別人或上傳到自己的網站）', 5000); },
  ocSaveAs: async (el) => {
    const kind = el.dataset.kind === 'png' ? 'png' : 'pdf';
    if (S.ocSaving || !api.ocSaveAs) return;
    S.ocSaving = kind; render();
    try {
      const { data } = await ocBuild(false);
      const html = ocRender(data, Object.assign(ocOpts(), { static: true }));
      const r = await api.ocSaveAs(html, `${myProfile().nickname || '我'}${OCW().of}`, kind);
      if (r && r.ok) toast(r.print ? '已開啟列印視窗，印表機選「另存為 PDF」就能存檔' : r.shared ? '已開啟分享' : kind === 'pdf' ? '已存好 PDF' : '已存好 PNG 圖片', 5000);
      else if (r && r.error) toast(r.error, 5000);
    } finally { S.ocSaving = ''; render(); }
  },
  ocQr: () => ocQrModal(),
  ocCopyUrl: async () => { await api.copyText(myProfile().ocUrl || ''); toast('已複製網址'); },
  ocPublish: async (el, ev) => {
    const auto = ev === true;
    if (S.ocBusy) { if (auto) S.ocAgain = true; return; }
    S.ocBusy = '檢查腳本…'; render();
    try {
      if (!(await ocCheckScript())) { S.ocBusy = ''; render(); return; }
      S.ocBusy = '準備中…'; render();
      const { data, urls, stilled, big, max } = await ocBuild(true, (n, total) => { S.ocBusy = `壓縮圖片 ${n}／${total}…`; render(); });
      S.ocBusy = '發布網頁…'; render();
      // 網頁上的名片代碼用剛上傳好的圖片網址，第一次發布也能帶到設定
      const mp = myProfile(), pubP = Object.assign({}, mp, { ocUrl: mp.ocUrl || 'pending' });
      let code = ''; try { code = Card.encode(Object.assign({}, mp, { ocCard: ocCardOf(pubP) }), CLIENT() ? 'client' : 'artist'); } catch (e) { code = ''; }
      const html = ocRender(data, Object.assign(ocOpts(undefined, code), { lite: true }));
      if (html.length > max) throw new Error(max > 9000000 ? '圖片太多，網頁超過 20MB，請減少幾張圖片再發布' : max > 2000000 ? '圖片太多，網頁超過 9MB，請減少幾張圖片再發布' : '圖片太多，網頁超過 2MB，請減少幾張補充圖片再發布');
      const r = await api.ocCall({ action: 'ocPage', html, slot: CLIENT() ? '' : 'artist', title: `${data.nickname || ''} ${OCW().of.slice(1)}` });
      if (!r.ok) throw new Error(r.error || '發布失敗');
      if (!r.page) throw new Error(OC_OLD);
      const url = String(r.base).replace(/\?.*$/, '') + (CLIENT() ? '?oc=1' : '?oc=2');
      S.db.settings.profile = Object.assign({}, S.db.settings.profile, { ocUrl: url, ocPub: {} });
      S.ocBusy = ''; await commit(); toast(auto ? `✓ 已自動更新網路上的${OCW().page}` : `✓ 已發布${OCW().page}`, 5000);
      if (stilled && !big) scriptUpdateGuide(`${I18N.L('網頁已經發布，但有')} ${stilled} ${I18N.L('張 GIF 太大，網頁上先變成靜態圖。')}\n${I18N.L('目前的同步腳本放不下這麼大的網頁；更新到第 12 版後可以放到 20MB，GIF 就會保留動畫。照下面步驟更新，再按「再試一次」。')}`, 'oc');
      else if (stilled) toast(`${stilled} ${I18N.L('張 GIF 超過 7MB，網頁上會是靜態圖')}`, 6000);
      if (S.ocAgain) { S.ocAgain = false; A.ocPublish(null, true); }
    } catch (e) {
      S.ocBusy = ''; S.ocAgain = false; render();
      if (auto && !Sheets.needsScriptUpdate(e.message) && e.message !== OC_OLD) toast(`${I18N.L('網路上的網頁沒有自動更新')}：${e.message}。${I18N.L('可以到「我的資料卡」按「更新網路上的網頁」再試一次')}`, 8000);
      else if (e.message === OC_OLD || /setupDriveBackup/.test(e.message)) scriptUpdateGuide(OC_OLD, 'oc');
      else if (Sheets.needsScriptUpdate(e.message)) scriptUpdateGuide(Sheets.explainSyncError(e.message).cause, 'oc');
      else await alertBox('沒有發布成功', e.message);
    }
  },
  evNew: (el) => formEvent(null, el.dataset.kind, el.dataset.date || ''),
  evOpen: (el) => { const e = evOf(el.dataset.id); if (e) formEvent(e); },
  evFilter: (el) => { S.view.evFilter = el.dataset.v; render(); },
  qrShow: () => { S.qrShow = true; render(); clearTimeout(S.qrTimer); S.qrTimer = setTimeout(() => { S.qrShow = false; render(); }, 120000); },
  qrHide: () => { S.qrShow = false; clearTimeout(S.qrTimer); render(); },
  qrScan: () => scanQr(),
  caseShare: async (el) => { const c = comm(el.dataset.id); c.share = Object.assign({ key: newCaseKey(), note: '', showPay: false }, c.share || {}, { on: true }); touch(c); await commit('已開啟共享，同步後網址就能用'); A.runCloud(); },
  caseStop: async (el) => { const c = comm(el.dataset.id); if (!confirm('停止共享後，原本的網址就打不開了。確定嗎？')) return; c.share.on = false; touch(c); await commit('已停止共享'); A.runCloud(); },
  caseCopy: async (el) => { const c = comm(el.dataset.id); await api.copyText(Cloud.caseLink(scriptUrl(), c.share.key)); toast('已複製共享網址'); },
  caseUnfollow: async (el) => { const c = comm(el.dataset.id); if (!confirm('停止追蹤後，這一單會留在帳本裡，但不會再跟對方同步。確定嗎？')) return; delete c.follow; touch(c); await commit('已停止追蹤'); },
  followCase: () => formFollowCase(),
  cardPaste: (el) => formCardImport(el && el.dataset.group),
  cardCopy: async () => {
    await ensureAvMini().catch(() => '');
    const p = myProfile();
    await api.copyText(`${p.nickname} 的${ROLE_NAME()}資料卡（繪師委託帳本名片代碼，貼到 App 就能加入名冊）\n${myCardCode()}`);
    toast('已複製名片代碼，貼給對方就好');
  },
  recsEdit: () => formRecs(),
  nsfwPeek: (el) => { el.classList.remove('nsfw'); el.removeAttribute('data-act'); el.removeAttribute('title'); const v = el.querySelector('.nsfw-veil'); if (v) v.remove(); },
  cardAvT: async (el) => { S.db.settings.profile = Object.assign({}, S.db.settings.profile, { cardAv: !!el.checked }); await commit(); },
  cardShortCopy: async () => { const p = myProfile(); if (!shortOf(p.ocUrl)) await ensureShort(p.ocUrl); const c = shortCardCode(); if (!c) return; await api.copyText(c); toast(`已複製短代碼（${c.length} 字）`); },
  cardShortMake: async (el) => { el.disabled = true; el.textContent = I18N.L('產生中…'); const r = await ensureShort(myProfile().ocUrl); if (!r) { toast('縮網址服務暫時連不上，請稍後再試', 5000); el.disabled = false; el.textContent = I18N.L('產生更短的代碼（約 15 字）'); } else render(); },
  cardCodeOnly: async () => { await ensureAvMini().catch(() => ''); await api.copyText(myCardCode()); toast('已複製名片代碼'); },
  selectAll: (el) => { try { el.select(); } catch (e) {} },
  cardImage: async () => {
    const cv = document.createElement('canvas'); const cp = Card.clean(myProfile(), CLIENT() ? 'client' : 'artist');
    await cardFonts(cp);
    drawCard(cv, cp, await loadAvatar());
    const r = await api.saveImage(`${myProfile().nickname || '我'}-資料卡.png`, cv.toDataURL('image/png'));
    if (r && r.ok) toast(r.shared ? '已開啟分享' : '已存好資料卡圖片');
  },
  delRefItem: async (el) => {
    const o = refOwner(el.dataset.kind, el.dataset.owner); if (!o) return;
    o.refItems = (o.refItems || []).filter((r) => r.id !== el.dataset.rid); if (el.dataset.kind === 'comm') touch(o);
    await commit('已刪除');
  },
  ceEdit: (el) => chipInput(el.closest('.ce'), el.dataset.key, Number(el.dataset.i)),
  ceAdd: (el) => chipInput(el, el.dataset.key, -1),
  ceDel: async (el) => { const list = S.db.settings[el.dataset.key]; const [old] = list.splice(Number(el.dataset.i), 1); await commit(`已刪除「${old}」`); },
  imgLayout: (el) => { lsSet(el.dataset.k, el.dataset.v); render(); },
  gOrder: () => { lsSet('al-gorder', lsGet('al-gorder', ['asc', 'desc'], 'desc') === 'asc' ? 'desc' : 'asc'); render(); },
  galClear: () => { S.view.gq = ''; S.view.gFrom = ''; S.view.gTo = ''; S.view.gtag = ''; render(); },
  gtag: (el) => { S.view.gtag = S.view.gtag === el.dataset.tag ? '' : el.dataset.tag; render(); },
  charGo: (el) => { S.view.gtag = el.dataset.tag; S.view.gq = ''; S.view.gFrom = ''; S.view.gTo = ''; closeModal(true); go('#/gallery'); },
  myChars: () => myCharsModal(),
  charEdit: (el) => { const o = el.dataset.o; formChar(o, charHome(o).find((x) => x.id === el.dataset.id) || null); },
  charView: (el) => { const ch = charHome(el.dataset.o).find((x) => x.id === el.dataset.id); if (ch && ch.image) viewer([{ f: ch.image, title: ch.name, note: ch.notes && !PV() ? ch.notes : '' }], 0); },
  charDel: async (el) => {
    const o = el.dataset.o, home = charHome(o), ch = home.find((x) => x.id === el.dataset.id); if (!ch) return;
    const reopen = o === 'me';
    if (!(await confirmBox(`刪除角色設定「${ch.name}」？`, '已經記在委託上的 TAG 會保留，還是可以在作品圖庫找到這些作品。', '刪除'))) { if (reopen) myCharsModal(); return; }
    home.splice(home.indexOf(ch), 1);
    await commit('已刪除角色設定');
    if (reopen) myCharsModal();
  },
  charFromCard: async () => {
    const list = S.db.settings.myChars;
    for (const s2 of ((S.db.settings.profile || {}).oc || [])) if (s2.name && !list.some((x) => x.name === s2.name)) list.push({ id: 'ch' + uid().slice(0, 10), name: s2.name, notes: '', image: s2.image && s2.image.file ? { file: s2.image.file, name: s2.image.name || '' } : null });
    await commit('已從資料卡帶入角色設定'); myCharsModal();
  },
  gcols: (el) => { try { localStorage.setItem('al-gcols', el.dataset.v); } catch (e) { /* 忽略 */ } render(); },
  lang: (el) => setLangUi(el.dataset.v),
  theme: (el) => { try { localStorage.setItem('al-theme', el.dataset.v); } catch (e) { /* 忽略 */ } applyTheme(); render(); },
  ctag: (el) => { S.view.ctag = S.view.ctag === el.dataset.tag ? '' : el.dataset.tag; render(); },
  ctagGo: (el) => { S.view.ctag = el.dataset.tag; S.view.q = ''; go('#/clients'); },
  tagDel: async (el) => { const cl = client(el.dataset.id); if (!cl) return; cl.tags = cl.tags.filter((t) => t !== el.dataset.tag); await commit('已移除標籤'); },
  newClient: (el) => formClient(null, el && el.dataset.group),
  editClient: (el) => formClient(client(el.dataset.id)),
  mode: (el) => { S.view.mode = el.dataset.v; render(); },
  calMonth: (el) => { S.view.calMonth = el.dataset.v || null; render(); },
  exportXlsx: async () => { const r = await api.exportXlsx(); if (r.ok) toast('已匯出 Excel'); },
  exportCsv: async () => { const r = await api.exportCsv(); if (r.ok) toast('已匯出 CSV'); },
  ext: (el) => api.openExternal(el.dataset.url),
  quickPay: () => pickCommission('記一筆收款', (c) => formPayment(c)),

  setStage: (el) => changeStage(el.dataset.id, el.dataset.stage),
  nextStage: async (el) => {
    const c = comm(el.dataset.id); const st = M.stagesFor(S.db, c); const i = M.stageIndex(S.db, c);
    if (st[i + 1]) await changeStage(c.id, st[i + 1].id);
  },
  autoMs: async (el) => {
    const c = comm(el.dataset.id);
    const add = M.autoMilestones(S.db, c);
    if (!add.length) { toast(c.deadline ? '各階段的日期都已經有了' : '請先設定死線'); return; }
    c.milestones.push(...add.map((m) => ({ id: uid(), name: m.name, date: m.date, done: false })));
    touch(c); await commit(`已依死線排好 ${add.length} 個階段日期，可以再自己調整`);
  },
  saveTpl: async (el) => {
    const c = comm(el.dataset.id);
    const days = c.deadline && c.startDate ? Math.max(0, Math.round((M.parseDate(c.deadline) - M.parseDate(c.startDate)) / 86400000)) : 0;
    S.db.settings.priceTemplates.push({ id: 'tpl_' + uid().slice(0, 8), name: c.type || c.title || '新方案', type: c.type || '', price: Number(c.price) || 0, freeRevisions: c.freeRevisions, days, spec: c.spec || '', license: c.license || '', publicMode: c.publicMode || 'nick' });
    await commit('已存成價目表方案，可以到「設定與備份 › 價目表」調整');
  },
  addTpl: async () => {
    S.db.settings.priceTemplates.push({ id: 'tpl_' + uid().slice(0, 8), name: '新方案', type: '', price: 0, freeRevisions: S.db.settings.freeRevisions, days: 14, spec: '', license: '個人使用', publicMode: 'nick' });
    await commit('已新增方案');
  },
  rmTpl: async (el) => {
    const t = S.db.settings.priceTemplates.find((x) => x.id === el.dataset.id);
    if (!(await confirmBox(`刪除方案「${t.name}」？`, '已經建立的委託不會受影響。', '刪除'))) return;
    S.db.settings.priceTemplates = S.db.settings.priceTemplates.filter((x) => x.id !== t.id);
    await commit('已刪除方案');
  },
  checkUpdate: async () => {
    toast('檢查中…');
    const r = await api.checkUpdate();
    if (api.updateState) S.upd = await api.updateState();
    adopt(await api.getDb()); render();
    toast(!r.ok ? `檢查失敗：${r.error}` : r.newer ? `有新版本 v${r.latest.version}` : '目前已是最新版本', 4000);
  },
  openUpdate: async () => { if (!(await api.openUpdatePage())) toast('版本資訊裡沒有下載頁網址'); },
  exportDiag: async () => { const r = await api.exportDiagnostics(); if (r.ok) toast('已匯出診斷資訊，可以把這個檔案寄給開發者', 5000); },
  runWizard: () => setupWizard(),
  togglePrivacy: async () => { const on = !PV(); await api.setPrivacy(on); S.db.settings.privacyMode = on; render(); toast(on ? '隱私模式已開啟：名字、金額、圖片會打碼' : '已關閉隱私模式'); },
  toggleClose: async (el) => {
    const c = comm(el.dataset.id);
    if (!c.closed) {
      const warn = [];
      if (M.unpaid(c) > 0) warn.push(`還有 ${money(M.unpaid(c))} 未收`);
      if (!c.sourceFiles.length && FILE_TIPS()) warn.push('還沒有放繪圖原檔備份');
      if (warn.length && !(await confirmBox('確定要結案嗎？', warn.join('；'), '仍要結案'))) return;
      closeCommission(c);
    } else { c.closed = false; c.closedAt = ''; }
    touch(c); await commit(c.closed ? '已結案' : '已重新開啟');
  },
  delC: async (el) => {
    const c = comm(el.dataset.id);
    if (!(await confirmBox(`刪除委託「${c.title}」？`, '委託紀錄會刪除，附件檔案' + TRASH_NOTE(), '刪除'))) return;
    for (const f of [...c.refs, ...c.finals, ...c.sourceFiles, ...c.revisions.flatMap(M.revImages), ...c.payments.map((x) => x.proof)].filter((x) => x && x.file)) await api.trashFile(f.file);
    Cloud.dropShares(S.db, [c]);
    S.db.commissions = S.db.commissions.filter((x) => x.id !== c.id);
    await commit('已刪除'); go('#/overview');
  },
  nsfwToggle: async (el) => {
    const { slot, owner, fid } = el.dataset, sl = SLOTS[slot]; if (!sl) return;
    const f = sl.list(owner).find((x) => x.id === fid); if (!f) return;
    if (f.nsfw) delete f.nsfw; else f.nsfw = true;
    await commit(f.nsfw ? '已標記 NSFW：網頁上會先確認年齡' : '已取消 NSFW');
  },
  worksRefresh: async (el) => {
    const cl = client(el.dataset.id); if (!cl || !cl.worksFrom || !cl.worksFrom.url || S.worksBusy) return;
    S.worksBusy = cl.id; render();
    try {
      // 先讀對方網頁上的名片代碼（拿到最新的分類），讀不到就只抓圖
      let p = { ocUrl: cl.worksFrom.url, ocCard: [] };
      const x = api.cardResolve ? await api.cardResolve({ url: cl.worksFrom.url }) : null;
      const d = x && x.code ? Card.decode(x.code) : null;
      if (d && d.profile) p = Object.assign(d.profile, { ocUrl: d.profile.ocUrl || cl.worksFrom.url });
      if (!p.ocCard.length) p.ocCard = (cl.workSets || []).map((s) => ({ name: s.name, extras: s.text ? [{ text: s.text }] : [] }));
      const n = await fillWorks(cl, p);
      S.worksBusy = ''; await commit(n ? `已更新作品集，共 ${n} 張` : '對方的作品集網頁暫時讀不到圖片');
    } catch (e) { S.worksBusy = ''; render(); toast('抓取失敗：' + e.message, 5000); }
  },
  mergeClient: (el) => formMergeClient(el.dataset.id),
  moveComms: (el) => formMoveComms(el.dataset.id),
  importTable: () => formImport(),
  delClient: async (el) => {
    const cl = client(el.dataset.id);
    if (!cl) return;
    // 還有委託：以前只跳一下提示就不動作，看起來像「按了沒反應」。改成列出這些委託，可以一起刪除
    const cs = S.db.commissions.filter((c) => c.clientId === cl.id);
    const list = cs.slice(0, 8).map((c) => `・${c.title || c.type || '（未命名委託）'}${c.closed ? '（已結案）' : M.isWorking(S.db, c) ? '（進行中）' : ''}`).join('\n') + (cs.length > 8 ? `\n${I18N.L('…還有')} ${cs.length - 8} ${I18N.L('筆')}` : '');
    const ok = cs.length
      ? await confirmBox(`${I18N.L('委託人')}「${nickOf(cl)}」${I18N.L('還有')} ${cs.length} ${I18N.L('筆委託')}`, `${list}\n\n${I18N.L('要連同這些委託一起刪除嗎？')}${I18N.L('委託的附件和設定圖')}${I18N.L(TRASH_NOTE())}${I18N.L('只想保留委託的話，請先到委託裡把委託人改成別人，或用「搬到另一筆…」。')}`, `${I18N.L('連同')} ${cs.length} ${I18N.L('筆委託一起刪除')}`)
      : await confirmBox(`刪除委託人「${nickOf(cl)}」？`, '設定圖' + TRASH_NOTE(), '刪除');
    if (!ok) return;
    for (const c of cs) for (const f of [...c.refs, ...c.finals, ...c.sourceFiles, ...c.revisions.flatMap(M.revImages), ...c.payments.map((x) => x.proof)].filter((x) => x && x.file)) await api.trashFile(f.file);
    for (const f of [cl.avatar, ...cl.refs, ...(cl.works || []), ...(cl.records || []).flatMap((x) => x.files || []), ...(cl.chars || []).map((x) => x.image)].filter((x) => x && x.file)) await api.trashFile(f.file);
    Cloud.dropShares(S.db, cs);
    const ids = new Set(cs.map((c) => c.id));
    S.db.commissions = S.db.commissions.filter((c) => !ids.has(c.id));
    S.db.clients = S.db.clients.filter((x) => x.id !== cl.id);
    await commit('已刪除'); go('#/clients');
  },

  pick: (el) => pickInto(el.dataset.slot, el.dataset.owner),
  quickFinal: (el) => { const cl = client(el.dataset.id); if (cl) formQuickFinal(cl); },
  recNew: (el) => { const cl = client(el.dataset.id); if (cl) formRecord(cl, null); },
  recEdit: (el) => { const x = recOf(el.dataset.id); if (x) formRecord(x.cl, x.r); },
  recDel: async (el) => {
    const x = recOf(el.dataset.id); if (!x) return;
    if (!(await confirmBox('刪除這筆委託記錄？', x.r.files.length ? `裡面的 ${x.r.files.length} 個檔案` + TRASH_NOTE() : '', '刪除'))) return;
    x.cl.records = x.cl.records.filter((r) => r.id !== x.r.id);
    for (const f of x.r.files) await api.trashFile(f.file);
    await commit('已刪除委託記錄');
  },
  showRecFile: async (el) => { await api.showFile(el.dataset.rel); },
  view: (el) => {
    const list = SLOTS[el.dataset.slot].list(el.dataset.owner);
    const items = list.map((f) => ({ f, title: f.name, note: f.caption ? `註解：${f.caption}` : '' }));
    viewer(items, Math.max(0, list.findIndex((f) => f.id === el.dataset.fid)));
  },
  viewRev: (el) => {
    // 從新到舊，每一版先看繪師的圖，再看回傳的註記圖
    const c = comm(el.dataset.owner);
    const items = [];
    for (const r of c.revisions.slice().reverse()) {
      const head = `${r.ver}｜${r.title}｜${r.date}`, note = r.feedback ? `註解／回饋：${r.feedback}` : '';
      r.images.forEach((f, i) => items.push({ f, rid: r.id, title: r.images.length > 1 ? `${head}（${i + 1}/${r.images.length}）` : head, note }));
      r.marks.forEach((f) => items.push({ f, rid: r.id, title: `${head}｜${I18N.L(M.swapTerms('委託人回傳的註記圖', BOOK()))}`, note }));
    }
    let idx = items.findIndex((x) => x.rid === el.dataset.rid && (!el.dataset.fid || x.f.id === el.dataset.fid));
    if (idx < 0) idx = items.findIndex((x) => x.rid === el.dataset.rid);
    if (items.length) viewer(items, Math.max(0, idx));
  },
  viewProof: (el) => { const p = comm(el.dataset.owner).payments.find((x) => x.id === el.dataset.pid); if (p && p.proof) viewer([{ f: p.proof, title: `${p.label} 匯款截圖` }], 0); },
  rmFile: async (el) => {
    const { slot, owner, fid } = el.dataset;
    if (!(await confirmBox('移除這個檔案？', '這個檔案' + TRASH_NOTE(), '移除'))) return;
    if (slot === 'revImg' || slot === 'revMark') {
      const { c, r } = revOf(owner); if (!r) return;
      const key = slot === 'revImg' ? 'images' : 'marks';
      const f = r[key].find((x) => x.id === fid);
      r[key] = r[key].filter((x) => x.id !== fid);
      r.image = r.images[0] || null;
      if (f) await api.trashFile(f.file);
      touch(c); await commit('已移除'); return;
    }
    const holder = /^client/.test(slot) ? client(owner) : comm(owner);
    const key = { refs: 'refs', clientRefs: 'refs', clientWorks: 'works', finals: 'finals', source: 'sourceFiles' }[slot];
    const f = holder[key].find((x) => x.id === fid);
    holder[key] = holder[key].filter((x) => x.id !== fid);
    if (f) await api.trashFile(f.file);
    if (!/^client/.test(slot)) touch(holder);
    await commit('已移除');
  },
  openFile: async (el) => {
    const r = await api.openFile(el.dataset.rel);
    if (r && r.blocked) toast('這個檔案可能是程式，為了安全不直接開啟，已經在資料夾中顯示', 5000);
    else if (r && r.error) toast('開啟失敗：' + r.error, 5000);
  },
  showFile: (el) => api.showFile(el.dataset.rel),
  delRev: async (el) => {
    const c = comm(el.dataset.owner); const r = c.revisions.find((x) => x.id === el.dataset.rid);
    if (!(await confirmBox(`刪除版本 ${r.ver}？`, (M.revImages(r).length ? `這一版的 ${M.revImages(r).length} 張圖` : '') + (M.revImages(r).length ? TRASH_NOTE() : ''), '刪除'))) return;
    c.revisions = c.revisions.filter((x) => x.id !== r.id);
    for (const f of M.revImages(r)) await api.trashFile(f.file);
    S.view.cmp = S.view.cmp.filter((x) => x !== r.id);
    touch(c); await commit('已刪除版本');
  },
  compare: (el) => {
    const c = comm(el.dataset.id);
    const [a, b] = S.view.cmp.map((id) => c.revisions.find((r) => r.id === id)).filter(Boolean).sort((x, y) => (x.date || '').localeCompare(y.date || ''));
    if (!a || !b) return;
    const side = (r) => `<div><div style="margin-bottom:6px"><span class="ver">${esc(r.ver)}</span> ${esc(r.title)}｜${esc(r.date)}</div>
      ${r.images.filter(isImg).map((f) => `<img src="${imgUrl(f.file)}" alt="">`).join('') || '<div class="empty">沒有圖</div>'}
      ${r.marks.filter(isImg).length ? `<div class="sub" style="color:#aaa;margin-top:8px">委託人回傳的註記圖</div>${r.marks.filter(isImg).map((f) => `<img src="${imgUrl(f.file)}" alt="">`).join('')}` : ''}<p style="white-space:pre-wrap;color:#ddd">${esc(r.feedback)}</p></div>`;
    openModal(`<div class="between"><b>並排比較</b><button class="btn sm" data-act="close">關閉</button></div><div class="cmp mt">${side(a)}${side(b)}</div>`, { cls: 'viewer wide' });
  },
  delMs: async (el) => { const c = comm(el.dataset.owner); c.milestones = c.milestones.filter((m) => m.id !== el.dataset.mid); touch(c); await commit(); },
  payAdd: (el) => formPayment(comm(el.dataset.id)),
  payEdit: (el) => { const c = comm(el.dataset.owner); formPayment(c, c.payments.find((p) => p.id === el.dataset.pid)); },
  payToggle: async (el) => {
    const c = comm(el.dataset.owner); const p = c.payments.find((x) => x.id === el.dataset.pid);
    p.status = p.status === 'paid' ? 'pending' : 'paid';
    if (p.status === 'paid') p.date = M.today();
    touch(c); await commit(p.status === 'paid' ? '已標記為已收' : '已標記為未收');
    if (p.status === 'paid') await afterPayment(c.id, true);
  },
  delLog: async (el) => { const cl = client(el.dataset.owner); cl.logs = cl.logs.filter((l) => l.id !== el.dataset.lid); await commit(); },

  addBackup: async () => { const r = await api.addBackupFolder(); if (r && r.error) toast(r.error); else if (r) { adopt(await api.getDb()); render(); toast('已新增備份位置，開始備份…'); A.runBackup(); } },
  addDriveBackup: async () => {
    toast('正在確認 Google 雲端…');
    const r = await api.addDriveBackup();
    if (r && r.error) { if (/setupDriveBackup/.test(r.error)) scriptUpdateGuide('同步腳本需要更新到新版，才能備份到 Google 雲端。'); else await alertBox('還不能備份到 Google 雲端', r.error); return; }
    S.driveUrl = r.url; adopt(await api.getDb()); render(); toast('已新增 Google 雲端備份，開始上傳…'); A.runBackup();
  },
  mobileDrive: async () => {
    S.backupRunning = true; render();
    const r = await api.driveBackup();
    S.backupRunning = false; adopt(await api.getDb()); render();
    if (r.ok) toast('已備份到 Google 雲端（ArtistLedger 備份 › 手機備份）', 5000); else await alertBox('沒有備份成功', r.error);
  },
  scriptGuide: () => scriptUpdateGuide(''),
  retryDrive: () => { closeModal(); A.addDriveBackup(); },
  retryOc: () => { closeModal(); A.ocPublish(); },
  openDrive: () => { if (S.driveUrl) api.openExternal(S.driveUrl); },
  restoreDrive: async () => { const r = await api.restoreDrive(); S.backupRunning = false; if (r.ok) { adopt(await api.getDb(), true); render(); toast('已從 Google 雲端還原，原本的資料保留在：' + r.previous, 6000); } else { render(); if (r.error) toast(r.error, 6000); } },
  rmBackup: async (el) => { const r = await api.removeBackup(el.dataset.v); adopt(await api.getDb()); render(); toast(r && r.error ? r.error : '已移除備份位置（已備份的檔案不會被刪）'); },
  runBackup: async () => {
    S.backupRunning = true; render();
    const r = await api.runBackup();
    S.backupRunning = false; adopt(await api.getDb()); render();
    toast(r.ok ? '備份完成' : `備份有問題：${r.error || r.results.filter((x) => !x.ok).map((x) => x.error).join('；')}`, 4000);
  },
  restore: async () => { const r = await api.restore(); if (r.ok) { adopt(await api.getDb(), true); render(); toast('已還原，原本的資料保留在：' + r.previous, 6000); } else if (r.error) toast(r.error, 5000); },
  checkMissing: async () => { const m = await api.missingFiles(); toast(m.length ? `有 ${m.length} 個附件找不到檔案，可以從備份還原` : '✓ 所有附件都在', 4000); },
  openDataDir: () => api.openDataDir(),
  openTrash: () => api.openTrash(),
  dropOldRestores: async () => {
    const old = ((S.trashInfo || await api.trashInfo()).old) || [];
    if (!old.length || !(await confirmBox('刪除還原備份前留下的舊資料？', '刪掉後就救不回來了。目前帳本的資料不受影響。', '永久刪除'))) return;
    S.trashInfo = await api.dropOldRestores(); render(); toast('已清空');
  },
  emptyTrash: async () => {
    const t = S.trashInfo || await api.trashInfo();
    if (!t.files) { toast('已刪除的檔案目前是空的'); return; }
    if (!(await confirmBox('永久清空已刪除的檔案？', `會永久刪除 ${t.files} 個檔案（${sizeTxt(t.bytes)}），清掉之後就找不回來。`, '永久清空'))) return;
    S.trashInfo = await api.emptyTrash(); render(); toast('已清空');
  },
  createShortcuts: async () => { const r = await api.createShortcuts(); toast(r.ok ? '已建立捷徑，之後就能收到死線通知' : '建立失敗：' + r.error, 4000); },
  changeDataDir: async () => { const r = await api.changeDataDir(); if (r.ok) { S.info = await api.info(); adopt(await api.getDb(), true); render(); toast('資料已搬到：' + r.dataDir, 5000); } },

  addStage: async () => {
    const st = S.db.settings.stages;
    const s = { id: 'st_' + uid().slice(0, 8), name: '新階段', done: false, group: 'work' };
    const lastDone = st.length && st[st.length - 1].done;
    if (lastDone) st.splice(st.length - 1, 0, s); else st.push(s);
    await commit('已新增階段，可以直接改名');
  },
  moveStage: async (el) => {
    const st = S.db.settings.stages; const i = st.findIndex((s) => s.id === el.dataset.id); const j = i + Number(el.dataset.v);
    if (j < 0 || j >= st.length) return;
    [st[i], st[j]] = [st[j], st[i]]; await commit();
  },
  editFlow: (el) => { const cl = client(el.dataset.id); if (cl) formFlow(cl); },
  delStage: async (el) => {
    const st = S.db.settings.stages; const s = st.find((x) => x.id === el.dataset.id);
    if (S.db.commissions.some((c) => c.stageId === s.id)) { formDelStage(s); return; }
    S.db.settings.stages = st.filter((x) => x.id !== s.id);
    await commit('已刪除階段');
  },

  syncGuide: () => { const e = S.db.meta.lastSyncError; scriptUpdateGuide(e ? Sheets.explainSyncError(e.message).cause : '', 'sync'); },
  retrySync: () => { closeModal(); A.runSync(); },
  syncAutoOff: async () => { S.db.settings.sync.auto = false; await commit('已關掉自動同步，需要時按「更新工作表」'); },
  runSync: async () => {
    // 網址還在輸入框裡、還沒存（沒有離開輸入框）就先存起來
    const inp = $('[data-chg="syncUrl"]');
    if (inp && inp.value.trim() !== S.db.settings.sync.url) {
      const v = await cleanSyncUrl(inp.value); if (v === null) return;
      if (v !== S.db.settings.sync.url) { const old = S.db.settings.sync.url; S.db.settings.sync.url = v; await commit(); S.cloud = await followSyncUrl(old); }
      inp.value = v;
    }
    if (!S.db.settings.sync.url) { toast('請先貼上 Apps Script 網址'); return; }
    S.syncRunning = true; render();
    const r = await api.runSync();
    S.syncRunning = false; adopt(await api.getDb()); S.syncPreview = null; render();
    toast(r.ok ? '已同步到 Google 表格' : `同步失敗：${r.error}`, 5000);
  },
  newToken: async () => {
    if (S.db.settings.sync.token && !(await confirmBox('重新產生同步密碼？', '舊的腳本會失效，需要重新複製腳本貼到 Apps Script 並重新部署；手機也要重新貼上連線代碼。', '重新產生'))) return;
    await api.newToken(); adopt(await api.getDb()); S.cloud = await api.cloudGet(); render(); toast('已產生新的同步密碼：記得重新複製腳本貼到 Apps Script 並部署新版本；手機要重新貼上新的連線代碼', 8000);
  },
  openPublic: () => api.openPublicPage(),
  exportPublic: async () => { const r = await api.exportPublicPage(); if (r.ok) toast('已匯出排單網頁'); },
  copyShort: async (el) => {
    const long = el.dataset.url; if (!long) return;
    const have = shortOf(long);
    if (have) { await api.copyText(have); toast(`已複製縮網址 ${have}`); return; }
    el.disabled = true; const old = el.textContent; el.textContent = I18N.L('產生中…');
    try {
      const r = api.shorten ? await api.shorten(long) : { ok: false, error: '這個版本不支援縮網址' };
      if (!r || !r.ok) throw new Error((r && r.error) || '縮網址失敗');
      const map = Object.assign({}, S.db.settings.shortUrls || {}); map[long] = r.short;
      // 只留最近的 10 個
      const keys = Object.keys(map); keys.slice(0, Math.max(0, keys.length - 10)).forEach((k) => delete map[k]);
      S.db.settings.shortUrls = map;
      await api.copyText(r.short);
      await commit(`已複製縮網址 ${r.short}`);
    } catch (e) { el.disabled = false; el.textContent = old; toast(e.message, 5000); }
  },
  customShort: (el) => {
    const long = el.dataset.url; if (!long) return;
    const have = shortOf(long);
    openModal(`<h2>自訂縮網址</h2>
      <p class="hint" style="margin:6px 0 0">自己取一個好記的名字，例如 <span class="mono">is.gd/leihu_art</span>。名字是先搶先贏，已經有人用的就要換一個；做好之後<b>不能修改或刪除</b>，所以請想好再按。</p>
      ${have ? `<p class="hint" style="margin:6px 0 0">目前的縮網址：<span class="mono">${esc(have)}</span>（舊的縮網址之後也還能用）</p>` : ''}
      <form class="col mt" style="gap:10px">
        <label class="f">名字（5–30 個英文字母、數字或底線）<span class="row" style="flex-wrap:nowrap;gap:4px;align-items:center"><span class="mono">https://is.gd/</span><input type="text" name="slug" maxlength="30" pattern="[A-Za-z0-9_]{5,30}" required autocomplete="off" spellcheck="false" placeholder="leihu_art"></span></label>
        <span class="hint" data-slugmsg style="margin:0"></span>
        <div class="warnpanel" style="padding:8px 12px;line-height:1.6">⚠ 自訂縮網址建立後<b>不能修改，也不能刪除</b>。按「建立並複製」前，請再確認一次拼字。</div>
        <div class="foot"><button type="button" class="btn" data-act="close">取消</button><button class="btn pri" type="submit">建立並複製</button></div>
      </form>`, {
      onOpen: (root) => {
        const inp = root.querySelector('[name=slug]'), msg = root.querySelector('[data-slugmsg]');
        inp.addEventListener('input', () => { const v = inp.value.replace(/[^A-Za-z0-9_]/g, ''); if (v !== inp.value) inp.value = v; msg.textContent = v.length && v.length < 5 ? I18N.L('至少要 5 個字') : v ? 'https://is.gd/' + v : ''; });
        inp.focus();
      },
      onSubmit: async (fd) => {
        const slug = String(fd.get('slug') || '').trim();
        if (!/^[A-Za-z0-9_]{5,30}$/.test(slug)) { toast('名字要 5–30 個英文字母、數字或底線'); return false; }
        if (!api.shorten) { toast('這個版本不支援縮網址'); return false; }
        const btn = document.querySelector('#modal-root button[type=submit]'); if (btn) { btn.disabled = true; btn.textContent = I18N.L('建立中…'); }
        const r = await api.shorten(long, slug).catch((e) => ({ ok: false, error: e.message }));
        if (!r || !r.ok) { if (btn) { btn.disabled = false; btn.textContent = I18N.L('建立並複製'); } toast((r && r.error) || '縮網址失敗', 6000); return false; }
        const map = Object.assign({}, S.db.settings.shortUrls || {}); delete map[long]; map[long] = r.short;
        const keys = Object.keys(map); keys.slice(0, Math.max(0, keys.length - 10)).forEach((k) => delete map[k]);
        S.db.settings.shortUrls = map; S.modal = null;
        await api.copyText(r.short);
        await commit(`已建立並複製 ${r.short}`);
        // 作品集網頁：網頁上的「複製網址」也換成新的縮網址
        const p = myProfile(); if (p.ocUrl === long) ocAutoPublish();
      }
    });
  },
  pullImages: async () => { const p = api.pullImages(true); render(); const x = await p; if (!WEB()) S.imgState = x; render(); toast(x.running ? '正在同步圖片…' : IMG_MSG[x.status] || IMG_MSG.error, 6000); },
  updDownload: async () => { const r = await api.downloadUpdate(); if (!r.ok) toast(r.error, 6000); else toast('新版本已下載好'); },
  updRestart: async () => { const r = await api.restartUpdate(); if (!r.ok) toast(r.error, 5000); },
  copyPublicUrl: async () => { await api.copyText(S.db.settings.sync.url); toast('已複製公開網址'); },
  rmAccount: async (el) => {
    const used = S.db.commissions.some((c) => c.payments.some((p) => p.account === el.dataset.id));
    if (used && !(await confirmBox('刪除這個收款帳戶？', '已經有收款紀錄用到它，刪除後那些紀錄會顯示為「未指定帳戶」。', '刪除'))) return;
    S.db.settings.payAccounts = S.db.settings.payAccounts.filter((a) => a.id !== el.dataset.id);
    await commit('已刪除收款帳戶');
  },
  saveScript: async () => {
    if (!S.db.settings.sync.token) { await api.newToken(); adopt(await api.getDb()); }
    const r = await api.saveScript(await api.syncScript());
    if (r && r.ok) toast(WEB() ? '已下載同步腳本，打開後全選複製，再貼到 Apps Script' : '已存好並打開同步腳本：在記事本按 Ctrl+A、Ctrl+C，再到 Apps Script 貼上', 6000);
  },
  scriptSplit: async (el) => {
    if (!S.db.settings.sync.token) { await api.newToken(); adopt(await api.getDb()); }
    S.scriptParts = splitScript(await api.syncScript(), 3);
    const box = el.closest('.modal, main, body').querySelector('[data-splitbox]') || document.querySelector('[data-splitbox]');
    if (box) box.innerHTML = tr(splitBox(S.scriptParts.length));
  },
  copyPart: async (el) => { const i = +el.dataset.i; await api.copyText(S.scriptParts[i]); el.textContent = I18N.L(`已複製第 ${i + 1} 段`); toast(`已複製第 ${i + 1} 段，貼到對應的檔案`); },
  copyScript: async () => {
    if (!S.db.settings.sync.token) { await api.newToken(); adopt(await api.getDb()); }
    const code = await api.syncScript();
    await api.copyText(code);
    S.view.scriptCopied = true; render();
    toast('已複製同步腳本，到 Apps Script 貼上即可');
  },
  syncPath: (el) => { S.view.syncPath = S.view.syncPath === el.dataset.v ? '' : el.dataset.v; render(); },
  openNewSheet: () => { S.view.sheetOpened = true; api.openExternal(SHEETS_NEW); render(); }
};

// 欄位變更
const C = {
  evPast: (el) => { S.view.evPast = el.checked; render(); },
  evDone: async (el) => { const e = evOf(el.dataset.id); if (!e) return; e.done = el.checked; await commit(); },
  evSubmitted: async (el) => { const e = evOf(el.dataset.id); if (!e) return; e.submitted = el.checked; await commit(el.checked ? '已標記送稿' : ''); },
  caseNote: async (el) => { const c = comm(el.dataset.id); c.share.note = el.value.slice(0, 3000); touch(c); await commit('已儲存，同步後對方就會看到'); },
  casePay: async (el) => { const c = comm(el.dataset.id); c.share.showPay = el.checked; touch(c); await commit(); },
  tpl: async (el) => {
    const t = S.db.settings.priceTemplates.find((x) => x.id === el.dataset.id); if (!t) return;
    const f = el.dataset.f;
    t[f] = ['price', 'freeRevisions', 'days'].includes(f) ? Math.max(0, Number(el.value) || 0) : el.value.trim();
    await commit();
  },
  unpaidRemindDays: async (el) => { S.db.settings.unpaidRemindDays = Math.max(0, Number(el.value) || 0); await commit('已儲存'); },
  privacyMode: async (el) => { await api.setPrivacy(el.checked); S.db.settings.privacyMode = el.checked; render(); },
  fxExtra: async (el) => { const cur = el.dataset.cur, l = (S.db.settings.fxExtra || []).filter((c) => c !== cur); if (el.checked) l.push(cur); S.db.settings.fxExtra = l; await commit('已儲存'); },
  noFileTips: async (el) => { S.db.settings.noFileTips = el.checked; await commit('已儲存'); },
  autoUpdateCheck: async (el) => { S.db.settings.autoUpdateCheck = el.checked; await commit(); },
  updateMode: async (el) => { S.db.settings.autoUpdateCheck = el.value !== 'off'; S.db.settings.updateMode = el.value === 'auto' ? 'auto' : 'notify'; await commit('已儲存'); if (el.value !== 'off' && api.checkUpdate) api.checkUpdate(); },
  updateUrl: async (el) => { S.db.settings.updateUrl = el.value.trim(); await commit('已儲存'); },
  caption: async (el) => {
    const { slot, owner, fid } = el.dataset;
    const holder = /^client/.test(slot) ? client(owner) : comm(owner);
    const key = { refs: 'refs', clientRefs: 'refs', clientWorks: 'works', finals: 'finals', source: 'sourceFiles' }[slot];
    const f = holder && holder[key].find((x) => x.id === fid);
    if (!f) return;
    f.caption = el.value;
    if (!/^client/.test(slot)) touch(holder);
    await commit();
  },
  payAccount: (el) => { S.view.payAccount = el.value; render(); },
  paySource: (el) => { S.view.paySource = el.value; render(); },
  accLabel: async (el) => { const a = S.db.settings.payAccounts.find((x) => x.id === el.dataset.id); a.label = el.value.trim() || a.label; await commit(); },
  accDetail: async (el) => { const a = S.db.settings.payAccounts.find((x) => x.id === el.dataset.id); a.detail = el.value.trim(); await commit(); },
  paySources: async (el) => { S.db.settings.paySources = el.value.split(/[,，、]/).map((x) => x.trim()).filter(Boolean); await commit('已儲存'); },
  ppView: async (el) => { S.db.settings.publicPage.view = el.value; await commit(); },
  ppSort: async (el) => { S.db.settings.publicPage.sort = el.value; await commit(); },
  ppContact: async (el) => { S.db.settings.publicPage.contact = el.value.trim(); await commit(); },
  ppNote: async (el) => { S.db.settings.publicPage.note = el.value; await commit(); },
  ppShowDelivered: async (el) => { S.db.settings.publicPage.showDelivered = el.checked; await commit(); },
  ppDays: async (el) => { S.db.settings.publicPage.deliveredDays = Math.max(0, Number(el.value) || 0); await commit(); },
  showClosed: (el) => { S.view.showClosed = el.checked; render(); },
  type: (el) => { S.view.type = el.value; render(); },
  sort: (el) => { S.view.sort = el.value; render(); },
  payMonth: (el) => { S.view.payMonth = el.value; render(); },
  payStatus: (el) => { S.view.payStatus = el.value; render(); },
  galleryRev: (el) => { S.view.galleryRev = el.checked; render(); },
  gSort: (el) => { lsSet('al-gsort', el.value); render(); },
  gFrom: (el) => { S.view.gFrom = el.value; render(); },
  gTo: (el) => { S.view.gTo = el.value; render(); },
  cmpSel: (el) => {
    const id = el.dataset.rid;
    S.view.cmp = el.checked ? [...S.view.cmp.filter((x) => x !== id), id].slice(-2) : S.view.cmp.filter((x) => x !== id);
    render();
  },
  revField: async (el) => {
    const c = comm(el.dataset.owner); const r = c.revisions.find((x) => x.id === el.dataset.rid);
    r[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value;
    touch(c); await commit();
  },
  msDone: async (el) => { const c = comm(el.dataset.owner); const m = c.milestones.find((x) => x.id === el.dataset.mid); m.done = el.checked; touch(c); await commit(); },
  syncUrl: async (el) => {
    const c = Sheets.checkExecUrl(el.value);
    if (c.url && !c.ok) return; // 輸入框下方已經有說明；按「連線並同步」時才跳視窗
    if (c.url === S.db.settings.sync.url) { el.value = c.url; return; }
    const old = S.db.settings.sync.url; S.db.settings.sync.url = c.url; await commit('已儲存網址'); S.cloud = await followSyncUrl(old); render();
  },
  cloudAuto: async (el) => { S.cloud = await api.cloudSet({ auto: el.checked }); },
  syncAuto: async (el) => { S.db.settings.sync.auto = el.checked; await commit(); },
  syncSheet: async (el) => { S.db.settings.sync.sheets[el.dataset.k] = el.checked; await commit(); },
  artistName: async (el) => { S.db.settings.artistName = el.value.trim(); S.syncPreview = null; await commit(); },
  statusText: async (el) => { S.db.settings.sync.statusText = el.value.trim(); S.syncPreview = null; await commit(); },
  maskNames: async (el) => { S.db.settings.sync.maskNames = el.checked; S.syncPreview = null; await commit(); },
  autoBackup: async (el) => { S.db.settings.autoBackup = el.checked; await commit(); },
  stageName: async (el) => { const s = S.db.settings.stages.find((x) => x.id === el.dataset.id); s.name = el.value.trim() || s.name; await commit(); },
  stageGroup: async (el) => { const s = S.db.settings.stages.find((x) => x.id === el.dataset.id); s.group = el.value; s.done = el.value === 'done'; await commit(); },
  upcomingDays: async (el) => { S.db.settings.upcomingDays = Math.max(1, Number(el.value) || 15); await commit('已儲存'); },
  reminderDays: async (el) => { S.db.settings.reminderDays = el.value.split(/[,，\s]+/).map(Number).filter((x) => Number.isFinite(x) && x >= 0); await commit('已儲存'); },
  freeRevisions: async (el) => { S.db.settings.freeRevisions = Math.max(0, Number(el.value) || 0); await commit('已儲存'); },
  commissionTypes: async (el) => { S.db.settings.commissionTypes = el.value.split(/[,，、]/).map((x) => x.trim()).filter(Boolean); await commit('已儲存'); },
  ppPct: async (el) => { S.db.settings.paypal = Object.assign({}, M.paypalCfg(S.db.settings), { pct: Math.max(0, Number(el.value) || 0) }); await commit('已儲存'); },
  ppConvPct: async (el) => { S.db.settings.paypal = Object.assign({}, M.paypalCfg(S.db.settings), { conv: Math.max(0, Number(el.value) || 0) }); await commit('已儲存'); },
  ppFixed: async (el) => { const c = M.paypalCfg(S.db.settings); c.fixed[el.dataset.cur] = Math.max(0, Number(el.value) || 0); S.db.settings.paypal = c; await commit('已儲存'); },
  currencySel: async (el) => {
    if (el.value === '__c') { S.view.customCur = true; render(); const i = $('[data-chg=currency]'); if (i) { i.value = ''; i.focus(); } return; }
    S.db.settings.currency = el.value; await commit('已儲存');
  },
  currency: async (el) => { S.db.settings.currency = el.value.trim() || 'NT$'; await commit('已儲存'); },
  widgetOnTop: async (el) => { await api.setOnTop(el.checked); S.db.settings.widgetOnTop = el.checked; },
  autostart: async (el) => { await api.setAutostart(el.checked); S.db.settings.autostart = el.checked; toast(el.checked ? '開機會自動開啟小工具' : '已取消開機啟動'); },
  closeToTray: async (el) => { S.db.settings.closeToTray = el.checked; await commit(); }
};

// ───────── 事件綁定 ─────────
// 總覽「更多」選單：點其他地方或按 Esc 收起來
const closeOverMore = () => document.querySelectorAll('.ovmenu:not([hidden])').forEach((m) => { m.hidden = true; m.previousElementSibling.setAttribute('aria-expanded', 'false'); });
document.addEventListener('click', (e) => { if (!e.target.closest('[data-act=overMore]')) closeOverMore(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeOverMore(); });
document.addEventListener('click', (e) => {
  if (e.target.dataset && e.target.dataset.bg && S.modal) {
    // 有表單的視窗點外面不關閉，避免打到一半的內容不見；要關請按「取消」
    if (S.modal.hasForm) { const m = $('#modal-root .modal'); if (m) { m.classList.remove('nudge'); void m.offsetWidth; m.classList.add('nudge'); } return; }
    closeModal(); return;
  }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = A[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.modal) {
    if (S.modal.dirty && !(S.modal.escAt && Date.now() - S.modal.escAt < 2500)) { S.modal.escAt = Date.now(); toast('再按一次 Esc 會放棄這次輸入的內容'); return; }
    closeModal();
  }
  if (S.modal && S.modal.viewer && e.key === 'ArrowLeft') S.modal.viewer.prev();
  if (S.modal && S.modal.viewer && e.key === 'ArrowRight') S.modal.viewer.next();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.drop-zone')) { e.preventDefault(); e.target.click(); }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tagpick]'); if (!b) return;
  const inp = b.closest('label').querySelector('input[name="tags"]');
  const cur = inp.value.split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
  if (!cur.includes(b.dataset.tagpick)) inp.value = [...cur, b.dataset.tagpick].join(', ');
  b.classList.add('on');
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-chg]');
  if (el && C[el.dataset.chg]) C[el.dataset.chg](el);
});
document.addEventListener('input', (e) => {
  // 貼上同步網址後，不用先離開輸入框，「立即同步」就能按
  if (e.target.matches && e.target.matches('[data-code-in]')) { updCodeHint(e.target); return; }
  if (e.target.matches && e.target.matches('[data-chg="syncUrl"]')) {
    const v = e.target.value.trim();
    document.querySelectorAll('[data-act="runSync"]').forEach((b) => { b.disabled = !v || S.syncRunning; });
    const h = $('[data-url-hint]'); if (h) h.innerHTML = tr(syncUrlHint(v));
    return;
  }
  const el = e.target.closest('[data-input]');
  if (!el) return;
  S.view[el.dataset.input] = el.value;
  clearTimeout(S._qt);
  S._qt = setTimeout(() => {
    const pos = el.selectionStart; render();
    const ni = $(`[data-input="${el.dataset.input}"]`); if (ni) { ni.focus(); try { ni.setSelectionRange(pos, pos); } catch (er) { /* 忽略 */ } }
  }, 200);
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-form]');
  if (!f) return;
  e.preventDefault();
  const fd = new FormData(f);
  if (f.dataset.form === 'addMs') {
    const name = String(fd.get('name') || '').trim(); if (!name) { toast('請填階段名稱'); return; }
    const c = comm(f.dataset.owner); c.milestones.push({ id: uid(), name, date: fd.get('date') || '', done: false }); touch(c); await commit();
  }
  if (f.dataset.form === 'addAccount') {
    const label = String(fd.get('label') || '').trim(); if (!label) { toast('請填帳戶名稱'); return; }
    S.db.settings.payAccounts.push({ id: 'acc_' + uid().slice(0, 8), label, detail: String(fd.get('detail') || '').trim() });
    await commit('已新增收款帳戶');
  }
  if (f.dataset.form === 'syncSetup') {
    const url = await cleanSyncUrl(fd.get('url'));
    if (url === null) return;
    if (!url) { toast('請先貼上 Apps Script 網址'); return; }
    if (!S.db.settings.sync.token) { toast('請先做第 1 步「複製同步腳本」'); return; }
    const old = S.db.settings.sync.url; S.db.settings.sync.url = url; await commit(); S.cloud = await followSyncUrl(old);
    S.syncRunning = true; render();
    const r = await api.runSync();
    S.syncRunning = false; adopt(await api.getDb()); S.syncPreview = null;
    if (!r.ok) { render(); await alertBox('還沒連上', `${r.error}\n\n請確認：部署時「誰可以存取」選了「所有人」、貼的是 /exec 結尾的網址，而且腳本是剛剛複製的那一份。`); return; }
    S.cloud = await api.cloudGet(); S.view.syncPath = ''; render();
    toast('✓ 已連上你的 Google 試算表，開始同步…', 5000);
    A.runCloud();
    if (!S.db.settings.sheetTipShown) { S.db.settings.sheetTipShown = true; await commit(); sheetFirstTip(); }
    return;
  }
  if (f.dataset.form === 'cloudCode') {
    const ck = Cloud.checkCode(fd.get('code'));
    if (ck.kind !== 'ok') { const i = f.querySelector('[data-code-in]'); if (i) updCodeHint(i); toast(ck.kind === 'empty' ? '請先貼上連線代碼' : '連線代碼不正確，請看輸入框下方的說明', 4000); return; }
    const r = await api.cloudSet({ code: ck.code });
    if (r.error) { toast(r.error); return; }
    S.cloud = r; render(); toast('已連線，開始同步…'); A.runCloud();
  }
  if (f.dataset.form === 'tagAdd') {
    const cl = client(f.dataset.owner); if (!cl) return;
    const add = String(fd.get('tag') || '').split(/[,，、]/).map((x) => x.trim().replace(/^#/, '')).filter((x) => x && !cl.tags.includes(x));
    if (!add.length) return;
    cl.tags.push(...add); await commit('已加上標籤');
    const ni = document.querySelector('[data-form="tagAdd"] input'); if (ni) ni.focus();
  }
  if (f.dataset.form === 'caseMsg') {
    const c = comm(f.dataset.id); const text = String(fd.get('text') || '').trim(); if (!c || !text) return;
    (c.thread = c.thread || []).push({ id: 'm' + uid().replace(/-/g, '').slice(0, 20), from: 'me', name: '', text: text.slice(0, 1000), at: new Date().toISOString(), sent: false });
    touch(c); await commit(); A.runCloud(); return;
  }
  if (f.dataset.form === 'cardImport') { await importCard(fd.get('code')); return; }
  if (f.dataset.form === 'addRefItem') {
    const o = refOwner(f.dataset.kind, f.dataset.owner); if (!o) return;
    const v = String(fd.get('v') || '').trim(); if (!v) return;
    // 第一行是網址就存成連結，後面的字當說明；否則整段存成文字
    const [first, ...rest] = v.split('\n');
    const item = isUrl(first.trim()) ? { id: uid(), url: first.trim(), text: rest.join('\n').trim() } : { id: uid(), url: '', text: v };
    item.addedAt = new Date().toISOString();
    (o.refItems = o.refItems || []).push(item); if (f.dataset.kind === 'comm') touch(o);
    await commit(item.url ? '已加入網址' : '已加入文字');
  }
  if (f.dataset.form === 'addLog') {
    const text = String(fd.get('text') || '').trim(); if (!text) return;
    const cl = client(f.dataset.owner); cl.logs.push({ id: uid(), date: fd.get('date') || M.today(), channel: fd.get('channel') || '', text }); await commit();
  }
});

// 拖曳：卡片換欄、檔案拖進來
document.addEventListener('dragstart', (e) => {
  const card = e.target.closest('[data-card]');
  if (card) { e.dataTransfer.setData('text/x-cid', card.dataset.card); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); }
});
document.addEventListener('dragend', (e) => { const card = e.target.closest && e.target.closest('[data-card]'); if (card) card.classList.remove('dragging'); });
document.addEventListener('dragover', (e) => {
  e.preventDefault();
  document.querySelectorAll('.over,.drop').forEach((x) => x.classList.remove('over', 'drop'));
  const dz = e.target.closest('.drop-zone'); if (dz && e.dataTransfer.types.includes('Files')) dz.classList.add('over');
  const col = e.target.closest('.colm'); if (col && e.dataTransfer.types.includes('text/x-cid')) col.classList.add('drop');
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.querySelectorAll('.over,.drop').forEach((x) => x.classList.remove('over', 'drop')); });
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  document.querySelectorAll('.over,.drop').forEach((x) => x.classList.remove('over', 'drop'));
  const cid = e.dataTransfer.getData('text/x-cid');
  const col = e.target.closest('.colm');
  if (cid && col) {
    const c = comm(cid); const sid = col.dataset.stage;
    if (c.closed && col.dataset.merged) return; // 已結案的卡片拖回同一欄：不動
    if (sid === '__closed') { closeCommission(c); await commit(`「${c.title}」→ 結案`); } else await changeStage(cid, sid);
    return;
  }
  const dz = e.target.closest('.drop-zone');
  if (dz && e.dataTransfer.files.length) {
    const paths = api.pathsOf(e.dataTransfer.files);
    const kind = SLOTS[dz.dataset.drop].kind;
    toast('複製檔案中…', 10000);
    try { const refs = await api.importFiles(paths, kind); await addFiles(dz.dataset.drop, dz.dataset.owner, refs); } catch (err) { toast('加入失敗：' + err.message, 5000); }
  }
});

window.addEventListener('hashchange', () => { S.view.cmp = []; S.view.q = ''; render(); $('#view').scrollTop = 0; });

// 程式更新後：如果這一版需要較新的同步腳本，跳提示帶使用者去更新（每台裝置、每個版本只主動提醒一次）
const SCRIPT_VER = 17;
async function afterUpdateScriptCheck() {
  let last = ''; try { last = localStorage.getItem('al-lastver') || ''; } catch (e) { /* 讀不到就當第一次 */ }
  const now = (S.info && S.info.version) || '';
  if (!now || last === now) return;
  try { localStorage.setItem('al-lastver', now); } catch (e) { /* 存不了下次再提醒 */ }
  if (!last || !scriptUrl() || !api.ocCall) return; // 第一次安裝或沒設定同步：不用提醒
  const r = await api.ocCall({ action: 'info' }).catch(() => null);
  if (!r || !r.ok) return; // 連不上時不打擾，同步頁本來就會顯示錯誤
  const v = Number(r.ver) || 0;
  if (v >= SCRIPT_VER || S.modal) return;
  openModal(`<h2>已更新到 v${esc(now)}，同步腳本也要更新</h2>
    <p class="sub" style="line-height:1.7">${escT('這一版用到新的同步腳本功能')}（${escT('需要第')} ${SCRIPT_VER} ${escT('版，你目前是第')} ${v || '?'} ${escT('版')}）。${escT('不更新的話，電腦與手機同步和 Google 表格還是能用，但下面這些新功能會不能用：')}</p>
    <ul style="margin:6px 0;padding-left:20px;line-height:1.8">${SCRIPT_NEEDS.filter((x) => x.v > v).map((x) => `<li>${escT(x.t)}</li>`).join('')}</ul>
    <form><div class="foot"><button type="button" class="btn" data-act="close">之後再說</button><button class="btn pri" type="submit">看更新步驟（約 3 分鐘）</button></div></form>`, {
    onSubmit: () => { setTimeout(() => scriptUpdateGuide(`${I18N.L('目前是第')} ${v || '?'} ${I18N.L('版，需要第')} ${SCRIPT_VER} ${I18N.L('版')}`, ''), 50); }
  });
}
// 每一版腳本加了什麼（給提示用）
const SCRIPT_NEEDS = [
  { v: 9, t: '發布作品集／設定網頁' },
  { v: 12, t: '作品集網頁放 GIF 動圖（網頁上限 20MB）' },
  { v: 13, t: '手機版抓臺灣銀行匯率、自訂縮網址' },
  { v: 14, t: '自動刪掉試算表裡空白的「工作表1」，把公開排單表排在最前面' },
  { v: 15, t: 'Google 雲端備份自動清掉 60 天前的舊快照，不再一直累積' },
  { v: 16, t: '共享個案網頁可以切換繁中、簡中、英文、日文' },
  { v: 17, t: 'Google 雲端備份自動清掉已刪除的圖片和舊的手機備份' }
];
// ───────── 啟動 ─────────
(async () => {
  S.info = await api.info();
  adopt(await api.getDb());
  S.cloud = api.cloudGet ? await api.cloudGet() : null;
  if (api.onCloudState) api.onCloudState(async (x) => { S.cloudRunning = x.running; if (!x.running) { try { S.cloud = await api.cloudGet(); } catch (e) { /* 留著舊的 */ } } if (!S.modal) { if (!x.running) renderSoon(); else sideStatus(); } });
  api.onDbChanged((db) => {
    if (JSON.stringify(db) === JSON.stringify(S.db)) return;
    if (S.modal && db.book === S.db.book) { S.pendingDb = db; return; }
    adopt(db); S.syncPreview = null; renderSoon();
  });
  // 同步到新的圖片：畫面重畫一次讓圖片出來；雲端沒有圖片時提醒一次
  if (api.onImageState) {
    api.imageStateGet().then((x) => { S.imgState = x; }).catch(() => {});
    api.onImageState((x) => { S.imgState = x; window.dispatchEvent(new CustomEvent('al-images', { detail: x })); });
  }
  window.addEventListener('al-images', (e) => {
    const x = e.detail || {};
    const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (!S.modal && !typing) render();
    if (!x.running && x.status === 'nobackup' && !S.imgTipShown) { S.imgTipShown = true; toast(IMG_MSG.nobackup, 9000); }
  });
  if (api.updateState) { api.updateState().then((x) => { S.upd = x; }).catch(() => {}); api.onUpdateState((x) => { S.upd = x; if (!S.modal && /^#\/settings/.test(location.hash)) renderSoon(); }); }
  api.onNav((r) => { location.hash = r.replace(/^#?/, '#'); if (/sync\/why/.test(r)) showSyncWhy(); });
  api.onSyncState((s) => { S.syncRunning = s.running; if (!S.modal) sideStatus(); });
  api.onBackupState((s) => {
    S.backupRunning = s.running; S.backupProgress = s.progress || null;
    if (!S.modal) { sideStatus(); if (/^#\/settings/.test(location.hash) && !(document.activeElement && document.activeElement.matches('input,textarea,select'))) render(); }
  });
  if (api.driveBackupUrl) api.driveBackupUrl().then((u) => { S.driveUrl = u; }).catch(() => {});
  if (!location.hash) history.replaceState(null, '', '#/overview');
  applyLang();
  render();
  if (/^#\/sync\/why/.test(location.hash)) showSyncWhy();
  if (!S.db.settings.setupDone) setupWizard();
  else setTimeout(afterUpdateScriptCheck, 4000);
})();
