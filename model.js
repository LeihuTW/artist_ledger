(function () {
'use strict';
// 資料模型與計算邏輯（主程式與介面共用，不依賴 Electron）

// group：公開排單頁的分組（prep 準備中／work 製作中／done 已交付）
const DEFAULT_STAGES = [
  { id: 'st_talk', name: '洽談', done: false, group: 'prep' },
  { id: 'st_quote', name: '報價', done: false, group: 'prep' },
  { id: 'st_deposit', name: '收訂金', done: false, group: 'prep' },
  { id: 'st_sketch', name: '草稿', done: false, group: 'work' },
  { id: 'st_line', name: '線稿', done: false, group: 'work' },
  { id: 'st_color', name: '上色', done: false, group: 'work' },
  { id: 'st_deliver', name: '完稿交付', done: true, group: 'done' }
];
const DEFAULT_TYPES = ['頭像', '半身立繪', '全身立繪', '設定圖', 'VTuber 立繪拆件', 'Q版表符', '插圖', '商業案', '其它委託'];
const NEW_TYPES_V11 = ['設定圖', '其它委託'];
// 收款方式（繪師）／給款方式（委託者）、款項項目：設定裡可以自己增減
const DEFAULT_PAY_METHODS = ['銀行轉帳', 'LINE Pay', '街口支付', 'PayPal', '現金', '超商代碼'];
const CLIENT_PAY_METHODS = ['銀行轉帳', 'LINE Pay', '街口支付', '信用卡', 'PayPal', '超商代碼'];
const DEFAULT_PAY_LABELS = ['訂金', '尾款', '全額', '小費', '修圖費', '加購', '急件費'];
// 這些項目預設是「額外加收」：金額加到總額，不是從報價裡扣
const EXTRA_LABELS = ['小費', '修圖費', '加購', '急件費', '修改加價'];
const DEFAULT_PAY_SOURCES = ['委託人本人', '代付（親友、公司）', 'Skeb', 'VGen', '巴哈姆特', 'Pixiv Request', '其他平台'];

// ───────── 委託者模式（我委託繪師）─────────
// 兩本帳：artist＝繪師接案帳（原本的功能），client＝委託者帳（我下給繪師的委託）
const BOOKS = ['artist', 'client'];
const CLIENT_STAGES = [
  { id: 'st_ask', name: '詢價中', done: false, group: 'prep' },
  { id: 'st_queue', name: '排單中', done: false, group: 'prep' },
  { id: 'st_deposit', name: '已付訂金', done: false, group: 'prep' },
  { id: 'st_sketch', name: '草稿確認', done: false, group: 'work' },
  { id: 'st_line', name: '線稿確認', done: false, group: 'work' },
  { id: 'st_color', name: '上色確認', done: false, group: 'work' },
  { id: 'st_deliver', name: '已收稿', done: true, group: 'done' }
];
const CLIENT_TYPES = ['頭像', '半身立繪', '全身立繪', '設定圖', 'VTuber 立繪拆件', 'Q版表符', '插圖', '其它委託'];
const CLIENT_PAY_SOURCES = ['直接轉帳', 'Skeb', 'VGen', 'Pixiv Request', '巴哈姆特', '其他平台'];

// 委託者模式的用詞：畫面上的固定文字依序替換（長的詞放前面）
const CLIENT_TERMS = [
  ['委託人同意完稿後放作品集', '同意繪師把完稿放作品集'], ['委託人已同意', '已同意'],
  ['註解／委託人回饋（這一版改了什麼）', '註解／我的回饋（這一版要改什麼）'], ['（交付給委託人的版本）', '（繪師交給你的完稿）'],
  ['委託人的角色設定圖在', '這位繪師的參考資料在'], ['委託人回傳的註記圖', '我回傳的註記圖'], ['修改過程圖面紀錄', '繪師傳來的圖（修改過程）'],
  ['記得和委託人確認加價', '繪師可能會另外收費'], ['付款人／後五碼', '付到繪師帳戶'],
  ['記錄錢收到哪裡，方便對帳。', '記錄錢從哪個帳戶付出，方便對帳。'], ['委託人提供', '我提供'],
  ['依接單日（新到舊）', '依下單日（新到舊）'], ['搜尋委託人、暱稱、編號、項目', '搜尋繪師、編號、項目'],
  ['委託人名冊', '繪師名冊'], ['委託人資料卡', '繪師資料卡'], ['為他新增委託', '向這位繪師下委託'],
  ['新委託人', '新繪師'], ['委託人', '繪師'],
  ['收款紀錄', '付款紀錄'], ['記一筆收款', '記一筆付款'], ['編輯收款', '編輯付款'], ['已記錄收款', '已記錄付款'],
  ['付款人／轉帳後五碼', '付到繪師的哪個帳戶'], ['收款帳戶', '我的付款帳戶'], ['款項來源', '付款平台'],
  ['額外加收', '額外加付'], ['收款方式選項', '給款方式選項'], ['尚未收款', '尚未付款'], ['已收款', '已付款'], ['待收款', '待付款'], ['預計收款', '預計付款'], ['收款', '付款'],
  ['已收齊', '已付清'], ['收齊', '付清'], ['收尾款', '付尾款'], ['收訂金', '付訂金'],
  ['已收', '已付'], ['未收', '未付'],
  ['死線行事曆', '交稿行事曆'], ['依死線', '依交稿日'], ['死線提醒', '交稿提醒'], ['死線', '交稿日'],
  ['作品圖庫', '收稿圖庫'], ['完成作品', '收到的完稿'], ['完稿圖', '完稿'],
  ['已交付', '已收稿'], ['交付', '收稿'], ['接單日', '下單日'], ['未報價', '金額未定'], ['報價金額', '委託金額'], ['報價', '金額'],
  ['同好', '好友']
];
function swapTerms(text, book) {
  if (book !== 'client' || !text) return text;
  let t = String(text);
  for (const [a, b] of CLIENT_TERMS) if (t.includes(a)) t = t.split(a).join(b);
  return t;
}

function defaultSettings(book) {
  const cl = book === 'client';
  return {
    stages: (cl ? CLIENT_STAGES : DEFAULT_STAGES).map((s) => ({ ...s })),
    upcomingDays: 15,
    reminderDays: [15, 7, 3, 1],
    freeRevisions: 3,
    currency: 'NT$',
    commissionTypes: (cl ? CLIENT_TYPES : DEFAULT_TYPES).slice(),
    paySources: (cl ? CLIENT_PAY_SOURCES : DEFAULT_PAY_SOURCES).slice(),
    payMethods: (cl ? CLIENT_PAY_METHODS : DEFAULT_PAY_METHODS).slice(),
    payLabels: DEFAULT_PAY_LABELS.slice(),
    entryMode: 'quick',      // 委託者模式新增委託：quick 快速記錄／full 完整
    payAccounts: [],
    backupFolders: [],
    autoBackup: true,
    closeToTray: true,
    priceTemplates: [],      // 價目表／方案範本
    unpaidRemindDays: 7,     // 交付後幾天還沒收齊尾款就提醒（0 = 不提醒）
    privacyMode: false,      // 隱私模式：名字與金額打碼（直播、截圖用）
    setupDone: false,        // 首次設定精靈是否完成
    autoUpdateCheck: true,
    updateUrl: '',           // 版本資訊檔網址（空白 = 用程式內建的網址）
    autostart: false,
    widgetOnTop: true,
    artistName: '',
    profile: null,           // 我的資料卡（可分享給別人）
    sync: {
      url: '',
      token: '',
      auto: true,
      sheets: { public: true, internal: true, payments: true, clients: false, stats: true },
      maskNames: false,
      statusText: '接單中'
    },
    publicPage: { view: 'list', sort: 'due', contact: '', note: '', showDelivered: true, deliveredDays: 30 }
  };
}

// 會同步、會蓋時間戳記的資料種類
const RECORDS = ['clients', 'commissions', 'events'];

function emptyDb(book) {
  book = BOOKS.includes(book) ? book : 'artist';
  return { version: 1, book, settings: defaultSettings(book), settingsTs: 0, clients: [], commissions: [], events: [], deleted: {}, meta: { notified: {}, lastSync: null, lastSyncError: null, lastBackup: null, lastBackupError: null, seq: {} } };
}

// 舊檔或手動修改過的資料補齊欄位
function normalizeDb(db, bookHint) {
  db = db && typeof db === 'object' ? db : null;
  const book = BOOKS.includes(db && db.book) ? db.book : (BOOKS.includes(bookHint) ? bookHint : 'artist');
  const base = emptyDb(book);
  db = db || base;
  const def = defaultSettings(book);
  const s = Object.assign(defaultSettings(book), db.settings || {});
  s.sync = Object.assign(def.sync, (db.settings || {}).sync || {});
  s.sync.sheets = Object.assign(defaultSettings(book).sync.sheets, s.sync.sheets || {});
  if (!Array.isArray(s.stages) || !s.stages.length) s.stages = defaultSettings(book).stages;
  if (!Array.isArray(s.reminderDays)) s.reminderDays = [15, 7, 3, 1];
  if (!Array.isArray(s.backupFolders)) s.backupFolders = [];
  if (!Array.isArray(s.commissionTypes)) s.commissionTypes = defaultSettings(book).commissionTypes;
  if (!Array.isArray(s.paySources)) s.paySources = defaultSettings(book).paySources;
  if (!Array.isArray(s.payMethods)) s.payMethods = defaultSettings(book).payMethods;
  if (!Array.isArray(s.payLabels)) s.payLabels = defaultSettings(book).payLabels;
  if (!['quick', 'full'].includes(s.entryMode)) s.entryMode = 'quick';
  if (!Array.isArray(s.payAccounts)) s.payAccounts = [];
  if (!Array.isArray(s.priceTemplates)) s.priceTemplates = [];
  s.myChars = normChars(s.myChars); // 委託者帳：我自己的角色設定
  // 舊版已經有資料的人，不再跳首次設定精靈
  if (!db.settings || db.settings.setupDone === undefined) {
    s.setupDone = ((db.clients || []).length + (db.commissions || []).length) > 0;
  }
  s.publicPage = Object.assign(defaultSettings(book).publicPage, (db.settings || {}).publicPage || {});
  // 階段補上公開分組（舊資料沒有 group）
  s.stages = s.stages.map((st) => Object.assign({}, st, {
    group: st.done ? 'done' : (['prep', 'work'].includes(st.group) ? st.group : (/^st_(talk|quote|deposit)$/.test(st.id) ? 'prep' : 'work'))
  }));
  const out = {
    version: 1,
    book,
    settings: s,
    settingsTs: Number(db.settingsTs) || 0,
    deleted: db.deleted && typeof db.deleted === 'object' ? db.deleted : {},
    clients: Array.isArray(db.clients) ? db.clients.map(normClient) : [],
    commissions: Array.isArray(db.commissions) ? db.commissions.map((c) => normCommission(c, s)) : [],
    events: Array.isArray(db.events) ? db.events.map(normEvent) : [],
    meta: Object.assign(base.meta, db.meta || {})
  };
  if (!out.meta.notified || typeof out.meta.notified !== 'object') out.meta.notified = {};
  if (!out.meta.seq || typeof out.meta.seq !== 'object') out.meta.seq = {};
  // v1.1：新增「設定圖」「其它委託」類型（只補一次，之後使用者刪掉也不會再加回來）
  if (!out.meta.typesV11 && book === 'artist') {
    for (const t of NEW_TYPES_V11) if (!s.commissionTypes.includes(t)) s.commissionTypes.push(t);
    out.meta.typesV11 = true;
  }
  return out;
}

function normClient(c) {
  return Object.assign({
    id: '', name: '', nickname: '', tags: [], socials: [], contacts: [], replyTime: '', notes: '',
    refs: [], refItems: [], logs: [], records: [], createdAt: today(),
    // 委託者模式的繪師資料卡：排單頁、價目表、委託須知、繪師的收款方式、接單狀態
    queueUrl: '', priceUrl: '', terms: '', payMethods: [], openStatus: ''
  }, c, {
    // 名冊分組：'' 主名冊（委託人／繪師）；'friend' 同好名冊（繪師帳）／好友名冊（委託者帳）
    group: c.group === 'friend' ? 'friend' : '',
    // 名片代碼帶來的小頭像（已裁切好的圖檔）
    avatar: c.avatar && c.avatar.file ? c.avatar : null,
    tags: arr(c.tags), socials: arr(c.socials), contacts: arr(c.contacts), refs: arr(c.refs), refItems: arr(c.refItems), logs: arr(c.logs), payMethods: arr(c.payMethods),
    // 繪師的作品集（名片代碼匯入或自己收藏）：works 圖檔、workSets 分類與說明
    works: arr(c.works), workSets: arr(c.workSets),
    // 委託記錄（委託者帳）：自己記的委託時間、項目、費用、圖面（原檔保存）
    records: arr(c.records).filter((r) => r && typeof r === 'object').map((r) => Object.assign({ id: '', date: '', title: '', fee: 0, note: '', files: [] }, r, { files: arr(r && r.files) })),
    // 角色設定（繪師帳）：委託人的角色，每個有名稱、參考圖、備註；委託時選這次畫哪個
    chars: normChars(c.chars),
    // 這位繪師的進度流程（委託者帳）：階段順序、不用的階段
    flow: normFlow(c.flow)
  });
}
// 角色設定清單：[{ id, name, image: { file, name } | null, notes }]
function normChars(list) {
  return arr(list).filter((x) => x && typeof x === 'object' && x.id).map((x) => ({
    id: String(x.id), name: String(x.name || '').trim(), notes: String(x.notes || ''),
    image: x.image && x.image.file ? Object.assign({ file: String(x.image.file), name: String(x.image.name || '') }, x.image.nsfw ? { nsfw: true } : {}) : null
  }));
}
// 委託選的角色設定：[{ o: 委託人 id（委託者帳自己的設定是 'me'）, id: 設定 id, name: 選的時候的名稱（設定被刪掉時還能顯示） }]
function normCharRefs(list) {
  const seen = new Set();
  return arr(list).filter((x) => x && x.id && x.o).map((x) => ({ o: String(x.o), id: String(x.id), name: String(x.name || '').trim() }))
    .filter((x) => { const k = x.o + '/' + x.id; if (seen.has(k)) return false; seen.add(k); return true; });
}
// 找角色設定本體：o＝'me' 時在設定的 myChars（委託者帳自己的角色），否則在那位委託人的 chars
function charOf(db, ref) {
  if (!ref) return null;
  const list = ref.o === 'me' ? (db.settings.myChars || []) : ((db.clients.find((x) => x.id === ref.o) || {}).chars || []);
  return list.find((x) => x.id === ref.id) || null;
}
// 這筆委託的角色設定 TAG 名稱（用設定現在的名稱；設定刪掉了用當時記下的名稱）
function charTags(db, c) {
  return [...new Set(arr(c && c.chars).map((r) => { const ch = charOf(db, r); return ((ch && ch.name) || r.name || '').trim(); }).filter(Boolean))];
}

// 排程記事：kind 'note' 單純記事／'event' 場次活動（同人展、市集、聯展、投稿…）
const EVENT_FORMAT_KEYS = ['size', 'dpi', 'bleed', 'color', 'fileType'];
function normEvent(e) {
  e = e || {};
  const str = (v) => (v == null ? '' : String(v));
  return Object.assign({
    id: '', kind: 'note', title: '', date: '', endDate: '', time: '', notes: '', remind: false, done: false,
    // 場次活動
    place: '', booth: '', submitBy: '', submitted: false,
    vendor: { name: '', contact: '', url: '' },
    format: { size: '', dpi: '', bleed: '', color: '', fileType: '', other: '' },
    commissionIds: [], createdAt: today()
  }, e, {
    kind: e.kind === 'event' ? 'event' : 'note',
    vendor: Object.assign({ name: '', contact: '', url: '' }, e.vendor || {}),
    format: Object.assign({ size: '', dpi: '', bleed: '', color: '', fileType: '', other: '' }, e.format || {}),
    commissionIds: Array.isArray(e.commissionIds) ? e.commissionIds.map(str) : []
  });
}

function normCommission(c, s) {
  return Object.assign({
    id: '', code: '', clientId: '', title: '', type: '', stageId: s.stages[0].id,
    startDate: today(), deadline: '', milestones: [], price: 0, payments: [], revisions: [],
    freeRevisions: s.freeRevisions, refs: [], refItems: [], finals: [], sourceFiles: [],
    spec: '', license: '', portfolioOk: false, publicNote: '', notes: '', closed: false, closedAt: '',
    publicMode: 'nick', // nick 顯示暱稱／anon 顯示為「保密委託」／hidden 不放上公開排單
    deliveredAt: '',    // 進入「已交付」階段的日期（尾款提醒用）
    createdAt: today(), updatedAt: today()
  }, c, {
    publicMode: ['nick', 'anon', 'hidden'].includes(c.publicMode) ? c.publicMode : 'nick',
    milestones: arr(c.milestones),
    payments: arr(c.payments).map((p) => Object.assign({ source: '', account: '', payer: '', note: '', extra: false }, p)),
    revisions: arr(c.revisions).map(normRevision),
    refs: arr(c.refs), refItems: arr(c.refItems), finals: arr(c.finals), sourceFiles: arr(c.sourceFiles), thread: arr(c.thread),
    collab: arr(c.collab),
    chars: normCharRefs(c.chars)
  });
}

function arr(v) { return Array.isArray(v) ? v : []; }

// 修改過程的一個版本：images＝繪師這一版傳的圖（可以多張），marks＝委託人註記後回傳的圖
// 舊資料只有 image（一版一張）：搬進 images；image 一直保留成第一張，舊版程式還是看得到
function normRevision(r) {
  r = r && typeof r === 'object' ? r : {};
  const ok = (f) => f && typeof f === 'object' && f.file;
  const images = arr(r.images).filter(ok);
  if (ok(r.image) && !images.some((f) => f.file === r.image.file)) images.unshift(r.image);
  return Object.assign({}, r, { images, marks: arr(r.marks).filter(ok), image: images[0] || null });
}
// 一個版本裡所有的圖（繪師的圖＋回傳的註記圖）
function revImages(r) { return r ? [...arr(r.images), ...arr(r.marks)] : []; }

function pad(n) { return String(n).padStart(2, '0'); }
function fmtDate(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function today(now) { return fmtDate(now || new Date()); }

function parseDate(s) {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// 距離死線的天數（今天 = 0，過期為負數），沒有死線回傳 null
function daysLeft(deadline, now) {
  const d = parseDate(deadline);
  if (!d) return null;
  const n = now || new Date();
  const t = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  return Math.round((d - t) / 86400000);
}

function stageOf(db, c) {
  return db.settings.stages.find((s) => s.id === c.stageId) || db.settings.stages[0];
}
// 某位繪師（委託人）自己的進度流程：{ order: [階段 id…], skip: [不用的階段 id…] }
// 沒設定就照「設定 › 進度階段」的順序。之後新增的階段（不在 order 裡）放到「已交付」之前
function normFlow(f) {
  if (!f || typeof f !== 'object') return null;
  const ids = (a) => arr(a).filter((x) => typeof x === 'string' && x);
  const order = ids(f.order), skip = ids(f.skip);
  return order.length || skip.length ? { order, skip } : null;
}
function flowStages(stages, flow, keepId) {
  const f = normFlow(flow);
  if (!f) return stages.slice();
  const byId = new Map(stages.map((s) => [s.id, s]));
  const out = [];
  for (const id of f.order) { const s = byId.get(id); if (s && !out.includes(s)) out.push(s); }
  for (const s of stages) {
    if (out.includes(s)) continue;
    const di = out.findIndex((x) => x.done);
    if (!s.done && di >= 0) out.splice(di, 0, s); else out.push(s);
  }
  const skip = new Set(f.skip);
  const list = out.filter((s) => !skip.has(s.id) || s.id === keepId);
  return list.length ? list : out;
}
function flowOf(db, c) {
  const cl = c && c.clientId ? (db.clients || []).find((x) => x.id === c.clientId) : null;
  return cl ? cl.flow : null;
}
// 這筆委託要走的階段（依繪師的流程排好；目前所在的階段一定在裡面）
function stagesFor(db, c) { return flowStages(db.settings.stages, flowOf(db, c), c && c.stageId); }
function stageIndex(db, c) {
  const i = stagesFor(db, c).findIndex((s) => s.id === c.stageId);
  return i < 0 ? 0 : i;
}
function isDelivered(db, c) { return !!stageOf(db, c).done; }
function accountLabel(db, id) {
  const a = (db.settings.payAccounts || []).find((x) => x.id === id);
  return a ? a.label : '';
}
function isActive(c) { return !c.closed; }
// 還在趕工（未交付、未結案）
function isWorking(db, c) { return !c.closed && !isDelivered(db, c); }

function paidTotal(c) {
  return c.payments.filter((p) => p.status === 'paid').reduce((a, p) => a + (Number(p.amount) || 0), 0);
}
// 額外加收（小費、修圖費…）：不管收了沒，都算進總額
function extraTotal(c) { return c.payments.filter((p) => p.extra).reduce((a, p) => a + (Number(p.amount) || 0), 0); }
function totalDue(c) { return (Number(c.price) || 0) + extraTotal(c); }
function unpaid(c) { return Math.max(0, totalDue(c) - paidTotal(c)); }
function countedRevisions(c) { return c.revisions.filter((r) => r.counted).length; }
function progressPct(db, c) {
  const n = stagesFor(db, c).length;
  if (c.closed) return 100;
  return Math.round(((stageIndex(db, c) + 1) / n) * 100);
}

function clientName(db, id, preferNick) {
  const cl = db.clients.find((x) => x.id === id);
  if (!cl) return '（未指定）';
  return preferNick ? (cl.nickname || cl.name) : (cl.name || cl.nickname);
}

function upcoming(db, now) {
  const lim = Number(db.settings.upcomingDays) || 15;
  return db.commissions
    .filter((c) => isWorking(db, c))
    .map((c) => ({ c, left: daysLeft(c.deadline, now) }))
    .filter((x) => x.left !== null && x.left <= lim)
    .sort((a, b) => a.left - b.left);
}

function stats(db, now) {
  const n = now || new Date();
  const ym = `${n.getFullYear()}-${pad(n.getMonth() + 1)}`;
  let monthPaid = 0;
  for (const c of db.commissions) for (const p of c.payments) {
    if (p.status === 'paid' && (p.date || '').startsWith(ym)) monthPaid += Number(p.amount) || 0;
  }
  const active = db.commissions.filter(isActive);
  return {
    active: active.length,
    working: active.filter((c) => !isDelivered(db, c)).length,
    upcoming: upcoming(db, n).length,
    monthPaid,
    pending: active.reduce((a, c) => a + unpaid(c), 0)
  };
}

// 需要發出的死線提醒（每件委託每個提醒天數只提醒一次）
function dueReminders(db, now) {
  const out = [];
  const days = (db.settings.reminderDays || []).map(Number).filter((x) => x >= 0).sort((a, b) => b - a);
  for (const c of db.commissions) {
    if (!isWorking(db, c)) continue;
    const left = daysLeft(c.deadline, now);
    if (left === null) continue;
    if (left < 0) {
      const key = `${c.id}|${c.deadline}|overdue`;
      if (!db.meta.notified[key]) out.push({ key, c, left, kind: 'overdue' });
      continue;
    }
    // 取「已經跨過」的最小提醒天數，避免一次跳出多則
    const hit = days.filter((d) => left <= d);
    if (!hit.length) continue;
    const d = Math.min(...hit);
    const key = `${c.id}|${c.deadline}|${d}`;
    if (!db.meta.notified[key]) out.push({ key, c, left, kind: 'remind', day: d });
  }
  return out;
}

// 排程提醒：活動的送稿截止日（照提醒天數）、活動前一天、記事當天（有勾提醒的）
function dueEventReminders(db, now) {
  const out = [];
  const days = (db.settings.reminderDays || []).map(Number).filter((x) => x >= 0);
  for (const e of db.events || []) {
    if (e.done) continue;
    if (e.kind === 'event' && e.submitBy && !e.submitted) {
      const left = daysLeft(e.submitBy, now);
      if (left !== null) {
        const hit = left < 0 ? ['overdue'] : days.filter((d) => left <= d);
        if (hit.length) {
          const d = left < 0 ? 'overdue' : Math.min(...hit);
          const key = `ev|${e.id}|${e.submitBy}|${d}`;
          if (!db.meta.notified[key]) out.push({ key, e, left, kind: 'submit' });
        }
      }
    }
    if (e.kind === 'event' && e.date) {
      const left = daysLeft(e.date, now);
      const key = `ev|${e.id}|${e.date}|start`;
      if (left !== null && left >= 0 && left <= 1 && !db.meta.notified[key]) out.push({ key, e, left, kind: 'start' });
    }
    if (e.kind === 'note' && e.remind && e.date) {
      const left = daysLeft(e.date, now);
      const key = `nt|${e.id}|${e.date}`;
      if (left !== null && left <= 0 && left > -3 && !db.meta.notified[key]) out.push({ key, e, left, kind: 'note' });
    }
  }
  return out;
}
// 即將到來的活動與送稿截止（總覽用）
function upcomingEvents(db, now) {
  const lim = Number(db.settings.upcomingDays) || 15;
  const out = [];
  for (const e of db.events || []) {
    if (e.done) continue;
    if (e.kind === 'event' && e.submitBy && !e.submitted) { const l = daysLeft(e.submitBy, now); if (l !== null && l <= lim) out.push({ e, left: l, what: 'submit', date: e.submitBy }); }
    const l2 = daysLeft(e.date, now);
    if (e.date && l2 !== null && l2 >= 0 && l2 <= lim) out.push({ e, left: l2, what: e.kind === 'event' ? 'start' : 'note', date: e.date });
  }
  return out.sort((a, b) => a.left - b.left);
}

// 交付後尾款沒收齊的提醒（每隔 unpaidRemindDays 天提醒一次）
function dueUnpaidReminders(db, now) {
  const n = Number(db.settings.unpaidRemindDays) || 0;
  if (n <= 0) return [];
  const out = [];
  for (const c of db.commissions) {
    if (c.closed || !isDelivered(db, c) || !c.deliveredAt || unpaid(c) <= 0) continue;
    const since = -daysLeft(c.deliveredAt, now);
    if (since === null || since < n) continue;
    const key = `${c.id}|unpaid|${c.deliveredAt}|${Math.floor(since / n)}`;
    if (!db.meta.notified[key]) out.push({ key, c, since, amount: unpaid(c) });
  }
  return out;
}

// 「收訂金」階段（找不到就回傳 null）
function depositStage(db) {
  return db.settings.stages.find((s) => s.id === 'st_deposit') || db.settings.stages.find((s) => /訂金/.test(s.name)) || null;
}

// 依死線平均排出製作中各階段的交付日（已經有同名的就略過）
function autoMilestones(db, c, now) {
  const end = parseDate(c.deadline);
  if (!end) return [];
  const t = now || new Date();
  const today0 = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  const st = parseDate(c.startDate);
  const start = st && st > today0 ? st : today0;
  const span = Math.max(0, Math.round((end - start) / 86400000));
  const work = stagesFor(db, c).filter((s) => s.group === 'work');
  const have = new Set(c.milestones.map((m) => m.name));
  return work.map((s, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + Math.round(span * (i + 1) / (work.length + 1)));
    return { name: `${s.name}交付`, date: fmtDate(d) };
  }).filter((m) => !have.has(m.name));
}

// 版本比較：a > b 回傳 1，相等 0，小於 -1
function cmpVersion(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1; }
  return 0;
}

// 編號格式：C-年-月-流水號，例如 C-2026-11-01（每個月從 01 重新計算）
function nextCode(db, now) {
  const d = now || new Date();
  const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const pre = `C-${ym}-`;
  const used = db.commissions.map((c) => c.code).filter((x) => x && x.startsWith(pre)).map((x) => Number(x.slice(pre.length)) || 0);
  const n = Math.max(0, ...used, db.meta.seq[ym] || 0) + 1;
  db.meta.seq[ym] = n;
  return `${pre}${String(n).padStart(2, '0')}`;
}

// 所有被資料引用到的附件相對路徑（備份用）
function allFileRefs(db) {
  const set = new Set();
  const add = (f) => { if (f && f.file) set.add(f.file); };
  for (const cl of db.clients) { if (cl.avatar) add(cl.avatar); cl.refs.forEach(add); (cl.works || []).forEach(add); (cl.records || []).forEach((r) => (r.files || []).forEach(add)); (cl.chars || []).forEach((x) => add(x && x.image)); }
  for (const c of db.commissions) {
    c.refs.forEach(add); c.finals.forEach(add); c.sourceFiles.forEach(add);
    c.revisions.forEach((r) => { add(r.image); revImages(r).forEach(add); });
    c.payments.forEach((p) => add(p.proof));
  }
  // 委託者帳自己的角色設定圖
  for (const x of (db.settings && Array.isArray(db.settings.myChars) ? db.settings.myChars : [])) add(x && x.image);
  // 我的資料卡裡的設定圖
  const prof = db.settings && db.settings.profile;
  if (prof && prof.avatar) add(prof.avatar);
  for (const s of (prof && Array.isArray(prof.oc) ? prof.oc : [])) {
    add(s && s.image);
    for (const x of (s && Array.isArray(s.extras) ? s.extras : [])) add(x && x.image);
  }
  // 個人連結頁（完整版型）圖片卡片的封面圖
  for (const b of (prof && Array.isArray(prof.links) ? prof.links : [])) for (const x of (b && Array.isArray(b.items) ? b.items : [])) add(x && x.image);
  return [...set];
}

// ───────── 電腦與手機同步 ─────────
// 每筆資料有 ts（最後修改時間，毫秒）；刪除的資料記在 deleted（id → 刪除時間）
// 存檔時比對前一版，自動蓋上時間戳記
function stampChanges(prev, next, now) {
  const t = now || Date.now();
  if (!prev) {
    // 舊資料第一次載入：補上時間戳記；設定維持 0，新裝置的預設值才不會蓋掉雲端的設定
    for (const k of RECORDS) for (const r of (next[k] || [])) if (!r.ts) r.ts = t;
    return next;
  }
  for (const k of RECORDS) {
    const old = new Map((prev[k] || []).map((r) => [r.id, r]));
    for (const r of (next[k] || [])) {
      const o = old.get(r.id);
      if (!o) { r.ts = Math.max(t, (Number((next.deleted || {})[r.id]) || 0) + 1); continue; }
      const a = Object.assign({}, o, { ts: 0 }), b = Object.assign({}, r, { ts: 0 });
      // 舊紀錄的時間比現在還晚（另一台裝置時鐘走快）：新時間至少比它多 1，改動和刪除才不會被同步蓋回去
      r.ts = JSON.stringify(a) === JSON.stringify(b) ? (o.ts || t) : Math.max(t, (Number(o.ts) || 0) + 1);
      old.delete(r.id);
    }
    for (const [id, o] of old) next.deleted[id] = Math.max(t, (Number(o.ts) || 0) + 1);
  }
  next.settingsTs = JSON.stringify(prev.settings) === JSON.stringify(next.settings) ? (prev.settingsTs || 0) : t;
  return next;
}

// 只同步帳本內容；備份資料夾、同步狀態等只屬於這台裝置的資料不送出
const DEVICE_SETTINGS = ['backupFolders', 'autostart', 'widgetOnTop', 'closeToTray', 'updateUrl', 'privacyMode', 'sync'];
function syncPayload(db) {
  const settings = Object.assign({}, db.settings);
  for (const k of DEVICE_SETTINGS) delete settings[k];
  return { book: db.book, settings, settingsTs: db.settingsTs, clients: db.clients, commissions: db.commissions, events: db.events || [], deleted: db.deleted, seq: db.meta.seq || {} };
}

// 合併兩邊的資料：同一筆取比較新的；被刪除且刪除時間比較新的就不留
function mergeDbs(local, remote) {
  const out = normalizeDb(JSON.parse(JSON.stringify(local)));
  if (!remote) return out;
  const deleted = Object.assign({}, out.deleted);
  for (const [id, t] of Object.entries(remote.deleted || {})) deleted[id] = Math.max(deleted[id] || 0, Number(t) || 0);
  for (const k of RECORDS) {
    out[k] = out[k] || [];
    const map = new Map();
    for (const r of out[k]) map.set(r.id, r);
    for (const r of (remote[k] || [])) {
      const cur = map.get(r.id);
      if (!cur || (Number(r.ts) || 0) > (Number(cur.ts) || 0)) map.set(r.id, r);
    }
    out[k] = [...map.values()].filter((r) => !(deleted[r.id] && deleted[r.id] >= (Number(r.ts) || 0)));
  }
  if ((Number(remote.settingsTs) || 0) > (Number(out.settingsTs) || 0) && remote.settings) {
    const keep = {};
    for (const k of DEVICE_SETTINGS) keep[k] = out.settings[k];
    out.settings = Object.assign({}, out.settings, remote.settings, keep);
    out.settingsTs = Number(remote.settingsTs);
  }
  out.deleted = deleted;
  for (const [y, n] of Object.entries(remote.seq || {})) out.meta.seq[y] = Math.max(out.meta.seq[y] || 0, Number(n) || 0);
  return normalizeDb(out);
}

// ───────── 三方合併 ─────────
// 同步或畫面存檔時，兩邊可能都從同一份舊資料（base）改過：mine 是這邊改的、theirs 是另一邊改的。
// 只有一邊改的就用那一邊；兩邊都改的逐欄合併，同一欄兩邊都改時以 mine 為準。
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const idList = (v) => Array.isArray(v) && v.every((x) => isObj(x) && x.id);
function merge3(base, mine, theirs) {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || same(mine, theirs)) return mine;
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {}, out = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = merge3(b[k], mine[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (idList(mine) && idList(theirs)) return mergeIds(idList(base) ? base : [], mine, theirs, merge3);
  return mine;
}
// 有 id 的清單：一邊刪掉的就刪掉；但如果刪掉的那筆另一邊剛改過，以 mine 的決定為準
function mergeIds(base, mine, theirs, each) {
  const B = new Map(base.map((x) => [x.id, x])), T = new Map(theirs.map((x) => [x.id, x])), seen = new Set(), out = [];
  for (const m of mine) {
    seen.add(m.id);
    const b = B.get(m.id), t = T.get(m.id);
    if (t) out.push(each(b, m, t));
    else if (!b || !same(Object.assign({}, m, { ts: 0 }), Object.assign({}, b, { ts: 0 }))) out.push(m);
  }
  for (const t of theirs) if (!seen.has(t.id) && !B.has(t.id)) out.push(t);
  return out;
}
// 整本帳：meta 用 theirs 的；ts 讓合併過的紀錄比兩邊都新，下次同步才會送出去
function rebaseDb(base, mine, theirs, now) {
  const t0 = now || Date.now(), N = (v) => Number(v) || 0;
  const bare = (r) => Object.assign({}, r, { ts: 0 });
  const out = Object.assign({}, theirs, { deleted: Object.assign({}, theirs.deleted) });
  for (const [id, t] of Object.entries(mine.deleted || {})) out.deleted[id] = Math.max(N(out.deleted[id]), N(t));
  const rec = (b, m, t) => {
    const x = merge3(b ? bare(b) : undefined, bare(m), bare(t));
    x.ts = same(x, bare(t)) ? t.ts : same(x, bare(m)) ? Math.max(N(m.ts), N(t.ts)) : Math.max(N(m.ts), N(t.ts), t0) + 1;
    return x;
  };
  for (const k of RECORDS) {
    const ids = new Set((mine[k] || []).map((r) => r.id)), had = new Set((base[k] || []).map((r) => r.id));
    out[k] = mergeIds(base[k] || [], mine[k] || [], theirs[k] || [], rec).map((r) => Object.assign({}, r));
    for (const r of out[k]) if (N(out.deleted[r.id]) >= N(r.ts)) r.ts = N(out.deleted[r.id]) + 1;
    for (const r of (theirs[k] || [])) if (had.has(r.id) && !ids.has(r.id)) out.deleted[r.id] = Math.max(N(out.deleted[r.id]), N(r.ts) + 1);
  }
  out.settings = merge3(base.settings, mine.settings, theirs.settings);
  out.settingsTs = same(out.settings, theirs.settings) ? N(theirs.settingsTs) : same(out.settings, mine.settings) ? Math.max(N(mine.settingsTs), N(theirs.settingsTs)) : Math.max(N(mine.settingsTs), N(theirs.settingsTs), t0) + 1;
  return out;
}

// ───────── 外幣與 PayPal 手續費 ─────────
// 外幣金額換成新台幣：匯率用臺灣銀行牌告（每 1 單位外幣幾元新台幣）
const FX_CURS = ['USD', 'JPY', 'CNY', 'EUR', 'GBP', 'HKD'];
// 臺灣銀行牌告有的其他幣別：在「設定 › 幣別」勾選後才出現在記帳畫面
const FX_EXTRA = ['AUD', 'CAD', 'SGD', 'KRW', 'THB', 'MYR', 'NZD', 'CHF', 'SEK', 'PHP', 'IDR', 'VND', 'ZAR'];
const FX_NAMES = { TWD: '新台幣', USD: '美元', JPY: '日幣', CNY: '人民幣', EUR: '歐元', GBP: '英鎊', HKD: '港幣', AUD: '澳幣', CAD: '加拿大幣', SGD: '新加坡幣', KRW: '韓元', THB: '泰銖', MYR: '馬來西亞令吉', NZD: '紐西蘭幣', CHF: '瑞士法郎', SEK: '瑞典克朗', PHP: '菲律賓披索', IDR: '印尼盾', VND: '越南盾', ZAR: '南非幣' };
// 這台帳本要顯示的外幣：內建的＋設定裡勾選的（keep：正在編輯的那筆用的幣別，取消勾選後也要看得到）
function fxCurs(s, keep) {
  const extra = ((s && s.fxExtra) || []).filter((c) => FX_EXTRA.includes(c));
  const out = [...FX_CURS, ...FX_EXTRA.filter((c) => extra.includes(c))];
  if (keep && keep !== 'TWD' && !out.includes(keep)) out.push(keep);
  return out;
}
// 匯率種類：收外幣換台幣＝銀行買入；付外幣（買外幣）＝銀行賣出
const FX_KINDS = [['spotBuy', '即期買入'], ['spotSell', '即期賣出'], ['cashBuy', '現金買入'], ['cashSell', '現金賣出']];
// 臺灣銀行 https://rate.bot.com.tw/xrt/fltxt/0/day 的純文字：每行「幣別 本行買入 現金 即期 遠期… 本行賣出 現金 即期 遠期…」
function parseBotRates(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    const code = (t[0] || '').replace(/[^A-Z]/g, '');
    const b = t.indexOf('本行買入'), s = t.indexOf('本行賣出');
    if (!/^[A-Z]{3}$/.test(code) || b < 0 || s < 0) continue;
    const n = (v) => { const x = Number(v); return x > 0 ? x : 0; };
    out[code] = { cashBuy: n(t[b + 1]), spotBuy: n(t[b + 2]), cashSell: n(t[s + 1]), spotSell: n(t[s + 2]) };
  }
  return out;
}
// 臺灣銀行抓不到時的備用：國際參考匯率（中間價，沒有買入賣出之分）。四種都填同一個數字
// 來源一 https://open.er-api.com/v6/latest/TWD（{ base_code:'TWD', rates:{ USD:0.0303… } }，每 1 元台幣換幾外幣）
// 來源二 https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/twd.min.json（{ date, twd:{ usd:0.0303… } }）
const FX_INTL_URLS = ['https://open.er-api.com/v6/latest/TWD', 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/twd.min.json'];
function parseIntlRates(j) {
  if (!j || typeof j !== 'object') return null;
  let per = null, at = '';
  if (j.rates && String(j.base_code || '').toUpperCase() === 'TWD') {
    per = j.rates;
    const d = j.time_last_update_unix ? new Date(j.time_last_update_unix * 1000) : null;
    if (d && !isNaN(d)) at = new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 10);
  } else if (j.twd && typeof j.twd === 'object') { per = j.twd; at = String(j.date || '').slice(0, 10); }
  if (!per) return null;
  const out = {};
  for (const c of [...FX_CURS, ...FX_EXTRA]) {
    const x = Number(per[c] != null ? per[c] : per[c.toLowerCase()]);
    if (!(x > 0)) continue;
    const v = 1 / x, r = Number(v.toPrecision(6));
    out[c] = { cashBuy: r, spotBuy: r, cashSell: r, spotSell: r };
  }
  return out.USD ? { rates: out, at: '國際參考 ' + (at || today()) } : null;
}
// PayPal 商家收款（跨境）：4.4% ＋ 固定費（依幣別）；收到後換成台幣再加 4% 匯差。數字取自 PayPal 台灣商家費用頁（2026-05-28 更新），設定裡可以改
const PAYPAL_DEFAULT = { pct: 4.4, conv: 4, fixed: { USD: 0.3, JPY: 40, CNY: 0, EUR: 0.35, GBP: 0.2, HKD: 2.35, AUD: 0.3, CAD: 0.3, SGD: 0.5, NZD: 0.45, CHF: 0.55, SEK: 3.25, THB: 11, MYR: 2, PHP: 15, TWD: 10 } };
function paypalCfg(s) {
  const c = (s && s.paypal) || {};
  const fx = Object.assign({}, PAYPAL_DEFAULT.fixed, c.fixed || {});
  return { pct: c.pct == null ? PAYPAL_DEFAULT.pct : Number(c.pct) || 0, conv: c.conv == null ? PAYPAL_DEFAULT.conv : Number(c.conv) || 0, fixed: fx };
}
// 回傳手續費（同幣別）：amount 是對方付的金額
function paypalFee(amount, cur, cfg) {
  const a = Number(amount) || 0; if (a <= 0) return 0;
  return Math.round((a * cfg.pct / 100 + (Number(cfg.fixed[cur || 'TWD']) || 0)) * 100) / 100;
}
const isPaypal = (m) => /paypal/i.test(String(m || ''));
// 合委：c.collab＝[{ id, name, amount, note }]，amount 是分給對方的金額；自己的部分＝總額扣掉分出去的
function collabOut(c) { return (Array.isArray(c.collab) ? c.collab : []).reduce((a, x) => a + (Number(x.amount) || 0), 0); }

const API = {
  BOOKS, CLIENT_STAGES, CLIENT_TERMS, swapTerms, stampChanges, syncPayload, mergeDbs, rebaseDb, DEVICE_SETTINGS,
  DEFAULT_STAGES, DEFAULT_TYPES, DEFAULT_PAY_SOURCES, CLIENT_TYPES, CLIENT_PAY_SOURCES, accountLabel, defaultSettings, emptyDb, normalizeDb, today, parseDate, daysLeft, fmtDate,
  normRevision, revImages,
  stageOf, stageIndex, stagesFor, flowStages, normFlow, isDelivered, isActive, isWorking, paidTotal, unpaid, extraTotal, totalDue, EXTRA_LABELS, countedRevisions, progressPct,
  clientName, upcoming, stats, dueReminders, dueUnpaidReminders, dueEventReminders, upcomingEvents, normEvent, RECORDS, depositStage, autoMilestones, cmpVersion, nextCode, allFileRefs,
  FX_CURS, FX_EXTRA, fxCurs, FX_NAMES, FX_KINDS, parseBotRates, FX_INTL_URLS, parseIntlRates, PAYPAL_DEFAULT, paypalCfg, paypalFee, isPaypal, collabOut,
  normChars, normCharRefs, charOf, charTags
};
if (typeof module !== 'undefined' && module.exports) module.exports = API; else window.Model = API;
})();
