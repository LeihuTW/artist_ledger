/**
 * 繪師委託帳本 → Google 同步腳本
 * 使用方式請看工具內「Google 同步」頁面的步驟說明。
 * 只要把整段貼到 Google 表格的「擴充功能 › Apps Script」裡，然後部署成「網頁應用程式」。
 */
var TOKEN = '__TOKEN__'; // 要跟工具裡顯示的同步密碼一樣

var COLORS = { head: '#1E3F3B', headText: '#FFFFFF', title: '#2F5D57', sub: '#F1EEE7' };

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    // 共享個案：對方（不知道同步密碼）只能用網址裡的個案代碼讀取與留言
    if (body.action === 'caseGet') return out_(caseGet_(body.key));
    if (body.action === 'caseReply') return out_(caseReply_(body.key, body.id, body.name, body.text));
    if (!TOKEN || body.token !== TOKEN) return out_({ ok: false, error: '同步密碼不正確，請重新複製腳本貼上並重新部署' });
    // 雲端硬碟備份不需要鎖住試算表（大檔上傳比較久，不要卡住同步）
    if (String(body.action || '').indexOf('drive') === 0) return out_(drive_(body));
    if (body.action === 'info') return out_(info_());
    if (body.action === 'ocImage') return out_(ocImage_(body));
    if (body.action === 'ocPage') return out_(ocPage_(body));
    if (body.action === 'shorten') return out_(shorten_(body.url, body.custom));
    if (body.action === 'rates') return out_(rates_());
    if (body.action === 'expand') return out_(expand_(body.url));
    var ss = ss_();
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      // 電腦與手機同步：pull 取回整本帳、push 存回（版本號不同代表別的裝置剛存過，請對方重新合併）
      if (body.action === 'pull') return out_(pullBook_(ss, body.book));
      if (body.action === 'push') return out_(pushBook_(ss, body.book, body.baseVer, body.data));
      if (body.action === 'caseSave') return out_(caseSave_(body.items || [], body.remove || []));
      (body.sheets || []).forEach(function (sh) { writeSheet_(ss, sh); });
      if (body.page) savePage_(ss, body.page, body.pageTitle || '委託排單');
      if ((body.sheets || []).length) tidy_(ss, body.sheets[0].name);
    } finally { lock.releaseLock(); }
    return out_({ ok: true, url: ss.getUrl(), ver: 17 });
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  }
}

// 公開排單網頁：把這個 /exec 網址分享出去，任何人都能看（只會看到公開排單的內容）
function doGet(e) {
  var key = e && e.parameter && e.parameter.c;
  if (key) return casePage_(String(key));
  if (e && e.parameter && e.parameter.oc) return ocServe_(String(e.parameter.oc) === '2' ? 'artist' : '', !!e.parameter.raw);
  var ws = ss_().getSheetByName(PAGE_SHEET);
  var html = pendingPage_('排單頁還沒有建立，請在繪師委託帳本按一次「立即同步」。', '排单页还没有建立，请在绘师委托账本按一次“立即同步”。', 'The queue page isn’t set up yet. Press “Sync now” in ArtistLedger once.', '受付表ページはまだ作成されていません。絵師依頼帳で「今すぐ同期」を一度押してください。');
  var title = '委託排單';
  if (ws && ws.getLastRow() > 1) {
    title = ws.getRange(1, 1).getValue() || title;
    html = ws.getRange(2, 1, ws.getLastRow() - 1, 1).getValues().map(function (r) { return r[0]; }).join('');
  }
  return HtmlService.createHtmlOutput(html).setTitle(title)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// 同步用的試算表：腳本是從試算表「擴充功能 › Apps Script」建立的，就用那份試算表；
// 如果是在 script.google.com 另外建立的獨立腳本（沒有綁定試算表），就自動建立一份並記住
var SS_NAME = '繪師委託帳本（同步）';
function ss_() {
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; }
  if (ss) return ss;
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('syncSheetId');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { /* 被刪掉了就重建 */ }
  }
  ss = SpreadsheetApp.create(SS_NAME);
  props.setProperty('syncSheetId', ss.getId());
  return ss;
}
// 讓程式確認腳本版本、有沒有綁定試算表、雲端硬碟權限有沒有開
function info_() {
  var bound = false, drive = true, driveError = '';
  try { bound = !!SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { bound = false; }
  try { DriveApp.getRootFolder(); } catch (e) { drive = false; driveError = String(e && e.message || e); }
  return { ok: true, info: 1, ver: 17, bound: bound, drive: drive, driveError: driveError };
}
var PAGE_SHEET = '_公開排單網頁';
function savePage_(ss, html, title) {
  var ws = ss.getSheetByName(PAGE_SHEET) || ss.insertSheet(PAGE_SHEET);
  ws.clear();
  var rows = [[title]];
  for (var i = 0; i < html.length; i += 40000) rows.push([html.substr(i, 40000)]);
  ws.getRange(1, 1, rows.length, 1).setNumberFormat('@').setValues(rows); // 純文字，避免被當成公式
  ws.hideSheet();
}

// 整本帳以 JSON 分段存在隱藏工作表（每格 4 萬字），不需要額外的雲端硬碟權限
function bookSheetName_(book) { return '_帳本同步_' + (book === 'client' ? 'client' : 'artist'); }
function pullBook_(ss, book) {
  var ws = ss.getSheetByName(bookSheetName_(book));
  if (!ws || ws.getLastRow() < 2) return { ok: true, ver: 0, data: null, scriptVer: 6 };
  var ver = Number(ws.getRange(1, 1).getValue()) || 0;
  var json = ws.getRange(2, 1, ws.getLastRow() - 1, 1).getValues().map(function (r) { return r[0]; }).join('');
  return { ok: true, ver: ver, data: json ? JSON.parse(json) : null, scriptVer: 6 };
}
function pushBook_(ss, book, baseVer, data) {
  var name = bookSheetName_(book);
  var ws = ss.getSheetByName(name) || ss.insertSheet(name);
  var cur = ws.getLastRow() >= 1 ? (Number(ws.getRange(1, 1).getValue()) || 0) : 0;
  if (Number(baseVer || 0) !== cur) return { ok: true, conflict: true, ver: cur };
  var json = JSON.stringify(data || {});
  var rows = [[cur + 1]];
  for (var i = 0; i < json.length; i += 40000) rows.push([json.substr(i, 40000)]);
  ws.clear();
  ws.getRange(1, 1, rows.length, 1).setNumberFormat('@').setValues(rows);
  ws.hideSheet();
  return { ok: true, ver: cur + 1 };
}

function writeSheet_(ss, sh) {
  var ws = ss.getSheetByName(sh.name) || ss.insertSheet(sh.name);
  ws.clear();
  var r = 1;
  var width = sh.header.length;
  if (sh.title) {
    ws.getRange(r, 1).setValue(sh.title).setFontSize(14).setFontWeight('bold').setFontColor(COLORS.title);
    r++;
  }
  ws.getRange(r, 1).setValue('更新時間：' + sh.updated).setFontColor('#5E5A53');
  r++;
  ws.getRange(r, 1, 1, width).setValues([sh.header])
    .setBackground(COLORS.head).setFontColor(COLORS.headText).setFontWeight('bold');
  ws.setFrozenRows(r);
  var start = r + 1;
  if (sh.rows && sh.rows.length) {
    var rows = sh.rows.map(function (row) {
      var a = row.slice(0, width);
      while (a.length < width) a.push('');
      return a;
    });
    ws.getRange(start, 1, rows.length, width).setValues(rows);
    // 斑馬紋
    for (var i = 0; i < rows.length; i += 2) ws.getRange(start + i, 1, 1, width).setBackground(COLORS.sub);
  }
  ws.autoResizeColumns(1, width);
}

// 整理試算表：Google 開新試算表時自帶的空白「工作表1」刪掉，把第一個同步的表格（通常是公開排單表）排到最前面。
// 只在空白頁還在的時候做一次；之後使用者自己調的分頁順序不會被改。
var BLANK_NAMES = ['工作表1', 'Sheet1', '工作表 1', 'シート1'];
function tidy_(ss, firstName) {
  try {
    var all = ss.getSheets(), blank = null, visible = 0;
    all.forEach(function (w) {
      if (!w.isSheetHidden()) visible++;
      if (!blank && BLANK_NAMES.indexOf(w.getName()) >= 0 && w.getLastRow() === 0 && w.getLastColumn() === 0) blank = w;
    });
    if (!blank || visible < 2) return;
    ss.deleteSheet(blank);
    var first = ss.getSheetByName(firstName);
    if (first) { ss.setActiveSheet(first); ss.moveActiveSheet(1); }
  } catch (e) { /* 整理失敗不影響同步 */ }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}


// ───────── 共享個案頁 ─────────
var CASE_SHEET = '_共享個案', REPLY_SHEET = '_個案留言';
var KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
function caseSheet_() { var ss = ss_(); var ws = ss.getSheetByName(CASE_SHEET); if (!ws) { ws = ss.insertSheet(CASE_SHEET); ws.hideSheet(); } return ws; }
function replySheet_() { var ss = ss_(); var ws = ss.getSheetByName(REPLY_SHEET); if (!ws) { ws = ss.insertSheet(REPLY_SHEET); ws.hideSheet(); } return ws; }
function caseRows_() { var ws = caseSheet_(); var n = ws.getLastRow(); return n ? ws.getRange(1, 1, n, 2).getValues() : []; }
function findCase_(key) {
  if (!KEY_RE.test(String(key || ''))) return null;
  var rows = caseRows_();
  for (var i = 0; i < rows.length; i++) if (rows[i][0] === key) { try { return JSON.parse(rows[i][1]); } catch (err) { return null; } }
  return null;
}
function repliesFor_(keys) {
  var ws = replySheet_(), n = ws.getLastRow(), out = {};
  keys.forEach(function (k) { out[k] = []; });
  if (!n) return out;
  ws.getRange(1, 1, n, 5).getValues().forEach(function (r) { if (out[r[0]]) out[r[0]].push({ id: r[1], name: r[2], text: r[3], at: r[4] }); });
  return out;
}
function caseSave_(items, remove) {
  var ws = caseSheet_(), rows = caseRows_(), map = {}, keys = [];
  rows.forEach(function (r) { if (r[0]) map[r[0]] = r[1]; });
  remove = remove.filter(function (k) { return KEY_RE.test(String(k || '')); });
  remove.forEach(function (k) { delete map[k]; });
  items.forEach(function (it) {
    if (!it || !KEY_RE.test(String(it.key || ''))) return;
    var d = it.data || {};
    var json = JSON.stringify(d);
    while (json.length > 45000 && d.thread && d.thread.length) { d.thread.shift(); json = JSON.stringify(d); }
    map[it.key] = json; keys.push(it.key);
  });
  var out = Object.keys(map).map(function (k) { return [k, map[k]]; });
  ws.clear();
  if (out.length) ws.getRange(1, 1, out.length, 2).setNumberFormat('@').setValues(out);
  var replies = repliesFor_(keys.concat(remove));
  if (remove.length) try { pruneReplies_(remove); } catch (e) { /* 清不掉下次再清 */ }
  return { ok: true, cases: true, replies: replies, ver: 17 };
}
// 停止分享的個案：30 天前的留言清掉（最近的先留著，確定對方那邊已經收到）
function pruneReplies_(keys) {
  var ws = replySheet_(), n = ws.getLastRow();
  if (!n) return;
  var gone = {}, cut = new Date(Date.now() - 30 * 86400000).toISOString();
  keys.forEach(function (k) { gone[k] = 1; });
  var rows = ws.getRange(1, 1, n, 5).getValues();
  var keep = rows.filter(function (r) { return !(gone[r[0]] && String(r[4]) < cut); });
  if (keep.length === rows.length) return;
  ws.clear();
  if (keep.length) ws.getRange(1, 1, keep.length, 5).setNumberFormat('@').setValues(keep);
}
function caseGet_(key) {
  var d = findCase_(key);
  if (!d) return { ok: true, gone: true, cases: true };
  return { ok: true, cases: true, data: d, replies: repliesFor_([key])[key] };
}
function caseReply_(key, id, name, text) {
  text = String(text || '').trim().slice(0, 1000); name = String(name || '').trim().slice(0, 40); id = String(id || '').slice(0, 40);
  if (!text) return { ok: false, error: '留言是空的' };
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) id = Utilities.getUuid();
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (!findCase_(key)) return { ok: false, error: '這個個案已經停止分享' };
    var ws = replySheet_(), n = ws.getLastRow(), count = 0;
    if (n) {
      var rows = ws.getRange(1, 1, n, 2).getValues();
      for (var i = 0; i < rows.length; i++) { if (rows[i][0] === key) { count++; if (rows[i][1] === id) return { ok: true, dup: true }; } }
    }
    if (count >= 500) return { ok: false, error: '這一單的留言已經太多了，請改用其他方式聯絡' };
    // 先設成純文字再寫入，留言開頭是 = 也不會被當成公式
    ws.getRange(n + 1, 1, 1, 5).setNumberFormat('@').setValues([[key, id, name, text, new Date().toISOString()]]);
  } finally { lock.releaseLock(); }
  return { ok: true };
}
// 網頁上的留言表單呼叫這個（google.script.run）
function webReply(key, name, text) { return caseReply_(key, 'w' + Utilities.getUuid().replace(/-/g, ''), name, text); }

// ── 共享個案網頁的四種語言（預設是分享的人的介面語言，訪客可以在右下角換；選的語言記在這台裝置） ──
var PAGE_LANGS = ['zh', 'zh-CN', 'en', 'ja'], PAGE_HTML_LANGS = ['zh-Hant-TW', 'zh-Hans-CN', 'en', 'ja'], PAGE_LANG_NAMES = ['繁體中文', '简体中文', 'English', '日本語'];
var CASE_TX = {
  "找不到這個個案": ["找不到这个个案", "Case not found", "この案件が見つかりません"],
  "分享的人可能已經停止分享，或網址不完整。": ["分享的人可能已经停止分享，或网址不完整。", "The owner may have stopped sharing it, or the link is incomplete.", "共有をやめたか、URL が不完全な可能性があります。"],
  "共享個案": ["共享个案", "Shared case", "共有案件"],
  "共享的委託": ["共享的委托", "Shared commission", "共有された依頼"],
  "已結案": ["已结案", "Closed", "完了"],
  "目前進度：": ["目前进度：", "Current stage: ", "現在の進行状況："],
  "｜交稿日 ": ["｜交稿日 ", " | Due ", "｜納期 "],
  "金額 ": ["金额 ", "Amount ", "金額 "],
  "｜已付 ": ["｜已付 ", " | Paid ", "｜支払済み "],
  "階段日期": ["阶段日期", "Stage dates", "段階の日付"],
  "備註": ["备注", "Notes", "メモ"],
  "對話": ["对话", "Messages", "メッセージ"],
  "你": ["你", "You", "あなた"],
  "還沒有訊息。": ["还没有消息。", "No messages yet.", "まだメッセージはありません。"],
  "你的名字": ["你的名字", "Your name", "お名前"],
  "送出留言": ["送出留言", "Send message", "メッセージを送信"],
  "繪師委託帳本・共享個案頁　留言會在對方下次同步時收到": ["绘师委托账本・共享个案页　留言会在对方下次同步时收到", "ArtistLedger · Shared case page   Messages are delivered the next time the owner syncs", "絵師依頼帳・共有案件ページ　メッセージは相手が次に同期したときに届きます"],
  "送出中…": ["送出中…", "Sending…", "送信中…"],
  "已送出，對方下次同步時就會收到。重新整理頁面就能看到。": ["已送出，对方下次同步时就会收到。重新整理页面就能看到。", "Sent. The owner will get it on their next sync. Reload the page to see it.", "送信しました。相手が次に同期したときに届きます。ページを再読み込みすると表示されます。"],
  "送出失敗": ["送出失败", "Failed to send", "送信できませんでした"],
  "送出失敗，請稍後再試": ["送出失败，请稍后再试", "Failed to send. Please try again later.", "送信できませんでした。しばらくしてからもう一度お試しください。"],
  "留言是空的": ["留言是空的", "The message is empty", "メッセージが空です"],
  "這個個案已經停止分享": ["这个个案已经停止分享", "This case is no longer shared", "この案件は共有が終了しました"],
  "這一單的留言已經太多了，請改用其他方式聯絡": ["这一单的留言已经太多了，请改用其他方式联络", "This case has too many messages. Please contact the owner another way.", "この案件はメッセージが多すぎます。別の方法で連絡してください。"]
};
function pageCtx_(lang) { var i = PAGE_LANGS.indexOf(String(lang || '')); return { def: i < 0 ? 0 : i, T: [], A: [], S: {} }; }
function txs_(zh) { return [zh].concat(CASE_TX[zh] || [zh, zh, zh]); }
// 四種語言的 HTML（已跳脫）放進一個 span
function lt_(cx, arr) { cx.T.push(arr); return '<span data-al="' + (cx.T.length - 1) + '">' + arr[cx.def] + '</span>'; }
function t_(cx, zh) { return lt_(cx, txs_(zh).map(h_)); }
// 屬性（placeholder 等）四種語言
function la_(cx, name, arr) { cx.A.push(arr); return ' ' + name + '="' + h_(arr[cx.def]) + '" data-ala="' + name + ':' + (cx.A.length - 1) + '"'; }
function pageRt_(cx, title) {
  Object.keys(CASE_TX).forEach(function (k) { cx.S[k] = txs_(k); });
  var j = function (v) { return JSON.stringify(v).replace(/</g, '\\u003c'); };
  return '<script>(function(){var T=' + j(cx.T) + ',A=' + j(cx.A) + ',S=' + j(cx.S) + ',H=' + j(PAGE_HTML_LANGS) + ',D=' + cx.def + ',c=D,K="al-page-lang";'
    + 'try{var v=localStorage.getItem(K);if(v!==null&&H[+v])c=+v;}catch(e){}'
    + 'window.ALT=function(s){var r=S[s];return r?r[c]:s;};'
    + 'function ap(n){c=n;document.documentElement.lang=H[n];var i,e,q=document.querySelectorAll("[data-al]");for(i=0;i<q.length;i++){e=q[i];e.innerHTML=T[+e.getAttribute("data-al")][n];}'
    + 'q=document.querySelectorAll("[data-ala]");for(i=0;i<q.length;i++){e=q[i];e.getAttribute("data-ala").split(" ").forEach(function(p){var x=p.split(":");e.setAttribute(x[0],A[+x[1]][n]);});}'
    + 'var s=document.getElementById("al-lang");if(s)s.value=String(n);}'
    + 'window.ALSET=function(n){n=+n;try{localStorage.setItem(K,String(n));}catch(e){}ap(n);};'
    + 'if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",function(){ap(c);});else ap(c);})();</script>'
    + '<style>.al-lang{position:fixed;right:12px;bottom:12px;z-index:1000;display:flex;align-items:center;gap:4px;padding:4px 6px 4px 10px;border-radius:999px;background:rgba(255,255,255,.94);color:#333;border:1px solid rgba(0,0,0,.14);box-shadow:0 2px 10px rgba(0,0,0,.12);font:13px/1.2 system-ui,sans-serif}.al-lang select{border:0;background:transparent;color:inherit;font:inherit;padding:2px;margin:0;width:auto;cursor:pointer}</style>';
}
function pagePick_(cx) {
  return '<div class="al-lang"><span aria-hidden="true">🌐</span><select id="al-lang" aria-label="Language / 語言" onchange="ALSET(this.value)">'
    + PAGE_LANG_NAMES.map(function (n, i) { return '<option value="' + i + '"' + (i === cx.def ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></div>';
}
// 還沒建立的網頁：四種語言一起列出來
function pendingPage_(zh, cn, en, ja) {
  return '<div style="font-family:sans-serif;padding:40px 20px;text-align:center;line-height:1.9;color:#333">' + [zh, cn, en, ja].map(function (x) { return '<p style="margin:0 0 6px">' + h_(x) + '</p>'; }).join('') + '</div>';
}

function h_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function casePage_(key) {
  var d = findCase_(key);
  var css = '<style>body{margin:0;font-family:"Noto Sans TC","Microsoft JhengHei","PingFang TC",sans-serif;background:#F4F2EC;color:#26302E;line-height:1.6}'
    + '.wrap{max-width:720px;margin:0 auto;padding:20px 16px 60px}.card{background:#fff;border:1px solid #E2DED3;border-radius:14px;padding:18px 20px;margin-top:14px}'
    + 'h1{font-size:22px;margin:0}.sub{color:#6B746F;font-size:14px}.bar{display:flex;gap:4px;margin:12px 0 6px}.bar i{flex:1;height:8px;border-radius:4px;background:#E2DED3}.bar i.on{background:#2A6B60}'
    + '.st{display:flex;flex-wrap:wrap;gap:6px;font-size:13px}.st span{padding:2px 10px;border-radius:12px;background:#F1EEE7;color:#6B746F}.st span.on{background:#2A6B60;color:#fff}'
    + 'h2{font-size:16px;margin:0 0 8px;color:#2A6B60}.ms{display:flex;justify-content:space-between;border-bottom:1px solid #F1EEE7;padding:6px 0;font-size:14px}.ms.done{color:#8A918D;text-decoration:line-through}'
    + '.msg{margin:10px 0;max-width:85%}.msg .b{padding:9px 13px;border-radius:14px;background:#F1EEE7;white-space:pre-wrap;word-break:break-word}.msg.me{margin-left:auto}.msg.me .b{background:#2A6B60;color:#fff}.msg .n{font-size:12px;color:#8A918D;margin:0 4px 2px}'
    + 'textarea,input{width:100%;box-sizing:border-box;font:inherit;padding:9px 12px;border:1px solid #D5D0C4;border-radius:10px;margin-top:6px}button{margin-top:10px;font:inherit;background:#1E3F3B;color:#fff;border:0;border-radius:10px;padding:10px 20px}'
    + '.foot{margin-top:24px;text-align:center;font-size:12px;color:#8A918D}</style>';
  if (!d) { var nx = pageCtx_(''); return HtmlService.createHtmlOutput(pageRt_(nx) + css + '<div class="wrap"><div class="card"><h1>' + t_(nx, '找不到這個個案') + '</h1><p class="sub">' + t_(nx, '分享的人可能已經停止分享，或網址不完整。') + '</p></div></div>' + pagePick_(nx)).setTitle('共享個案 · Shared case').addMetaTag('viewport', 'width=device-width, initial-scale=1'); }
  var cx = pageCtx_(d.lang), ow = h_(d.owner || '');
  var stages = d.stages || [], idx = Number(d.stage) || 0;
  var html = '';
  html += css + '<div class="wrap"><div class="card"><div class="sub">' + (d.owner ? lt_(cx, [ow + ' 分享的委託', ow + ' 分享的委托', 'Commission shared by ' + ow, ow + ' さんが共有した依頼']) : t_(cx, '共享的委託')) + (d.code ? '｜' + h_(d.code) : '') + '</div><h1>' + h_(d.title) + '</h1>';
  html += '<div class="bar">' + stages.map(function (s, i) { return '<i class="' + (i <= idx ? 'on' : '') + '"></i>'; }).join('') + '</div>';
  html += '<div class="st">' + stages.map(function (s, i) { return '<span class="' + (i === idx ? 'on' : '') + '">' + h_(s) + '</span>'; }).join('') + '</div>';
  html += '<p class="sub" style="margin:10px 0 0">' + (d.closed ? t_(cx, '已結案') : t_(cx, '目前進度：') + h_(stages[idx] || '')) + (d.deadline ? t_(cx, '｜交稿日 ') + h_(d.deadline) : '') + '</p>';
  if (d.pay) html += '<p class="sub" style="margin:4px 0 0">' + t_(cx, '金額 ') + h_(d.pay.currency) + ' ' + Number(d.pay.price).toLocaleString() + t_(cx, '｜已付 ') + h_(d.pay.currency) + ' ' + Number(d.pay.paid).toLocaleString() + '</p>';
  html += '</div>';
  if (d.milestones && d.milestones.length) html += '<div class="card"><h2>' + t_(cx, '階段日期') + '</h2>' + d.milestones.map(function (m) { return '<div class="ms' + (m.done ? ' done' : '') + '"><span>' + h_(m.name) + '</span><span>' + h_(m.date) + '</span></div>'; }).join('') + '</div>';
  if (d.note) html += '<div class="card"><h2>' + t_(cx, '備註') + '</h2><div style="white-space:pre-wrap">' + h_(d.note) + '</div></div>';
  var seen = {}, msgs = [];
  (d.thread || []).forEach(function (m) { seen[m.id] = 1; msgs.push(m); });
  (repliesFor_([key])[key] || []).forEach(function (m) { if (!seen[m.id]) { m.who = 'guest'; msgs.push(m); } });
  msgs.sort(function (a, b) { return String(a.at) < String(b.at) ? -1 : 1; });
  html += '<div class="card"><h2>' + t_(cx, '對話') + '</h2>' + (msgs.length ? msgs.map(function (m) {
    return '<div class="msg' + (m.who === 'owner' ? '' : ' me') + '"><div class="n">' + (m.name ? h_(m.name) : m.who === 'owner' ? ow : t_(cx, '你')) + '・' + h_(String(m.at || '').slice(0, 16).replace('T', ' ')) + '</div><div class="b">' + h_(m.text) + '</div></div>';
  }).join('') : '<p class="sub">' + t_(cx, '還沒有訊息。') + '</p>');
  html += '<form id="f"><input id="nm" maxlength="40"' + la_(cx, 'placeholder', txs_('你的名字')) + '><textarea id="tx" rows="3" maxlength="1000"' + la_(cx, 'placeholder', d.owner ? ['留言給' + d.owner, '留言给' + d.owner, 'Message to ' + d.owner, d.owner + ' さんへのメッセージ'] : ['留言給對方', '留言给对方', 'Write a message', 'メッセージを書く']) + ' required></textarea><button id="bt">' + t_(cx, '送出留言') + '</button><p id="msg" class="sub"></p></form></div>';
  html += '<div class="foot">' + t_(cx, '繪師委託帳本・共享個案頁　留言會在對方下次同步時收到') + '</div></div>' + pagePick_(cx);
  html += '<script>var K=' + JSON.stringify(key) + ';try{document.getElementById("nm").value=localStorage.getItem("al-name")||""}catch(e){}'
    + 'document.getElementById("f").onsubmit=function(ev){ev.preventDefault();var n=document.getElementById("nm").value,t=document.getElementById("tx").value.trim();if(!t)return;'
    + 'try{localStorage.setItem("al-name",n)}catch(e){}document.getElementById("bt").disabled=true;document.getElementById("msg").textContent=ALT("送出中…");'
    + 'google.script.run.withSuccessHandler(function(r){if(r&&r.ok){document.getElementById("tx").value="";document.getElementById("msg").textContent=ALT("已送出，對方下次同步時就會收到。重新整理頁面就能看到。")}else{document.getElementById("msg").textContent=ALT((r&&r.error)||"送出失敗")}document.getElementById("bt").disabled=false})'
    + '.withFailureHandler(function(){document.getElementById("msg").textContent=ALT("送出失敗，請稍後再試");document.getElementById("bt").disabled=false}).webReply(K,n,t)};</script>';
  return HtmlService.createHtmlOutput(pageRt_(cx) + html).setTitle(d.title ? d.title + '｜' + txs_('共享個案')[cx.def] : txs_('共享個案')[cx.def]).addMetaTag('viewport', 'width=device-width, initial-scale=1');
}


// ───────── 備份到 Google 雲端硬碟 ─────────
// 檔案放在「我的雲端硬碟 › ArtistLedger 備份」，資料夾結構和電腦上的備份一樣。
// 大檔（PSD 等）由程式切成小段，這裡用雲端硬碟的「可續傳上傳」一段一段接起來。
// 第一次使用：在 Apps Script 上方選「setupDriveBackup」按「執行」，允許存取雲端硬碟，再重新部署新版本。
var BACKUP_ROOT = 'ArtistLedger 備份';
function setupDriveBackup() {
  Logger.log('同步用試算表：' + ss_().getUrl());
  var root = backupRoot_();
  DriveApp.getRootFolder(); // 讓 Google 要求雲端硬碟權限
  UrlFetchApp.getRequest('https://www.googleapis.com/drive/v3/about'); // 讓 Google 要求連線權限
  Logger.log('雲端硬碟備份已就緒：' + root.getUrl());
}
function backupRoot_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('backupRoot');
  if (id) {
    try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* 被刪掉了就重建 */ }
  }
  var it = DriveApp.getRootFolder().getFoldersByName(BACKUP_ROOT);
  var root = it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(BACKUP_ROOT);
  props.setProperty('backupRoot', root.getId());
  return root;
}
function safePath_(p) {
  var parts = String(p || '').replace(/\\/g, '/').split('/').filter(function (x) { return x && x !== '.' && x !== '..'; });
  if (!parts.length) throw new Error('檔案路徑不正確');
  return parts;
}
function folderFor_(parts, create) {
  var f = backupRoot_();
  for (var i = 0; i < parts.length - 1; i++) {
    var it = f.getFoldersByName(parts[i]);
    if (it.hasNext()) f = it.next();
    else if (create) f = f.createFolder(parts[i]);
    else return null;
  }
  return f;
}
function driveApi_(method, url, opts) {
  opts = opts || {};
  var o = { method: method, muteHttpExceptions: true, headers: Object.assign({ Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, opts.headers || {}) };
  if (opts.payload != null) o.payload = opts.payload;
  if (opts.contentType) o.contentType = opts.contentType;
  return UrlFetchApp.fetch(url, o);
}
function drive_(body) {
  var a = body.action;
  if (a === 'driveInfo') { var r = backupRoot_(); return { ok: true, drive: 1, url: r.getUrl(), name: r.getName() }; }
  if (a === 'driveBegin') {
    var parts = safePath_(body.path);
    var folder = folderFor_(parts, true);
    var name = parts[parts.length - 1];
    var id = body.id || '';
    if (id) { // 確認舊檔還在而且在同一個資料夾
      try { var old = DriveApp.getFileById(id); if (old.isTrashed()) id = ''; } catch (e) { id = ''; }
    }
    if (!id) { var it = folder.getFilesByName(name); if (it.hasNext()) id = it.next().getId(); }
    var meta = id ? {} : { name: name, parents: [folder.getId()] };
    if (body.mtime) meta.modifiedTime = new Date(Number(body.mtime)).toISOString();
    var url = id ? 'https://www.googleapis.com/upload/drive/v3/files/' + id + '?uploadType=resumable'
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable';
    var res = driveApi_(id ? 'patch' : 'post', url, {
      contentType: 'application/json; charset=UTF-8', payload: JSON.stringify(meta),
      headers: { 'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': String(Number(body.size) || 0) }
    });
    var loc = res.getHeaders().Location || res.getHeaders().location;
    if (res.getResponseCode() >= 300 || !loc) throw new Error('雲端硬碟拒絕上傳（' + res.getResponseCode() + '）：' + res.getContentText().slice(0, 200));
    if (!(Number(body.size) > 0)) { // 空檔案：直接結束
      var r0 = UrlFetchApp.fetch(loc, { method: 'put', payload: '', muteHttpExceptions: true });
      return { ok: true, done: true, id: JSON.parse(r0.getContentText() || '{}').id || id };
    }
    return { ok: true, session: loc };
  }
  if (a === 'driveChunk') {
    if (!/^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files/.test(String(body.session || ''))) throw new Error('上傳網址不正確');
    var bytes = Utilities.base64Decode(String(body.data || ''));
    var start = Number(body.offset) || 0, total = Number(body.total) || 0;
    var res2 = UrlFetchApp.fetch(body.session, {
      method: 'put', contentType: 'application/octet-stream', payload: bytes, muteHttpExceptions: true,
      headers: { 'Content-Range': 'bytes ' + start + '-' + (start + bytes.length - 1) + '/' + total }
    });
    var code = res2.getResponseCode();
    if (code === 308) return { ok: true, done: false };
    if (code === 200 || code === 201) return { ok: true, done: true, id: JSON.parse(res2.getContentText()).id };
    throw new Error('上傳中斷（' + code + '）：' + res2.getContentText().slice(0, 200));
  }
  if (a === 'driveList') { // 還原用：列出備份資料夾裡所有檔案
    var list = [];
    var walk = function (f, pre) {
      var fi = f.getFiles();
      while (fi.hasNext()) { var x = fi.next(); list.push({ path: pre + x.getName(), id: x.getId(), size: x.getSize() }); }
      var fo = f.getFolders();
      while (fo.hasNext()) { var y = fo.next(); walk(y, pre + y.getName() + '/'); }
    };
    walk(backupRoot_(), '');
    return { ok: true, files: list };
  }
  if (a === 'driveGet') { // 還原用：一次取回一段（base64）
    var f2 = DriveApp.getFileById(String(body.id));
    // 只允許讀備份資料夾裡的檔案
    var root = backupRoot_().getId(), cur = f2, inside = false;
    for (var k = 0; k < 30 && cur && !inside; k++) {
      var ps = cur.getParents();
      cur = ps.hasNext() ? ps.next() : null;
      if (cur && cur.getId() === root) inside = true;
    }
    if (!inside) throw new Error('只能讀取備份資料夾裡的檔案');
    var from = Number(body.offset) || 0, len = Number(body.length) || 0;
    var r3 = driveApi_('get', 'https://www.googleapis.com/drive/v3/files/' + f2.getId() + '?alt=media', { headers: { Range: 'bytes=' + from + '-' + (from + len - 1) } });
    if (r3.getResponseCode() >= 300) throw new Error('讀取失敗（' + r3.getResponseCode() + '）');
    return { ok: true, data: Utilities.base64Encode(r3.getContent()) };
  }
  if (a === 'driveTrash') { // 刪掉本機已經清掉的舊快照（只限備份資料夾 snapshots 裡 db-日期.json／dbc-日期.json）
    var snapDir = folderFor_(['snapshots', 'x'], false), n = 0;
    var names = [].concat(body.names || []);
    for (var t = 0; snapDir && t < names.length && t < 500; t++) {
      var nm = String(names[t]);
      if (!/^dbc?-\d{4}-\d{2}-\d{2}\.json$/.test(nm)) continue;
      var fi2 = snapDir.getFilesByName(nm);
      while (fi2.hasNext()) { fi2.next().setTrashed(true); n++; }
    }
    // 第 17 版起：電腦上已經刪掉的附件（只限備份資料夾 files 裡），一次最多 200 個；done 回報處理完的路徑
    var paths = [].concat(body.paths || []), done = [];
    for (var q = 0; q < paths.length && q < 200; q++) {
      var ps = safePath_(paths[q]);
      if (ps[0] !== 'files' || ps.length < 3) continue;
      var pf = folderFor_(ps, false), it3 = pf && pf.getFilesByName(ps[ps.length - 1]);
      while (it3 && it3.hasNext()) { it3.next().setTrashed(true); n++; }
      done.push(String(paths[q]));
    }
    return { ok: true, trashed: n, done: done };
  }
  if (a === 'drivePhoneTrim') { // 手機備份只留最近幾份（檔名有日期），其餘移到雲端硬碟垃圾桶（30 天內還能救回）
    var ph = folderFor_(['手機備份', 'x'], false), all = [], cutN = Math.max(3, Number(body.keep) || 5);
    if (ph) { var pi = ph.getFiles(); while (pi.hasNext()) { var pp = pi.next(); if (/手機備份-\d{4}-\d{2}-\d{2}\.json$/.test(pp.getName())) all.push(pp); } }
    all.sort(function (x, y) { return x.getName() < y.getName() ? 1 : -1; });
    all.slice(cutN).forEach(function (x) { x.setTrashed(true); });
    return { ok: true, trashed: Math.max(0, all.length - cutN) };
  }
  throw new Error('不認得的動作');
}


// ───────── 「我的設定」網頁 ─────────
// 設定圖放在「我的雲端硬碟 › ArtistLedger 公開設定圖」，設成「知道連結的人都能檢視」；網頁內容存在隱藏工作表。
// 網址是這個腳本的 /exec 網址加上 ?oc=1。
var OC_FOLDER = 'ArtistLedger 公開設定圖';
var OC_SHEET = '_設定網頁';
// 委託者的設定網頁（?oc=1）和繪師的作品集網頁（?oc=2）分開存
function ocSheetName_(slot) { return slot === 'artist' ? '_作品集網頁' : OC_SHEET; }
function ocFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('ocFolder');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* 重建 */ } }
  var it = DriveApp.getRootFolder().getFoldersByName(OC_FOLDER);
  var folder = it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(OC_FOLDER);
  props.setProperty('ocFolder', folder.getId());
  return folder;
}
function ocImage_(body) {
  var name = String(body.key || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 80);
  if (!name) throw new Error('圖片名稱不正確');
  var mime = /^image\/(png|jpeg|gif|webp)$/.test(String(body.mime)) ? String(body.mime) : 'image/jpeg';
  var blob = Utilities.newBlob(Utilities.base64Decode(String(body.data || '')), mime, name);
  var folder = ocFolder_();
  var it = folder.getFilesByName(name);
  var file = it.hasNext() ? it.next() : null;
  if (!file) file = folder.createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); }
  catch (e) { throw new Error('雲端硬碟不允許把圖片設成公開（公司或學校帳號可能有限制）：' + e.message); }
  return { ok: true, id: file.getId(), url: 'https://lh3.googleusercontent.com/d/' + file.getId() };
}
function ocPage_(body) {
  var ss = ss_();
  var name = ocSheetName_(body.slot);
  var ws = ss.getSheetByName(name) || ss.insertSheet(name);
  var html = String(body.html || '');
  // 第 12 版起上限 20MB（GIF 動圖要原檔放進網頁才會動）
  if (html.length > 21000000) throw new Error('網頁太大');
  var rows = [[String(body.title || '我的設定').slice(0, 100)]];
  for (var i = 0; i < html.length; i += 40000) rows.push([html.substr(i, 40000)]);
  ws.clear();
  ws.getRange(1, 1, rows.length, 1).setNumberFormat('@').setValues(rows);
  ws.hideSheet();
  return { ok: true, page: 1 };
}
// 縮網址：只縮這個腳本自己的網址（公開排單頁、設定網頁、作品集網頁）
function shorten_(url, custom) {
  url = String(url || '');
  var base = ScriptApp.getService().getUrl() || '';
  var mine = /^https:\/\/script\.google\.com\/(a\/[^\/]+\/)?macros\/s\/[A-Za-z0-9_-]+\/exec(\?[A-Za-z0-9=&_.-]*)?$/.test(url);
  if (!mine && !(base && url.indexOf(base.replace(/\?.*$/, '')) === 0)) return { ok: false, error: '只能縮這個腳本的網址' };
  // 自訂名稱（第 13 版起）：只用 is.gd，名字被用走就回報
  if (custom) {
    custom = String(custom);
    if (!/^[A-Za-z0-9_]{5,30}$/.test(custom)) return { ok: false, error: '自訂名稱要 5–30 個英文字母、數字或底線' };
    try {
      var rc = UrlFetchApp.fetch('https://is.gd/create.php?format=json&url=' + encodeURIComponent(url) + '&shorturl=' + encodeURIComponent(custom), { muteHttpExceptions: true });
      var jc = JSON.parse(rc.getContentText());
      if (jc && jc.shorturl) return { ok: true, short: jc.shorturl };
      var msg = String((jc && jc.errormessage) || '');
      return { ok: false, error: /already exists|taken|in use/i.test(msg) ? '這個名字已經有人用了，換一個試試' : '這個名字不能用：' + msg };
    } catch (e) { return { ok: false, error: '縮網址服務暫時連不上，請稍後再試' }; }
  }
  try {
    var r = UrlFetchApp.fetch('https://is.gd/create.php?format=json&url=' + encodeURIComponent(url), { muteHttpExceptions: true });
    var j = JSON.parse(r.getContentText());
    if (j && j.shorturl) return { ok: true, short: j.shorturl };
  } catch (e) { /* 換下一個 */ }
  try {
    var t = UrlFetchApp.fetch('https://tinyurl.com/api-create.php?url=' + encodeURIComponent(url), { muteHttpExceptions: true });
    var s = String(t.getContentText() || '').trim();
    if (t.getResponseCode() === 200 && /^https:\/\/tinyurl\.com\/[A-Za-z0-9]+$/.test(s)) return { ok: true, short: s };
  } catch (e) { /* 都失敗 */ }
  return { ok: false, error: '縮網址服務暫時連不上，請稍後再試' };
}

// 臺灣銀行牌告匯率（第 13 版起；手機網頁版不能直接抓，由腳本代抓）
function rates_() {
  try {
    var r = UrlFetchApp.fetch('https://rate.bot.com.tw/xrt/fltxt/0/day', { muteHttpExceptions: true });
    var out = {};
    String(r.getContentText('UTF-8') || '').split(/\r?\n/).forEach(function (line) {
      var t = line.trim().split(/\s+/), code = String(t[0] || '').replace(/[^A-Z]/g, ''), b = t.indexOf('本行買入'), s = t.indexOf('本行賣出');
      if (!/^[A-Z]{3}$/.test(code) || b < 0 || s < 0) return;
      var n = function (v) { var x = Number(v); return x > 0 ? x : 0; };
      out[code] = { cashBuy: n(t[b + 1]), spotBuy: n(t[b + 2]), cashSell: n(t[s + 1]), spotSell: n(t[s + 2]) };
    });
    if (!out.USD) return { ok: false, error: '臺灣銀行匯率暫時抓不到' };
    var cd = String((r.getHeaders() || {})['Content-Disposition'] || ''), m = cd.match(/@(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/);
    return { ok: true, rates: out, at: m ? m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] : Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm') };
  } catch (e) { return { ok: false, error: '臺灣銀行匯率暫時抓不到' }; }
}

// raw=1：給繪師委託帳本匯入名片代碼時取圖（網頁本來就公開，只是改成 JSON 讓程式讀得到）
// 短代碼：查縮網址指向哪個設定網頁（手機網頁版不能自己查）
function expand_(url) {
  url = String(url || '');
  if (!/^https:\/\/(is\.gd\/[A-Za-z0-9_]+|tinyurl\.com\/[A-Za-z0-9]+)$/.test(url)) return { ok: false, error: '只能查 is.gd 或 tinyurl 的縮網址' };
  try {
    var r = UrlFetchApp.fetch(url, { followRedirects: false, muteHttpExceptions: true });
    var h = r.getHeaders() || {}, loc = String(h.Location || h.location || '');
    if (/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec\?oc=[12]$/.test(loc)) return { ok: true, long: loc };
  } catch (e) { /* 失敗 */ }
  return { ok: false, error: '找不到縮網址指向的網頁' };
}
function ocServe_(slot, raw) {
  var ws = ss_().getSheetByName(ocSheetName_(slot));
  if (raw) {
    if (!ws || ws.getLastRow() < 2) return out_({ ok: false, error: '網頁還沒有發布' });
    return out_({ ok: true, html: ws.getRange(2, 1, ws.getLastRow() - 1, 1).getValues().map(function (r) { return r[0]; }).join('') });
  }
  var html = pendingPage_('網頁還沒有發布。', '网页还没有发布。', 'This page hasn’t been published yet.', 'このページはまだ公開されていません。'), title = '我的設定';
  if (ws && ws.getLastRow() > 1) {
    title = ws.getRange(1, 1).getValue() || title;
    html = ws.getRange(2, 1, ws.getLastRow() - 1, 1).getValues().map(function (r) { return r[0]; }).join('');
  }
  return HtmlService.createHtmlOutput(html).setTitle(title).addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
// ===== 繪師委託帳本同步腳本 v17 到這裡結束（貼上後最後一行要是這一行） =====
