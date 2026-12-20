(function () {
'use strict';
// 「我的設定」網頁：把資料卡裡的設定（設定名、設定圖、補充資訊）做成一頁可以分享的網頁
// 主程式、手機版、測試共用，不依賴 Electron 或 DOM。圖片由呼叫的人換成網址（data: 或 https:）。

const MAX_SETS = 5;
const MAX_EXTRAS = 12;
const STYLES = [
  { id: 'gallery', name: '圖鑑卡片', desc: '每組設定一張卡片並排，適合一次看全部' },
  { id: 'tabs', name: '頁籤切換', desc: '深色背景，上方按設定名切換，一次看一組' },
  { id: 'magazine', name: '雜誌長頁', desc: '大圖＋大字，一組一頁往下捲，適合放社群連結' },
  { id: 'wall', name: '作品牆', desc: '所有圖片排成瀑布牆，上方可以依設定篩選' },
  { id: 'sidebar', name: '側欄目錄', desc: '左邊固定放頭像和目錄，右邊捲動看每組設定' },
  { id: 'scrap', name: '手帳拼貼', desc: '格線紙、拍立得和紙膠帶，可愛手作感' },
  { id: 'exhibit', name: '展覽留白', desc: '大量留白、一次一張大圖，像美術館展牆' },
  { id: 'film', name: '膠捲橫滑', desc: '深色底片風，每組設定一條，左右滑動看圖' }
];

// 使用者內容用 \uE000…\uE001 包起來（網頁切換語言時不翻）；\uE003 開頭的是程式給的預設字（要翻）
const hx = (s) => String(s == null ? '' : s).replace(/[&<>"'\uE000\uE001\uE003]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || ''));
const FX = (s) => '\uE003' + s;
const hk = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (s) => { s = String(s == null ? '' : s); return s[0] === '\uE003' ? hk(s.slice(1)) : '\uE000' + hx(s) + '\uE001'; };
// 固定文字裡的數字：包起來不翻（「2 張」翻成「2 images」時數字不動）
const num = (n) => '\uE000' + n + '\uE001';
const I18N_ = () => (typeof module !== 'undefined' && module.exports ? require('./i18n') : (typeof window !== 'undefined' && window.I18N));
// 接單狀態的預設選項（程式給的字，要翻）
const ST_PRESET = ['開放接單', '暫停接單', '只接熟客', '開放委託', '暫停委託'];
const stTx = (v) => (ST_PRESET.indexOf(v) >= 0 ? FX(v) : v);
// 輸出前：固定文字換成目前介面語言，並放進四種語言讓訪客切換（匯出圖片／PDF 只放一種）
function finalize(html, opts) {
  const I = I18N_();
  return I && I.pageSwitch ? I.pageSwitch(html, { lang: opts.lang, static: !!opts.static || opts.langSwitch === false }) : html.replace(/[\uE000\uE001\uE003]/g, '');
}
const okImg = (u) => (/^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(u || '') || /^https:\/\/[^\s"'<>]+$/.test(u || '') ? u : '');
const okUrl = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : ''; } catch (e) { return ''; } };
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, n);

// 整理設定資料：最多 5 組，每組最多 12 則補充；空的補充拿掉
function cleanSets(sets) {
  return (Array.isArray(sets) ? sets : []).slice(0, MAX_SETS).map((s, i) => ({
    id: str(s && s.id, 40) || 'oc' + i,
    name: str(s && s.name, 40).trim(),
    image: s && s.image && s.image.file ? Object.assign({ file: String(s.image.file), name: str(s.image.name, 120) }, s.image.nsfw ? { nsfw: true } : {}) : null,
    extras: (Array.isArray(s && s.extras) ? s.extras : []).slice(0, MAX_EXTRAS).map((x, j) => (
      x && x.kind === 'image' ? (x.image && x.image.file ? { id: str(x.id, 40) || 'x' + j, kind: 'image', image: Object.assign({ file: String(x.image.file), name: str(x.image.name, 120) }, x.image.nsfw ? { nsfw: true } : {}), text: str(x.text, 200) } : null)
        : { id: str(x && x.id, 40) || 'x' + j, kind: 'text', text: str(x && x.text, 1500).trim() }
    )).filter((x) => x && (x.kind === 'image' || x.text))
  })).filter((s) => s.name || s.image || s.extras.length);
}
// 補充資訊照編輯畫面排好的順序（文字和圖片可以穿插）
function seqOf(extras) {
  return (extras || []).map((x) => (x && x.kind === 'image' ? (okImg(x.img) ? { src: x.img, cap: x.text || '', nsfw: !!x.nsfw } : null) : (x && x.text ? { t: x.text } : null))).filter(Boolean);
}
// 把連續的文字放一起、連續的圖片放一起；zoom 由呼叫的人給（放大圖用）
function seqHtml(list, img) {
  let out = '', i = 0;
  while (i < list.length) {
    const isT = list[i].t != null, run = [];
    while (i < list.length && (list[i].t != null) === isT) run.push(list[i++]);
    out += isT ? `<div class="txs">${run.map((x) => `<p class="tx">${h(x.t)}</p>`).join('')}</div>` : `<div class="thumbs">${run.map((x) => `<figure>${img(x)}${x.cap ? `<figcaption>${h(x.cap)}</figcaption>` : ''}</figure>`).join('')}</div>`;
  }
  return out;
}
// 簡易版型的網頁順序：頭像和名字固定在最上面，其他可以拖曳排序、隱藏（作品分類不能隱藏）
const PARTS = [
  { id: 'intro', name: '自我介紹', icon: '💬', head: true },
  { id: 'meta', name: '接單狀態與 TAG', icon: '🏷', head: true, artist: true },
  { id: 'links', name: '社群連結', icon: '🔗', head: true },
  { id: 'works', name: '作品分類', cname: '設定', icon: '🎨', fixed: true },
  { id: 'card', name: '名片代碼', icon: '🪪' },
  { id: 'recs', name: '推薦繪師', icon: '⭐', client: true },
  { id: 'share', name: '分享網址', icon: '📤' }
];
function cleanOrder(list, kind) {
  const ok = PARTS.filter((x) => !(kind === 'client' && x.artist) && !(kind !== 'client' && x.client)), seen = new Set(), out = [];
  (Array.isArray(list) ? list : []).forEach((x) => { const id = x && (typeof x === 'string' ? x : x.id); const d = ok.find((o) => o.id === id); if (!d || seen.has(id)) return; seen.add(id); out.push(x.hidden && !d.fixed ? { id, hidden: true } : { id }); });
  ok.forEach((d, i) => { if (seen.has(d.id)) return; const prev = ok.slice(0, i).reverse().find((o) => seen.has(o.id)); const at = prev ? out.findIndex((o) => o.id === prev.id) + 1 : 0; out.splice(at, 0, { id: d.id }); seen.add(d.id); });
  return out;
}
function emptySet() { return { id: 'oc' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: '', image: null, extras: [] }; }

const WEB_APP = 'https://leihutw.github.io/artist_ledger/';
const DOWNLOAD = 'https://github.com/LeihuTW/artist_ledger';
const FONT_LINK = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Huninn&display=swap">';
// 用詞：委託者是「設定」，繪師是「作品集」
const WORDS = {
  client: { title: '的設定', eyebrow: 'CHARACTER SHEETS', kicker: 'CHARACTER FILE', unit: '組設定', item: '設定', noimg: '（沒有設定圖）' },
  artist: { title: '的作品集', eyebrow: 'PORTFOLIO', kicker: 'PORTFOLIO', unit: '個分類', item: '分類', noimg: '（沒有代表作品）' }
};
const okCode = (c) => (/^ALCARD[12]-[A-Za-z0-9_-]{1,20000}$/.test(String(c || '')) ? String(c) : '');

// 名片代碼區塊：電腦先試著打開繪師委託帳本程式，打不開就提供網頁版與下載頁；手機直接開網頁版
function cardBlock(code, name, webUrl) {
  const web = (okUrl(webUrl) || WEB_APP).replace(/#.*$/, '') + '#/card/' + code;
  return `<section class="cc" aria-label="名片代碼"><div class="cc-in">
<div class="eyebrow">名片代碼</div>
<p class="cc-t">用「繪師委託帳本」一鍵把 ${h(name || FX('我'))} 加進名冊</p>
<div class="cc-row"><input class="cc-code" id="cc-code" readonly value="${h(code)}" aria-label="名片代碼" onclick="this.select()"><button type="button" class="cc-btn" id="cc-copy">複製代碼</button></div>
<div class="cc-acts"><a class="cc-open" id="cc-open" href="${PROTO}card/${h(code)}" data-web="${h(web)}" target="_top">用繪師委託帳本打開</a></div>
<p class="cc-fb" id="cc-fb">沒有安裝電腦版？<a href="${h(web)}" target="_blank" rel="noopener">用網頁版打開（免安裝）</a><span>·</span><a href="${DOWNLOAD}" target="_blank" rel="noopener">到 GitHub 下載繪師委託帳本</a></p>
</div></section>
<script>(function(){
var o=document.getElementById('cc-open'),fb=document.getElementById('cc-fb'),c=document.getElementById('cc-copy'),f=document.getElementById('cc-code');
if(!o)return;
var mobile=/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
if(mobile){o.href=o.getAttribute('data-web');o.target='_blank';o.rel='noopener';}
o.addEventListener('click',function(){
  if(mobile)return;
  var left=false,t;
  var gone=function(){left=true;};
  window.addEventListener('blur',gone);document.addEventListener('visibilitychange',function(){if(document.hidden)gone();});
  t=setTimeout(function(){window.removeEventListener('blur',gone);if(!left){fb.className='cc-fb show';fb.querySelector('a').focus();}},1800);
});
c.addEventListener('click',function(){
  var done=function(){c.textContent='已複製 ✓';setTimeout(function(){c.textContent='複製代碼';},2000);};
  var old=function(){f.focus();f.select();try{if(document.execCommand('copy'))done();else c.textContent='請長按代碼複製';}catch(e){c.textContent='請長按代碼複製';}};
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(f.value).then(done,old);else old();
});
})();</script>`;
}
const PROTO = 'artistledger://';
// 網頁上的「複製網址」：有縮網址就放縮網址
const SHARE_JS = `<script>(function(){var c=document.getElementById('sh-copy'),f=document.getElementById('sh-url');if(!c)return;c.addEventListener('click',function(){var d=function(){c.textContent='已複製 ✓';setTimeout(function(){c.textContent='複製網址';},2000);};var old=function(){f.focus();f.select();try{if(document.execCommand('copy'))d();else c.textContent='請長按網址複製';}catch(e){c.textContent='請長按網址複製';}};if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(f.value).then(d,old);else old();});})();</script>`;
const shareBlock = (u) => `<section class="shr" aria-label="分享這個網頁"><div class="shr-t">分享這個網頁</div><div class="cc-row"><input class="cc-code" id="sh-url" readonly value="${h(u)}" aria-label="網頁網址" onclick="this.select()"><button type="button" class="cc-btn" id="sh-copy">複製網址</button></div></section>${SHARE_JS}`;
const REC_JS = `<script>(function(){document.querySelectorAll('.rc-veil').forEach(function(v){v.addEventListener('click',function(){var b=v.parentNode;b.classList.remove('nsfw');v.remove();});});var m=/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);document.querySelectorAll('.rc').forEach(function(a){var o=a.querySelector('.rc-open'),c=a.querySelector('.rc-copy'),f=a.querySelector('.cc-code');if(o&&m){o.href=o.getAttribute('data-web');o.target='_blank';o.rel='noopener';}
if(c)c.addEventListener('click',function(){var d=function(){c.textContent='已複製 ✓';setTimeout(function(){c.textContent='複製代碼';},2000);};var old=function(){f.focus();f.select();try{if(document.execCommand('copy'))d();}catch(e){}};if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(f.value).then(d,old);else old();});});})();</script>`;
const LITE_JS = `<script>(function(){function f(){var id=location.hash.slice(1),i=id&&document.querySelector('img[data-z="'+id+'"]');if(i&&!i.src){var s=document.querySelector('a.zoom[href="#'+id+'"] img');if(s)i.src=s.src;}}window.addEventListener('hashchange',f);f();})();</script>`;

// 匯出成圖片或 PDF 用：沒有按鈕和程式，代碼整串印出來
function cardStatic(code, name) {
  return `<section class="cc" aria-label="名片代碼"><div class="cc-in"><div class="eyebrow">名片代碼</div>
<p class="cc-t">在「繪師委託帳本」按「貼上名片代碼」，就能把 ${h(name || FX('我'))} 加到名冊裡</p><p class="cc-full">${h(code)}</p></div></section>`;
}
// 匯出時：頁籤樣式全部攤開、不要動畫、圖片立刻載入
const GATE_CSS = `.agok{position:fixed;opacity:0;pointer-events:none}.agate{position:fixed;inset:0;z-index:999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(10,12,14,.72);-webkit-backdrop-filter:blur(26px);backdrop-filter:blur(26px)}.agok:checked+.agate{display:none}.agbox{max-width:420px;width:100%;background:#fff;color:#1F1D1A;border-radius:20px;padding:30px 26px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.4)}.agicon{display:inline-flex;align-items:center;justify-content:center;width:64px;height:64px;border-radius:50%;background:#B42318;color:#fff;font-weight:800;font-size:22px}.agbox h2{margin:14px 0 8px;font-size:22px}.agbox p{margin:0 0 20px;line-height:1.7;color:#5E5A53}.agyes{display:block;padding:12px;border-radius:12px;background:#1E3F3B;color:#fff;font-weight:700;cursor:pointer}.agno{display:block;margin-top:10px;padding:10px;color:#5E5A53;font-size:14px}`;
const STATIC_CSS = `html{background:var(--bg)}@page{margin:0}.thumbs img,.pimg img,.simg img,.card .main img{max-height:1100px!important}.tabs .tabbar{display:none}.tabs .pane{display:grid!important;margin-bottom:24px;break-inside:avoid}.pimg{position:static}
.hd,.card,.pane,.sec{animation:none!important}.cc-full{margin:0;font:11px/1.5 Consolas,"Courier New",monospace;word-break:break-all;color:var(--muted);text-align:left}
.card,.sec,.thumbs figure{break-inside:avoid}
.wbar{display:none}.reel{flex-wrap:wrap;overflow:visible}.sbw>.hd{position:static!important;height:auto!important}.it figcaption{opacity:1}.pol,.memo,.it,.fr,.mat{break-inside:avoid}`;

// opts：{ bg: '#RRGGBB' 底色（不填＝樣式預設）, kind: 'artist'|'client', card: 名片代碼, webUrl, font: false 不載入網路字型, static: true 匯出圖片／PDF 用 }
// data：{ nickname, avatar, intro, role, tags:[], status, socials:[{platform,url}], sets:[{ name, img, extras:[{kind,text,img}] }] }（img 已經是網址）
function render(data, style, opts) {
  opts = opts || {};
  style = STYLES.some((s) => s.id === style) ? style : 'gallery';
  const kind = opts.kind === 'artist' || (!opts.kind && data.role === 'artist') ? 'artist' : 'client';
  const Wd = WORDS[kind];
  const sets = (data.sets || []).map((s, i) => ({
    n: i + 1, name: s.name || FX(`${Wd.item} ${num(i + 1)}`), img: okImg(s.img), nsfw: !!s.nsfw,
    texts: (s.extras || []).filter((x) => x.kind !== 'image' && x.text).map((x) => x.text),
    imgs: (s.extras || []).filter((x) => x.kind === 'image' && okImg(x.img)).map((x) => ({ src: x.img, cap: x.text || '', nsfw: !!x.nsfw })),
    seq: seqOf(s.extras)
  }));
  const title = `${h(data.nickname || '')} ${Wd.title}`; // 已跳脫
  // 動態 GIF 頭像：原圖放進圓框，用位置與大小做出裁切（畫布裁切會失去動畫）
  const ac = data.avatarCrop, gifAv = /^data:image\/gif;/.test(data.avatar || '') && ac && ac.w > 0;
  const av = !okImg(data.avatar) ? '' : gifAv
    ? `<span class="av avg" role="img" aria-label="${h(data.nickname || '')} 的頭像"><img class="avgi" src="${h(data.avatar)}" alt="" style="width:${+ac.w.toFixed(3)}%;left:${-ac.l.toFixed(3)}%;top:${-ac.t.toFixed(3)}%"></span>`
    : `<img class="av" src="${h(data.avatar)}" alt="${h(data.nickname || '')} 的頭像">`;
  const socials = (data.socials || []).map((s) => ({ p: s.platform, u: okUrl(s.url) })).filter((s) => s.u);
  // 圖片點開放大（只用 CSS，不需要 JavaScript）
  const boxes = [];
  // data-s：第幾組（名片代碼匯入時用來把作品圖分回原本的分類）
  const zoom = (src, alt, cls, sn, nsfw) => {
    if (!src) return '';
    const id = 'z' + boxes.length;
    // 發布版（lite）：放大圖不再重複放一份圖片資料，點開時由小程式從原圖複製過去，網頁大小省一半
    boxes.push(opts.lite ? `<a class="lb" id="${id}" href="#_"><img alt="${h(alt)}" data-z="${id}"></a>` : `<a class="lb" id="${id}" href="#_"><img src="${h(src)}" alt="${h(alt)}"></a>`);
    return `<a class="zoom ${cls || ''}" href="#${id}"><img src="${h(src)}" alt="${h(alt)}"${sn ? ` data-s="${sn}"` : ''}${nsfw ? ' data-n="1"' : ''} loading="lazy"></a>`;
  };
  const seqFor = (s) => (list) => seqHtml(list, (x) => zoom(x.src, x.cap || s.name, '', s.n, x.nsfw));
  const links = socials.length ? `<nav class="links">${socials.map((s) => `<a href="${h(s.u)}" target="_blank" rel="noopener">${h(s.p || s.u.replace(/^https?:\/\/(www\.)?/, ''))}</a>`).join('')}</nav>` : '';
  let body = '';
  const n2 = (i) => String(i).padStart(2, '0');
  const count = `${num(sets.length)} ${Wd.unit}`;
  const tags = (Array.isArray(data.tags) ? data.tags : []).map((t) => str(t, 24).replace(/^#+/, '').trim()).filter(Boolean).slice(0, 20);
  const status = str(data.status, 20).trim();
  const meta = (status || tags.length) ? `<div class="meta">${status ? `<span class="st ${/開放|open/i.test(status) ? 'on' : ''}">${h(stTx(status))}</span>` : ''}${tags.map((t) => `<span class="tag">#${h(t)}</span>`).join('')}</div>` : '';
  const intro = data.intro ? `<p class="intro">${h(data.intro)}</p>` : '';
  // 頭像和名字固定在最上面；自我介紹、狀態、社群連結照使用者排的順序（見下面 PARTS 的組合）
  const top = style === 'magazine' ? `${av ? `<div class="hav">${av}</div>` : ''}<div class="kicker">${Wd.kicker} — ${count}</div><h1>${h(data.nickname || '')}</h1>`
    : `${av}<div class="eyebrow">${Wd.eyebrow} · ${count}</div><h1>${data.nickname ? h(data.nickname) : Wd.title.replace(/^的/, '')}</h1>`;
  if (style === 'gallery') {
    body = `<main class="grid">${sets.map((s) => `<article class="card">${s.img ? zoom(s.img, s.name, 'main', s.n, s.nsfw) : ''}<div class="cb"><div class="no">No.${n2(s.n)}</div><h2>${h(s.name)}</h2>${seqFor(s)(s.seq)}</div></article>`).join('')}</main>`;
  } else if (style === 'tabs') {
    body = `<main class="tabs">${sets.map((s, i) => `<input type="radio" name="t" id="t${i}"${i ? '' : ' checked'}>`).join('')}
      <div class="tabbar"><div class="seg">${sets.map((s, i) => `<label for="t${i}">${h(s.name)}</label>`).join('')}</div></div>
      ${sets.map((s, i) => `<section class="pane p${i}"><div class="pimg">${s.img ? zoom(s.img, s.name, 'main', s.n, s.nsfw) : `<div class="noimg">${Wd.noimg}</div>`}</div><div class="pinfo"><div class="no">${Wd.item} ${num(n2(s.n))} / ${num(n2(sets.length))}</div><h2>${h(s.name)}</h2>${seqFor(s)(s.seq)}</div></section>`).join('')}
    </main>`;
  } else if (style === 'wall') {
    // 作品牆：代表作品和補充圖全部排成瀑布牆；文字變成一張文字卡；上方用單選鈕篩選（不需要 JavaScript）
    const items = [];
    sets.forEach((s) => {
      if (s.img) items.push(`<figure class="it c${s.n}">${zoom(s.img, s.name, 'main', s.n, s.nsfw)}<figcaption>${h(s.name)}</figcaption></figure>`);
      if (s.texts.length) items.push(`<div class="it tc c${s.n}"><div class="no">No.${n2(s.n)}</div><b>${h(s.name)}</b>${s.texts.map((t) => `<p class="tx">${h(t)}</p>`).join('')}</div>`);
      s.imgs.forEach((x) => items.push(`<figure class="it c${s.n}">${zoom(x.src, x.cap || s.name, '', s.n, x.nsfw)}<figcaption>${h(x.cap || s.name)}</figcaption></figure>`));
    });
    const multi = sets.length > 1;
    body = `<main class="wallw">${multi ? `<input type="radio" name="wf" id="wf0" checked>${sets.map((s) => `<input type="radio" name="wf" id="wf${s.n}">`).join('')}<div class="wbar"><label for="wf0">全部</label>${sets.map((s) => `<label for="wf${s.n}">${h(s.name)}</label>`).join('')}</div>` : ''}<div class="wall">${items.join('')}</div></main>`;
  } else if (style === 'sidebar') {
    body = `<main class="sbm">${sets.map((s) => `<section class="sbs" id="s${s.n}"><div class="sbh"><span class="no">${n2(s.n)}</span><h2>${h(s.name)}</h2></div>${s.img ? zoom(s.img, s.name, 'main', s.n, s.nsfw) : ''}${seqFor(s)(s.seq)}</section>`).join('')}</main>`;
  } else if (style === 'scrap') {
    // 手帳拼貼：圖片是拍立得、文字是便條紙，照排好的順序穿插
    const pol = (src, cap, sn, nsfw, main) => `<figure class="pol${main ? ' big' : ''}">${zoom(src, cap, main ? 'main' : '', sn, nsfw)}${cap ? `<figcaption>${h(cap)}</figcaption>` : ''}</figure>`;
    body = `<main class="scr">${sets.map((s) => {
      let inner = s.img ? pol(s.img, s.name, s.n, s.nsfw, true) : '';
      let i = 0;
      while (i < s.seq.length) {
        if (s.seq[i].t != null) { const run = []; while (i < s.seq.length && s.seq[i].t != null) run.push(s.seq[i++].t); inner += `<div class="memo">${run.map((t) => `<p class="tx">${h(t)}</p>`).join('')}</div>`; }
        else { const x = s.seq[i++]; inner += pol(x.src, x.cap, s.n, x.nsfw, false); }
      }
      return `<section class="pg"><h2 class="stk"><span>No.${n2(s.n)}</span>${h(s.name)}</h2><div class="board">${inner}</div></section>`;
    }).join('')}</main>`;
  } else if (style === 'exhibit') {
    body = `<main class="exm">${sets.map((s) => `<section class="ex">${s.img ? `<div class="mat">${zoom(s.img, s.name, 'main', s.n, s.nsfw)}</div>` : ''}<div class="plq"><span class="no">No.${n2(s.n)}</span><h2>${h(s.name)}</h2></div>${seqFor(s)(s.seq)}</section>`).join('')}</main>`;
  } else if (style === 'film') {
    // 膠捲：圖片排成一條可以左右滑的底片，文字放在底片下面
    let f = 0;
    body = `<main class="flm">${sets.map((s) => {
      const fr = (s.img ? [{ src: s.img, cap: s.name, nsfw: s.nsfw, main: true }] : []).concat(s.imgs);
      const frames = fr.map((x) => `<figure class="fr"><span class="fno">▸ ${n2(++f)}</span>${zoom(x.src, x.cap || s.name, x.main ? 'main' : '', s.n, x.nsfw)}${x.cap && !x.main ? `<figcaption>${h(x.cap)}</figcaption>` : ''}</figure>`).join('');
      return `<section class="roll"><div class="rh"><span class="no">ROLL ${n2(s.n)}</span><h2>${h(s.name)}</h2><span class="rc">${num(fr.length)} 張</span></div>${frames ? `<div class="reel">${frames}</div>` : ''}${s.texts.length ? `<div class="rtx">${s.texts.map((t) => `<p class="tx">${h(t)}</p>`).join('')}</div>` : ''}</section>`;
    }).join('')}</main>`;
  } else {
    body = `<main>${sets.map((s, i) => {
      // 第一張圖之前的文字放在大圖旁邊，其餘照順序放在下面
      let k = 0; while (k < s.seq.length && s.seq[k].t != null) k++;
      const lead = s.seq.slice(0, k), rest = s.seq.slice(k);
      return `<section class="sec"><div class="rule"><span class="no">${n2(s.n)}</span>${s.name ? `<h2>${h(s.name)}</h2>` : ''}<span class="nm">/ ${n2(sets.length)}</span></div><div class="sgrid ${lead.length ? 'hastx' : 'notx'}">${lead.length ? `<aside class="stxt">${seqFor(s)(lead)}</aside>` : ''}${s.img ? `<div class="simg">${zoom(s.img, s.name, 'main', s.n, s.nsfw)}</div>` : ''}</div>${rest.length ? `<div class="strip">${seqFor(s)(rest)}</div>` : ''}</section>`;
    }).join('')}</main>`;
  }
  // 推薦繪師（委託者的設定網頁最下面）：圖、繪師名字、繪師的名片代碼
  const recs = (Array.isArray(data.recs) ? data.recs : []).slice(0, 5).map((r) => ({ img: okImg(r && r.img), name: str(r && r.name, 40).trim(), code: okCode(r && r.code), note: str(r && r.note, 120).trim(), nsfw: !!(r && r.nsfw) })).filter((r) => r.img && r.name);
  const web = (okUrl(opts.webUrl) || WEB_APP).replace(/#.*$/, '');
  const recHtml = !recs.length ? '' : `<section class="recs" aria-label="推薦繪師"><div class="eyebrow">推薦繪師</div><p class="recs-t">${h(data.nickname || '')} 委託過、推薦給你的繪師</p><div class="recgrid">${recs.map((r) => `<article class="rc"><div class="rc-img${r.nsfw ? ' nsfw' : ''}"><img alt="${h(r.name)} 的作品" src="${h(r.img)}">${!r.nsfw ? '' : opts.static ? '<span class="rc-veil">NSFW</span>' : '<button type="button" class="rc-veil">NSFW<small>點一下顯示</small></button>'}</div><div class="rcb"><b class="rc-n">${h(r.name)}</b>${r.note ? `<p class="rc-note">${h(r.note)}</p>` : ''}${!r.code ? '' : opts.static ? `<p class="cc-full">${h(r.code)}</p>` : `<div class="cc-row"><input class="cc-code" readonly value="${h(r.code)}" aria-label="${h(r.name)} 的名片代碼" onclick="this.select()"><button type="button" class="cc-btn rc-copy">複製代碼</button></div><a class="cc-open rc-open" href="${PROTO}card/${h(r.code)}" data-web="${h(web + '#/card/' + r.code)}" target="_top">加入名冊</a>`}</div></article>`).join('')}</div></section>${opts.static ? '' : REC_JS}`;
  // 有 NSFW 圖：打開網頁先確認年齡（不用 JavaScript，勾選後遮罩消失；匯出圖片／PDF 不加）
  const hasNsfw = !!data.avatarNsfw || sets.some((s) => s.nsfw || s.imgs.some((x) => x.nsfw)) || recs.some((r) => r.nsfw);
  const gate = hasNsfw && !opts.static ? `<input type="checkbox" id="agok" class="agok" aria-hidden="true"><div class="agate" role="dialog" aria-modal="true" aria-labelledby="agt"><div class="agbox"><div class="agicon">18+</div><h2 id="agt">內含 R18 圖面</h2><p>這個網頁有成人向（NSFW）的圖片。請確認你已年滿 18 歲，再繼續觀看。</p><label for="agok" class="agyes">我已滿 18 歲，繼續觀看</label><a class="agno" href="https://www.google.com/" target="_top" rel="noopener">未滿 18 歲，離開</a></div></div>` : '';
  const css = theme(style, opts.bg) + BASE_CSS + ({ gallery: GALLERY_CSS, tabs: tabsCss(sets.length), magazine: MAG_CSS, wall: wallCss(sets.map((s) => s.n)), sidebar: SIDE_CSS, scrap: SCRAP_CSS, exhibit: EXHIBIT_CSS, film: FILM_CSS }[style]) + (recs.length ? RECS_CSS : '') + (opts.static ? STATIC_CSS : '') + (gate ? GATE_CSS : '');
  const code = okCode(opts.card);
  const cc = !code ? '' : opts.static ? cardStatic(code, data.nickname) : cardBlock(code, data.nickname, opts.webUrl);
  // 照順序組合：頭像名字之後緊接的介紹／狀態／連結放進頁首，其他位置的另外包一段
  const piece = { intro, meta, links, works: body, card: cc, recs: recHtml, share: !opts.static && okUrl(opts.shareUrl) ? shareBlock(okUrl(opts.shareUrl)) : '' };
  const headIds = new Set(PARTS.filter((x) => x.head).map((x) => x.id));
  let page = '', run = '', headDone = false, head = '';
  // 側欄目錄：頁首放在左邊固定欄，最下面加各組的目錄
  const toc = style === 'sidebar' && sets.length > 1 ? `<nav class="toc" aria-label="目錄">${sets.map((s) => `<a href="#s${s.n}"><span>${n2(s.n)}</span>${h(s.name)}</a>`).join('')}</nav>` : '';
  const flush = () => { if (!headDone) { head = `<header class="hd">${top}${run}${toc}</header>`; headDone = true; } else if (run) page += `<div class="hx">${run}</div>`; run = ''; };
  cleanOrder(data.order, kind).filter((x) => !x.hidden).forEach((x) => { if (headIds.has(x.id)) run += piece[x.id]; else { flush(); page += piece[x.id] || ''; } });
  flush();
  body = style === 'sidebar' ? `<div class="sbw">${head}<div class="sbr">${page}</div></div>` : head + page;
  if (opts.static) body = body.replace(/ loading="lazy"/g, '');
  return finalize(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>${code ? `<meta name="alcard" content="${h(code)}">` : ''}${opts.font === false ? '' : FONT_LINK}<style>${css}</style></head>
<body class="s-${style}">${gate}${body}${opts.lite && boxes.length ? LITE_JS : ''}<footer class="ft">用「<a href="${DOWNLOAD}" target="_blank" rel="noopener">繪師委託帳本</a>」製作</footer>${boxes.join('')}</body></html>`, opts);
}

// 每個樣式的預設配色；使用者選了底色時，文字、卡片、框線顏色依底色深淺自動算
const THEMES = {
  gallery: { bg: '#F6F2EA', fg: '#2B2622', muted: '#6B6157', card: '#FFFFFF', line: '#EAE1D3', chip: '#FFFFFF', imgbg: '#FBF8F3', accent: '#8A4B2E', accentDark: '#E9A47F', onAccent: '#FFFFFF' },
  tabs: { bg: '#15171C', fg: '#E9E7E2', muted: '#A9A6A0', card: '#1D2027', line: '#2F3440', chip: '#22262E', imgbg: '#111316', accent: '#B36A12', accentDark: '#F4C27A', onAccent: '#1B1B1B' },
  magazine: { bg: '#FFFFFF', fg: '#141414', muted: '#555555', card: '#FFFFFF', line: '#EAEAEA', chip: 'transparent', imgbg: 'transparent', accent: '#C0392B', accentDark: '#FF7A6B', onAccent: '#FFFFFF' },
  wall: { bg: '#FAFAF7', fg: '#1F1F1C', muted: '#6A6A63', card: '#FFFFFF', line: '#E7E6E0', chip: '#FFFFFF', imgbg: '#F1F0EB', accent: '#2F5D57', accentDark: '#8FD0C4', onAccent: '#FFFFFF' },
  sidebar: { bg: '#F3F1EC', fg: '#24211D', muted: '#6E675E', card: '#FFFFFF', line: '#E3DED5', chip: '#FFFFFF', imgbg: '#F8F6F2', accent: '#B4501A', accentDark: '#F2A877', onAccent: '#FFFFFF' },
  scrap: { bg: '#FFF8EC', fg: '#4A3B33', muted: '#8A776A', card: '#FFFFFF', line: '#F0E2CC', chip: '#FFFFFF', imgbg: '#FFFFFF', accent: '#E0708A', accentDark: '#F6A9BA', onAccent: '#FFFFFF' },
  exhibit: { bg: '#F2F1EE', fg: '#1A1A1A', muted: '#77746E', card: '#FFFFFF', line: '#DEDBD5', chip: 'transparent', imgbg: '#FFFFFF', accent: '#8C6D3F', accentDark: '#D8B988', onAccent: '#FFFFFF' },
  film: { bg: '#141414', fg: '#ECE8E1', muted: '#9C978F', card: '#1E1E1E', line: '#2E2E2E', chip: '#1E1E1E', imgbg: '#000000', accent: '#9A6A12', accentDark: '#E8B04B', onAccent: '#1B1B1B' }
};
// 底色選單（空字串＝樣式預設）
const BG_PRESETS = [
  { v: '', name: '樣式預設' },
  { v: '#F6F2EA', name: '米白' }, { v: '#FFFFFF', name: '純白' }, { v: '#FBEFF1', name: '櫻花粉' }, { v: '#EEF4FA', name: '天空藍' },
  { v: '#EDF6F0', name: '薄荷綠' }, { v: '#F1EEF8', name: '薰衣草' }, { v: '#FFF6DC', name: '奶油黃' },
  { v: '#15171C', name: '夜黑' }, { v: '#16213A', name: '深海藍' }, { v: '#17302A', name: '墨綠' }, { v: '#3A1820', name: '酒紅' }
];
const okHex = (c) => (/^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? String(c).toUpperCase() : '');
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const hex = (a) => '#' + a.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const lum = (c) => { const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const isDark = (c) => lum(c) < 0.22;
function theme(style, bg) {
  const t = Object.assign({}, THEMES[style]);
  bg = okHex(bg);
  if (bg && bg !== t.bg) {
    const dark = isDark(bg);
    t.bg = bg;
    t.fg = dark ? '#EDEBE6' : '#221F1C';
    t.muted = dark ? mix(bg, '#FFFFFF', 0.62) : mix(bg, '#000000', 0.58);
    t.card = dark ? mix(bg, '#FFFFFF', 0.07) : mix(bg, '#FFFFFF', 0.65);
    t.line = dark ? mix(bg, '#FFFFFF', 0.16) : mix(bg, '#000000', 0.1);
    t.chip = t.chip === 'transparent' ? 'transparent' : t.card;
    t.imgbg = style === 'magazine' ? 'transparent' : style === 'film' ? '#000000' : style === 'scrap' || style === 'exhibit' ? '#FFFFFF' : dark ? mix(bg, '#000000', 0.3) : mix(bg, '#FFFFFF', 0.4);
    t.accent = dark ? t.accentDark : (style === 'tabs' ? '#9A5A0E' : t.accent);
    t.onAccent = dark ? '#1B1B1B' : '#FFFFFF';
  } else if (isDark(t.bg)) t.accent = t.accentDark;
  return `:root{--bg:${t.bg};--fg:${t.fg};--muted:${t.muted};--card:${t.card};--line:${t.line};--chip:${t.chip};--imgbg:${t.imgbg};--ac:${t.accent};--onac:${t.onAccent}}`;
}

// 版面參考：圖片保持原始比例、細線取代陰影、一個強調色、標題字距收緊、左右留白一致（手機至少 20px）
const BASE_CSS = `*{box-sizing:border-box}html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{margin:0;font-family:"Huninn","jf-openhuninn","Noto Sans TC","Microsoft JhengHei","PingFang TC",system-ui,sans-serif;font-size:16px;line-height:1.65;background:var(--bg);color:var(--fg);-webkit-font-smoothing:antialiased}
img{max-width:100%;display:block}a{color:inherit}
.eyebrow,.kicker,.no{font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--ac);font-variant-numeric:tabular-nums}
.hd{max-width:1180px;margin:0 auto;padding:56px 20px 28px;text-align:center}
.hd h1{margin:8px 0 0;font-size:clamp(30px,5vw,44px);line-height:1.15;letter-spacing:-.01em;font-weight:800}
.intro{max-width:560px;margin:12px auto 0;color:var(--muted);white-space:pre-line}
.hx{max-width:1180px;margin:0 auto;padding:36px 20px 0;text-align:center}.hx>.intro:first-child,.hx>.meta:first-child,.hx>.links:first-child{margin-top:0}
.av{width:104px;height:104px;border-radius:50%;object-fit:cover;margin:0 auto 18px;box-shadow:0 0 0 4px var(--bg),0 0 0 5px var(--line)}
.av.avg{display:block;position:relative;overflow:hidden}.avgi{position:absolute;max-width:none!important;height:auto!important;max-height:none!important;border-radius:0!important}
.links{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:18px}
.links a{padding:6px 16px;border-radius:999px;text-decoration:none;font-size:14px;font-weight:600;background:var(--chip);border:1px solid var(--line);transition:border-color .15s}
.links a:hover{border-color:var(--ac)}
h2{letter-spacing:-.005em}
.txs{margin-top:12px}.tx{white-space:pre-wrap;margin:0;padding:12px 0;border-top:1px solid var(--line)}.tx:first-child{border-top:0;padding-top:0}
.zoom{display:block;cursor:zoom-in}
.thumbs{display:flex;flex-direction:column;gap:16px;margin-top:16px}
.thumbs figure{margin:0}.thumbs img{width:100%;height:auto;max-height:75vh;object-fit:contain;border-radius:12px;background:var(--imgbg)}
.thumbs figcaption{font-size:13px;color:var(--muted);margin-top:6px}
.lb{display:none;position:fixed;inset:0;background:rgba(10,10,12,.9);z-index:9;align-items:center;justify-content:center;padding:20px;cursor:zoom-out}
.lb:target{display:flex}.lb img{max-width:100%;max-height:100%;object-fit:contain;border-radius:6px}
.ft{text-align:center;font-size:12px;color:var(--muted);padding:40px 20px 48px}.ft a{text-decoration:underline;text-underline-offset:3px}
.meta{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-top:14px}
.meta span{font-size:13px;padding:3px 12px;border-radius:999px;border:1px solid var(--line);background:var(--chip);color:var(--muted)}
.meta .st{color:var(--onac);background:var(--ac);border-color:var(--ac);font-weight:700}
.cc{max-width:720px;margin:48px auto 0;padding:0 20px}
.shr{max-width:520px;margin:36px auto 0;padding:0 20px;text-align:center}.shr-t{font-size:13px;color:var(--muted);margin-bottom:6px}
.cc-in{border:1px solid var(--line);background:var(--card);border-radius:18px;padding:22px 22px 18px;text-align:center}
.cc-t{margin:6px 0 14px;font-size:17px;font-weight:700;text-wrap:balance}
.cc-row{display:flex;gap:8px}
.cc-code{flex:1;min-width:0;font:13px/1.4 Consolas,"Courier New",monospace;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--fg);text-overflow:ellipsis}
.cc-btn,.cc-open{font:inherit;font-size:15px;font-weight:700;padding:10px 18px;border-radius:10px;cursor:pointer;white-space:nowrap}
.cc-btn{border:1px solid var(--line);background:var(--chip);color:var(--fg)}
.cc-acts{margin-top:12px}.cc-open{display:inline-block;background:var(--ac);color:var(--onac);text-decoration:none;border:0}
.cc-open:hover,.cc-btn:hover{filter:brightness(1.06)}
.cc-fb{margin:12px 0 0;font-size:13px;color:var(--muted)}.cc-fb a{color:var(--fg);text-decoration:underline;text-underline-offset:3px}.cc-fb span{margin:0 8px}
.cc-fb.show{color:var(--fg);font-size:14px}
.noimg{display:flex;align-items:center;justify-content:center;min-height:240px;color:var(--muted)}
@media (prefers-reduced-motion:no-preference){.hd,.card,.pane,.sec{animation:rise .5s cubic-bezier(.2,.7,.2,1) both}
.card:nth-child(2),.sec:nth-child(2){animation-delay:.06s}.card:nth-child(3),.sec:nth-child(3){animation-delay:.12s}.card:nth-child(n+4){animation-delay:.18s}
@keyframes rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}}`;
const RECS_CSS = `.recs{max-width:1080px;margin:48px auto 0;padding:0 20px;text-align:center}.recs-t{margin:6px 0 18px;font-size:17px;font-weight:700}
.recgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:16px;text-align:left}
.rc{border:1px solid var(--line);background:var(--card);border-radius:16px;overflow:hidden;display:flex;flex-direction:column}
.rc-img{background:var(--imgbg);display:flex;align-items:center;justify-content:center;aspect-ratio:1/1}.rc-img img{max-width:100%;max-height:100%;object-fit:contain}
.rcb{padding:12px 14px 14px;display:flex;flex-direction:column;gap:8px}.rc-n{font-size:16px}.rc-note{margin:0;font-size:13px;color:var(--muted)}
.rc .cc-row{gap:6px}.rc .cc-code{font-size:11px;padding:7px 8px}.rc .cc-btn{font-size:13px;padding:7px 10px}.rc .cc-open{font-size:14px;padding:8px 12px;text-align:center}
.rc .cc-full{font-size:10px}
.rc-img{position:relative;overflow:hidden}.rc-img.nsfw img{filter:blur(26px);transform:scale(1.15)}
.rc-veil{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border:0;background:rgba(0,0,0,.28);color:#fff;font-family:inherit;font-size:18px;font-weight:700;line-height:1.2;letter-spacing:.08em;cursor:pointer}
.rc-veil small{font-size:12px;font-weight:500;letter-spacing:0;opacity:.9}`;
const GALLERY_CSS = `.grid{max-width:1180px;margin:0 auto;padding:8px 20px 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:20px;align-items:start}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;overflow:hidden;transition:border-color .2s}
.card:hover{border-color:var(--ac)}
.card .main img{width:100%;height:auto;max-height:640px;object-fit:contain;background:var(--imgbg)}
.cb{padding:18px 20px 20px}.cb h2{margin:4px 0 0;font-size:22px;line-height:1.3}
.cb .thumbs img{border-radius:10px}`;
function tabsCss(n) {
  let s = `.hd{padding-bottom:20px}
.tabs{max-width:1180px;margin:0 auto;padding:0 20px}.tabs>input{position:absolute;opacity:0;pointer-events:none}
.tabbar{position:sticky;top:0;z-index:2;padding:12px 0;background:var(--bg);display:flex;justify-content:center}
.seg{display:flex;gap:4px;padding:4px;border-radius:999px;border:1px solid var(--line);background:var(--card);overflow-x:auto;max-width:100%;scrollbar-width:none}
.seg label{flex:0 0 auto;padding:8px 18px;border-radius:999px;cursor:pointer;font-weight:600;font-size:15px;color:var(--muted);transition:color .15s,background .15s;white-space:nowrap}
.seg label:hover{color:var(--fg)}
.pane{display:none;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:32px;margin-top:8px;padding:24px;background:var(--card);border:1px solid var(--line);border-radius:20px}
.pimg{border-radius:14px;background:var(--imgbg);background-image:radial-gradient(var(--line) 1px,transparent 1px);background-size:18px 18px;display:flex;align-items:center;justify-content:center;padding:16px;align-self:start;position:sticky;top:76px}
.pimg img{max-height:76vh;width:auto;object-fit:contain;border-radius:8px}
.pinfo h2{margin:6px 0 0;font-size:28px;line-height:1.25}
@media(max-width:760px){.pane{grid-template-columns:1fr;gap:20px;padding:16px}.pimg{position:static}.seg{justify-content:flex-start}.tabbar{justify-content:flex-start}}`;
  for (let i = 0; i < n; i++) s += `#t${i}:checked~.p${i}{display:grid}#t${i}:checked~.tabbar label[for=t${i}]{background:var(--ac);color:var(--onac)}#t${i}:focus-visible~.tabbar label[for=t${i}]{outline:2px solid var(--ac);outline-offset:2px}`;
  return s;
}
// 作品牆：CSS 欄位排成瀑布流；篩選鈕依組數產生
function wallCss(ns) {
  let s = `.wallw{max-width:1280px;margin:0 auto;padding:8px 20px 0}.wallw>input{position:absolute;opacity:0;pointer-events:none}
.wbar{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:0 0 24px}
.wbar label{padding:7px 18px;border-radius:999px;border:1px solid var(--line);background:var(--chip);font-weight:700;font-size:14px;color:var(--muted);cursor:pointer;transition:color .15s,border-color .15s}.wbar label:hover{color:var(--fg);border-color:var(--ac)}
.wall{columns:3 280px;column-gap:16px}
.it{break-inside:avoid;margin:0 0 16px;display:block;position:relative;border-radius:14px;overflow:hidden;background:var(--imgbg)}
.it img{width:100%;height:auto}
.it figcaption{position:absolute;left:0;right:0;bottom:0;padding:28px 14px 10px;font-size:14px;font-weight:700;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.55));opacity:0;transition:opacity .2s;pointer-events:none}
.it:hover figcaption{opacity:1}
.it.tc{background:var(--card);border:1px solid var(--line);padding:18px 18px 14px}.it.tc b{display:block;font-size:19px;margin:2px 0 8px}.it.tc .tx{padding:8px 0;font-size:15px}.it.tc .tx:first-of-type{border-top:0}
@media(hover:none){.it figcaption{opacity:1}}
@media(max-width:560px){.wall{columns:2;column-gap:10px}.it{margin-bottom:10px;border-radius:10px}.it figcaption{font-size:12px;padding:20px 10px 8px}}`;
  s += `#wf0:checked~.wbar label[for=wf0]`;
  ns.forEach((n) => { s += `,#wf${n}:checked~.wbar label[for=wf${n}]`; });
  s += `{background:var(--ac);border-color:var(--ac);color:var(--onac)}`;
  ns.forEach((n) => { s += `#wf${n}:checked~.wall .it:not(.c${n}){display:none}#wf${n}:focus-visible~.wbar label[for=wf${n}]{outline:2px solid var(--ac);outline-offset:2px}`; });
  return s;
}
// 側欄目錄：電腦左邊固定欄（頭像、介紹、目錄），右邊捲動；手機變成一般上下排
const SIDE_CSS = `.sbw{display:block}
.toc{display:flex;flex-direction:column;gap:2px;margin-top:24px;text-align:left}
.toc a{display:flex;gap:12px;align-items:baseline;padding:9px 12px;border-radius:10px;text-decoration:none;font-weight:700;color:var(--fg)}
.toc a span{font-size:12px;color:var(--ac);font-variant-numeric:tabular-nums;letter-spacing:.08em}.toc a:hover{background:var(--bg)}
.sbm{max-width:920px;margin:0 auto;padding:0 20px}
.sbs{padding:40px 0;border-top:1px solid var(--line);scroll-margin-top:12px}.sbs:first-child{border-top:0}
.sbh{display:flex;align-items:baseline;gap:14px;margin-bottom:18px}.sbh .no{font-size:28px;letter-spacing:0;line-height:1}.sbh h2{margin:0;font-size:clamp(24px,3vw,32px);line-height:1.2}
.sbs>.zoom img{width:100%;height:auto;max-height:82vh;object-fit:contain;background:var(--imgbg);border-radius:16px;border:1px solid var(--line)}
.sbs .txs{max-width:62ch}
.sbs .thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;align-items:start}
.sbs .thumbs img{max-height:none;border:1px solid var(--line)}
@media(min-width:900px){.sbw{display:grid;grid-template-columns:320px minmax(0,1fr);align-items:start}
.sbw>.hd{position:sticky;top:0;height:100vh;overflow-y:auto;margin:0;max-width:none;padding:48px 24px 32px;text-align:left;background:var(--card);border-right:1px solid var(--line)}
.sbw>.hd .av{margin:0 0 18px}.sbw>.hd h1{font-size:32px}.sbw>.hd .intro{margin-left:0;font-size:15px}.sbw>.hd .meta,.sbw>.hd .links{justify-content:flex-start}
.sbr{min-width:0;padding-top:16px}.sbr .hx{text-align:left}.ft{margin-left:320px}}
@media(max-width:899px){.toc{flex-direction:row;flex-wrap:wrap;justify-content:center}.toc a{padding:6px 12px;border:1px solid var(--line);border-radius:999px;background:var(--chip);font-size:14px}}`;
// 手帳拼貼：格線紙底、拍立得相框、紙膠帶、貼紙標題、便條紙文字
const SCRAP_CSS = `body{background-color:var(--bg);background-image:linear-gradient(var(--line) 1px,transparent 1px),linear-gradient(90deg,var(--line) 1px,transparent 1px);background-size:24px 24px}
.hd .av{box-shadow:0 0 0 6px #fff,0 6px 16px rgba(0,0,0,.15);transform:rotate(-3deg)}
.hd h1{display:inline-block;padding:4px 18px;background:linear-gradient(transparent 66%,var(--ac) 66%,var(--ac) 94%,transparent 94%);}
.hd .eyebrow{display:table;margin:0 auto 6px;padding:3px 10px;border-radius:6px;border:1.5px dashed var(--ac)}
.scr{max-width:1080px;margin:0 auto;padding:8px 20px 0}
.pg{margin:28px 0 56px}
.stk{display:inline-flex;align-items:baseline;gap:10px;margin:0 0 26px;padding:8px 20px;background:var(--ac);color:var(--onac);border-radius:999px;font-size:22px;transform:rotate(-1.5deg);box-shadow:0 3px 0 rgba(0,0,0,.12)}
.stk span{font-size:12px;letter-spacing:.12em;opacity:.85}
.board{display:flex;flex-wrap:wrap;gap:34px 28px;align-items:flex-start}
.pol{margin:0;background:#fff;padding:12px 12px 14px;border-radius:3px;box-shadow:0 8px 20px rgba(60,40,20,.16);position:relative;flex:0 1 240px;transform:rotate(-2deg)}
.pol.big{flex-basis:380px}.pol:nth-child(3n+2){transform:rotate(2.2deg)}.pol:nth-child(3n){transform:rotate(-.8deg)}
.pol::before{content:"";position:absolute;top:-13px;left:50%;width:96px;height:26px;margin-left:-48px;transform:rotate(-4deg);background:repeating-linear-gradient(45deg,var(--ac) 0 7px,transparent 7px 14px);opacity:.5;border-radius:2px}
.pol:nth-child(even)::before{transform:rotate(5deg);background:repeating-linear-gradient(-45deg,#8CC8D8 0 7px,transparent 7px 14px)}
.pol img{width:100%;height:auto;max-height:520px;object-fit:contain;background:#FAF7F2}
.pol figcaption{margin-top:10px;text-align:center;font-size:15px;color:#4A3B33;font-weight:700}
.memo{flex:0 1 300px;background:#FFFDF6;background-image:repeating-linear-gradient(transparent 0 31px,#EADBC4 31px 32px);padding:22px 22px 18px;border-radius:4px;box-shadow:0 6px 16px rgba(60,40,20,.12);transform:rotate(1.5deg);color:#4A3B33;position:relative}
.memo::before{content:"";position:absolute;top:-8px;left:22px;width:16px;height:16px;border-radius:50%;background:var(--ac);box-shadow:inset -2px -2px 0 rgba(0,0,0,.15)}
.memo .tx{border:0;padding:0 0 8px;line-height:32px}
.pol:hover,.memo:hover{transform:rotate(0) scale(1.02);transition:transform .2s;z-index:1}
@media(max-width:560px){.board{gap:28px 14px}.pol,.pol.big,.memo{flex:1 1 100%}}`;
// 展覽留白：淺灰牆面、白色畫框留邊、下方小牌子
const EXHIBIT_CSS = `.hd{padding:88px 20px 56px}.hd h1{font-weight:400;letter-spacing:.06em;font-size:clamp(30px,5vw,46px)}.eyebrow{color:var(--muted);letter-spacing:.32em}
.hd .av{box-shadow:none;border:1px solid var(--line)}.links a{background:none;border-radius:0;border:0;border-bottom:1px solid var(--line);padding:4px 2px}
.exm{max-width:1100px;margin:0 auto;padding:0 20px}
.ex{padding:64px 0 96px;text-align:center}
.mat{display:inline-block;max-width:100%;background:#fff;padding:clamp(14px,2.4vw,28px);box-shadow:0 1px 2px rgba(0,0,0,.06),0 18px 40px rgba(0,0,0,.10)}
.mat img{max-height:78vh;width:auto;max-width:100%;height:auto;margin:0 auto}
.plq{display:table;margin:36px auto 0;padding:14px 22px;border-left:2px solid var(--ac);background:var(--card);text-align:left;min-width:200px}
.plq .no{color:var(--muted);letter-spacing:.22em}.plq h2{margin:4px 0 0;font-size:20px;font-weight:700}
.ex .txs{max-width:54ch;margin:28px auto 0;text-align:center}.ex .tx{border-top:0;padding:6px 0;color:var(--muted);font-size:15px;line-height:1.9}
.ex .thumbs{gap:56px;margin-top:56px;align-items:center}
.ex .thumbs figure{display:flex;flex-direction:column;align-items:center;max-width:100%}
.ex .thumbs img{width:auto;max-width:100%;max-height:56vh;border-radius:0;background:#fff;padding:clamp(10px,1.6vw,18px);box-shadow:0 12px 30px rgba(0,0,0,.09)}
.ex .thumbs figcaption{margin-top:14px;font-size:13px;letter-spacing:.06em}
.ex+.ex{border-top:1px solid var(--line)}
@media(max-width:560px){.ex{padding:44px 0 64px}.hd{padding:56px 20px 36px}}`;
// 膠捲橫滑：黑色底片條＋齒孔，圖片固定高度左右滑
const FILM_CSS = `.flm{max-width:1280px;margin:0 auto;padding:0 0 0}
.roll{margin:24px 0 56px}
.rh{display:flex;align-items:baseline;gap:14px;padding:0 24px 12px}.rh h2{margin:0;font-size:24px}.rh .rc{margin-left:auto;font-size:13px;color:var(--muted);font-family:Consolas,"Courier New",monospace}
.reel{display:flex;gap:14px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding-inline:24px;padding:32px 24px;background-color:#0A0A0A;background-image:linear-gradient(90deg,#2C2C2C 0 12px,transparent 12px),linear-gradient(90deg,#2C2C2C 0 12px,transparent 12px);background-size:22px 9px;background-repeat:repeat-x;background-position:0 11px,0 calc(100% - 11px);background-attachment:local;scrollbar-width:thin;scrollbar-color:#444 #0A0A0A}
.fr{margin:0;flex:none;scroll-snap-align:start;position:relative}
.fr img{height:340px;width:auto;max-width:80vw;object-fit:contain;background:#000;border-radius:2px}
.fno{position:absolute;top:-24px;left:0;font:11px/1 Consolas,"Courier New",monospace;color:#E8B04B;letter-spacing:.08em}
.fr figcaption{position:absolute;left:0;right:0;bottom:0;padding:16px 8px 6px;font-size:12px;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.7))}
.rtx{max-width:860px;padding:16px 24px 0;columns:2 300px;column-gap:32px}.rtx .tx{break-inside:avoid;padding:8px 0}.rtx .tx:first-child{padding-top:8px}
.hd .av{box-shadow:0 0 0 4px var(--bg),0 0 0 5px var(--ac)}
@media(max-width:560px){.fr img{height:230px}.rh{padding:0 20px 10px}.reel{padding:28px 20px}}`;
const MAG_CSS = `.hd{text-align:left;max-width:1080px;padding:72px 24px 40px;border-bottom:1px solid var(--line)}
.hav .av{margin:0 0 24px}
.hd h1{font-size:clamp(44px,9vw,96px);line-height:1;letter-spacing:-.03em;font-weight:900;margin-top:14px}
.hd .intro,.hx .intro{margin:20px 0 0;max-width:56ch;font-size:18px}.hx{text-align:left;max-width:1080px;padding:44px 24px 0}
.meta{justify-content:flex-start}.links{justify-content:flex-start;gap:18px}.links a{padding:0;border:0;background:none;border-radius:0;text-decoration:underline;text-underline-offset:4px;text-decoration-thickness:1px}
.sec{max-width:1080px;margin:0 auto;padding:56px 24px 64px;border-bottom:1px solid var(--line)}
.rule{display:flex;align-items:baseline;gap:18px;padding-bottom:14px;margin-bottom:32px;border-bottom:2px solid var(--fg)}
.rule .no{font-family:Georgia,"Times New Roman",serif;font-size:44px;line-height:1;letter-spacing:0;text-transform:none;font-weight:700;flex:none}
.rule h2{flex:1;min-width:0;margin:0;font-size:clamp(26px,3.6vw,38px);line-height:1.2;letter-spacing:-.02em;font-weight:900;overflow-wrap:anywhere}
.rule .nm{margin-left:auto;flex:none;font-size:12px;font-weight:700;letter-spacing:.16em;color:var(--muted)}
.sgrid.hastx{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,2fr);gap:44px;align-items:start}
.sgrid.notx .simg{display:flex;justify-content:center}
.stxt .txs{margin:0;padding-left:16px;border-left:3px solid var(--ac)}
.stxt .tx{font-size:16px;line-height:1.8}
.simg img{width:auto;max-width:100%;height:auto;max-height:88vh;object-fit:contain;display:block;margin:0 auto}
.strip{margin-top:40px}.strip .thumbs{flex-direction:row;flex-wrap:wrap;gap:20px;margin:0}.strip .thumbs+.thumbs,.strip .txs+.thumbs{margin-top:28px}.strip .txs{max-width:62ch;margin:28px 0}.strip .txs:first-child{margin-top:0}
.strip figure{flex:0 1 auto;max-width:100%}.strip img{height:320px;width:auto;max-width:100%;max-height:none;object-fit:contain;border-radius:4px}
@media(max-width:760px){.hd{padding:48px 20px 28px}.sec{padding:40px 20px 48px}.sgrid.hastx{grid-template-columns:1fr;gap:24px}.rule{gap:12px}.rule .no{font-size:34px}.strip img{height:auto;width:100%}}`;

// ───────── 完整版型：個人連結頁（像 link-in-bio，用區塊整合排單、委託表單、商店、贊助…） ─────────
// 區塊種類；auto＝從帳本自動帶入；half＝電腦版可以和相鄰的同類區塊並排
const BLOCKS = [
  { id: 'note', name: '公告', desc: '一段醒目文字', icon: '📢' },
  { id: 'buttons', name: '按鈕連結', desc: '一行一個大按鈕', icon: '🔗', half: true },
  { id: 'cards', name: '圖片卡片', desc: '一欄／兩欄／橫向', icon: '🖼' },
  { id: 'heading', name: '小標題', desc: '把區塊分組', icon: '➖' },
  { id: 'status', name: '委託狀態', desc: '開放／暫停、名額', icon: '📊', auto: true, artist: true, half: true },
  { id: 'price', name: '價目表', desc: '從價目表方案帶入', icon: '💰', auto: true, artist: true, half: true },
  { id: 'works', name: '作品集', desc: '資料卡裡的作品集', icon: '🎨', auto: true },
  { id: 'card', name: '名片代碼', desc: '對方一鍵加進名冊', icon: '🪪', auto: true }
];
const MAX_BLOCKS = 30, MAX_ITEMS = 8;
const LAYOUTS = [{ id: 'simple', name: '簡易', desc: '原本的作品集網頁（三種樣式）' }, { id: 'full', name: '完整', desc: '個人連結頁：用區塊整合排單、委託表單、商店、贊助' }];
const bid = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const imgRef = (i) => (i && i.file ? { file: String(i.file), name: str(i.name, 120) } : null);
// 整理區塊資料（存檔與同步前用）
function cleanBlocks(list, kind) {
  const ok = new Set(BLOCKS.filter((b) => kind !== 'client' || !b.artist).map((b) => b.id));
  return (Array.isArray(list) ? list : []).filter((b) => b && ok.has(b.type)).slice(0, MAX_BLOCKS).map((b) => {
    const o = { id: str(b.id, 40) || bid(), type: b.type };
    if (b.hidden) o.hidden = true;
    if (b.type === 'note' || b.type === 'heading') o.text = str(b.text, b.type === 'note' ? 600 : 60);
    if (b.type === 'status') o.cap = Math.max(0, Math.min(99, Math.floor(Number(b.cap) || 0)));
    if (b.type === 'price') { o.ids = (Array.isArray(b.ids) ? b.ids : []).map((x) => str(x, 40)).filter(Boolean).slice(0, 12); o.title = str(b.title, 30); }
    if (b.type === 'works') o.title = str(b.title, 30);
    if (b.type === 'buttons') { o.main = b.main !== false; o.items = (Array.isArray(b.items) ? b.items : []).slice(0, MAX_ITEMS).map((x) => ({ label: str(x && x.label, 40), sub: str(x && x.sub, 60), url: str(x && x.url, 600).trim() })); }
    if (b.type === 'cards') { o.layout = ['two', 'one', 'wide'].includes(b.layout) ? b.layout : 'two'; o.items = (Array.isArray(b.items) ? b.items : []).slice(0, MAX_ITEMS).map((x) => Object.assign({ title: str(x && x.title, 40), sub: str(x && x.sub, 120), tag: str(x && x.tag, 12), url: str(x && x.url, 600).trim() }, x && x.image && x.image.file ? { image: imgRef(x.image) } : {})); }
    return o;
  });
}
// 第一次切到完整版型時的預設區塊
function defaultBlocks(kind, p) {
  p = p || {};
  const out = [];
  if (kind !== 'client') out.push({ id: bid(), type: 'status', cap: 0 });
  out.push({ id: bid(), type: 'buttons', main: true, items: kind !== 'client' ? [{ label: '填寫委託表單', sub: '', url: '' }, { label: '委託須知', sub: '', url: p.priceUrl || '' }] : [{ label: '', sub: '', url: '' }] });
  if (kind !== 'client') out.push({ id: bid(), type: 'price', ids: [] });
  out.push({ id: bid(), type: 'heading', text: kind !== 'client' ? '商店與贊助' : '其他連結' });
  out.push({ id: bid(), type: 'cards', layout: 'two', items: [{ title: '', sub: '', tag: '', url: '' }] });
  out.push({ id: bid(), type: 'works' });
  out.push({ id: bid(), type: 'card' });
  return out;
}
const LINKS_CSS = `.lp{max-width:560px;margin:0 auto;padding:40px 18px 8px}
.lp .hd{padding:0 0 24px;max-width:none}.lp .hd h1{font-size:clamp(26px,6vw,34px)}.lp .intro{font-size:15px;white-space:pre-line}
.lp-main{display:flex;flex-direction:column;gap:12px}
.bk{border:1px solid var(--line);background:var(--card);border-radius:18px;padding:16px 18px;min-width:0}
.bk-h{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin:0 0 8px}.bk-h h2{margin:0;font-size:16px}.bk-h a{font-size:13px;font-weight:700;color:var(--ac);text-decoration:none;white-space:nowrap}
.bk-note{border:1.5px dashed var(--ac);background:color-mix(in srgb,var(--ac) 7%,transparent);display:flex;gap:10px;font-size:15px;white-space:pre-line}
.bk-head{border:0;background:none;padding:14px 4px 0;font-size:13px;letter-spacing:.12em;color:var(--muted);font-weight:700}
.st-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.pill{font-size:13px;font-weight:700;padding:3px 12px;border-radius:999px;border:1px solid var(--line);color:var(--muted);white-space:nowrap}
.pill.on{background:color-mix(in srgb,#2F9E6B 16%,transparent);border-color:transparent;color:#2F8A5E}.pill::before{content:"●";margin-right:5px;font-size:10px;vertical-align:1px}
.st-n{font-size:15px;margin-top:10px}.st-n strong{font-size:26px;font-variant-numeric:tabular-nums}
.bar{height:8px;border-radius:99px;background:var(--line);margin-top:8px;overflow:hidden}.bar i{display:block;height:100%;background:var(--ac);border-radius:99px}
.st-ft{display:flex;justify-content:space-between;gap:8px;font-size:13px;color:var(--muted);margin-top:10px}.st-ft a{color:var(--ac);font-weight:700;text-decoration:none;white-space:nowrap}
.bk-btns{border:0;background:none;padding:0;display:flex;flex-direction:column;gap:12px}
.lbtn{display:flex;align-items:center;gap:12px;border-radius:16px;padding:15px 18px;font-size:16px;font-weight:700;border:1px solid var(--line);background:var(--card);text-decoration:none;transition:border-color .15s,filter .15s}
.lbtn:hover{border-color:var(--ac)}.lbtn.main{background:var(--ac);color:var(--onac);border-color:var(--ac)}.lbtn.main:hover{filter:brightness(1.06)}
.lbtn span{min-width:0}.lbtn small{display:block;font-size:12px;font-weight:400;opacity:.78}.lbtn .go{margin-left:auto;opacity:.65;flex:none}
.pr{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-top:1px solid var(--line);font-size:15px}.pr:first-of-type{border-top:0}
.pr em{font-style:normal;color:var(--muted);font-size:12px;margin-left:6px}.pr b{font-variant-numeric:tabular-nums;white-space:nowrap}
.bk-cards{border:0;background:none;padding:0;display:grid;gap:12px}.bk-cards.two{grid-template-columns:1fr 1fr}
.tile{display:flex;flex-direction:column;border:1px solid var(--line);background:var(--card);border-radius:18px;overflow:hidden;text-decoration:none;transition:border-color .15s}.tile:hover{border-color:var(--ac)}
.tile .ti{aspect-ratio:4/3;background:var(--imgbg);position:relative;overflow:hidden}.tile .ti img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.tile .tt{padding:10px 14px 12px}.tile b{font-size:15px}.tile .tt span{display:block;font-size:13px;color:var(--muted);margin-top:2px}
.tile .tt .tag2,.tag2{display:inline-block;color:var(--onac);margin-top:0;font-size:11px;padding:1px 8px;border-radius:99px;background:var(--ac);color:var(--onac);margin-left:6px;vertical-align:2px;font-weight:700}
.bk-cards.wide .tile{flex-direction:row}.bk-cards.wide .ti{width:36%;aspect-ratio:auto;min-height:120px;flex:none}.bk-cards.wide .tt{padding:14px 16px;align-self:center}.bk-cards.wide .go{display:inline-block;margin-top:6px;font-size:13px;font-weight:700;color:var(--ac)}
.wk-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.wk{margin:0;min-width:0}
.wk .zoom img,.wk .noim{width:100%;aspect-ratio:1;object-fit:cover;border-radius:12px;background:var(--imgbg)}
.wk .noim{display:flex;align-items:center;justify-content:center;font-size:13px;color:var(--muted);padding:8px;text-align:center}
.wk figcaption{font-size:12px;color:var(--muted);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wk-more{margin-top:12px;border-top:1px solid var(--line);padding-top:10px}.wk-more summary{cursor:pointer;font-weight:700;font-size:14px;color:var(--ac);list-style:none}.wk-more summary::-webkit-details-marker{display:none}
.wk-more[open] summary .o{display:none}.wk-more:not([open]) summary .c{display:none}
.wk-set{margin-top:16px}.wk-set h3{margin:0;font-size:16px}.wk-set .thumbs{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}.wk-set .thumbs img{border-radius:10px;max-height:none}
.lp .cc,.lp .shr{max-width:none;margin:0;padding:0}.lp .cc-in{border-radius:18px}
.lp-main>.cc{order:0}.lp~.ft{padding-top:28px}
@media(min-width:960px){.lp.two{max-width:1120px;display:grid;grid-template-columns:340px minmax(0,1fr);gap:36px;padding:56px 32px 8px;align-items:start}
.lp.two .lp-side{position:sticky;top:32px;border:1px solid var(--line);background:var(--card);border-radius:24px;padding:32px 24px}
.lp.two .hd{padding:0}.lp.two .lp-main{display:grid;grid-template-columns:1fr 1fr;gap:14px}.lp.two .lp-main>*{grid-column:1/-1}.lp.two .lp-main>.half{grid-column:auto}
.lp.two .bk-head{padding-top:8px}.lp.two .bk-cards.two .ti{aspect-ratio:16/9}.lp.two .wk-grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}}
@media(max-width:380px){.bk-cards.two{grid-template-columns:1fr}}`;
// data：同 render，另外有 links:[已整理、圖片已換成網址、自動區塊已算好的區塊]、wide:'two'|'one'
function renderLinks(data, opts) {
  opts = opts || {};
  const kind = opts.kind === 'artist' || (!opts.kind && data.role === 'artist') ? 'artist' : 'client';
  const Wd = WORDS[kind];
  const sets = (data.sets || []).map((s, i) => ({
    n: i + 1, name: s.name || FX(`${Wd.item} ${num(i + 1)}`), img: okImg(s.img), nsfw: !!s.nsfw,
    texts: (s.extras || []).filter((x) => x.kind !== 'image' && x.text).map((x) => x.text),
    imgs: (s.extras || []).filter((x) => x.kind === 'image' && okImg(x.img)).map((x) => ({ src: x.img, cap: x.text || '', nsfw: !!x.nsfw })),
    seq: seqOf(s.extras)
  }));
  const boxes = [];
  const zoom = (src, alt, cls, sn, nsfw) => {
    if (!src) return '';
    const id = 'z' + boxes.length;
    boxes.push(opts.lite ? `<a class="lb" id="${id}" href="#_"><img alt="${h(alt)}" data-z="${id}"></a>` : `<a class="lb" id="${id}" href="#_"><img src="${h(src)}" alt="${h(alt)}"></a>`);
    return `<a class="zoom ${cls || ''}" href="#${id}"><img src="${h(src)}" alt="${h(alt)}"${sn ? ` data-s="${sn}"` : ''}${nsfw ? ' data-n="1"' : ''} loading="lazy"></a>`;
  };
  const ac = data.avatarCrop, gifAv = /^data:image\/gif;/.test(data.avatar || '') && ac && ac.w > 0;
  const av = !okImg(data.avatar) ? '' : gifAv
    ? `<span class="av avg" role="img" aria-label="${h(data.nickname || '')} 的頭像"><img class="avgi" src="${h(data.avatar)}" alt="" style="width:${+ac.w.toFixed(3)}%;left:${-ac.l.toFixed(3)}%;top:${-ac.t.toFixed(3)}%"></span>`
    : `<img class="av" src="${h(data.avatar)}" alt="${h(data.nickname || '')} 的頭像">`;
  const socials = (data.socials || []).map((s) => ({ p: s.platform, u: okUrl(s.url) })).filter((s) => s.u);
  const links = socials.length ? `<nav class="links">${socials.map((s) => `<a href="${h(s.u)}" target="_blank" rel="noopener">${h(s.p || s.u.replace(/^https?:\/\/(www\.)?/, ''))}</a>`).join('')}</nav>` : '';
  const tags = (Array.isArray(data.tags) ? data.tags : []).map((t) => str(t, 24).replace(/^#+/, '').trim()).filter(Boolean).slice(0, 20);
  const status = str(data.status, 20).trim();
  const meta = (status || tags.length) ? `<div class="meta">${status ? `<span class="st">${h(stTx(status))}</span>` : ''}${tags.map((t) => `<span class="tag">#${h(t)}</span>`).join('')}</div>` : '';
  const head = `<header class="hd">${av}<div class="eyebrow">${kind === 'artist' ? 'ILLUSTRATOR' : 'COMMISSIONER'}</div><h1>${h(data.nickname || '')}</h1>${data.intro ? `<p class="intro">${h(data.intro)}</p>` : ''}${meta}${links}</header>`;
  const ext = (u) => { const x = okUrl(u); return x ? ` href="${h(x)}" target="_blank" rel="noopener"` : ''; };
  const code = okCode(opts.card);
  const web = (okUrl(opts.webUrl) || WEB_APP).replace(/#.*$/, '');
  let hasCard = false;
  const one = (b) => {
    switch (b.type) {
      case 'note': return b.text ? `<section class="bk bk-note"><span aria-hidden="true">📢</span><div>${h(b.text)}</div></section>` : '';
      case 'heading': return b.text ? `<h2 class="bk bk-head">${h(b.text)}</h2>` : '';
      case 'status': {
        const st = b.open || status;
        const on = /開放|open/i.test(st), used = (b.work || 0) + (b.queue || 0), cap = b.cap || 0;
        const pct = cap ? Math.min(100, Math.round(used / cap * 100)) : 0;
        return `<section class="bk bk-st"><div class="st-top"><span class="eyebrow">COMMISSION</span>${st ? `<span class="pill ${on ? 'on' : ''}">${h(stTx(st))}</span>` : ''}</div>
${cap ? `<div class="st-n">名額 <strong>${Math.min(used, cap)}</strong> / ${cap}</div><div class="bar"><i style="width:${pct}%"></i></div>` : `<div class="st-n">目前 <strong>${used}</strong> 件委託</div>`}
<div class="st-ft"><span>製作中 ${num(b.work || 0)}・排隊 ${num(b.queue || 0)}</span>${okUrl(b.url) ? `<a${ext(b.url)}>看排單 →</a>` : ''}</div></section>`;
      }
      case 'buttons': {
        const its = (b.items || []).filter((x) => x.label && okUrl(x.url));
        return its.length ? `<section class="bk bk-btns">${its.map((x, i) => `<a class="lbtn ${i === 0 && b.main ? 'main' : ''}"${ext(x.url)}><span>${h(x.label)}${x.sub ? `<small>${h(x.sub)}</small>` : ''}</span><span class="go" aria-hidden="true">→</span></a>`).join('')}</section>` : '';
      }
      case 'price': {
        const its = b.items || [];
        if (!its.length) return '';
        return `<section class="bk bk-pr"><div class="bk-h"><h2>${h(b.title || FX('價目表'))}</h2>${okUrl(b.url) ? `<a${ext(b.url)}>完整價目 →</a>` : ''}</div>${its.map((x) => `<div class="pr"><span>${h(x.name)}${x.spec ? `<em>${h(x.spec)}</em>` : ''}</span><b>${h(x.price)}</b></div>`).join('')}</section>`;
      }
      case 'cards': {
        const its = (b.items || []).filter((x) => x.title || okImg(x.img));
        if (!its.length) return '';
        return `<section class="bk bk-cards ${b.layout || 'two'}">${its.map((x) => `<a class="tile"${ext(x.url)}>${okImg(x.img) ? `<div class="ti"><img src="${h(x.img)}" alt="" loading="lazy"></div>` : ''}<div class="tt"><b>${h(x.title)}</b>${x.tag ? `<span class="tag2">${h(x.tag)}</span>` : ''}${x.sub ? `<span>${h(x.sub)}</span>` : ''}${b.layout === 'wide' && okUrl(x.url) ? '<span class="go">前往 →</span>' : ''}</div></a>`).join('')}</section>`;
      }
      case 'works': {
        if (!sets.length) return '';
        const more = sets.some((s) => s.texts.length || s.imgs.length);
        const total = sets.reduce((a, s) => a + s.imgs.length + (s.img ? 1 : 0), 0);
        return `<section class="bk bk-works"><div class="bk-h"><h2>${h(b.title || FX(kind === 'artist' ? '作品集' : '我的設定'))}</h2></div>
<div class="wk-grid">${sets.map((s) => { const c = s.img || (s.imgs[0] && s.imgs[0].src); return `<figure class="wk">${c ? zoom(c, s.name, '', s.n, s.img ? s.nsfw : s.imgs[0].nsfw) : `<div class="noim">${h(s.name)}</div>`}<figcaption>${h(s.name)}</figcaption></figure>`; }).join('')}</div>
${more ? `<details class="wk-more"${opts.static ? ' open' : ''}><summary><span class="o">看全部${kind === 'artist' ? '作品' : '設定'}（${num(total)} 張） ▾</span><span class="c">收起 ▴</span></summary>${sets.map((s) => s.seq.length ? `<div class="wk-set"><h3>${h(s.name)}</h3>${seqHtml(s.seq, (x) => zoom(x.src, x.cap || s.name, '', s.n, x.nsfw))}</div>` : '').join('')}</details>` : ''}</section>`;
      }
      case 'card': if (!code) return ''; hasCard = true; return opts.static ? cardStatic(code, data.nickname) : cardBlock(code, data.nickname, opts.webUrl);
      default: return '';
    }
  };
  // 電腦版並排：連續兩個可以並排的區塊才並排，落單的佔整行
  const parts = (Array.isArray(data.links) ? data.links : []).filter((b) => b && !b.hidden).map((b) => ({ html: one(b), half: !!(BLOCKS.find((x) => x.id === b.type) || {}).half })).filter((x) => x.html);
  for (let i = 0; i < parts.length; i++) if (parts[i].half && parts[i + 1] && parts[i + 1].half) { parts[i].pair = parts[i + 1].pair = true; i++; }
  const main = parts.map((x) => (x.pair ? x.html.replace(/^<(section|h2) class="/, '<$1 class="half ').replace(/^<section class="cc"/, '<section class="cc half"') : x.html)).join('\n');
  const title = `${data.nickname || ''}`;
  const hasNsfw = !!data.avatarNsfw || sets.some((s) => s.nsfw || s.imgs.some((x) => x.nsfw));
  const gate = hasNsfw && !opts.static ? `<input type="checkbox" id="agok" class="agok" aria-hidden="true"><div class="agate" role="dialog" aria-modal="true" aria-labelledby="agt"><div class="agbox"><div class="agicon">18+</div><h2 id="agt">內含 R18 圖面</h2><p>這個網頁有成人向（NSFW）的圖片。請確認你已年滿 18 歲，再繼續觀看。</p><label for="agok" class="agyes">我已滿 18 歲，繼續觀看</label><a class="agno" href="https://www.google.com/" target="_top" rel="noopener">未滿 18 歲，離開</a></div></div>` : '';
  const css = theme('gallery', opts.bg) + BASE_CSS + LINKS_CSS + (opts.static ? STATIC_CSS + '.lp.two{display:block!important}.lp-side{position:static!important}' : '') + (gate ? GATE_CSS : '');
  const share = !opts.static && okUrl(opts.shareUrl) ? shareBlock(okUrl(opts.shareUrl)) : '';
  return finalize(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(title)}</title>${code ? `<meta name="alcard" content="${h(code)}">` : ''}${opts.font === false ? '' : FONT_LINK}<style>${css}</style></head>
<body class="s-links">${gate}<div class="lp ${data.wide === 'one' ? 'one' : 'two'}"><aside class="lp-side">${head}</aside><main class="lp-main">${main}${share}</main></div>${opts.lite && boxes.length ? LITE_JS : ''}<footer class="ft">用「<a href="${DOWNLOAD}" target="_blank" rel="noopener">繪師委託帳本</a>」製作</footer>${boxes.join('')}</body></html>`, opts);
}

// 名片代碼匯入用：從發布的網頁裡取出內嵌圖片（設定圖、補充圖；頭像不算），依出現順序、去掉重複
const OC_URL_RE = /^https:\/\/script\.google\.com\/(a\/[^\/]+\/)?macros\/s\/[A-Za-z0-9_-]+\/exec\?oc=[12]$/;
function rawUrl(ocUrl) { return OC_URL_RE.test(String(ocUrl || '')) ? ocUrl + '&raw=1' : ''; }
function extractImages(html) {
  const out = [], seen = new Set();
  const unh = (t) => String(t).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const re = /<img src="(data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+\/=]+)" alt="([^"]*)"( data-s="(\d+)")?( data-n="1")?/g;
  let m;
  // set：第幾組（1.7.1 起的網頁才有；舊網頁是 0）
  while ((m = re.exec(String(html || ''))) && out.length < 60) { if (seen.has(m[1])) continue; seen.add(m[1]); out.push({ src: m[1], name: unh(m[2]).slice(0, 80), set: +(m[4] || 0), nsfw: !!m[5] }); }
  return out;
}
const API = { PARTS, cleanOrder, BLOCKS, LAYOUTS, MAX_BLOCKS, MAX_ITEMS, cleanBlocks, defaultBlocks, renderLinks, WEB_APP, rawUrl, extractImages, DOWNLOAD, MAX_SETS, MAX_EXTRAS, STYLES, BG_PRESETS, okHex, isDark, cleanSets, emptySet, render };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else window.OcPage = API;
})();
