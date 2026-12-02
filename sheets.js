(function () {
'use strict';
// 產生要同步到 Google 表格、或匯出 Excel 的表格內容（電腦版與手機版共用）
const M = typeof module !== 'undefined' && module.exports ? require('./model') : window.Model;
const I18N = typeof module !== 'undefined' && module.exports ? require('./i18n') : window.I18N;
// 英文介面：欄名和程式填的固定字換成英文（工作表名稱不變，才不會在試算表裡多出新分頁）
const FIXED = new Set(['準備中', '製作中', '已交付', '已收稿', '保密委託', '未定', '結案', '無', '已收', '未收', '已付', '未付', '委託']);
function localize(sh) {
  if (!I18N || !I18N.on()) return sh;
  const cell = (v) => (typeof v === 'string' && (FIXED.has(v) || /^有（\d+）$/.test(v)) ? I18N.L(v) : v);
  return Object.assign({}, sh, { header: sh.header.map((h) => I18N.L(h)), title: sh.title ? I18N.L(sh.title).replace(' ’s', '’s') : sh.title, rows: sh.rows.map((r) => r.map(cell)) });
}

function mask(name) {
  const s = String(name || '');
  if (s.length <= 1) return s + '○';
  return s[0] + '○'.repeat(Math.min(3, s.length - 1));
}

function publicSheet(db, now) {
  const set = db.settings;
  const GROUP = { prep: '準備中', work: '製作中', done: '已交付' };
  const order = { prep: 1, work: 0, done: 2 };
  const rows = db.commissions
    .filter((c) => !c.closed && c.publicMode !== 'hidden')
    .map((c) => ({ c, st: M.stageOf(db, c) }))
    .sort((a, b) => (order[a.st.group] - order[b.st.group]) || (a.c.deadline || '9999').localeCompare(b.c.deadline || '9999'))
    .map(({ c, st }) => {
      const nick = M.clientName(db, c.clientId, true);
      const who = c.publicMode === 'anon' ? '保密委託' : (set.sync.maskNames ? mask(nick) : nick);
      return [
        GROUP[st.group] || '製作中',
        who,
        c.publicMode === 'anon' ? (c.type || '委託') : (c.title || c.type),
        st.done ? '已交付' : st.name,
        st.done ? '已交付' : (c.deadline || '未定'),
        c.publicNote || ''
      ];
    });
  const title = `${set.artistName || '繪師'} 的委託排單｜${set.sync.statusText || ''}`.replace(/｜$/, '');
  return {
    name: '公開排單表',
    title,
    header: ['狀態', '委託人', '項目', '進度', '預計交付', '備註'],
    rows,
    updated: stamp(now)
  };
}

function internalSheet(db, now) {
  const rows = db.commissions
    .slice()
    .sort((a, b) => (a.closed - b.closed) || (a.deadline || '9999').localeCompare(b.deadline || '9999'))
    .map((c) => {
      const cl = db.clients.find((x) => x.id === c.clientId) || {};
      const left = M.isWorking(db, c) ? M.daysLeft(c.deadline, now) : null;
      return [
        c.code, cl.name || '', cl.nickname || '', c.title, c.type,
        c.closed ? '結案' : M.stageOf(db, c).name,
        c.startDate, c.deadline, left === null ? '' : left,
        M.totalDue(c), M.paidTotal(c), M.unpaid(c),
        `${M.countedRevisions(c)} / ${c.freeRevisions}`,
        c.sourceFiles.length ? `有（${c.sourceFiles.length}）` : '無',
        c.license || ''
      ];
    });
  return {
    name: '內部進度總表',
    header: ['編號', '委託人', '暱稱', '項目', '類型', '進度', '接單日', '死線', '剩餘天數', '報價', '已收', '未收', '修改次數', '繪圖原檔', '授權'],
    rows,
    updated: stamp(now)
  };
}

function paymentSheet(db, now) {
  const rows = [];
  for (const c of db.commissions) {
    for (const p of c.payments) {
      rows.push([p.date || '', c.code, M.clientName(db, c.clientId), c.title, p.label, Number(p.amount) || 0, p.method || '',
        p.source || '', M.accountLabel(db, p.account), p.payer || '', p.status === 'paid' ? '已收' : '未收', p.note || '']);
    }
  }
  rows.sort((a, b) => String(b[0]).localeCompare(String(a[0])));
  return { name: '收款明細', header: ['日期', '編號', '委託人', '項目', '款項', '金額', '方式', '款項來源', '收款帳戶', '付款人／後五碼', '狀態', '備註'], rows, updated: stamp(now) };
}

function clientSheet(db, now) {
  const rows = db.clients.map((cl) => {
    const cs = db.commissions.filter((c) => c.clientId === cl.id);
    const primary = cl.contacts.find((x) => x.primary) || cl.contacts[0];
    return [
      cl.name, cl.nickname,
      cl.socials.map((s) => `${s.platform} ${s.url}`).join('\n'),
      primary ? `${primary.type}：${primary.value}` : '',
      cl.tags.join('、'), cs.length,
      cs.reduce((a, c) => a + M.totalDue(c), 0),
      cl.group === 'friend' ? '同好' : '委託人'
    ];
  });
  return { name: '委託人名冊', header: ['姓名', '暱稱', '社群', '主要聯繫', '標籤', '委託件數', '累計金額', '名冊'], rows, updated: stamp(now) };
}

function stamp(now) {
  const d = now || new Date();
  return `${M.fmtDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// 委託者帳：表名、欄名換成委託者用詞，拿掉繪圖原檔欄；同步到試算表時表名加上「委託者｜」避免和繪師帳重疊
function forBook(db, sh, prefix) {
  if (db.book !== 'client') return sh;
  const drop = sh.header.indexOf('繪圖原檔');
  const keep = (row) => row.filter((x, i) => i !== drop);
  const word = (v) => (v === '已收' ? '已付' : v === '未收' ? '未付' : v);
  return Object.assign({}, sh, {
    name: (prefix ? '委託者｜' : '') + M.swapTerms(sh.name, 'client'),
    title: sh.title ? M.swapTerms(sh.title, 'client') : sh.title,
    header: keep(sh.header.map((h) => M.swapTerms(h, 'client'))),
    rows: sh.rows.map((r) => keep(r).map(word))
  });
}

// 依同步設定挑出工作表
function syncSheets(db, now) {
  const on = db.settings.sync.sheets;
  const client = db.book === 'client';
  const out = [];
  if (on.public && !client) out.push(publicSheet(db, now));
  if (on.internal) out.push(internalSheet(db, now));
  if (on.payments) out.push(paymentSheet(db, now));
  if (on.clients) out.push(clientSheet(db, now));
  return out.map((sh) => localize(forBook(db, sh, true)));
}

function allSheets(db, now) {
  const list = [internalSheet(db, now), paymentSheet(db, now), clientSheet(db, now)];
  if (db.book !== 'client') list.push(publicSheet(db, now));
  return list.map((sh) => localize(forBook(db, sh, false)));
}
function csvSheet(db, now) { return localize(forBook(db, internalSheet(db, now), false)); }

// 同步失敗時，把錯誤訊息翻成「可能原因」和「怎麼處理」。transient=true 代表多半是暫時的，稍後自動重試就好
function explainSyncError(msg) {
  const m = String(msg || '');
  const R = (cause, fix, transient) => ({ cause, fix, transient: !!transient });
  if (/getSheetByName|getRange|insertSheet|getUrl|of null|getActiveSpreadsheet/i.test(m)) return R('Apps Script 腳本沒有連到試算表：通常是在 script.google.com 另外建立了獨立的腳本，而不是從試算表的「擴充功能 › Apps Script」打開的。', '新版腳本會自動處理：到「Google 表格同步」按「複製同步腳本」，在 Apps Script 全部貼上取代並儲存；在上方函式選單選「setupDriveBackup」按「執行」並允許權限（會自動建立一份「繪師委託帳本（同步）」試算表）；最後到「部署 › 管理部署作業 › 編輯 › 版本：新版本」重新部署。');
  if (/同步密碼|token/i.test(m)) return R('工具裡的同步密碼和 Apps Script 裡的不一樣（常見於重新複製過腳本、或換了一台電腦）。', '到「Google 表格同步」按「複製同步腳本」，在 Apps Script 全部貼上取代，再用「部署 › 管理部署作業 › 編輯 › 版本：新版本」重新部署。');
  if (/不是 JSON|exec|存取權|HTML|<!DOCTYPE/i.test(m)) return R('Google 回傳的是網頁而不是同步結果：網址不是 /exec 結尾、部署的存取權不是「所有人」，或 Google 暫時忙線。', '先等幾分鐘看會不會自己好；一直失敗的話，到 Apps Script 的「部署 › 管理部署作業」確認「誰可以存取：所有人」，並複製「網頁應用程式」網址貼回工具。');
  if (/lock|鎖|timed? ?out|逾時|timeout|同時|too many|Service invoked|頻繁|503|502|500|Internal|暫時|unavailable/i.test(m)) return R('Google 那邊暫時忙線，或電腦與手機同步剛好同時在寫同一份試算表。', '不用處理，工具會自動再試。資料都還在這台電腦裡，不會遺失。', true);
  if (/ENOTFOUND|ECONN|ETIMEDOUT|ERR_|network|網路|fetch|getaddrinfo|INTERNET/i.test(m)) return R('這台電腦現在連不上網路，或網路被防火牆擋住。', '網路恢復後會自動再試。資料都還在這台電腦裡，不會遺失。', true);
  if (/權限|permission|authoriz|授權|Exception: You do not have/i.test(m)) return R('Apps Script 還沒取得存取試算表的權限，或授權已經失效。', '打開 Apps Script，在上方函式選單選任一個函式按「執行」，照畫面按「允許」；再到「部署 › 管理部署作業 › 編輯 › 版本：新版本」重新部署。');
  if (/找不到|deleted|not found|404/i.test(m)) return R('對應的 Google 試算表或 Apps Script 部署已經被刪除或停用。', '到「Google 表格同步」重新跑一次設定步驟，建立新的試算表和部署。');
  if (/Apps Script 網址|還沒有填/.test(m)) return R('還沒有填同步網址。', '到「Google 表格同步」照步驟設定。');
  return R('Google 回傳了錯誤，原因不明。', '先按「更新工作表」再試一次；一直失敗的話，把上面的錯誤訊息截圖給開發者。');
}

// 要重新貼上新版腳本才會好的錯誤（沒綁定試算表、密碼不同）
const needsScriptUpdate = (msg) => /getSheetByName|getRange|insertSheet|getUrl|of null|getActiveSpreadsheet|同步密碼/i.test(String(msg || ''));
const API = { explainSyncError, needsScriptUpdate, localize, publicSheet, internalSheet, paymentSheet, clientSheet, syncSheets, allSheets, csvSheet, mask };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else window.Sheets = API;
})();
