(function () {
'use strict';
// 可分享的資料卡：「名片代碼」編碼／解碼（主程式、手機版、測試共用，不依賴 Electron）
// 代碼只放文字資料，不放圖片、不放完整帳號；對方貼上後會變成名冊裡的一張資料卡。

const PREFIX = 'ALCARD2-';
const STATUS = ['開放接單', '暫停接單', '只接熟客'];
// 頭像：只放裁切好的小圖（約 64px），不放原圖
const okAvatar = (a) => (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]{20,8000}$/.test(String(a || '')) ? String(a) : '');
const LIM = { short: 60, mid: 200, long: 1500, list: 12 };

const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, n);
const okUrl = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href.slice(0, 400) : ''; } catch (e) { return ''; } };

function emptyProfile() {
  return { nickname: '', intro: '', openStatus: '', types: [], queueUrl: '', priceUrl: '', terms: '', socials: [], contacts: [], replyTime: '', payMethods: [], showTypes: true, tags: [] };
}

// 只留下允許的欄位，長度與數量都有上限
function clean(p, role) {
  p = p || {};
  const out = {
    role: role === 'client' ? 'client' : 'artist',
    nickname: str(p.nickname, LIM.short),
    intro: str(p.intro, LIM.mid),
    replyTime: str(p.replyTime, LIM.short),
    socials: (Array.isArray(p.socials) ? p.socials : []).slice(0, LIM.list).map((s) => ({ platform: str(s && s.platform, 20), url: okUrl(s && s.url) })).filter((s) => s.url),
    contacts: (Array.isArray(p.contacts) ? p.contacts : []).slice(0, LIM.list).map((c) => ({ type: str(c && c.type, 20), value: str(c && c.value, LIM.short) })).filter((c) => c.value)
  };
  // 我的設定：只放文字和已經公開的圖片網址（Google 雲端硬碟），不放圖片本身
  const ocUrl = okUrl(p.ocUrl);
  if (ocUrl) out.ocUrl = ocUrl;
  const av = okAvatar(p.avatar);
  if (av) out.avatar = av;
  const oc = (Array.isArray(p.ocCard) ? p.ocCard : []).slice(0, 5).map((s) => ({
    name: str(s && s.name, 40),
    img: okUrl(s && s.img).startsWith('https://') ? okUrl(s.img) : '',
    extras: (Array.isArray(s && s.extras) ? s.extras : []).slice(0, 8).map((x) => (x && x.img ? { img: okUrl(x.img).startsWith('https://') ? okUrl(x.img) : '', text: str(x.text, 100) } : { text: str(x && x.text, 400) })).filter((x) => x.img || x.text)
  })).filter((s) => s.name || s.img || s.extras.length);
  if (oc.length) out.ocCard = oc;
  if (out.role === 'artist') {
    Object.assign(out, {
      openStatus: ['開放接單', '暫停接單', '只接熟客'].includes(p.openStatus) ? p.openStatus : '',
      types: (Array.isArray(p.types) ? p.types : []).slice(0, LIM.list).map((t) => str(t, 30)).filter(Boolean),
      queueUrl: okUrl(p.queueUrl), priceUrl: okUrl(p.priceUrl),
      terms: str(p.terms, LIM.long),
      // 收款方式只寫名稱（例：郵局轉帳、VGen），完整帳號請私下給
      payMethods: (Array.isArray(p.payMethods) ? p.payMethods : []).slice(0, LIM.list).map((m) => str(m, 40)).filter(Boolean),
      // 繪師自己的風格 TAG（例：厚塗、日系）
      tags: (Array.isArray(p.tags) ? p.tags : []).slice(0, 20).map((t) => str(t, 24).replace(/^#+/, '')).filter(Boolean)
    });
  }
  return out;
}

// base64url（支援中文）
function b64enc(s) {
  const bytes = new TextEncoder().encode(s); let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return (typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64dec(s) {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = typeof atob === 'function' ? atob(b) : Buffer.from(b, 'base64').toString('binary');
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

// 第 2 版：短欄位名、省略空白欄位、網址去掉 https://，代碼大約短一半
const shortUrl = (u) => String(u || '').replace(/^https:\/\//, '');
const longUrl = (u) => (u ? (/^https?:\/\//.test(u) ? u : 'https://' + u) : '');
const GAS_RE = /^https:\/\/script\.google\.com\/macros\/s\/([A-Za-z0-9_-]+)\/exec\?oc=([12])$/;
function pack(p) {
  const o = { r: p.role === 'client' ? 'c' : 'a', n: p.nickname };
  if (p.intro) o.i = p.intro;
  if (p.replyTime) o.rt = p.replyTime;
  if (p.socials.length) o.s = p.socials.map((x) => [x.platform, shortUrl(x.url)]);
  if (p.contacts.length) o.c = p.contacts.map((x) => [x.type, x.value]);
  if (p.ocUrl) { const m = p.ocUrl.match(GAS_RE); o.u = m ? `g${m[2]}${m[1]}` : shortUrl(p.ocUrl); }
  if (p.ocCard && p.ocCard.length) o.oc = p.ocCard.map((x) => [x.name, ...x.extras.filter((e) => !e.img).map((e) => e.text)]);
  if (p.avatar) { const m = p.avatar.match(/^data:image\/(webp|jpeg|png);base64,(.+)$/); o.a = m[1][0] + m[2]; }
  if (p.role === 'artist') {
    if (p.openStatus) o.o = STATUS.indexOf(p.openStatus);
    if (p.types && p.types.length) o.t = p.types;
    if (p.queueUrl) o.q = shortUrl(p.queueUrl);
    if (p.priceUrl) o.p = shortUrl(p.priceUrl);
    if (p.terms) o.te = p.terms;
    if (p.payMethods && p.payMethods.length) o.pm = p.payMethods;
    if (p.tags && p.tags.length) o.tg = p.tags;
  }
  return o;
}
function unpack(o) {
  const A = (v) => (Array.isArray(v) ? v : []);
  let ocUrl = '';
  if (typeof o.u === 'string') { const g = o.u.match(/^g([12])([A-Za-z0-9_-]+)$/); ocUrl = g ? `https://script.google.com/macros/s/${g[2]}/exec?oc=${g[1]}` : longUrl(o.u); }
  const av = typeof o.a === 'string' && o.a.length > 1 ? `data:image/${{ w: 'webp', j: 'jpeg', p: 'png' }[o.a[0]] || 'jpeg'};base64,${o.a.slice(1)}` : '';
  return {
    role: o.r === 'c' ? 'client' : 'artist', nickname: o.n, intro: o.i, replyTime: o.rt,
    socials: A(o.s).map((x) => ({ platform: A(x)[0], url: longUrl(A(x)[1]) })),
    contacts: A(o.c).map((x) => ({ type: A(x)[0], value: A(x)[1] })),
    ocUrl, avatar: av,
    ocCard: A(o.oc).map((x) => ({ name: A(x)[0], img: '', extras: A(x).slice(1).map((t) => ({ text: t })) })),
    openStatus: STATUS[o.o] || '', types: A(o.t), queueUrl: longUrl(o.q), priceUrl: longUrl(o.p), terms: o.te, payMethods: A(o.pm), tags: A(o.tg)
  };
}
function encode(profile, role) {
  const p = clean(profile, role);
  return PREFIX + b64enc(JSON.stringify(pack(p)));
}

// 從一段文字裡找出名片代碼（對方可能連同訊息一起貼上）
function decode(text) {
  const m = String(text || '').match(/ALCARD([123])-([A-Za-z0-9_-]+)/);
  if (!m) return { error: '找不到名片代碼（ALCARD 開頭）' };
  if (m[1] === '3') { const ref = refOf(m[2]); return ref ? { ref } : { error: '短代碼不完整，請請對方重新複製一次' }; }
  if (m[2].length > 20000) return { error: '代碼太長，可能不完整' };
  let j;
  try { j = JSON.parse(b64dec(m[2])); } catch (e) { return { error: '代碼不完整或已損毀，請請對方重新複製一次' }; }
  if (m[1] === '2') { if (!j || typeof j !== 'object' || typeof j.n !== 'string') return { error: '這不是繪師委託帳本的名片代碼' }; j = unpack(j); }
  else if (!j || j.app !== 'ArtistLedger' || j.v !== 1) return { error: '這不是繪師委託帳本的名片代碼' };
  const p = clean(j, j.role);
  if (!p.nickname) return { error: '名片代碼裡沒有名字' };
  return { profile: p };
}

// 名片 → 名冊裡的一筆資料（對方是繪師就填進繪師資料卡欄位）
function toClientFields(p) {
  const f = {
    name: '', nickname: p.nickname, socials: p.socials.slice(),
    contacts: p.contacts.map((c, i) => ({ type: c.type || '其他', value: c.value, primary: i === 0 })),
    replyTime: p.replyTime || ''
  };
  if (p.role === 'artist') {
    Object.assign(f, {
      openStatus: p.openStatus || '', queueUrl: p.queueUrl || '', priceUrl: p.priceUrl || '',
      terms: p.terms || '', payMethods: (p.payMethods || []).map((label) => ({ label, detail: '' })),
      tags: (p.tags || []).slice()
    });
  }
  // 設定：每組變成一筆文字參考；圖片網址另外列出，由呼叫的人決定要不要下載
  const ocItems = [];
  for (const s of (p.ocCard || [])) {
    const word = p.role === 'artist' ? '作品' : '設定';
    const txt = [`【${s.name || word}】`, ...s.extras.filter((x) => !x.img).map((x) => x.text)].join('\n');
    ocItems.push({ kind: 'text', text: txt });
    if (s.img) ocItems.push({ kind: 'image', url: s.img, name: s.name || (p.role === 'artist' ? '作品' : '設定圖') });
    s.extras.filter((x) => x.img).forEach((x, i) => ocItems.push({ kind: 'image', url: x.img, name: `${s.name || word}-${x.text || (p.role === 'artist' ? '作品' : '補充') + (i + 1)}` }));
  }
  if (p.ocUrl) ocItems.unshift({ kind: 'link', url: p.ocUrl, text: p.role === 'artist' ? '作品集網頁' : '設定網頁' });
  const extra = [p.intro && `自我介紹：${p.intro}`, p.role === 'artist' && p.types && p.types.length && `接的類型：${p.types.join('、')}`, p.role === 'artist' && p.tags && p.tags.length && `風格 TAG：${p.tags.map((t) => '#' + t).join(' ')}`].filter(Boolean).join('\n');
  return { fields: f, note: extra, ocItems, avatar: p.avatar || '' };
}

// ── 短代碼（ALCARD3-）：只放「去哪裡拿資料」，資料本身放在對方已發布的設定網頁上 ──
// i＝is.gd 縮網址、t＝tinyurl 縮網址、g＝Apps Script 網址（沒有縮網址時用，比較長）
function shortCode(ocUrl, short) {
  const s = String(short || '');
  let m = s.match(/^https:\/\/is\.gd\/([A-Za-z0-9_]{1,30})$/);
  if (m) return 'ALCARD3-i' + m[1];
  m = s.match(/^https:\/\/tinyurl\.com\/([A-Za-z0-9]{1,40})$/);
  if (m) return 'ALCARD3-t' + m[1];
  m = String(ocUrl || '').match(GAS_RE);
  return m ? `ALCARD3-g${m[2]}${m[1]}` : '';
}
function refOf(body) {
  let m = body.match(/^i([A-Za-z0-9_]{1,30})$/);
  if (m) return { short: 'https://is.gd/' + m[1] };
  m = body.match(/^t([A-Za-z0-9]{1,40})$/);
  if (m) return { short: 'https://tinyurl.com/' + m[1] };
  m = body.match(/^g([12])([A-Za-z0-9_-]{10,200})$/);
  if (m) return { url: `https://script.google.com/macros/s/${m[2]}/exec?oc=${m[1]}` };
  return null;
}
// 從設定網頁的原始碼找出網頁主人的名片代碼（不會拿到推薦繪師的代碼）
function fromPage(html) {
  html = String(html || '');
  const m = html.match(/<meta name="alcard" content="(ALCARD[12]-[A-Za-z0-9_-]+)"/) || html.match(/id="cc-open" href="[^"]*?card\/(ALCARD[12]-[A-Za-z0-9_-]+)"/);
  return m ? m[1] : '';
}

const API = { PREFIX, GAS_RE, emptyProfile, clean, encode, decode, toClientFields, shortCode, refOf, fromPage };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else window.Card = API;
})();
