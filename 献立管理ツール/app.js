'use strict';
/* =========================================================
   献立管理：アプリ本体
   ========================================================= */

/* ---------- 小さな道具 ---------- */
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const r3 = x => Math.round(x*1000)/1000;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const clone = o => JSON.parse(JSON.stringify(o));
const hira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const norm = s => hira(String(s || '').normalize('NFKC').trim().toLowerCase());
/* 濁点・半濁点を無視した比較用（「びき」でも「ひき」に当たる） */
const loose = s => norm(s).normalize('NFD').replace(/[゙゚]/g, '').normalize('NFC');
const ymd = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const parseYmd = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const today0 = () => { const d = new Date(); d.setHours(0,0,0,0); return d; };
const todayStr = () => ymd(new Date());
const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);
const WD = '日月火水木金土';
const md = d => `${d.getMonth()+1}/${d.getDate()}`;
const mdw = d => `${md(d)}(${WD[d.getDay()]})`;
const yen = n => '¥' + Math.round(n).toLocaleString('ja-JP');
const isUrl = s => /^https?:\/\/\S+$/i.test(s);
const urlsIn = s => (String(s || '').match(/https?:\/\/[^\s　]+/g) || []);

const unitKind = u => u==='g' ? 'g' : u==='ml' ? 'ml' : PREFIX_UNITS.includes(u) ? 'spoon' : u==='合' ? 'go' : (u==='少々'||u==='適量') ? 'free' : 'count';
const QTY_CHIPS = {
  count:[1/4,1/3,1/2,2/3,3/4,1,1.5,2,3,4,5,6,8,10],
  g:[50,100,150,200,250,300,350,400,500,600,800,1000],
  ml:[50,100,150,200,300,400,500,1000],
  spoon:[1/2,1,1.5,2,3,4,5,6], go:[1,1.5,2,3,4,5], free:[]
};
const FR = [[1/4,'1/4'],[1/3,'1/3'],[1/2,'1/2'],[2/3,'2/3'],[3/4,'3/4']];
function fmtQty(q){
  if (q == null) return '';
  const w = Math.floor(q + 1e-9), f = q - w;
  if (f < 0.01) return String(w);
  if (f > 0.99) return String(w+1);
  for (const [v,s] of FR) if (Math.abs(f - v) < 0.02) return w ? `${w}と${s}` : s;
  return String(Math.round(q*100)/100);
}
function fmtAmount(q, u){
  if (!u) return q == null ? '' : fmtQty(q);
  if (unitKind(u) === 'free') return u;
  if (q == null) return u;
  return PREFIX_UNITS.includes(u) ? u + fmtQty(q) : fmtQty(q) + u;
}
/* 1袋(6個) のような「入り数」 */
const PACK_UNITS = ['袋','パック','箱','缶','束','房'];
const INNER_UNITS = ['個','本','枚','切れ','玉','g','ml'];
const PER_CHIPS = [2,3,4,5,6,8,10,12,15,20];
function fmtPack(q, u, per, pu){ const b = fmtAmount(q, u); return (per && pu && q != null && PACK_UNITS.includes(u)) ? `${b}(${fmtAmount(r3(q * per), pu)})` : b; }
const amtLabel = (q, u, per, pu) => !u ? '量' : (q == null && unitKind(u) !== 'free') ? (per && pu ? `量未定(1${u}${per}${pu}入り)` : '量未定') : fmtPack(q, u, per, pu);
/* 入り数つきの量を、中身の単位（個など）に直す */
function toInner(it){
  const { per, perUnit, ...rest } = it;
  if (per && perUnit && PACK_UNITS.includes(it.unit)) return { ...rest, qty: it.qty == null ? null : r3(it.qty * per), unit: perUnit, pack: { unit: it.unit, n: per } };
  return rest;
}
const packOf = name => { const p = state.packs || {}; if (name in p) return p[name] || null; return DEFAULT_PACKS[name] || null; };
function rememberPack(name, unit, per, pu){ if (name && per && pu && PACK_UNITS.includes(unit)) (state.packs ||= {})[name] = { unit, n: per, inner: pu }; }
function parseQty(s){
  s = String(s ?? '').normalize('NFKC').replace(/\s+/g,' ').trim();
  if (!s) return null;
  let m;
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*(?:と|\s)\s*(\d+)\/(\d+)$/))) return +m[1] + m[2]/m[3];
  if ((m = s.match(/^(\d+)\/(\d+)$/))) return m[1]/m[2];
  if (/^\d+(?:\.\d+)?$/.test(s)) return +s;
  if (s === '半分') return 0.5;
  return NaN;
}
function stepOf(q, u){
  const k = unitKind(u);
  if (k === 'g' || k === 'ml') return (q != null && q < 50) ? 10 : 50;
  if (k === 'spoon' || k === 'go') return 0.5;
  /* 1未満の量は1/4ずつ増減する（0から増やすときは1ずつ） */
  return (q != null && q > 0 && q < 1) ? 0.25 : 1;
}
function roundQty(q, u){
  const k = unitKind(u);
  if (k === 'g' || k === 'ml') return Math.max(10, Math.round(q/10)*10);
  if (k === 'spoon' || k === 'go') return Math.max(0.5, Math.round(q*2)/2);
  return Math.max(0.25, Math.round(q*4)/4);
}

/* ---------- 辞書の準備 ---------- */
const DICT = new Map();
for (const [cat, src] of Object.entries(DICT_SRC)) for (const e of src.split(',')) {
  const [name, unit, r] = e.split('/');
  DICT.set(name, { name, unit, cat, r: norm(r || name) });
}
const ALIAS = [];
for (const [keys, names] of Object.entries(ALIAS_SRC)) {
  const list = names.split(',');
  for (const k of keys.split(',')) ALIAS.push({ k: loose(k), names: list });
}
const PRESETS = {};
for (const [name, type, src, tags] of PRESET_SRC) {
  PRESETS[name] = { type, tags: tags ? tags.split(',') : [], items: src.split(',').map(x => { const [n,q,u] = x.split(':'); return { name:n, qty: q==='' ? null : +q, unit:u }; }) };
}

/* ---------- 保存データ ---------- */
const LS_KEY = 'kondate-kanri-v1';
function defaultState(){
  return { meals:[], pantry:[], library:{}, recipeMeta:{}, hiddenPresets:{}, custom:{}, usage:{}, lastAmt:{}, prices:{}, spend:[],
           shopChecked:{}, shopAmt:{}, shopSkip:{}, shopDismiss:{}, lowDismiss:{}, shopNoStock:{}, noStockNames:{}, packs:{}, buyAmt:{}, shopHistory:[], family:{}, startMenu:true, askedDone:{}, extras:[], shopDays:7, shopFrom:'', shopTo:'', shopExclude:{}, people:2, theme:'auto',
           trash:[], lastBackup:'', tab:'plan', planView:'list', pantryPlace:'すべて', ver:2 };
}
function load(){
  let s = null;
  try { s = JSON.parse(localStorage.getItem(LS_KEY)); } catch(e) {}
  const st = Object.assign(defaultState(), s || {});
  state = st; /* 食材の分類を調べる関数が state を使うため先に入れる */
  for (const m of st.meals) if (!m.kind) m.kind = 'cook';
  for (const p of st.pantry) migratePantry(p);
  const limit = Date.now() - 30*86400000;
  st.trash = (st.trash || []).filter(t => new Date(t.at).getTime() > limit);
  if (st.tab === 'shop' || st.tab === 'pantry' || st.tab === 'recipe' || st.tab === 'plan') {} else st.tab = 'plan';
  return st;
}
let state;
function save(){ try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch(e) { toast('保存できませんでした（容量不足の可能性）'); } if (typeof gdOnSave === 'function') gdOnSave(); }

/* ---------- 食材 ---------- */
const getIng = name => state.custom[name] || DICT.get(name) || null;
const catOf = name => getIng(name)?.cat || 'その他';
const defUnit = name => getIng(name)?.unit || '個';
function allIngs(){ const m = new Map(DICT); for (const k in state.custom) m.set(k, state.custom[k]); return [...m.values()]; }
function learn(name, unit){
  if (!name || getIng(name)) return;
  state.custom[name] = { name, unit: unit && unitKind(unit) !== 'free' ? unit : '個', cat:'その他', r:norm(name) };
}
const bumpUsage = name => { state.usage[name] = (state.usage[name] || 0) + 1; };
function canonName(s){
  const t = String(s || '').trim(); if (!t) return '';
  const q = norm(t);
  for (const it of allIngs()) if (norm(it.name) === q || it.r === q) return it.name;
  const a = ALIAS.find(a => a.k === loose(t) && a.names.length === 1);
  return a ? a.names[0] : t;
}
function searchIngredients(q, limit=8){
  const lq = loose(q); if (!lq) return [];
  const score = new Map();
  const add = (it, s) => { const cur = score.get(it.name); if (!cur || s < cur[0]) score.set(it.name, [s, it]); };
  for (const it of allIngs()) {
    const n = loose(it.name), r = loose(it.r || it.name);
    let s;
    if (n === lq || r === lq) s = 0;
    else if (n.startsWith(lq) || r.startsWith(lq)) s = 1;
    else if (n.includes(lq) || r.includes(lq)) s = 3;
    else continue;
    add(it, s*100 - Math.min(state.usage[it.name] || 0, 30)*2 + n.length);
  }
  for (const a of ALIAS) {
    if (!(a.k.startsWith(lq) || (lq.length >= 2 && lq.startsWith(a.k)))) continue;
    for (const n of a.names) { const it = getIng(n); if (it) add(it, 200 - Math.min(state.usage[n] || 0, 30)*2 + n.length); }
  }
  return [...score.values()].sort((a,b) => a[0]-b[0]).slice(0, limit).map(x => x[1]);
}
function defaultMode(name){
  if (PRESENCE_NAMES.includes(name)) return 'presence';
  if (catOf(name) === '調味料') return 'level';
  return 'qty';
}
function defaultPlace(name){
  if (ROOM_TEMP.includes(name)) return '常温';
  if (FRIDGE_SEASONINGS.includes(name)) return '冷蔵';
  if (['中華麺','焼きそば麺','うどん','餃子の皮','春巻きの皮'].includes(name)) return '冷蔵';
  return PLACE_BY_CAT[catOf(name)] || '冷蔵';
}
function shelfDays(name){ return SHELF_BY_NAME[name] ?? SHELF_BY_CAT[catOf(name)] ?? null; }
const autoExp = name => { const d = shelfDays(name); return d ? ymd(addDays(today0(), d)) : ''; };
function migratePantry(p){
  if (!p.mode) {
    p.mode = defaultMode(p.name);
    if (p.mode === 'level') { p.level = (p.qty == null || p.qty > 0) ? '多い' : 'なし'; p.qty = null; }
    if (p.mode === 'presence') p.qty = (p.qty == null || p.qty > 0) ? null : 0;
  }
  if (!p.place) p.place = defaultPlace(p.name);
  if (p.exp == null) p.exp = '';
  if (p.staple == null) p.staple = false;
  if (p.min === undefined) p.min = null;
}

/* ---------- 在庫 ---------- */
const pantryOf = name => state.pantry.filter(p => p.name === name);
const isAvail = p => p.mode === 'level' ? p.level !== 'なし' : (p.qty == null || p.qty > 0);
/* 期限まであと何日か（在庫切れの物・期限のない物は null） */
const expLeft = p => (p.exp && isAvail(p)) ? daysBetween(todayStr(), p.exp) : null;
const isExpired = p => { const d = expLeft(p); return d != null && d < 0; };
const isSoon = p => { const d = expLeft(p); return d != null && d >= 0 && d <= SOON_DAYS; };
/* 料理に使える在庫：在庫があり、期限が過ぎていない物 */
const isUsable = p => isAvail(p) && !isExpired(p);
const pantryFind = name => pantryOf(name).find(isUsable);
const pantryHas = name => !!pantryFind(name);
function fmtPantry(p){
  if (p.mode === 'level') return p.level === 'なし' ? 'なし' : '残り' + p.level;
  if (p.mode === 'presence') return p.qty === 0 ? 'なし' : 'あり';
  return p.qty == null ? 'あり' : p.qty === 0 ? '切れ' : fmtAmount(p.qty, p.unit);
}
function isLow(p){
  if (p.mode === 'level') return p.level === '少ない' || p.level === 'なし';
  if (p.mode === 'presence') return p.qty === 0;
  if (p.qty === 0) return true;
  return p.min != null && p.qty != null && p.qty < p.min;
}
function addToPantry(name, qty, unit){
  name = String(name || '').trim(); if (!name) return;
  unit = unit || defUnit(name);
  learn(name, unit);
  const ps = pantryOf(name);
  const lv = ps.find(p => p.mode === 'level');
  /* 在庫切れから補充したときは、前の期限を引き継がずに目安を付け直す */
  if (lv) { if (!isUsable(lv)) lv.exp = autoExp(name); lv.level = '多い'; return lv; }
  const pr = ps.find(p => p.mode === 'presence');
  if (pr) { if (!isUsable(pr)) pr.exp = autoExp(name); pr.qty = null; return pr; }
  if (unitKind(unit) === 'free') qty = null;
  let p = ps.find(x => x.unit === unit) || (qty == null ? ps.find(x => x.qty == null || x.qty === 0) : null);
  if (p) {
    /* 在庫切れ・期限切れの物を買い足したときは、期限の目安を付け直す */
    const stale = p.qty === 0 || isExpired(p);
    if (qty == null) { if (p.qty === 0) p.qty = null; }
    else p.qty = (p.qty == null || p.qty === 0) ? qty : r3(p.qty + qty);
    if (stale || !p.exp) p.exp = autoExp(name);
    return p;
  }
  const mode = defaultMode(name);
  p = { id:uid(), name, qty: mode === 'qty' ? qty : null, unit, mode, level: mode === 'level' ? '多い' : undefined,
        exp: autoExp(name), place: defaultPlace(name), staple:false, min:null };
  state.pantry.push(p);
  return p;
}
function consume(items){
  const out = [];
  for (const it of items) {
    if (it.qty == null) continue;
    const p = state.pantry.find(x => x.mode === 'qty' && x.name === it.name && x.unit === it.unit && x.qty != null && x.qty > 0);
    if (!p) continue;
    const d = Math.min(p.qty, it.qty);
    p.qty = r3(p.qty - d);
    out.push({ name:it.name, unit:it.unit, qty:d });
    if (p.qty <= 0 && !p.staple && !['調味料','乾物・缶詰','主食・粉'].includes(catOf(p.name))) state.pantry = state.pantry.filter(x => x !== p);
  }
  return out;
}
function restore(list){ for (const c of (list || [])) addToPantry(c.name, c.qty, c.unit); }

/* ---------- レシピ ---------- */
const meta = name => state.recipeMeta[name] || {};
function getRecipe(name){
  const lib = state.library[name], pre = PRESETS[name];
  if (!lib && !pre) return null;
  const m = meta(name);
  return { name, items: (lib || pre).items, memo: lib?.memo || '', count: lib?.count || 0, servings: lib ? (lib.servings || null) : 2,
           type: m.type || pre?.type || '主菜', tags: m.tags || pre?.tags || [], fav: !!m.fav,
           isPreset: !lib && !!pre, hasPreset: !!pre, edited: !!lib && !!pre };
}
function recipeNames(includeHidden=false){
  const names = new Set(Object.keys(state.library));
  for (const n in PRESETS) if (includeHidden || !state.hiddenPresets[n]) names.add(n);
  return [...names];
}
function lastMadeMap(){
  const t = todayStr(), m = {};
  for (const x of state.meals) if (x.kind === 'cook' && x.name && x.date <= t && (!m[x.name] || m[x.name] < x.date)) m[x.name] = x.date;
  return m;
}
function sortedRecipes(includeAvoid){
  return recipeNames().map(getRecipe).filter(r => includeAvoid || !familyAvoidOf(r).length).sort((a,b) => (b.fav - a.fav) || (b.count - a.count) || a.name.localeCompare(b.name, 'ja'));
}
/* 在庫でそろうか：足りない材料の名前 */
function covered(name){
  const ps = pantryOf(name);
  return ps.some(isUsable);
}
const missingOf = r => r.items.filter(it => !covered(it.name) && unitKind(it.unit) !== 'free' && !['調味料'].includes(catOf(it.name))).map(it => it.name);
/* ひな形の量を人数に合わせる（ひな形は2人分） */
function scaledItems(r){
  const f = (state.people || 2) / 2;
  if (!r.isPreset || f === 1) return clone(r.items);
  return r.items.map(it => ({ ...it, qty: it.qty == null ? null : roundQty(it.qty * f, it.unit) }));
}

/* ---------- お知らせ・モーダル ---------- */
let toastTimer;
function toast(msg){
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.style.opacity = 1;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.style.opacity = 0, 2400);
}
function openModal(html, opts={}){
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.innerHTML = `<div class="modal">${html}</div>`;
  document.body.appendChild(ov);
  const api = { el:ov, beforeClose:null };
  /* force でなければ、beforeClose が false を返したときは閉じない（保存していない変更の確認用） */
  const close = force => { if (force !== true && api.beforeClose && api.beforeClose() === false) return; ov.remove(); acHide(); opts.onClose && opts.onClose(); };
  api.close = close;
  ov.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) close();
    else if (e.target === ov && opts.backdrop !== false) close();
  });
  return api;
}
const mhead = title => `<div class="mhead"><h2>${esc(title)}</h2><button class="x" data-close aria-label="閉じる">×</button></div>`;
function confirmBox(msg, choices, cb, danger=false){
  const M = openModal(`<div class="mbody"><p class="cmsg">${esc(msg).replace(/\n/g,'<br>')}</p></div>
    <div class="mfoot"><span class="sp"></span><button data-close>キャンセル</button>${choices.map((c,i)=>`<button class="${i===0?(danger?'danger':'primary'):''}" data-ch="${i}">${esc(c)}</button>`).join('')}</div>`);
  M.el.addEventListener('click', e => { const b = e.target.closest('[data-ch]'); if (b) { M.close(); cb(+b.dataset.ch); } });
}
function datePrompt(title, defDate, defSlot, okLabel, cb){
  let slot = defSlot || '夜';
  const M = openModal(`${mhead(title)}<div class="mbody">
      <label class="lbl">日付</label><input type="date" class="dpD" value="${esc(defDate)}">
      <div class="lbl">食事</div><div class="seg dpS">${SLOTS.map(s => `<button data-s="${s}" class="${s===slot?'on':''}">${s}</button>`).join('')}</div>
    </div><div class="mfoot"><span class="sp"></span><button data-close>キャンセル</button><button class="primary dpOk">${esc(okLabel)}</button></div>`);
  $('.dpS', M.el).addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; slot = b.dataset.s; $$('.dpS button', M.el).forEach(x => x.classList.toggle('on', x === b)); });
  $('.dpOk', M.el).addEventListener('click', () => { const d = $('.dpD', M.el).value; if (!d) return; M.close(); cb(d, slot); });
}
function toTrash(type, data){ state.trash.unshift({ id:uid(), type, data: clone(data), at: new Date().toISOString() }); }

/* =========================================================
   予測変換（文字を打つと候補・空欄タップで分類パネル）
   ========================================================= */
const ac = { box:null, list:[], idx:-1, input:null, opts:null, panel:false, panelCat:'' };
function acInit(){
  ac.box = document.createElement('div'); ac.box.className = 'acbox'; ac.box.hidden = true;
  ['pointerdown','mousedown'].forEach(t => ac.box.addEventListener(t, e => { if (!e.target.closest('input')) e.preventDefault(); }));
  ac.box.addEventListener('click', e => {
    const pc = e.target.closest('[data-pc]');
    if (pc) { ac.panelCat = pc.dataset.pc; acRender(); return; }
    const it = e.target.closest('[data-i]'); if (it) acPick(+it.dataset.i);
  });
}
function attachAC(input, opts){
  const wrap = document.createElement('span'); wrap.className = 'acwrap';
  if (input.parentNode) input.replaceWith(wrap);
  wrap.appendChild(input);
  for (const [k,v] of [['autocomplete','off'],['autocorrect','off'],['autocapitalize','off'],['enterkeyhint','next']]) input.setAttribute(k, v);
  input.addEventListener('input', () => acShow(input, opts));
  input.addEventListener('focus', () => acShow(input, opts));
  input.addEventListener('blur', () => { setTimeout(() => { if (ac.input === input && document.activeElement !== input) acHide(); }, 250); opts.onBlur && opts.onBlur(); });
  input.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    const open = !ac.box.hidden && ac.input === input && ac.list.length && !ac.panel;
    if (open && e.key === 'ArrowDown') { e.preventDefault(); ac.idx = (ac.idx + 1) % ac.list.length; acRender(); }
    else if (open && e.key === 'ArrowUp') { e.preventDefault(); ac.idx = (ac.idx - 1 + ac.list.length) % ac.list.length; acRender(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && ac.idx >= 0) acPick(ac.idx); else { acHide(); opts.onEnter && opts.onEnter(); } }
    else if (e.key === 'Escape') { acHide(); }
  });
  return wrap;
}
function panelItems(cat){
  let list;
  if (cat === 'よく使う') list = allIngs().filter(it => state.usage[it.name]).sort((a,b) => (state.usage[b.name]||0) - (state.usage[a.name]||0)).slice(0, 24);
  else list = allIngs().filter(it => (it.cat || 'その他') === cat).sort((a,b) => (state.usage[b.name]||0) - (state.usage[a.name]||0));
  return list.map(it => ({ label:it.name, value:it, have: pantryHas(it.name) }));
}
function acShow(input, opts){
  ac.input = input; ac.opts = opts; ac.idx = -1;
  const empty = !input.value.trim();
  ac.panel = empty && !!opts.panel;
  if (ac.panel) {
    const hasUsage = Object.keys(state.usage).length > 0;
    if (!ac.panelCat || (ac.panelCat === 'よく使う' && !hasUsage)) ac.panelCat = hasUsage ? 'よく使う' : '野菜';
    ac.list = panelItems(ac.panelCat);
  } else ac.list = opts.source(input.value);
  if (!ac.panel && !ac.list.length) { acHide(); return; }
  const wasHidden = ac.box.hidden || ac.box.parentNode !== input.parentNode;
  if (ac.box.parentNode !== input.parentNode) input.parentNode.appendChild(ac.box);
  acRender(); ac.box.hidden = false;
  if (wasHidden) { try { ac.box.scrollIntoView({ block:'nearest' }); } catch(e) {} }
}
function acRender(){
  if (ac.panel) {
    ac.list = panelItems(ac.panelCat);
    const cats = (Object.keys(state.usage).length ? ['よく使う'] : []).concat(CATS.filter(c => c !== 'その他' || Object.keys(state.custom).length));
    ac.box.innerHTML = `<div class="acpanel">
      <div class="tabs2">${cats.map(c => `<button data-pc="${esc(c)}" class="${c===ac.panelCat?'on':''}">${esc(c)}</button>`).join('')}</div>
      <div class="acchips">${ac.list.map((x,i) => `<button data-i="${i}" class="${x.have?'have':''}">${esc(x.label)}</button>`).join('') || '<span class="hint">まだありません</span>'}</div>
      <div class="hint">一覧から選ぶか、そのまま名前を入力してください（一覧にない物も自由に書けます）</div></div>`;
    return;
  }
  ac.box.innerHTML = ac.list.map((x,i) => `<div class="acitem ${i===ac.idx?'on':''}" data-i="${i}"><b>${esc(x.label)}</b><span class="acsub">${esc(x.sub||'')}</span>${x.badge?`<span class="acbadge">${esc(x.badge)}</span>`:''}</div>`).join('');
  const on = ac.box.querySelector('.on'); if (on) on.scrollIntoView({ block:'nearest' });
}
function acHide(){ if (ac.box) ac.box.hidden = true; }
function acPick(i){ const v = ac.list[i]?.value; const o = ac.opts; acHide(); if (v != null && o) o.onPick(v); }
function ingSource(q){
  return searchIngredients(q).map(it => {
    const p = pantryFind(it.name);
    return { label:it.name, sub:`${it.cat}・${it.unit}`, badge: p ? '在庫 ' + fmtPantry(p) : '', value:it };
  });
}
function recipeSource(q){
  const nq = loose(q); if (!nq) return [];
  return sortedRecipes().filter(r => loose(r.name).includes(nq)).slice(0, 8).map(r => ({
    label:(r.fav ? '★ ' : '') + r.name, sub:`${r.type}・材料${r.items.length}品`, badge: r.isPreset ? 'ひな形' : (r.count ? `${r.count}回` : ''), value:r.name }));
}

/* =========================================================
   量の選択（下から出る）
   ========================================================= */
function openPicker(item, onDone){
  acHide();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  const cur = { qty: item.qty ?? null, unit: item.unit || defUnit(item.name), per: item.per || null, perUnit: item.perUnit || null };
  const autoPack = () => { const pkI = packOf(item.name); if (!cur.per && pkI && pkI.unit === cur.unit) { cur.per = pkI.n; cur.perUnit = pkI.inner; } };
  autoPack();
  const ov = document.createElement('div'); ov.className = 'pk-ov';
  const pk = document.createElement('div'); pk.className = 'picker';
  ov.appendChild(pk); document.body.appendChild(ov);
  let showAll = false;
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); };
  const done = () => {
    item.qty = cur.qty == null ? null : r3(cur.qty); item.unit = cur.unit;
    if (PACK_UNITS.includes(cur.unit) && cur.per && cur.perUnit) { item.per = cur.per; item.perUnit = cur.perUnit; rememberPack(item.name, cur.unit, cur.per, cur.perUnit); }
    else { delete item.per; delete item.perUnit; }
    close(); onDone && onDone();
  };
  const innerDefault = () => { const d = defUnit(item.name); return INNER_UNITS.includes(d) ? d : '個'; };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  ov.addEventListener('click', e => { if (e.target === ov) close(); });
  function unitList(){
    const main = ['個','本','枚','g','袋','パック','束','玉','ml','大さじ','小さじ','少々','適量'];
    const list = showAll ? UNITS.slice() : main.slice();
    for (const u of [defUnit(item.name), cur.unit]) if (!list.includes(u)) list.unshift(u);
    return list;
  }
  function render(){
    const k = unitKind(cur.unit);
    pk.innerHTML = `
      <div class="pk-head"><b>${esc(item.name || '量を選ぶ')}</b>
        ${k === 'free' ? `<span class="pk-cur">${esc(cur.unit)}</span>` : `<span class="pk-step"><button data-st="-1" aria-label="減らす">−</button><span class="pk-cur">${esc(cur.qty == null ? '—' : fmtPack(cur.qty, cur.unit, cur.per, cur.perUnit))}</span><button data-st="1" aria-label="増やす">＋</button></span>`}</div>
      <div class="pk-lbl">単位</div>
      <div class="pk-units">${unitList().map(u => `<button data-u="${esc(u)}" class="${u===cur.unit?'on':''}">${esc(u)}</button>`).join('')}${showAll ? '' : '<button class="pk-more" data-more="1">他の単位…</button>'}</div>
      ${PACK_UNITS.includes(cur.unit) ? `<div class="pk-lbl">1${esc(cur.unit)}の中身の数（個包装・まとめ売りのとき）</div>
      <div class="pk-units"><button data-per="0" class="${!cur.per?'on':''}">なし</button>${PER_CHIPS.map(n => `<button data-per="${n}" class="${cur.per===n?'on':''}">${n}</button>`).join('')}<input class="pkPerIn" inputmode="numeric" placeholder="他の数" value="${cur.per && !PER_CHIPS.includes(cur.per) ? cur.per : ''}" style="width:5.5em;padding:4px 8px;font-size:15px;min-height:36px"></div>
      ${cur.per ? `<div class="pk-units" style="margin-top:5px">${INNER_UNITS.map(u => `<button data-pu="${u}" class="${cur.perUnit===u?'on':''}">${u}</button>`).join('')}</div><div class="hint" style="margin-top:4px">1${esc(cur.unit)}に${cur.per}${esc(cur.perUnit)}入り。在庫は中身の数（${esc(cur.perUnit)}）で記録します。</div>` : ''}` : ''}
      ${k === 'free' ? '<div class="pk-lbl">「少々」「適量」は単位をタップすると決定します</div>' : `
      <div class="pk-lbl">量（タップで決定）</div>
      <div class="pk-qty">${(PACK_UNITS.includes(cur.unit) && k === 'count' ? [1,2,3,4,5,6,8,10,1/2] : QTY_CHIPS[k]).map(q => `<button data-q="${q}" class="${cur.qty!=null && Math.abs(cur.qty-q)<1e-6?'on':''}">${esc(fmtPack(q, cur.unit, cur.per, cur.perUnit))}</button>`).join('')}</div>
      <div class="pk-custom"><input class="pkIn" inputmode="decimal" placeholder="その他の量（例: 1.5 / 1と1/2 / 120）"><button class="pkOk">OK</button></div>`}
      <div class="pk-foot"><button class="pkLater">量は後で</button><button class="primary pkDone">決定</button></div>`;
    const inp = pk.querySelector('.pkIn');
    if (inp) inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitInput(); } });
    const pin = pk.querySelector('.pkPerIn');
    if (pin) pin.addEventListener('change', () => { const n = parseInt(pin.value.normalize('NFKC'), 10); if (n > 0) { cur.per = n; if (!cur.perUnit) cur.perUnit = innerDefault(); } render(); });
  }
  function commitInput(){
    const inp = pk.querySelector('.pkIn');
    const v = inp ? inp.value.trim() : '';
    if (!v) { done(); return; }
    const q = parseQty(v);
    if (q == null || isNaN(q) || q < 0) { inp.classList.add('bad'); inp.select(); return; }
    cur.qty = q; done();
  }
  pk.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.more) { showAll = true; render(); return; }
    if (b.dataset.per !== undefined) { const n = +b.dataset.per; cur.per = n || null; if (cur.per && !cur.perUnit) cur.perUnit = innerDefault(); render(); return; }
    if (b.dataset.pu) { cur.perUnit = b.dataset.pu; render(); return; }
    if (b.dataset.st) {
      const dir = +b.dataset.st, s = stepOf(cur.qty, cur.unit);
      if (cur.qty == null) cur.qty = dir > 0 ? (unitKind(cur.unit) === 'g' ? 100 : 1) : 0;
      else cur.qty = Math.max(0, r3(cur.qty + dir * stepOf(dir < 0 ? cur.qty - 1e-6 : cur.qty, cur.unit)));
      if (cur.qty === 0 && dir < 0) cur.qty = s < 1 ? s : 0;
      render(); return;
    }
    if (b.dataset.u) {
      const u = b.dataset.u, oldK = unitKind(cur.unit);
      cur.unit = u;
      if (unitKind(u) === 'free') { cur.qty = null; done(); return; }
      if (unitKind(u) !== oldK) cur.qty = null;
      if (!PACK_UNITS.includes(u)) { cur.per = null; cur.perUnit = null; } else { cur.per = null; cur.perUnit = null; autoPack(); }
      render(); return;
    }
    if (b.dataset.q) { cur.qty = +b.dataset.q; done(); return; }
    if (b.classList.contains('pkOk')) { commitInput(); return; }
    if (b.classList.contains('pkLater')) { cur.qty = null; done(); return; }
    if (b.classList.contains('pkDone')) { const inp = pk.querySelector('.pkIn'); if (inp && inp.value.trim()) commitInput(); else done(); }
  });
  render();
}

/* =========================================================
   材料の入力行（献立・レシピ帳で共通）
   ========================================================= */
function ingredientRows(container, getItems, onChange){
  const blank = () => ({ name:'', qty:null, unit:'' });
  const ensureBlank = () => { const items = getItems(); if (!items.length || items[items.length-1].name) items.push(blank()); };
  const focusRow = i => { const inp = $$('.irow input', container)[i]; if (inp) inp.focus(); };
  function next(i){
    const items = getItems();
    if (i >= items.length - 1) { items.push(blank()); render(); }
    focusRow(i + 1);
  }
  function render(){
    ensureBlank();
    container.innerHTML = '';
    getItems().forEach((it, i) => {
      const row = document.createElement('div'); row.className = 'irow';
      const inp = document.createElement('input'); inp.value = it.name; inp.placeholder = '材料名（空欄タップで一覧）';
      const amt = document.createElement('button');
      const del = document.createElement('button'); del.className = 'idel'; del.textContent = '×'; del.setAttribute('aria-label','この材料を削除');
      const upd = () => { amt.className = 'amt' + (it.unit ? '' : ' empty'); amt.textContent = amtLabel(it.qty, it.unit, it.per, it.perUnit); };
      upd();
      const pick = () => openPicker(it, () => { upd(); onChange && onChange(); next(i); });
      const applyName = name => {
        it.name = name; inp.value = name;
        if (it.qty == null) { const la = state.lastAmt[name]; if (la) { it.qty = la.qty; it.unit = la.unit; if (la.per) { it.per = la.per; it.perUnit = la.perUnit; } } else it.unit = defUnit(name); }
      };
      inp.addEventListener('input', () => { it.name = inp.value; onChange && onChange(); });
      const w = attachAC(inp, {
        source: ingSource, panel: true,
        onPick: ing => { applyName(ing.name); upd(); pick(); },
        onEnter: () => { const c = canonName(inp.value); if (!c) return; applyName(c); upd(); pick(); },
        onBlur: () => { const c = canonName(inp.value); if (c && c !== inp.value.trim()) { inp.value = c; it.name = c; } }
      });
      amt.addEventListener('click', () => { it.name = canonName(inp.value); inp.value = it.name; if (!it.unit) it.unit = defUnit(it.name); openPicker(it, () => { upd(); onChange && onChange(); }); });
      del.addEventListener('click', () => { getItems().splice(i, 1); render(); onChange && onChange(); });
      row.append(w, amt, del); container.appendChild(row);
    });
  }
  render();
  return { render, focusLast: () => { ensureBlank(); render(); focusRow(getItems().length - 1); } };
}
const cleanItems = items => items.map(i => { const x = toInner(i); delete x.pack; return { ...x, name: canonName(i.name) }; }).filter(i => i.name)
  .map(i => ({ name:i.name, qty:i.qty ?? null, unit: i.unit || defUnit(i.name) }));
function rememberItems(items){
  for (const it of items) { learn(it.name, it.unit); bumpUsage(it.name); if (it.qty != null) state.lastAmt[it.name] = { qty:it.qty, unit:it.unit }; }
}

/* ---------- 文章から材料を読み取る ---------- */
const UNIT_RE = [...UNITS.filter(u => unitKind(u) !== 'free' && !PREFIX_UNITS.includes(u)), 'cc', 'グラム', 'kg', 'こ', 'コ', 'つ']
  .sort((a,b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
const AMOUNT_END = new RegExp('((大さじ|小さじ|カップ|大|小)\\s*[0-9][0-9\\/\\.と]*|[0-9][0-9\\/\\.と]*\\s*(' + UNIT_RE + ')?|少々|適量|少量|ひとつまみ|適宜|お好みで)\\s*(分|強|弱|程度|くらい|ほど)?$');
const SKIP_WORDS = ['材料','調味料','合わせ調味料','a','b','c','たれ','ソース','作り方','下味'];
const KANJI_NUM = { '一':1,'二':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10 };
function preClean(s){
  return String(s).normalize('NFKC')
    .replace(/([一二三四五六七八九十])(?=\s*(個|本|枚|袋|パック|束|玉|株|切れ|丁|尾|缶|箱|かけ|片|房|杯|つ))/g, c => KANJI_NUM[c])
    .replace(/(\d+)\s*[〜~～\-]\s*(\d+)/g, '$2')
    .replace(/半分|半個/g, '1/2');
}
function splitItems(text){
  const out = [];
  for (const line0 of String(text).split(/\r?\n/)) {
    for (const seg of preClean(line0).split(/[、,，;；]/)) {
      const tokens = seg.trim().split(/\s+/).filter(Boolean);
      let cur = '';
      for (const t of tokens) {
        cur = cur ? cur + ' ' + t : t;
        if (AMOUNT_END.test(t) && /\D/.test(cur.replace(AMOUNT_END, '').trim() || '')) { out.push(cur); cur = ''; }
      }
      if (cur) out.push(cur);
    }
  }
  return out;
}
function parseLine(line){
  let s = preClean(line)
    .replace(/[（(【\[〈<][^）)】\]〉>]*[）)】\]〉>]/g, ' ')
    .replace(/^[\s・●○◎◇◆■□★☆※▪•\-*]+/, '')
    .replace(/^(?:[A-Ea-e]|[①-⑳])(?:[\s.．:：、)）]+)/, '')
    .trim();
  if (!s) return null;
  let name = s, qty = null, unit = '', m;
  s = s.replace(/\s*(分|強|弱|程度|くらい|ほど)$/, '');
  if ((m = s.match(/(大さじ|小さじ|カップ|大|小)\s*([0-9][0-9\/\.と ]*)?\s*(?:杯)?\s*$/))) {
    unit = m[1] === '大' ? '大さじ' : m[1] === '小' ? '小さじ' : m[1];
    qty = m[2] ? parseQty(m[2]) : 1; name = s.slice(0, m.index);
  }
  else if ((m = s.match(/(少々|適量|少量|ひとつまみ|適宜|お好みで)\s*$/))) { unit = ['適量','適宜','お好みで'].includes(m[1]) ? '適量' : '少々'; name = s.slice(0, m.index); }
  else if ((m = s.match(new RegExp('([0-9][0-9\\/\\.と ]*)\\s*(' + UNIT_RE + ')?\\s*$')))) {
    qty = parseQty(m[1]); unit = m[2] || '';
    if (unit === 'cc') unit = 'ml'; if (unit === 'グラム') unit = 'g'; if (unit === 'こ' || unit === 'コ' || unit === 'つ') unit = '個';
    if (unit === 'kg') { unit = 'g'; qty = qty * 1000; }
    name = s.slice(0, m.index);
  }
  name = name.replace(/[\s…‥:：・\.\-〜~]+$/, '').replace(/^[\s…‥:：・]+/, '').trim();
  if (!name || SKIP_WORDS.includes(norm(name)) || /^\d+人分$/.test(name)) return null;
  name = canonName(name);
  if (qty != null && isNaN(qty)) qty = null;
  if (!unit) unit = defUnit(name);
  if (unitKind(unit) === 'free') qty = null;
  return { name, qty: qty == null ? null : r3(qty), unit };
}
const parseText = text => splitItems(text).map(parseLine).filter(Boolean);
const IMPORT_HINT = '1行に1つ、または「、」区切りで書いてください（例：「玉ねぎ 1個」「にんじん1本、卵2個」）。<br>📷 スクショから取り込むとき：写真アプリでスクショを開き、文字を長押し →「すべてを選択」→「コピー」して、ここに貼り付けます。';

/* =========================================================
   画面の描画（共通）
   ========================================================= */
const TABS = [['plan','📅','献立'],['pantry','🧊','在庫'],['shop','🛒','買い出し'],['recipe','📖','レシピ']];
function applyTheme(){
  const dark = state.theme === 'dark' || (state.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const mt = $('meta[name=theme-color]'); if (mt) mt.content = dark ? '#222326' : '#ffffff';
}
function render(){
  acHide();
  if (starting) { $('#tabs').hidden = true; acHide(); renderStart(); return; }
  $('#tabs').hidden = false;
  const sh = computeShop();
  const n = sh.buy.filter(b => !state.shopChecked[b.key]).length + sh.extras.filter(x => !state.shopChecked[x.key]).length;
  $('#tabs').innerHTML = TABS.map(([k,i,l]) => `<button data-act="tab" data-tab="${k}" class="${state.tab===k?'on':''}"><span class="ti">${i}</span>${l}${k==='shop' && n ? `<span class="cnt">${n}</span>` : ''}</button>`).join('');
  if (state.tab === 'pantry') renderPantry();
  else if (state.tab === 'shop') renderShop(sh);
  else if (state.tab === 'recipe') renderRecipes();
  else renderPlan();
}

/* =========================================================
   📅 献立
   ========================================================= */
const plan = { past:0, ahead:14, month:null, moveId:null };
function mealCard(m, soonSet){
  const isMoving = plan.moveId === m.id;
  const kindTxt = m.kind === 'eatout' ? '🍽 外食' : m.kind === 'skip' ? '— 作らない' : m.kind === 'leftover' ? '♻ 残り物' : '';
  const miss = (m.done || m.kind !== 'cook') ? [] : m.items.filter(it => !pantryHas(it.name));
  const url = urlsIn(m.memo)[0];
  return `<div class="meal ${m.done?'done':''} ${isMoving?'moving':''}" data-act="edit" data-id="${m.id}" data-meal="${m.id}">
    <div class="mtop"><span class="slot s-${m.slot}">${m.slot}</span><span class="mname">${esc(m.name || (m.kind==='eatout' ? '外食' : m.kind==='skip' ? '作らない' : '(名前なし)'))}</span>${m.kind === 'cook' && m.servings ? `<span class="kind">${m.servings}人前</span>` : ''}
      ${kindTxt ? `<span class="kind">${kindTxt}</span>` : ''}
      ${url ? `<a class="linkbtn" href="${esc(url)}" target="_blank" rel="noopener" data-stop="1">🔗</a>` : ''}
      ${m.kind === 'cook' ? `<button class="donebtn" data-act="done" data-id="${m.id}" aria-label="作った">✓</button>` : ''}</div>
    ${m.kind === 'cook' && m.items.length ? `<div class="chips">${m.items.map(it => `<span class="chip ${soonSet.has(it.name) ? 'soon' : pantryHas(it.name) ? 'have' : pantryOf(it.name).some(isExpired) ? 'expd' : ''}">${esc(it.name)}</span>`).join('')}</div>` : ''}
    ${miss.length ? `<div class="miss">在庫なし ${miss.length}品</div>` : ''}
  </div>`;
}
function soonNames(){
  const t = todayStr(), s = new Set();
  for (const p of state.pantry) if (isSoon(p)) s.add(p.name);
  return s;
}
function renderPlan(){
  const t0 = today0(), today = ymd(t0);
  const byDate = {};
  for (const m of state.meals) (byDate[m.date] ||= []).push(m);
  const soon = soonNames();
  const moving = plan.moveId ? state.meals.find(m => m.id === plan.moveId) : null;
  if (plan.moveId && !moving) plan.moveId = null;
  const top = `
    ${state.meals.length ? '' : '<div class="notice">👋 日付の「＋夜」などから献立を入れてみましょう。料理名に「カレー」などと打つと材料がまとめて入ります。使い方は右上の「？」から見られます。</div>'}
    ${moving ? `<div class="movebar"><span class="sp">「${esc(moving.name || '料理')}」の移動先の日をタップ</span><button data-act="movecancel">やめる</button></div>` : ''}
    <div class="toolbar">
      <div class="seg" style="width:9em"><button data-act="pview" data-v="list" class="${state.planView!=='month'?'on':''}">一覧</button><button data-act="pview" data-v="month" class="${state.planView==='month'?'on':''}">月</button></div>
      <span class="sp"></span>
      <button data-act="aiweek">🤖 自動作成</button>
      <button data-act="hints">💡 ヒント</button>
    </div>`;
  if (state.planView === 'month') { $('#main').innerHTML = top + renderMonth(byDate, today); return; }

  const pastDates = Object.keys(byDate).filter(d => d < today);
  const days = [];
  for (let i = plan.past ? -plan.past : 0; i < plan.ahead; i++) days.push(addDays(t0, i));
  const REL = { 0:'今日', 1:'明日', 2:'明後日' };
  const thisMon = addDays(t0, -((t0.getDay()+6)%7));
  let html = '', lastWeek = null;
  for (const d of days) {
    const mon = addDays(d, -((d.getDay()+6)%7)), wk = ymd(mon);
    if (wk !== lastWeek) {
      const diffW = Math.round((mon - thisMon) / (7*86400000));
      const label = diffW === 0 ? '今週' : diffW === 1 ? '来週' : diffW === -1 ? '先週' : `${md(mon)}〜の週`;
      html += `<div class="weekh">${label}</div>`; lastWeek = wk;
    }
    const ds = ymd(d), diff = Math.round((d - t0) / 86400000);
    const meals = (byDate[ds] || []).sort((a,b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
    const wcls = d.getDay()===0 ? 'sun' : d.getDay()===6 ? 'sat' : '';
    const used = new Set(meals.map(m => m.slot));
    const adds = ['朝','昼','夜'].filter(s => !used.has(s)).concat(['他']);
    html += `<div class="day ${diff===0?'today':''} ${diff<0?'past':''} ${moving?'target':''}" data-day="${ds}">
      <div class="dhead"><span class="dd">${md(d)}</span><span class="wd ${wcls}">(${WD[d.getDay()]})</span>${diff===0 ? '<span class="badge">今日</span>' : REL[diff] ? `<span class="rel">${REL[diff]}</span>` : ''}</div>
      ${meals.map(m => mealCard(m, soon)).join('')}
      ${moving ? '' : `<div class="slotadd">${adds.map(s => `<button data-act="new" data-date="${ds}" data-slot="${s}">＋${s === '他' ? 'その他' : s}</button>`).join('')}</div>`}
    </div>`;
  }
  $('#main').innerHTML = top + `
    ${plan.past ? '<button class="morebtn" data-act="pnopast">▼ 過去の日を隠す</button>' : `<button class="morebtn" data-act="ppast">▲ 過去の日を表示${pastDates.length ? `（${pastDates.length}日分の献立あり）` : ''}</button>`}
    <div class="days">${html}</div>
    <button class="morebtn" data-act="pmore">▼ さらに先の日を表示</button>
    ${plan.ahead > 14 ? '<button class="morebtn" data-act="pless">▲ 先の日を隠す（2週間分に戻す）</button>' : ''}
    <div class="legend">材料の色：<span class="chip have">緑</span>在庫あり <span class="chip soon">黄</span>期限が近い <span class="chip expd">赤</span>期限切れ <span class="chip">灰</span>在庫なし<br>✓ で「作った」／料理を長押しで別の日へ移動</div>`;
}
function renderMonth(byDate, today){
  const base = plan.month || today.slice(0, 7);
  const [y, mo] = base.split('-').map(Number);
  const first = new Date(y, mo-1, 1);
  const start = addDays(first, -((first.getDay()+6)%7));
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i), ds = ymd(d);
    if (i >= 35 && d.getMonth() !== mo-1) break;
    const meals = (byDate[ds] || []).sort((a,b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
    cells.push(`<div class="mc ${d.getMonth()!==mo-1?'out':''} ${ds===today?'today':''}" data-act="${plan.moveId ? 'movehere' : 'dayopen'}" data-date="${ds}">
      <span class="n">${d.getDate()}</span>${meals.slice(0,3).map(m => `<span class="t ${m.done?'done':''}">${esc(m.name || (m.kind==='eatout'?'外食':'—'))}</span>`).join('')}${meals.length > 3 ? `<span class="t">ほか${meals.length-3}</span>` : ''}</div>`);
  }
  return `<div class="toolbar"><button data-act="mprev">◀</button><b style="flex:1;text-align:center;font-size:17px">${y}年${mo}月</b><button data-act="mnext">▶</button></div>
    <div class="month">${['月','火','水','木','金','土','日'].map(w => `<div class="mh">${w}</div>`).join('')}${cells.join('')}</div>
    <div class="legend">日付をタップすると、その日の献立を見たり追加したりできます。</div>`;
}
function openDaySheet(ds){
  const d = parseYmd(ds);
  const draw = M => {
    const meals = state.meals.filter(m => m.date === ds).sort((a,b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
    $('.mbody', M.el).innerHTML = `${meals.map(m => mealCard(m, soonNames())).join('') || '<div class="empty-msg">まだ献立がありません</div>'}
      <div class="slotadd" style="margin-top:10px">${SLOTS.map(s => `<button data-new="${s}">＋${s === '他' ? 'その他' : s}</button>`).join('')}</div>`;
  };
  const M = openModal(`${mhead(mdw(d) + ' の献立')}<div class="mbody"></div>`);
  draw(M);
  M.el.addEventListener('click', e => {
    const nb = e.target.closest('[data-new]');
    if (nb) { M.close(); openEditor(null, { date:ds, slot:nb.dataset.new }); return; }
    const done = e.target.closest('[data-act="done"]');
    if (done) { toggleDone(done.dataset.id, () => draw(M)); return; }
    const ed = e.target.closest('[data-act="edit"]');
    if (ed && !e.target.closest('[data-stop]')) { M.close(); openEditor(state.meals.find(m => m.id === ed.dataset.id)); }
  });
}
function toggleDone(id, after){
  const m = state.meals.find(x => x.id === id); if (!m) return;
  const fin = msg => { save(); render(); after && after(); toast(msg); };
  if (m.done) { const had = (m.consumed || []).length > 0; restore(m.consumed); m.done = false; m.consumed = []; fin(had ? '取り消して在庫を戻しました' : '「作った」を取り消しました'); return; }
  const usable = m.items.filter(i => i.qty != null && state.pantry.some(p => p.mode === 'qty' && p.name === i.name && p.unit === i.unit && p.qty > 0));
  if (!usable.length) { m.done = true; m.consumed = []; fin(`「${m.name || '料理'}」を作った済みにしました`); return; }
  confirmBox(`「${m.name || '料理'}」を作った済みにします。\n在庫から材料（${usable.map(i => i.name).join('・')}）を差し引きますか？`, ['差し引く','済みにするだけ'], ch => {
    m.done = true; m.consumed = ch === 0 ? consume(m.items) : [];
    fin(ch === 0 ? '在庫から差し引きました' : '作った済みにしました');
  });
}
function moveMealTo(ds){
  const m = state.meals.find(x => x.id === plan.moveId); plan.moveId = null;
  if (!m) { render(); return; }
  m.date = ds; save(); render(); toast(`${mdw(parseYmd(ds))} に移動しました`);
}

/* ---------- 💡 献立のヒント ---------- */
function openHints(){
  const t = todayStr();
  const rs = sortedRecipes();
  const lm = lastMadeMap();
  const canMake = rs.map(r => ({ r, miss: missingOf(r) })).filter(x => x.miss.length <= 2)
    .sort((a,b) => a.miss.length - b.miss.length || (b.r.fav - a.r.fav) || (b.r.count - a.r.count)).slice(0, 12);
  const soonPs = state.pantry.filter(isSoon).sort((a,b) => a.exp.localeCompare(b.exp));
  const expdPs = state.pantry.filter(isExpired).sort((a,b) => a.exp.localeCompare(b.exp));
  const soonSet = new Set(soonPs.map(p => p.name));
  const useSoon = rs.map(r => ({ r, hit: r.items.filter(it => soonSet.has(it.name)).map(it => it.name) })).filter(x => x.hit.length)
    .sort((a,b) => b.hit.length - a.hit.length).slice(0, 10);
  const notRecent = rs.filter(r => lm[r.name] && lm[r.name] < t).sort((a,b) => lm[a.name].localeCompare(lm[b.name])).slice(0, 8);
  const pickOne = type => canMake.find(x => x.r.type === type)?.r || rs.find(r => r.type === type);
  const combo = [pickOne('主菜'), pickOne('副菜'), pickOne('汁物')].filter(Boolean);
  const btn = (r, sub) => `<div class="mrow"><span class="sp"><b>${r.fav ? '★ ' : ''}${esc(r.name)}</b><br><span class="hint">${esc(sub)}</span></span><button class="small primary" data-use="${esc(r.name)}">献立に入れる</button></div>`;
  const M = openModal(`${mhead('💡 献立のヒント')}<div class="mbody">
    <button class="primary" data-aisug style="width:100%;margin-bottom:10px">🤖 Geminiに在庫から料理を提案してもらう</button>
    ${expdPs.length ? `<div class="notice ng">期限切れの食材：${expdPs.map(p => `${esc(p.name)}（${esc(expLabel(p.exp))}）`).join('、')}<br><small>使えるか確かめて、在庫の数を直してください</small></div>` : ''}
    ${soonPs.length ? `<div class="notice warn">期限が近い食材：${soonPs.map(p => `${esc(p.name)}（${esc(expLabel(p.exp))}）`).join('、')}</div>` : ''}
    <h3 style="font-size:15px;margin:6px 0">🧊 在庫で作れる料理</h3>
    ${canMake.map(x => btn(x.r, x.miss.length ? `足りない：${x.miss.join('・')}` : '在庫でそろいます')).join('') || '<div class="hint">在庫を登録すると、作れる料理が出ます。</div>'}
    ${useSoon.length ? `<h3 style="font-size:15px;margin:16px 0 6px">⏰ 期限が近い食材を使う料理</h3>${useSoon.map(x => btn(x.r, `使う：${x.hit.join('・')}`)).join('')}` : ''}
    ${combo.length ? `<h3 style="font-size:15px;margin:16px 0 6px">🍱 組み合わせの例</h3>${combo.map(r => btn(r, r.type)).join('')}` : ''}
    ${notRecent.length ? `<h3 style="font-size:15px;margin:16px 0 6px">🕰 しばらく作っていない料理</h3>${notRecent.map(r => btn(r, `前回：${md(parseYmd(lm[r.name]))}（${daysBetween(lm[r.name], t)}日前）`)).join('')}` : ''}
  </div>`);
  M.el.addEventListener('click', e => {
    if (e.target.closest('[data-aisug]')) { M.close(); openAiSuggest(); return; }
    const b = e.target.closest('[data-use]'); if (!b) return;
    M.close();
    datePrompt(`「${b.dataset.use}」を献立に入れる`, t, '夜', '次へ', (d, s) => openEditor(null, { date:d, slot:s, recipe:b.dataset.use }));
  });
}
function expLabel(exp){
  const d = daysBetween(todayStr(), exp);
  return d < 0 ? `${-d}日過ぎ` : d === 0 ? '今日まで' : d === 1 ? '明日まで' : `あと${d}日`;
}

/* ---------- 料理の入力画面 ---------- */
function openEditor(meal, opt={}){
  const isNew = !meal;
  const ed = meal ? clone(meal) : { id:uid(), date: opt.date || todayStr(), slot: opt.slot || '夜', name:'', items:[], memo:'', done:false, consumed:[], kind:'cook' };
  if (!ed.kind) ed.kind = 'cook';
  let qtab = '';
  const M = openModal(`${mhead(isNew ? '献立を追加' : '献立を編集')}
    <div class="mbody">
      <div class="row2">
        <div><label class="lbl" style="margin-top:4px">日付</label><input type="date" class="edDate"></div>
        <div><div class="lbl" style="margin-top:4px">食事</div><div class="seg edSlot">${SLOTS.map(s => `<button data-slot="${s}">${s}</button>`).join('')}</div></div>
      </div>
      <div class="seg edKind" style="margin-top:10px">${[['cook','料理'],['eatout','外食'],['skip','作らない']].map(([k,l]) => `<button data-kind="${k}">${l}</button>`).join('')}</div>
      <label class="lbl edNameLbl">料理名 <span class="hint">（保存した料理・ひな形は候補に出て、材料が自動で入ります）</span></label>
      <input class="edName" placeholder="例：カレーライス">
      <div class="edCook">
        <div class="quick edQuick"></div>
        <div class="suggest edCombo"></div>
        <div class="lbl">材料 <span class="hint">名前を打つか空欄をタップ → 量をタップ</span></div>
        <div class="notice warn edAvoid" hidden></div>
        <div class="servings"><button class="svMinus" aria-label="人数を減らす">◀</button><b class="svNum"></b><button class="svPlus" aria-label="人数を増やす">▶</button><span class="hint">変えると材料の量も増減します</span></div>
        <div class="inl" style="margin:0 0 8px"><button class="small edImgRec">📷 画像から読み込む</button><button class="small edSearch">🔍 探す・URLから</button></div>
        <div class="edRows"></div>
        <div class="inl"><button class="small edImpBtn">📋 文章から取り込み</button><button class="small edSub">🤖 材料の代わりを聞く</button></div>
        <div class="box2 edImp" hidden>
          <div class="hint" style="margin-bottom:6px">${IMPORT_HINT}</div>
          <textarea class="edImpTxt" rows="5" placeholder="玉ねぎ　1/2個&#10;豚バラ肉　200g&#10;醤油　大さじ2&#10;塩　少々"></textarea>
          <div class="inl"><button class="primary small edImpGo">取り込む</button>${aiImportButtons()}<button class="small edImpX">閉じる</button></div>
        </div>
      </div>
      <label class="lbl">メモ（作り方・レシピのURLなど）</label>
      <textarea class="edMemo" rows="3"></textarea>
      <div class="memo-links edLinks"></div>
      <div class="inl"><button class="small edCookMode">👩‍🍳 調理モードで作り方を見る</button></div>
      ${isNew ? '' : `<div class="inl" style="margin-top:14px"><button class="small edCopy">📋 別の日にコピー</button><button class="small edMove">📅 日付・食事を変更</button>${ed.kind === 'cook' ? '<button class="small edLeft">♻ 残り物を別の日に</button>' : ''}</div>`}
    </div>
    <div class="mfoot">${isNew ? '' : '<button class="danger edDel">削除</button>'}<span class="sp"></span><button data-close>キャンセル</button><button class="primary edSave">保存</button></div>`, { backdrop:false });
  const root = M.el;
  const dateIn = $('.edDate', root), nameIn = $('.edName', root), memoIn = $('.edMemo', root), quickEl = $('.edQuick', root), comboEl = $('.edCombo', root);
  dateIn.value = ed.date; nameIn.value = ed.name; memoIn.value = ed.memo || '';
  /* 何人前：最初の量を基準にして増減する（量を手で直したら、それが新しい基準） */
  if (!ed.servings) ed.servings = state.people || 2;
  let svBase = null;
  const drawSv = () => { $('.svNum', root).textContent = `${ed.servings}人前`; };
  const rows = ingredientRows($('.edRows', root), () => ed.items, () => { svBase = null; renderQuick(); });
  const changeSv = d => {
    const n = Math.min(20, Math.max(1, ed.servings + d)); if (n === ed.servings) return;
    if (!svBase) svBase = { s: ed.servings, items: clone(ed.items) };
    ed.servings = n;
    const f = n / svBase.s;
    ed.items = svBase.items.map(it => {
      if (it.qty == null || !it.unit || unitKind(it.unit) === 'free' || f === 1) return { ...it };
      return { ...it, qty: roundQty(it.qty * f, it.unit) };
    });
    rows.render(); drawSv();
  };
  $('.svMinus', root).addEventListener('click', () => changeSv(-1));
  $('.svPlus', root).addEventListener('click', () => changeSv(1));
  drawSv();

  function renderSeg(){
    $$('.edSlot button', root).forEach(b => b.classList.toggle('on', b.dataset.slot === ed.slot));
    $$('.edKind button', root).forEach(b => b.classList.toggle('on', b.dataset.kind === (ed.kind === 'leftover' ? 'cook' : ed.kind)));
    $('.edCook', root).hidden = ed.kind !== 'cook';
    $('.edNameLbl', root).firstChild.textContent = ed.kind === 'cook' || ed.kind === 'leftover' ? '料理名 ' : '内容・お店など（任意） ';
  }
  $('.edSlot', root).addEventListener('click', e => { const b = e.target.closest('[data-slot]'); if (b) { ed.slot = b.dataset.slot; renderSeg(); } });
  $('.edKind', root).addEventListener('click', e => { const b = e.target.closest('[data-kind]'); if (b) { ed.kind = b.dataset.kind; renderSeg(); } });
  renderSeg();

  function renderAvoid(){
    const av = familyAvoidIngs(), hit = [...new Set(ed.items.map(i => canonName(i.name)).filter(n => n && av.has(n)))];
    const box = $('.edAvoid', root); box.hidden = !hit.length;
    if (hit.length) box.textContent = `⚠ 家族の苦手・アレルギー：${hit.join('・')}`;
  }
  function renderQuick(){
    renderAvoid();
    const filled = nameIn.value.trim() || ed.items.some(i => i.name);
    if (filled) { quickEl.innerHTML = ''; renderCombo(); return; }
    comboEl.innerHTML = '';
    const rs = sortedRecipes();
    const tabs = (rs.some(r => r.fav) ? ['★'] : []).concat(RECIPE_TYPES);
    if (!qtab || !tabs.includes(qtab)) qtab = tabs[0];
    const list = rs.filter(r => qtab === '★' ? r.fav : r.type === qtab).slice(0, 16);
    quickEl.innerHTML = `<div class="tabs2" style="width:100%">${tabs.map(t => `<button data-qt="${t}" class="${t===qtab?'on':''}">${t === '★' ? '★お気に入り' : t}</button>`).join('')}</div>`
      + list.map(r => `<button data-r="${esc(r.name)}" class="${r.fav?'fav':''}">${esc(r.name)}</button>`).join('');
  }
  function renderCombo(){
    const nm = nameIn.value.trim();
    const r = getRecipe(nm);
    if (!r && nm && !ed.items.some(i => i.name.trim())) { comboEl.innerHTML = `<button class="small" data-aiings>🤖 「${esc(nm)}」の材料をGeminiで作る</button>`; return; }
    if (!r || !['主菜','主食'].includes(r.type)) { comboEl.innerHTML = ''; return; }
    const sameDay = new Set(state.meals.filter(m => m.date === dateIn.value).map(m => m.name));
    const pick = type => sortedRecipes().filter(x => x.type === type && !sameDay.has(x.name))
      .map(x => ({ x, s: (x.fav ? -10 : 0) + missingOf(x).length })).sort((a,b) => a.s - b.s).slice(0, 3).map(o => o.x);
    const sides = [...pick('副菜'), ...pick('汁物')];
    comboEl.innerHTML = sides.length ? `<span class="hint">合わせるなら（タップで同じ日に追加）：</span><div class="quick">${sides.map(x => `<button data-combo="${esc(x.name)}">${esc(x.type === '汁物' ? '🥣 ' : '🥗 ')}${esc(x.name)}</button>`).join('')}</div>` : '';
  }
  quickEl.addEventListener('click', e => {
    const t = e.target.closest('[data-qt]'); if (t) { qtab = t.dataset.qt; renderQuick(); return; }
    const b = e.target.closest('[data-r]'); if (b) applyRecipe(b.dataset.r);
  });
  comboEl.addEventListener('click', async e => {
    if (e.target.closest('[data-aiings]')) {
      const r = await aiRecipeFromName(nameIn.value.trim()); if (!r) return;
      applyAi(r); return;
    }
    const b = e.target.closest('[data-combo]'); if (!b) return;
    if (!doSave(true)) return;
    openEditor(null, { date: ed.date, slot: ed.slot, recipe: b.dataset.combo });
  });
  function applyAi(r){
    ed.name = r.name; nameIn.value = r.name; ed.kind = 'cook'; renderSeg();
    if (!ed.items.some(i => i.name.trim())) { ed.servings = r.servings || state.people || 2; svBase = null; drawSv(); }
    ed.items = ed.items.filter(i => i.name.trim()).concat(clone(r.items));
    if (!memoIn.value.trim() && r.memo) memoIn.value = r.memo;
    if (r.type) state.recipeMeta[r.name] = { ...(state.recipeMeta[r.name] || {}), type: r.type, ...(state.recipeMeta[r.name]?.tags ? {} : { tags:['AI'] }) };
    rows.render(); renderQuick(); renderLinks();
    toast(`「${r.name}」の材料を入れました。量は自由に直せます`);
  }
  function applyRecipe(name){
    const r = getRecipe(name); if (!r) return;
    ed.name = name; nameIn.value = name; ed.kind = 'cook'; renderSeg();
    const filled = ed.items.filter(i => i.name.trim());
    const add = scaledItems(r);
    if (!filled.length) { ed.items = add; ed.servings = r.isPreset ? (state.people || 2) : (r.servings || state.people || 2); svBase = null; drawSv(); }
    else { for (const it of add) if (!filled.some(f => f.name === it.name)) filled.push(it); ed.items = filled; }
    if (!memoIn.value.trim() && r.memo) memoIn.value = r.memo;
    rows.render(); renderQuick(); renderLinks();
    toast(r.isPreset && state.people !== 2 ? `「${name}」の材料を${state.people}人分で入れました` : `「${name}」の材料を入れました`);
  }
  attachAC(nameIn, { source: recipeSource, onPick: n => applyRecipe(n), onEnter: () => { const f = $('.irow input', root); if (f && ed.kind === 'cook') f.focus(); } });
  nameIn.addEventListener('input', renderQuick);
  renderQuick();

  function renderLinks(){ $('.edLinks', root).innerHTML = urlsIn(memoIn.value).map(u => `<a class="linkbtn" href="${esc(u)}" target="_blank" rel="noopener">🔗 ${esc(u.replace(/^https?:\/\//, '').slice(0, 30))}…</a>`).join(''); }
  memoIn.addEventListener('input', renderLinks); renderLinks();

  const impBox = $('.edImp', root);
  $('.edImpBtn', root).addEventListener('click', () => { impBox.hidden = !impBox.hidden; if (!impBox.hidden) $('.edImpTxt', root).focus(); });
  $('.edImpX', root).addEventListener('click', () => impBox.hidden = true);
  $('.edImpGo', root).addEventListener('click', () => {
    const got = parseText($('.edImpTxt', root).value);
    if (!got.length) { toast('材料を読み取れませんでした'); return; }
    ed.items = ed.items.filter(i => i.name.trim()).concat(got);
    $('.edImpTxt', root).value = ''; impBox.hidden = true;
    rows.render(); renderQuick(); toast(`${got.length}件の材料を取り込みました`);
  });

  function collect(){
    ed.name = nameIn.value.trim(); ed.date = dateIn.value || ed.date; ed.memo = memoIn.value.trim();
    ed.items = ed.kind === 'cook' ? cleanItems(ed.items) : [];
  }
  function doSave(silent){
    collect();
    if (ed.kind === 'cook' && !ed.name && !ed.items.length) { toast('料理名か材料を入力してください'); return false; }
    if (ed.kind === 'cook') {
      rememberItems(ed.items);
      if (ed.name) {
        const prev = state.library[ed.name];
        const pre = PRESETS[ed.name];
        const sameAsPreset = pre && !prev && JSON.stringify(cleanItems(scaledItems(getRecipe(ed.name)))) === JSON.stringify(ed.items) && !ed.memo;
        if (!sameAsPreset) state.library[ed.name] = { items: clone(ed.items), memo: ed.memo, servings: ed.servings, count: (prev?.count || 0) + (isNew ? 1 : 0) || 1 };
        else if (isNew) { state.library[ed.name] = { items: clone(pre.items), memo:'', servings: 2, count:1 }; }
      }
    }
    const idx = state.meals.findIndex(m => m.id === ed.id);
    if (idx >= 0) state.meals[idx] = clone(ed); else state.meals.push(clone(ed));
    save(); M.close(); render();
    if (!silent) toast('保存しました');
    return true;
  }
  $('.edSave', root).addEventListener('click', () => doSave(false));
  if (!isNew) {
    $('.edDel', root).addEventListener('click', () => confirmBox(`「${ed.name || '献立'}」を削除しますか？\n（ゴミ箱から30日以内なら戻せます）`, ['削除'], () => {
      const snap = snapState(); toTrash('meal', meal); state.meals = state.meals.filter(m => m.id !== ed.id); save(); M.close(); render(); showUndo('献立を削除しました', snap);
    }, true));
    $('.edCopy', root).addEventListener('click', () => datePrompt('別の日にコピー', ymd(addDays(parseYmd(ed.date), 1)), ed.slot, 'コピー', (d, s) => {
      collect(); const c = clone(ed); c.id = uid(); c.date = d; c.slot = s; c.done = false; c.consumed = [];
      state.meals.push(c); save(); render(); toast(`${mdw(parseYmd(d))} の${s}にコピーしました`);
    }));
    $('.edMove', root).addEventListener('click', () => datePrompt('日付・食事を変更', ed.date, ed.slot, '変更', (d, s) => {
      ed.date = d; ed.slot = s; dateIn.value = d; renderSeg(); doSave(true); toast(`${mdw(parseYmd(d))} の${s}に移動しました`);
    }));
    const lb = $('.edLeft', root);
    if (lb) lb.addEventListener('click', () => datePrompt('残り物を別の日に回す', ymd(addDays(parseYmd(ed.date), 1)), ed.slot, '追加', (d, s) => {
      collect();
      state.meals.push({ id:uid(), date:d, slot:s, name:(ed.name || '料理') + '（残り物）', items:[], memo:'', done:false, consumed:[], kind:'leftover', leftoverOf:ed.id });
      save(); render(); toast('残り物を追加しました（材料は数えません）');
    }));
  }
  bindAiImport(impBox, () => $('.edImpTxt', root).value, items => {
    ed.items = ed.items.filter(i => i.name.trim()).concat(items);
    $('.edImpTxt', root).value = ''; impBox.hidden = true; rows.render(); renderQuick(); toast(`${items.length}件の材料を取り込みました`);
  });
  $('.edImgRec', root).addEventListener('click', () => openRecipeImageImport('editor', r => {
    if (!nameIn.value.trim() && r.name) { nameIn.value = r.name; }
    applyAi({ ...r, name: nameIn.value.trim() || r.name });
  }));
  $('.edSearch', root).addEventListener('click', () => openRecipeSearch('editor', r => {
    if (!nameIn.value.trim() && r.name) nameIn.value = r.name;
    applyAi({ ...r, name: nameIn.value.trim() || r.name });
  }));
  $('.edSub', root).addEventListener('click', () => {
    const items = cleanItems(ed.items); const nm = nameIn.value.trim() || '料理';
    if (!items.length) { toast('先に材料を入れてください'); return; }
    const miss = items.filter(it => !covered(it.name)).map(it => it.name);
    openChat(`「${nm}」を作りたいです。材料は ${items.map(it => it.name + (it.qty != null ? ' ' + amtLabel(it.qty, it.unit) : '')).join('、')} です。${miss.length ? `このうち家にないのは ${miss.join('、')} です。` : ''}足りない材料や、手に入りにくい材料の代わりに使える物を、在庫も見ながら教えてください。`);
  });
  $('.edCookMode', root).addEventListener('click', () => openCookMode({ name: nameIn.value.trim(), items: cleanItems(ed.items), memo: memoIn.value }));
  if (opt.ai) applyAi(opt.ai);
  else if (opt.recipe) applyRecipe(opt.recipe);
  else if (isNew) setTimeout(() => nameIn.focus(), 60);
}

/* =========================================================
   🧊 在庫
   ========================================================= */
let pNew = { name:'', qty:null, unit:'' };
function plannedNames(){
  const { start, end } = shopRange(), s = new Set();
  for (const m of state.meals) if (!m.done && m.kind === 'cook' && m.date >= start && m.date <= end) for (const it of m.items) s.add(it.name);
  return s;
}
function renderPantry(){
  const planned = plannedNames();
  const t = todayStr();
  const place = state.pantryPlace || 'すべて';
  const list = state.pantry.filter(p => place === 'すべて' || p.place === place);
  const groups = {};
  for (const p of list) (groups[catOf(p.name)] ||= []).push(p);
  const cnt = pl => state.pantry.filter(p => pl === 'すべて' || p.place === pl).length;
  const freq = Object.keys(state.usage).sort((a,b) => state.usage[b] - state.usage[a]).filter(n => !pantryHas(n)).slice(0, 12);
  const row = p => {
    const tags = [];
    /* 在庫切れの物は期限を出さない（次に補充したときに期限を付け直す） */
    if (p.exp && isAvail(p)) { const d = daysBetween(t, p.exp); tags.push(`<span class="tag ${d < 0 ? 'ng' : d <= SOON_DAYS ? 'warn' : ''}">${esc(expLabel(p.exp))}</span>`); }
    if (place === 'すべて') tags.push(`<span class="tag">${esc(p.place)}</span>`);
    { const pt = packStockText(p); if (pt) tags.push(`<span class="tag">${esc(pt)}</span>`); }
    if (p.staple) tags.push('<span class="tag acc">常備品</span>');
    if (planned.has(p.name)) tags.push('<span class="tag ok">献立で使う</span>');
    let ctl;
    if (p.mode === 'level') ctl = `<div class="lv">${LEVELS.map((l,i) => `<button data-act="plevel" data-id="${p.id}" data-l="${l}" class="${p.level===l?'on l'+(i+1):''}">${l}</button>`).join('')}</div>`;
    else if (p.mode === 'presence') ctl = `<button class="amt" data-act="ppres" data-id="${p.id}">${p.qty === 0 ? 'なし' : 'あり'}</button>`;
    else ctl = `<button class="pm" data-act="pminus" data-id="${p.id}" aria-label="減らす">−</button><button class="amt" data-act="pamt" data-id="${p.id}">${esc(fmtPantry(p))}</button><button class="pm" data-act="pplus" data-id="${p.id}" aria-label="増やす">＋</button>`;
    return `<div class="swipe" data-n="${esc(loose(p.name))}" data-r="${esc(loose(getIng(p.name)?.r || ''))}"><div class="under del">🗑 削除</div>
      <div class="prow ${!isAvail(p)?'out':''}" data-swipe="pantry" data-id="${p.id}">
        <div class="pinfo" data-act="pinfo" data-id="${p.id}"><div class="pname">${esc(p.name)}</div>${tags.length ? `<div class="pmeta">${tags.join('')}</div>` : ''}</div>
        <div class="pctl">${ctl}</div></div></div>`;
  };
  /* 在庫がある物を期限の近い順に並べ、在庫切れの物はその後ろに名前順で並べる */
  const sortP = arr => arr.sort((a,b) => (isAvail(b) - isAvail(a))
    || (isAvail(a) ? (a.exp || '9999').localeCompare(b.exp || '9999') : 0)
    || a.name.localeCompare(b.name, 'ja'));
  $('#main').innerHTML = `
    <div class="card imgcard">
      <button class="primary" data-act="airecipeimg" data-ctx="pantry" style="width:100%">📷 レシピの画像から材料を読み込む</button>
      <button data-act="rsearch" data-ctx="pantry" style="width:100%;margin-top:6px">🔍 レシピを探す・URLから読み込む</button>
      <div class="hint" style="margin-top:6px">クックパッドやYouTube（動画の画面・概要欄）、レシピサイトのスクショから材料を読み取り、在庫・買い出し・献立・レシピ帳に反映できます（Gemini）。</div>
    </div>
    <div class="card" style="margin-top:10px">
      <div class="addbar"><input id="pName" placeholder="家にある食材を追加"><button class="amt empty" id="pAmt">量</button><button class="primary" id="pAdd">追加</button></div>
      ${freq.length ? `<div class="freq"><span class="hint" style="align-self:center">よく買う物：</span>${freq.map(n => `<button data-act="pfreq" data-n="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}
      <div class="inl"><button class="small" id="pBulkBtn">📋 まとめて登録</button><button class="small" data-act="staples">⭐ 常備品の管理</button><button class="small" data-act="aireceipt">📷 レシートから登録</button></div>
      <div class="box2" id="pBulk" hidden>
        <div class="hint" style="margin-bottom:6px">${IMPORT_HINT}</div>
        <textarea id="pBulkTxt" rows="4" placeholder="卵 10個、牛乳 1本、キャベツ 1個"></textarea>
        <div class="inl"><button class="primary small" id="pBulkGo">登録する</button>${aiImportButtons()}</div>
      </div>
    </div>
    <div class="tabs2" style="margin-top:10px">${['すべて', ...PLACES].map(pl => `<button data-act="pplace" data-pl="${pl}" class="${pl===place?'on':''}">${pl}（${cnt(pl)}）</button>`).join('')}</div>
    ${state.pantry.length > 8 ? '<input id="pFilter" placeholder="🔍 在庫を絞り込み" style="margin-bottom:10px">' : ''}
    ${list.length ? CATS.filter(c => groups[c]).map(c => `<div class="pgroup"><div class="ptitle">${esc(c)}<span>${groups[c].length}</span></div>${sortP(groups[c]).map(row).join('')}</div>`).join('')
      : `<div class="empty-msg">${state.pantry.length ? 'この場所の在庫はありません。' : 'まだ在庫が登録されていません。<br>冷蔵庫・冷凍庫・棚にある食材や調味料を追加しましょう。'}</div>`}
    <div class="legend">食材名をタップで期限・保管場所・常備品などを設定／行を左にスワイプで削除</div>`;

  const inp = $('#pName'), amt = $('#pAmt');
  inp.value = pNew.name;
  const upd = () => { amt.className = 'amt' + (pNew.unit ? '' : ' empty'); amt.textContent = amtLabel(pNew.qty, pNew.unit, pNew.per, pNew.perUnit); };
  upd();
  const setName = n => { pNew.name = n; inp.value = n; if (pNew.qty == null) { const la = state.lastAmt[n]; if (la) { pNew.qty = la.qty; pNew.unit = la.unit; if (la.per) { pNew.per = la.per; pNew.perUnit = la.perUnit; } } else pNew.unit = defUnit(n); } upd(); };
  const commit = () => {
    pNew.name = canonName(inp.value || pNew.name);
    if (!pNew.name) { inp.focus(); return; }
    const x = toInner({ ...pNew, unit: pNew.unit || defUnit(pNew.name) });
    const p = addToPantry(pNew.name, x.qty, x.unit);
    if (p && x.pack) p.pack = x.pack;
    bumpUsage(pNew.name); if (pNew.qty != null) state.lastAmt[pNew.name] = { qty:pNew.qty, unit:pNew.unit, per:pNew.per, perUnit:pNew.perUnit };
    const nm = pNew.name; pNew = { name:'', qty:null, unit:'' };
    save(); render(); toast(`${nm} を在庫に追加しました${p && p.exp ? `（期限の目安 ${md(parseYmd(p.exp))}）` : ''}`);
  };
  inp.addEventListener('input', () => { pNew.name = inp.value; });
  attachAC(inp, {
    source: ingSource, panel: true,
    onPick: it => { setName(it.name); openPicker(pNew, commit); },
    onEnter: () => { const c = canonName(inp.value); if (!c) return; setName(c); openPicker(pNew, commit); }
  });
  amt.addEventListener('click', () => { pNew.name = canonName(inp.value); if (!pNew.unit) pNew.unit = defUnit(pNew.name); openPicker(pNew, upd); });
  $('#pAdd').addEventListener('click', commit);
  $('#pBulkBtn').addEventListener('click', () => { const b = $('#pBulk'); b.hidden = !b.hidden; if (!b.hidden) $('#pBulkTxt').focus(); });
  bindAiImport($('#pBulk'), () => $('#pBulkTxt').value, items => {
    for (const it of items) { addToPantry(it.name, it.qty, it.unit); bumpUsage(it.name); }
    save(); render(); toast(`${items.length}品を在庫に登録しました`);
  });
  $('#pBulkGo').addEventListener('click', () => {
    const got = parseText($('#pBulkTxt').value);
    if (!got.length) { toast('読み取れませんでした'); return; }
    for (const it of got) { addToPantry(it.name, it.qty, it.unit); bumpUsage(it.name); }
    save(); render(); toast(`${got.length}品を在庫に登録しました`);
  });
  const f = $('#pFilter');
  if (f) f.addEventListener('input', () => {
    const q = loose(f.value);
    $$('.swipe').forEach(r => r.hidden = !!q && !r.dataset.n.includes(q) && !r.dataset.r.includes(q));
    $$('.pgroup').forEach(g => g.hidden = !g.querySelector('.swipe:not([hidden])'));
  });
}
function stepPantry(p, dir){
  if (p.qty == null) { if (dir < 0) p.qty = 0; else p.qty = 1; return; }
  const st = stepOf(dir < 0 ? p.qty - 1e-6 : p.qty, p.unit);
  if (dir < 0) p.qty = p.qty > st ? r3(p.qty - st) : 0;
  else { if (p.qty === 0) p.exp = autoExp(p.name); p.qty = r3(p.qty + st); }
}
function deletePantry(p){ const snap = snapState(); toTrash('pantry', p); state.pantry = state.pantry.filter(x => x !== p); save(); render(); showUndo(`${p.name} を削除しました`, snap); }
function openPantryDetail(p){
  const draw = () => {
    const pr = state.prices[p.name];
    return `${mhead(p.name)}<div class="mbody"><div class="kv">
      <label>量の管理</label><div class="seg" data-f="mode">${[['qty','数で'],['presence','ある/ない'],['level','残量']].map(([k,l]) => `<button data-v="${k}" class="${p.mode===k?'on':''}">${l}</button>`).join('')}</div>
      <label>期限</label><div><div class="swrow"><input type="date" data-f="exp" value="${esc(isAvail(p) ? (p.exp || '') : '')}"><button class="small" data-f="expauto">目安</button><button class="small" data-f="expclear">なし</button></div>${isAvail(p) ? '' : '<div class="hint" style="margin-top:4px">在庫切れなので期限は出していません。補充すると期限の目安を付け直します</div>'}</div>
      <label>保管場所</label><div><div class="seg" data-f="place">${PLACES.map(pl => `<button data-v="${pl}" class="${p.place===pl?'on':''}">${pl}</button>`).join('')}</div><div class="hint" style="margin-top:4px">冷凍にすると期限の目安を${FREEZE_DAYS}日（3週間）延ばし、冷凍から戻すと冷凍したときの残り日数に戻します</div></div>
      <label>常備品</label><label class="swrow" style="font-weight:normal;color:var(--ink)"><input type="checkbox" data-f="staple" ${p.staple?'checked':''}>いつも家に置いておく（少なくなったら買い出しリストへ）</label>
      ${p.staple ? `<label>知らせる時</label><div style="font-size:14px">${alertLineHtml(p, 'data-f="min"')}</div>` : ''}
      <label>買うときの量</label><div><button class="amt small" data-f="usual">${esc(usualLabel(p.name))}</button><br><span class="hint">買い出しリストに、この量で出ます（例：卵は1パック）</span></div>
      <label>値段メモ</label><div class="swrow"><input type="number" inputmode="numeric" min="0" data-f="price" value="${pr && pr.price ? pr.price : ''}" placeholder="円" style="width:7em"><span>円 /</span><button class="amt small" data-f="priceamt">${esc(pr ? fmtAmount(pr.qty, pr.unit) : fmtAmount(1, p.unit))}</button></div>
      <label>分類</label><div class="catpick" data-f="cat">${CATS.map(c => `<button data-v="${esc(c)}" class="${catOf(p.name)===c?'on':''}">${esc(c)}</button>`).join('')}</div>
    </div>
    <div class="hint" style="margin-top:12px">「残量」は醤油・コンソメなどの調味料向けです（多い／半分／少ない／なし）。期限の「目安」は今日から${shelfDays(p.name) ?? '—'}日後です。</div></div>
    <div class="mfoot"><button class="danger" data-f="del">削除</button><span class="sp"></span><button class="primary" data-close>閉じる</button></div>`;
  };
  const M = openModal(draw(), { onClose: () => { save(); render(); } });
  const redraw = () => { $('.modal', M.el).innerHTML = draw(); };
  const priceObj = () => (state.prices[p.name] ||= { price:0, qty:1, unit:p.unit });
  M.el.addEventListener('click', e => {
    const b = e.target.closest('[data-f], [data-v]'); if (!b) return;
    const box = e.target.closest('[data-f]'); const f = box?.dataset.f; const v = e.target.closest('[data-v]')?.dataset.v;
    if (f === 'mode' && v) {
      const had = isAvail(p);
      p.mode = v;
      if (v === 'level') { p.level = had ? '多い' : 'なし'; p.qty = null; }
      else if (v === 'presence') { p.qty = had ? null : 0; }
      else { p.qty = had ? 1 : 0; if (!p.unit || unitKind(p.unit) === 'free') p.unit = defUnit(p.name) === '少々' ? '個' : defUnit(p.name); }
      redraw();
    }
    else if (f === 'place' && v) {
      const was = p.place; p.place = v;
      if (v === '冷凍' && was !== '冷凍') {
        /* 冷凍した時点の期限を覚えておき、冷蔵での期限から21日延ばす（期限がなければ今日から） */
        p.expBeforeFreeze = p.exp || ''; p.frozenAt = todayStr();
        const ext = ymd(addDays(p.exp ? parseYmd(p.exp) : today0(), FREEZE_DAYS));
        p.exp = ext; toast(`冷凍にしたので、期限の目安を${FREEZE_DAYS}日延ばして${md(parseYmd(ext))}にしました`);
      } else if (was === '冷凍' && v !== '冷凍') {
        /* 冷凍から戻したら、冷凍している間は期限が止まっていたとして残り日数を戻す */
        let left;
        if (p.frozenAt && p.expBeforeFreeze) left = Math.max(0, daysBetween(p.frozenAt, p.expBeforeFreeze));
        else left = THAW_DAYS;
        const back = ymd(addDays(today0(), left));
        p.exp = back; delete p.expBeforeFreeze; delete p.frozenAt;
        toast(`${v}に戻したので、期限の目安を${left ? `あと${left}日（${md(parseYmd(back))}）` : '今日まで'}にしました`);
      }
      redraw();
    }
    else if (f === 'cat' && v) { const ing = getIng(p.name); state.custom[p.name] = { ...(ing || { name:p.name, unit:p.unit, r:norm(p.name) }), cat:v }; redraw(); }
    else if (f === 'expauto') { p.exp = autoExp(p.name); if (!p.exp) toast('この食材の目安はありません'); redraw(); }
    else if (f === 'expclear') { p.exp = ''; redraw(); }
    else if (f === 'priceamt') {
      const cur = state.prices[p.name] || { qty:1, unit:p.unit };
      const tmp = { name: p.name + '（この値段の量）', qty:cur.qty, unit:cur.unit };
      openPicker(tmp, () => { const o = priceObj(); o.qty = tmp.qty ?? 1; o.unit = tmp.unit; redraw(); });
    }
    else if (f === 'usual') { pickUsual(p.name, redraw); }
    else if (f === 'del') { M.close(); deletePantry(p); }
  });
  M.el.addEventListener('change', e => {
    const f = e.target.dataset.f;
    if (f === 'exp') p.exp = e.target.value || '';
    else if (f === 'staple') { p.staple = e.target.checked; redraw(); }
    else if (f === 'min') { const v = parseFloat(e.target.value); p.min = isNaN(v) ? null : v; }
    else if (f === 'price') { const v = parseFloat(e.target.value); if (isNaN(v) || v <= 0) delete state.prices[p.name]; else priceObj().price = v; redraw(); }
  });
}

/* =========================================================
   🛒 買い出し
   ========================================================= */
function shopRange(){
  if (state.shopDays === 0 && state.shopFrom && state.shopTo) {
    const a = state.shopFrom <= state.shopTo ? state.shopFrom : state.shopTo, b = state.shopFrom <= state.shopTo ? state.shopTo : state.shopFrom;
    return { start:a, end:b, s:parseYmd(a), e:parseYmd(b) };
  }
  const days = state.shopDays || 7;
  const s = today0(), e = addDays(s, days - 1);
  return { start: ymd(s), end: ymd(e), s, e };
}
const SEASON_LIKE = name => catOf(name) === '調味料' || PRESENCE_NAMES.includes(name);
function computeShop(){
  const { start, end } = shopRange();
  const inRange = state.meals.filter(m => m.date >= start && m.date <= end && !m.done && m.kind === 'cook');
  const meals = inRange.filter(m => !state.shopExclude[m.id]);
  const need = new Map();
  for (const m of meals) for (const it of m.items) {
    if (!it.name) continue;
    const unit = it.unit || defUnit(it.name);
    const free = unitKind(unit) === 'free' || it.qty == null;
    const key = it.name + '|' + (unitKind(unit) === 'free' ? '*' : unit);
    let e = need.get(key);
    if (!e) { e = { name:it.name, unit, qty:0, hasNum:false, dishes:new Set() }; need.set(key, e); }
    if (!free) { e.qty = r3(e.qty + it.qty); e.hasNum = true; }
    e.dishes.add(m.name || '(名前なし)');
  }
  const buy = [], check = [], ok = [];
  for (const e0 of need.values()) {
    const e = { ...e0, dishes:[...e0.dishes] };
    const ps = pantryOf(e.name), pv = ps.filter(isUsable);
    /* 在庫はあるが期限が過ぎている物は、買う物に出して理由を添える */
    const expd = ps.some(isExpired) || undefined;
    const key = 'n:' + e.name + '|' + e.unit;
    const special = ps.find(p => p.mode !== 'qty');
    if (special) {
      if (isUsable(special)) ok.push({ ...e, have:special });
      else buy.push({ ...e, key, amount:null, refill:true, expd });
      continue;
    }
    if (!pv.length) { const sl = SEASON_LIKE(e.name) && ['spoon','free'].includes(unitKind(e.unit)); buy.push({ ...e, key, amount: e.hasNum && !sl ? e.qty : null, refill: sl, expd }); continue; }
    if (!e.hasNum || SEASON_LIKE(e.name)) { ok.push({ ...e, have:pv[0] }); continue; }
    const same = pv.find(p => p.unit === e.unit && p.qty != null);
    if (same) {
      if (same.qty >= e.qty - 1e-6) ok.push({ ...e, have:same });
      else { let a = e.qty - same.qty; if (unitKind(e.unit) === 'count') a = Math.ceil(a*4 - 1e-6) / 4; buy.push({ ...e, key, amount: r3(a), have:same }); }
    } else if (pv.some(p => p.qty == null)) ok.push({ ...e, have: pv.find(p => p.qty == null) });
    else check.push({ ...e, key:'c:' + e.name + '|' + e.unit, haves:pv });
  }
  const buyNames = new Set(buy.map(b => b.name));
  const low = state.pantry.filter(p => !buyNames.has(p.name) && (p.staple ? isLow(p) : (p.mode === 'level' ? p.level !== '多い' && p.level !== '半分' : !isAvail(p))))
    .map(p => ({ key:'o:' + p.id, name:p.name, unit:p.unit, p }));
  /* 買い物の履歴から「そろそろ買う時期」の物 */
  low.push(...freqSuggestions(new Set([...buyNames, ...low.map(x => x.name), ...check.map(x => x.name), ...state.extras.map(x => x.name)])));
  /* 手入力した物と献立の材料が同じ食材なら、1行にまとめて量を足す（単位が足せない組み合わせは別のまま） */
  const mergedIds = new Set();
  for (const x of state.extras) {
    const b = buy.find(b => b.name === canonName(x.name)); if (!b) continue;
    const xi = toInner({ qty: x.qty ?? null, unit: x.unit || defUnit(x.name), per: x.per, perUnit: x.perUnit });
    const take = () => { (b.mergedExtras ||= []).push(x.id); (b.mergedTxt ||= []).push(x.qty != null && x.unit ? amtLabel(x.qty, x.unit, x.per, x.perUnit) : '量なし'); mergedIds.add(x.id); };
    if (xi.qty == null) { take(); continue; }
    if (b.amount == null) {
      if (b.refill || unitKind(b.unit) === 'free' || b.unit === xi.unit) { b.amount = xi.qty; b.unit = xi.unit; b.refill = false; take(); }
      continue;
    }
    if (b.unit === xi.unit) { b.amount = r3(b.amount + xi.qty); take(); }
  }
  const extras = state.extras.filter(x => !mergedIds.has(x.id)).map(x => ({ ...x, key:'e:' + x.id }));
  /* 手で変えた量・「今回は買わない」を反映 */
  const A = state.shopAmt || {}, K = state.shopSkip || {};
  const over = x => {
    const a = A[x.key];
    if (a) { x.orig = { amount:x.amount, unit:x.unit, per:x.per, perUnit:x.perUnit }; x.amount = a.qty; x.unit = a.unit; x.per = a.per; x.perUnit = a.perUnit; x.edited = true; return x; }
    /* 入り数を覚えている食材は、足りない分を「1パック(10個)」のように買う単位で出す */
    const pkI = packOf(x.name);
    if (pkI && x.amount != null && x.unit === pkI.inner && !x.refill && x.dishes) { x.innerNeed = x.amount; x.amount = Math.max(1, Math.ceil(x.amount / pkI.n - 1e-9)); x.unit = pkI.unit; x.per = pkI.n; x.perUnit = pkI.inner; }
    /* いつも買う量：必要な量より少なくならないときは、その量で出す */
    const ua = (state.buyAmt || {})[x.name];
    if (ua) {
      const need = x.innerNeed ?? x.amount, needUnit = x.innerNeed != null ? x.perUnit : x.unit, u = toInner(ua);
      if (need == null || x.refill || !x.dishes || (u.unit === needUnit && u.qty != null && u.qty >= need - 1e-9)) {
        if (need != null && x.dishes && !x.refill && x.innerNeed == null) x.innerNeed = need, x.perUnit = x.perUnit || needUnit;
        x.amount = ua.qty; x.unit = ua.unit; x.per = ua.per; x.perUnit = ua.perUnit || x.perUnit; x.usual = true; x.refill = false;
      }
    }
    return x;
  };
  buy.forEach(over); check.forEach(over); low.forEach(over);
  /* ×で削除した物：献立の材料は今回の買い物の間だけ、補充の候補は在庫が戻るまで出さない */
  const DM = state.shopDismiss || {}, LD = state.lowDismiss || {};
  let dmChanged = false;
  for (const k in DM) {
    const old = typeof DM[k] === 'string' && daysBetween(DM[k], todayStr()) > 14;
    if (old || ![...buy, ...check].some(x => x.key === k)) { delete DM[k]; dmChanged = true; }
  }
  if (dmChanged) { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch(e) {} }
  let ldChanged = false;
  for (const k in LD) if (!low.some(x => x.key === k)) { delete LD[k]; ldChanged = true; }
  if (ldChanged) { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch(e) {} }
  const notDel = x => !DM[x.key] && !LD[x.key];
  buy.splice(0, buy.length, ...buy.filter(notDel)); check.splice(0, check.length, ...check.filter(notDel)); low.splice(0, low.length, ...low.filter(notDel));
  const skipped = [...buy, ...check, ...low, ...extras].filter(x => K[x.key]);
  /* 補充の候補：量を設定したら上の「買うもの」へ移す */
  const buyF = buy.filter(x => !K[x.key]), checkF = check.filter(x => !K[x.key]);
  for (const x of low) if (x.edited && !K[x.key]) buyF.push({ ...x, dishes:[], promoted:true });
  /* 上のリストに同じ食材があるときは、候補から消す */
  const upper = new Set([...buyF.map(x => x.name), ...checkF.map(x => x.name), ...extras.map(x => x.name)]);
  const lowF = low.filter(x => !K[x.key] && !x.edited && !upper.has(x.name));
  return { meals, inRange, buy: buyF, check: checkF, ok, low: lowF, extras: extras.filter(x => !K[x.key]), skipped };
}
function isNoStock(key, name){
  const k = (state.shopNoStock || {})[key];
  if (k != null) return k;
  return key.startsWith('e:') && !getIng(name);
}
function estimate(name, amount, unit){
  const pr = state.prices[name]; if (!pr || !pr.price) return null;
  if (amount != null && pr.unit === unit && pr.qty > 0) return pr.price * amount / pr.qty;
  return pr.price;
}
let xNew = { name:'', qty:null, unit:'' };
function renderShop(sh){
  const { s, e } = shopRange();
  const C = state.shopChecked;
  const row = (key, name, amt, sub, delId) => { const ns = isNoStock(key, name); return `<div class="swipe"><div class="under chk nostk">📝 チェックだけ</div><div class="under skip">今回は買わない 🚫</div>
    <div class="srow ${C[key]?'checked':''} ${C[key] && ns ? 'nostock' : ''}" data-act="scheck" data-swipe="shop" data-key="${esc(key)}">
      <span class="box"></span><span class="sname">${esc(name)}</span>
      <button class="samt sbtn" data-act="samt" data-key="${esc(key)}" aria-label="${esc(name)}の量を変える">${esc(amt || '量')}<small>✎</small></button>
      ${delId ? `<button class="idel" data-act="xdel" data-id="${delId}" aria-label="削除">×</button>` : `<button class="idel" data-act="sdel" data-key="${esc(key)}" data-name="${esc(name)}" aria-label="リストから削除">×</button>`}
      ${sub ? `<span class="ssub">${esc(sub)}</span>` : ''}
      ${C[key] ? `<span class="stockline"><button class="stockt ${ns ? 'off' : 'on'}" data-act="stockt" data-key="${esc(key)}" data-name="${esc(name)}">${ns ? '🚫 在庫に入れない（チェックだけ）' : '📦 在庫に入れる'}</button><span class="hint">タップで切り替え</span></span>` : ''}</div></div>`; };
  const editedTxt = x => x.edited ? `　✎変更済み（元：${x.orig.amount == null ? (x.refill ? '補充' : '量未定') : fmtPack(x.orig.amount, x.orig.unit, x.orig.per, x.orig.perUnit)}）` : '';
  const sortChecked = arr => arr; /* チェックしても並び順は変えない */
  const dishTxt = d => d.slice(0,3).join('・') + (d.length > 3 ? ` ほか${d.length-3}品` : '');
  let total = 0, priced = 0;
  const groups = {};
  for (const b of sh.buy) (groups[catOf(b.name)] ||= []).push(b);
  const buyHtml = shopCats().filter(c => groups[c]).map(c => `<div class="catttl">${esc(c)}<button class="small catchk" data-act="scat" data-cat="${esc(c)}">${groups[c].every(b => C[b.key]) ? 'まとめて外す' : 'まとめてチェック'}</button></div>` + sortChecked(groups[c]).map(b => {
    const est = estimate(b.name, b.amount, b.unit); if (est != null) { total += est; priced++; }
    const amt = b.refill && b.amount == null ? '補充' : b.amount == null ? (unitKind(b.unit) === 'free' ? b.unit : '量未定') : fmtPack(b.amount, b.unit, b.per, b.perUnit);
    if (b.promoted) return row(b.key, b.name, amt, '補充の候補から追加' + (b.p && b.p.staple ? '（常備品）' : '') + (b.p ? `　在庫 ${fmtPantry(b.p)}` : '') + (b.freq ? `　いつも約${b.freq.avg}日ごと` : '') + (est != null ? `　約${yen(est)}` : ''));
    return row(b.key, b.name, amt, dishTxt(b.dishes) + (b.have ? `　（在庫 ${fmtPantry(b.have)} ／ 必要 ${fmtAmount(b.qty, b.innerNeed != null ? b.perUnit : (b.orig ? b.orig.unit : b.unit))}）` : (b.innerNeed != null ? `　（足りない分 ${fmtAmount(b.innerNeed, b.perUnit)}）` : '')) + (b.expd ? '　（在庫は期限切れ）' : '') + editedTxt(b) + (b.mergedTxt ? `　＋手入力分（${b.mergedTxt.join('・')}）を合算` : '') + (b.usual && !b.edited ? '　（買うときの量）' : '') + (est != null ? `　約${yen(est)}` : ''));
  }).join('')).join('');
  const checkHtml = sortChecked(sh.check).map(c => row(c.key, c.name, c.edited ? amtLabel(c.amount, c.unit, c.per, c.perUnit) : '要確認', `必要 ${fmtAmount(c.qty, c.orig ? c.orig.unit : c.unit)} ／ 在庫 ${c.haves.map(fmtPantry).join('・')}　${dishTxt(c.dishes)}`)).join('');
  const lowHtml = sortChecked(sh.low).map(o => row(o.key, o.name, (o.edited || o.usual) ? amtLabel(o.amount, o.unit, o.per, o.perUnit) : '量',
    o.p ? `在庫 ${fmtPantry(o.p)}` + (o.p.staple ? '・常備品' : '') + (o.p.min != null && o.p.mode === 'qty' ? `（残りが${fmtAmount(o.p.min, o.p.unit)}より少なくなりました）` : '') + (o.usual ? '・買うときの量で表示' : '')
        : `そろそろ買う時期（いつも約${o.freq.avg}日ごと・前回から${o.freq.since}日）`)).join('');
  const extraHtml = sortChecked(sh.extras).map(x => { const est = estimate(x.name, x.qty, x.unit); if (est != null) { total += est; priced++; } return row(x.key, x.name, x.unit ? amtLabel(x.qty, x.unit, x.per, x.perUnit) : '', est != null ? `約${yen(est)}` : '', x.id); }).join('');
  const okHtml = sh.ok.map(o => `<div class="okrow"><span>${esc(o.name)}　<small style="color:var(--sub)">必要 ${esc(o.hasNum ? fmtAmount(o.qty,o.unit) : o.unit)}</small></span><span>在庫 ${esc(fmtPantry(o.have))}</span></div>`).join('');
  const all = [...sh.buy, ...sh.check, ...sh.low, ...sh.extras];
  const checkedN = all.filter(x => C[x.key]).length;
  const stockN = all.filter(x => C[x.key] && !isNoStock(x.key, x.name)).length;
  const remain = sh.buy.filter(b => !C[b.key]).length + sh.extras.filter(x => !C[x.key]).length;
  const excluded = sh.inRange.filter(m => state.shopExclude[m.id]).length;
  const wake = 'wakeLock' in navigator;
  /* 食費 */
  const ym = todayStr().slice(0, 7);
  const months = []; { const d = today0(); d.setDate(1); for (let i = 5; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); months.push(ymd(x).slice(0, 7)); } }
  const sumOf = m => state.spend.filter(x => x.date.startsWith(m)).reduce((a, x) => a + x.amount, 0);
  const sums = months.map(sumOf), maxS = Math.max(1, ...sums);

  $('#main').innerHTML = `
    <div class="card shop-head">
      <b style="font-size:17px;flex:1">🛒 買い出しモード</b>
      ${wake ? `<button class="small ${wakeLock ? 'primary' : ''}" data-act="wake">${wakeLock ? '☀ 画面ON中' : '☀ 画面を消さない'}</button>` : ''}
      <div class="seg">${[[1,'今日'],[3,'3日'],[7,'1週間'],[14,'2週間'],[0,'期間指定']].map(([d,l]) => `<button data-act="sdays" data-days="${d}" class="${state.shopDays===d?'on':''}">${l}</button>`).join('')}</div>
      ${state.shopDays === 0 ? `<div class="row2" style="width:100%"><input type="date" id="sFrom" value="${esc(state.shopFrom || todayStr())}"><input type="date" id="sTo" value="${esc(state.shopTo || ymd(addDays(today0(), 6)))}"></div>` : ''}
      <div class="shop-sum">${mdw(s)}${ymd(s) !== ymd(e) ? ' 〜 ' + mdw(e) : ''} の献立 <b>${sh.meals.length}品</b>${excluded ? `（${excluded}品は除外中）` : ''} ／ 残り <b style="color:var(--ng)">${remain}品</b>${priced ? ` ／ 合計の目安 <b class="money">${yen(total)}</b>` : ''}</div>
      <div class="inl" style="width:100%;margin-top:0"><button class="small" data-act="sshare">📤 送る</button><button class="small" data-act="scopy">コピー</button><button class="small" data-act="aireceipt">📷 レシート読み取り</button><button class="small" data-act="sqr">📱 QRで渡す</button></div>
    </div>
    ${lastUnstockedNotice()}
    <div class="sect">
      <h3>買うもの <span class="desc">在庫に無い・足りない材料（売り場順）</span></h3>
      ${sh.buy.length ? buyHtml : (sh.meals.length ? '<div class="allgood">🎉 献立の材料はすべて在庫でそろっています</div>' : '<div class="empty-msg">この期間の献立がまだありません。<br>「📅 献立」タブで料理を入れると、足りない材料がここに出ます。</div>')}
    </div>
    <div class="sect">
      <h3>献立以外で買うもの</h3>
      ${extraHtml}
      ${(() => { const inList = new Set([...sh.buy, ...sh.extras, ...sh.check].map(x => x.name)); const fq = Object.keys(state.usage).sort((a,b) => state.usage[b] - state.usage[a]).filter(n => !inList.has(n)).slice(0, 10); return fq.length ? `<div class="freq"><span class="hint" style="align-self:center">よく買う物：</span>${fq.map(n => `<button data-act="xfreq" data-n="${esc(n)}">＋${esc(n)}</button>`).join('')}</div>` : ''; })()}
      <div class="addbar" style="margin-top:6px"><input id="xName" placeholder="例：牛乳、ティッシュ…"><button class="amt empty" id="xAmt">量</button><button id="xAdd">追加</button></div>
    </div>
    ${sh.check.length ? `<div class="sect warnsect"><h3>⚠ 在庫はあるけど量を確認 <span class="desc">単位が違うので自動で比べられなかった物</span></h3>${checkHtml}</div>` : ''}
    ${sh.low.length ? `<div class="sect optsect"><h3>補充の候補 <span class="desc">量（✎）を設定すると上の「買うもの」に移ります</span></h3>${lowHtml}</div>` : ''}
    ${sh.inRange.length ? `<details class="box"><summary>📋 対象の献立（${sh.inRange.length - excluded}/${sh.inRange.length}）</summary>
      ${sh.inRange.sort((a,b) => a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)).map(m => `<label class="mrow"><input type="checkbox" data-excl="${m.id}" ${state.shopExclude[m.id] ? '' : 'checked'}><span>${mdw(parseYmd(m.date))} ${esc(m.slot)}　<b>${esc(m.name || '(名前なし)')}</b></span></label>`).join('')}
      <div class="hint" style="padding:6px 0">チェックを外した献立の材料は、買い出しリストに入りません。</div></details>` : ''}
    ${sh.skipped.length ? `<details class="box"><summary>🚫 今回は買わない物（${sh.skipped.length}品）</summary>${sh.skipped.map(x => `<div class="okrow"><span>${esc(x.name)}</span><button class="small" data-act="sunskip" data-key="${esc(x.key)}">リストに戻す</button></div>`).join('')}</details>` : ''}
    ${historyHtml()}
    ${sh.ok.length ? `<details class="box"><summary style="color:var(--ok)">✅ 在庫で足りている材料（${sh.ok.length}品）</summary>${okHtml}</details>` : ''}
    <details class="box" id="spendBox" ${state._spendOpen ? 'open' : ''}><summary>💴 食費の記録（今月 <span class="money">${yen(sumOf(ym))}</span>）</summary>
      <div class="row2"><input type="number" inputmode="numeric" id="spAmt" placeholder="支払った金額（円）"><input type="date" id="spDate" value="${todayStr()}"></div>
      <div class="inl"><input id="spMemo" placeholder="メモ（お店など・任意）" style="flex:1"><button class="primary" id="spAdd">記録</button></div>
      <div class="bars">${months.map((m, i) => `<div class="b ${m === ym ? 'cur' : ''}"><span class="money">${sums[i] ? Math.round(sums[i]/1000) + '千' : ''}</span><i style="height:${Math.round(sums[i]/maxS*80)}%"></i><span>${+m.slice(5)}月</span></div>`).join('')}</div>
      ${state.spend.filter(x => x.date.startsWith(ym)).sort((a,b) => b.date.localeCompare(a.date)).slice(0, 10).map(x => `<div class="okrow"><span>${md(parseYmd(x.date))} ${esc(x.memo || '')}</span><span class="money">${yen(x.amount)} <button class="idel small" data-act="spdel" data-id="${x.id}" aria-label="削除">×</button></span></div>`).join('')}
      <div class="hint" style="padding:6px 0">レシートの金額を入れると、月ごとの食費がわかります。</div>
    </details>
    ${checkedN ? `<div class="floatbar"><button class="primary" data-act="sapply">${stockN ? `📦 ${stockN}品を在庫に追加${checkedN > stockN ? `（チェックだけ ${checkedN - stockN}品）` : ''}` : `✓ 買い物を終える（チェック ${checkedN}品）`}</button></div>` : ''}`;

  const inp = $('#xName'), amt = $('#xAmt');
  inp.value = xNew.name;
  const upd = () => { amt.className = 'amt' + (xNew.unit ? '' : ' empty'); amt.textContent = amtLabel(xNew.qty, xNew.unit, xNew.per, xNew.perUnit); };
  upd();
  const commit = () => {
    const name = canonName(inp.value || xNew.name); if (!name) { inp.focus(); return; }
    state.extras.push({ id:uid(), name, qty:xNew.qty, unit:xNew.unit, per:xNew.per, perUnit:xNew.perUnit });
    xNew = { name:'', qty:null, unit:'' }; save(); render();
  };
  inp.addEventListener('input', () => { xNew.name = inp.value; });
  attachAC(inp, { source: ingSource, panel: true,
    onPick: it => { xNew.name = it.name; inp.value = it.name; if (xNew.qty == null) xNew.unit = it.unit; upd(); openPicker(xNew, commit); },
    onEnter: commit });
  amt.addEventListener('click', () => { xNew.name = canonName(inp.value); if (!xNew.unit) xNew.unit = defUnit(xNew.name); openPicker(xNew, upd); });
  $('#xAdd').addEventListener('click', commit);
  const sf = $('#sFrom'), stt = $('#sTo');
  if (sf) { const ch = () => { state.shopFrom = sf.value; state.shopTo = stt.value; save(); render(); }; sf.addEventListener('change', ch); stt.addEventListener('change', ch); }
  $$('[data-excl]').forEach(c => c.addEventListener('change', () => { if (c.checked) delete state.shopExclude[c.dataset.excl]; else state.shopExclude[c.dataset.excl] = true; save(); render(); }));
  const sb = $('#spendBox'); sb.addEventListener('toggle', () => { state._spendOpen = sb.open; });
  $('#spAdd').addEventListener('click', () => {
    const v = parseFloat($('#spAmt').value); if (isNaN(v) || v <= 0) { toast('金額を入れてください'); return; }
    state.spend.push({ id:uid(), date: $('#spDate').value || todayStr(), amount: Math.round(v), memo: $('#spMemo').value.trim() });
    state._spendOpen = true; save(); render(); toast('食費を記録しました');
  });
}
function shopText(){
  const sh = computeShop(), { s, e } = shopRange();
  const lines = [`🛒 買い出しリスト（${mdw(s)}${ymd(s) !== ymd(e) ? '〜' + mdw(e) : ''}）`];
  const groups = {};
  for (const b of sh.buy) if (!state.shopChecked[b.key]) (groups[catOf(b.name)] ||= []).push(b);
  for (const c of shopCats()) if (groups[c]) { lines.push(`【${c}】`); for (const b of groups[c]) lines.push(`・${b.name}${b.amount != null ? ' ' + fmtPack(b.amount, b.unit, b.per, b.perUnit) : ''}`); }
  const ex = sh.extras.filter(x => !state.shopChecked[x.key]);
  if (ex.length) { lines.push('【その他】'); for (const x of ex) lines.push(`・${x.name}${x.unit && x.qty != null ? ' ' + fmtPack(x.qty, x.unit, x.per, x.perUnit) : ''}`); }
  const lw = sh.low.filter(o => !state.shopChecked[o.key]);
  if (lw.length) { lines.push('【できれば】'); for (const o of lw) lines.push(`・${o.name}`); }
  if (lines.length === 1) lines.push('（買う物はありません）');
  return lines.join('\n');
}
async function shareShop(){
  const text = shopText();
  try { if (navigator.share) { await navigator.share({ text }); return; } } catch(e) { if (e && e.name === 'AbortError') return; }
  copyText(text);
}
async function copyText(text){
  try { await navigator.clipboard.writeText(text); toast('コピーしました'); }
  catch(e) {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('コピーしました'); } catch(e2) { toast('コピーできませんでした'); }
    ta.remove();
  }
}
let wakeLock = null;
async function toggleWake(){
  if (wakeLock) { try { await wakeLock.release(); } catch(e) {} wakeLock = null; render(); return; }
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; if (state.tab === 'shop') render(); });
    toast('買い物中は画面が消えません');
  } catch(e) { wakeLock = null; toast('この端末では使えませんでした'); }
  render();
}
/* 在庫に追加する前の確認（量の修正・買い忘れの確認） */
function openApply(){
  const sh = computeShop(), C = state.shopChecked;
  const rows = [];
  const NS = x => isNoStock(x.key, x.name);
  const onlyCheck = [...sh.buy, ...sh.check, ...sh.low, ...sh.extras].filter(x => C[x.key] && NS(x));
  for (const b of sh.buy) if (C[b.key] && !NS(b)) rows.push({ kind:'buy', name:b.name, qty:b.amount, unit:b.unit, per:b.per, perUnit:b.perUnit, ref:b, simple: !!b.refill || pantryOf(b.name).some(p => p.mode !== 'qty') });
  for (const c of sh.check) if (C[c.key] && !NS(c)) rows.push({ kind:'check', name:c.name, qty: c.edited ? c.amount : 1, unit: c.edited ? c.unit : (c.haves.find(p => p.qty != null) || c.haves[0]).unit, per:c.per, perUnit:c.perUnit, ref:c });
  for (const o of sh.low) if (C[o.key] && !NS(o)) rows.push({ kind:'low', name:o.name, qty: (o.edited || o.usual) ? o.amount : (o.p && o.p.mode === 'qty' ? (o.p.min ?? 1) : (o.p ? null : 1)), unit: (o.edited || o.usual) ? o.unit : (o.p ? o.p.unit : o.unit), per:o.per, perUnit:o.perUnit, ref:o, simple: !!o.p && o.p.mode !== 'qty' });
  for (const x of sh.extras) if (C[x.key] && !NS(x)) rows.push({ kind:'extra', name:x.name, qty:x.qty, unit:x.unit || defUnit(x.name), per:x.per, perUnit:x.perUnit, ref:x, simple: !getIng(x.name) });
  const unchecked = [...sh.buy, ...sh.extras].filter(x => !C[x.key]);
  const draw = () => rows.map((r, i) => `<div class="mrow"><span class="sp"><b>${esc(r.name)}</b>${r.simple ? '<br><span class="hint">' + (r.kind === 'extra' && !getIng(r.name) ? '在庫には入れずリストから消します' : '在庫を「あり／多い」にします') + '</span>' : ''}</span>${r.simple ? '' : `<button class="amt" data-i="${i}">${esc(amtLabel(r.qty, r.unit, r.per, r.perUnit))}</button>`}</div>`).join('');
  const M = openModal(`${mhead(rows.length ? '在庫に追加する前に確認' : '買い物を終える')}<div class="mbody">
    ${rows.length ? '<div class="hint">買った量が違うときは、量をタップして直してください。</div>' : ''}
    <div class="aplist">${draw()}</div>
    ${onlyCheck.length ? `<div class="lbl">チェックだけ（在庫には入れない）</div><div class="hint">${onlyCheck.map(x => esc(x.name)).join('、')}</div>` : ''}
    ${unchecked.length ? `<div class="notice warn" style="margin-top:12px">まだチェックしていない物が ${unchecked.length}品あります：${unchecked.map(x => esc(x.name)).join('、')}</div>` : ''}
  </div><div class="mfoot"><span class="sp"></span><button data-close>戻る</button><button class="primary apOk">${rows.length ? `在庫に追加（${rows.length}品）` : '終える'}</button></div>`);
  M.el.addEventListener('click', e => {
    const b = e.target.closest('.aplist [data-i]'); if (b) { const r = rows[+b.dataset.i]; openPicker(r, () => { $('.aplist', M.el).innerHTML = draw(); }); return; }
    if (!e.target.closest('.apOk')) return;
    const snap = snapState();
    recordHistory(rows, onlyCheck);
    for (const r0 of rows) {
      const r = { ...r0, ...toInner(r0) };
      const addP = () => { const pp = addToPantry(r.name, r.qty, r.unit); if (pp && r.pack) pp.pack = r.pack; return pp; };
      if (r.kind === 'buy') addP();
      else if (r.kind === 'check') { const p = r.ref.haves.find(p => p.qty != null && p.unit === r.unit); if (p && r.qty != null) p.qty = r3(p.qty + r.qty); else if (!p) addP(); }
      else if (r.kind === 'low' && !r.ref.p) addP();
      else if (r.kind === 'low') { const p = r.ref.p; if (p.mode === 'level' || p.mode === 'presence') { if (!isUsable(p)) p.exp = autoExp(p.name); if (p.mode === 'level') p.level = '多い'; else p.qty = null; } else if (r.unit === p.unit || !r.unit) { p.qty = r3((p.qty || 0) + (r.qty ?? 1)); p.exp = autoExp(p.name); if (r.pack) p.pack = r.pack; } else addP(); }
      else if (r.kind === 'extra') { if (getIng(r.name)) addP(); state.extras = state.extras.filter(x => x.id !== r.ref.id); }
      bumpUsage(r.name);
    }
    /* 献立の材料に合算した手入力分は、チェックした物と一緒に片付ける */
    { const done = new Set(sh.buy.filter(b => C[b.key] && b.mergedExtras).flatMap(b => b.mergedExtras)); state.extras = state.extras.filter(x => !done.has(x.id)); }
    /* 「チェックだけ」の物：献立以外で買う物はリストから消し、献立の材料はチェックを残す（買った印） */
    for (const x of onlyCheck) if (x.key.startsWith('e:')) state.extras = state.extras.filter(e => 'e:' + e.id !== x.key);
    const keep = {};
    for (const x of onlyCheck) if (!x.key.startsWith('e:')) keep[x.key] = true;
    const keepAmt = {};
    for (const k in keep) if (state.shopAmt[k]) keepAmt[k] = state.shopAmt[k];
    state.shopChecked = keep; state.shopAmt = keepAmt; state.shopSkip = {};
    const keepNS = {}; for (const k in keep) if (state.shopNoStock[k] != null) keepNS[k] = state.shopNoStock[k];
    state.shopNoStock = keepNS;
    save(); M.close(); render(); showUndo(rows.length ? `${rows.length}品を在庫に反映しました` : '買い物を終えました', snap);
  });
}

/* =========================================================
   📖 レシピ帳
   ========================================================= */
const rv = { q:'', type:'すべて', tag:'' };
function renderRecipes(){
  const lq = loose(rv.q);
  const avoidN = sortedRecipes(true).filter(r => familyAvoidOf(r).length).length;
  const rs = sortedRecipes(!!rv.showAvoid);
  const tags = [...new Set([...TAG_PRESETS, ...rs.flatMap(r => r.tags)])];
  const list = rs.filter(r => (rv.type === 'すべて' || (rv.type === '★' ? r.fav : r.type === rv.type)) && (!rv.tag || r.tags.includes(rv.tag)))
    .map(r => { const hitIng = lq ? r.items.filter(it => loose(it.name).includes(lq) || loose(getIng(it.name)?.r || '').includes(lq)).map(it => it.name) : []; return { r, hitIng }; })
    .filter(x => !lq || loose(x.r.name).includes(lq) || x.hitIng.length);
  $('#main').innerHTML = `
    <div class="toolbar"><input id="rQ" placeholder="🔍 料理名・材料で検索（例：キャベツ）" value="${esc(rv.q)}" style="flex:1"><button class="primary" data-act="rnew">＋ 新規</button></div>
    ${avoidN ? `<div class="notice warn">⚠ 家族の苦手・アレルギーで${avoidN}品を非表示中　<button class="small" data-act="ravoid">${rv.showAvoid ? '隠す' : '表示する'}</button></div>` : ''}
    <div class="inl" style="margin:0 0 10px"><button data-act="airecipeimg" data-ctx="recipe" style="flex:1">📷 画像から読み込む</button><button data-act="rsearch" data-ctx="recipe" style="flex:1">🔍 探す・URLから</button></div>
    <div class="tabs2">${['すべて','★', ...RECIPE_TYPES].map(t => `<button data-act="rtype" data-t="${t}" class="${rv.type===t?'on':''}">${t === '★' ? '★お気に入り' : t}</button>`).join('')}</div>
    <div class="tabs2">${tags.map(t => `<button data-act="rtag" data-t="${esc(t)}" class="${rv.tag===t?'on':''}">#${esc(t)}</button>`).join('')}</div>
    ${list.map(({ r, hitIng }) => {
      const miss = missingOf(r);
      return `<div class="rcard"><div class="rtop"><button class="star ${r.fav?'on':''}" data-act="rfav" data-n="${esc(r.name)}" aria-label="お気に入り">${r.fav ? '★' : '☆'}</button>
        <span class="rname">${esc(r.name)}</span><span class="tag">${esc(r.type)}</span></div>
        ${familyAvoidOf(r).length ? `<div class="pmeta" style="margin-top:4px"><span class="tag ng">⚠ 苦手・アレルギー：${esc(familyAvoidOf(r).join('・'))}</span></div>` : ''}
        <div class="pmeta" style="margin-top:4px">${r.isPreset ? '<span class="tag">ひな形</span>' : r.edited ? '<span class="tag acc">ひな形を編集</span>' : ''}${r.count ? `<span class="tag">${r.count}回</span>` : ''}${r.tags.map(t => `<span class="tag">#${esc(t)}</span>`).join('')}<span class="tag ${miss.length ? '' : 'ok'}">${miss.length ? `在庫であと${miss.length}品` : '在庫でそろう'}</span></div>
        <div class="ritems">${r.items.map(it => hitIng.includes(it.name) ? `<mark>${esc(it.name)}</mark>` : esc(it.name)).join('・')}</div>
        <div class="racts"><button class="primary" data-act="ruse" data-n="${esc(r.name)}">献立に入れる</button><button data-act="rcook" data-n="${esc(r.name)}">👩‍🍳 調理</button><button data-act="redit" data-n="${esc(r.name)}">編集</button>
          ${r.isPreset ? `<button data-act="rhide" data-n="${esc(r.name)}">非表示</button>` : r.edited ? `<button data-act="rreset" data-n="${esc(r.name)}">ひな形に戻す</button>` : `<button class="danger" data-act="rdel" data-n="${esc(r.name)}">削除</button>`}</div></div>`;
    }).join('') || '<div class="empty-msg">見つかりませんでした</div>'}`;
  const q = $('#rQ');
  q.addEventListener('input', () => { rv.q = q.value; const pos = q.selectionStart; renderRecipes(); const n = $('#rQ'); n.focus(); try { n.setSelectionRange(pos, pos); } catch(e) {} });
}
function openRecipeEditor(name){
  const r = name ? getRecipe(name) : null;
  const ed = { name: r?.name || '', items: r ? clone(r.items) : [], memo: r?.memo || '', type: r?.type || '主菜', tags: r ? r.tags.slice() : [], fav: !!r?.fav };
  const M = openModal(`${mhead(r ? '料理を編集' : '新しい料理')}<div class="mbody">
    <label class="lbl" style="margin-top:4px">料理名</label><input class="reName">
    <div class="lbl">種類</div><div class="seg reType">${RECIPE_TYPES.map(t => `<button data-t="${t}">${t}</button>`).join('')}</div>
    <div class="lbl">タグ</div><div class="tagpick reTags"></div>
    <div class="inl"><input class="reTagIn" placeholder="新しいタグ" style="flex:1"><button class="small reTagAdd">追加</button></div>
    <div class="lbl">材料 ${r?.isPreset ? '<span class="hint">（ひな形は2人分です）</span>' : ''}</div><div class="reRows"></div>
    <div class="inl"><button class="small reImpBtn">📋 文章から取り込み</button><button class="small reAi">🤖 料理名から材料を作る</button></div>
    <div class="box2 reImp" hidden><div class="hint" style="margin-bottom:6px">${IMPORT_HINT}</div><textarea class="reImpTxt" rows="4"></textarea><div class="inl"><button class="primary small reImpGo">取り込む</button>${aiImportButtons()}</div></div>
    <label class="lbl">メモ（作り方・URLなど）</label><textarea class="reMemo" rows="3"></textarea>
  </div><div class="mfoot"><span class="sp"></span><button data-close>キャンセル</button><button class="primary reSave">保存</button></div>`, { backdrop:false });
  const root = M.el;
  $('.reName', root).value = ed.name; $('.reMemo', root).value = ed.memo;
  const drawSeg = () => {
    $$('.reType button', root).forEach(b => b.classList.toggle('on', b.dataset.t === ed.type));
    const all = [...new Set([...TAG_PRESETS, ...ed.tags])];
    $('.reTags', root).innerHTML = all.map(t => `<button data-tg="${esc(t)}" class="${ed.tags.includes(t)?'on':''}">#${esc(t)}</button>`).join('');
  };
  drawSeg();
  $('.reType', root).addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { ed.type = b.dataset.t; drawSeg(); } });
  $('.reTags', root).addEventListener('click', e => { const b = e.target.closest('[data-tg]'); if (!b) return; const t = b.dataset.tg; ed.tags = ed.tags.includes(t) ? ed.tags.filter(x => x !== t) : [...ed.tags, t]; drawSeg(); });
  $('.reTagAdd', root).addEventListener('click', () => { const t = $('.reTagIn', root).value.trim().replace(/^#/, ''); if (t && !ed.tags.includes(t)) ed.tags.push(t); $('.reTagIn', root).value = ''; drawSeg(); });
  const rows = ingredientRows($('.reRows', root), () => ed.items);
  $('.reImpBtn', root).addEventListener('click', () => { const b = $('.reImp', root); b.hidden = !b.hidden; });
  bindAiImport($('.reImp', root), () => $('.reImpTxt', root).value, items => { ed.items = ed.items.filter(i => i.name.trim()).concat(items); $('.reImp', root).hidden = true; rows.render(); toast(`${items.length}件取り込みました`); });
  $('.reAi', root).addEventListener('click', async () => {
    const nm = $('.reName', root).value.trim(); if (!nm) { toast('先に料理名を入れてください'); return; }
    const r = await aiRecipeFromName(nm); if (!r) return;
    ed.items = ed.items.filter(i => i.name.trim()).concat(r.items); ed.type = r.type; drawSeg(); rows.render();
    if (!$('.reMemo', root).value.trim()) $('.reMemo', root).value = r.memo;
    toast('材料を入れました');
  });
  $('.reImpGo', root).addEventListener('click', () => { const got = parseText($('.reImpTxt', root).value); if (!got.length) { toast('読み取れませんでした'); return; } ed.items = ed.items.filter(i => i.name.trim()).concat(got); $('.reImp', root).hidden = true; rows.render(); toast(`${got.length}件取り込みました`); });
  $('.reSave', root).addEventListener('click', () => {
    const nn = $('.reName', root).value.trim(); if (!nn) { toast('料理名を入れてください'); return; }
    const items = cleanItems(ed.items); rememberItems(items);
    const prev = state.library[name] || null;
    if (name && name !== nn) { delete state.library[name]; if (state.recipeMeta[name]) { state.recipeMeta[nn] = state.recipeMeta[name]; delete state.recipeMeta[name]; } }
    state.library[nn] = { items, memo: $('.reMemo', root).value.trim(), count: prev?.count || state.library[nn]?.count || 0 };
    state.recipeMeta[nn] = { ...(state.recipeMeta[nn] || {}), type: ed.type, tags: ed.tags, fav: ed.fav };
    save(); M.close(); render(); toast('保存しました');
  });
}

/* =========================================================
   ⚙ 設定・バックアップ・ゴミ箱・使い方
   ========================================================= */
async function exportBackup(){
  const json = JSON.stringify(state, null, 1);
  const name = `kondate-backup-${todayStr()}.json`;
  const mark = () => { state.lastBackup = new Date().toISOString(); save(); };
  try {
    const file = new File([json], name, { type:'application/json' });
    if (navigator.canShare && navigator.canShare({ files:[file] }) && /iPhone|iPad|Android/.test(navigator.userAgent)) {
      await navigator.share({ files:[file], title:'献立バックアップ' }); mark(); toast('バックアップを保存しました'); return;
    }
  } catch(e) { if (e && e.name === 'AbortError') { toast('キャンセルしました'); return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type:'application/json' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  mark(); toast('バックアップを書き出しました');
}
function openSettings(focusAi){
  const hidden = Object.keys(state.hiddenPresets);
  const lb = state.lastBackup ? `${md(new Date(state.lastBackup))}（${Math.max(0, Math.floor((Date.now() - new Date(state.lastBackup)) / 86400000))}日前）` : 'まだありません';
  const tLabel = t => t.type === 'meal' ? `献立：${t.data.name || '(名前なし)'}（${md(parseYmd(t.data.date))}）` : t.type === 'pantry' ? `在庫：${t.data.name}` : `料理：${t.data.name}`;
  const M = openModal(`${mhead('設定')}<div class="mbody">
    <div class="lbl" style="margin-top:4px">家族の人数 <span class="hint">（ひな形の材料の量をこの人数分にします）</span></div>
    <div class="seg sPeople">${[1,2,3,4,5,6].map(n => `<button data-n="${n}" class="${state.people===n?'on':''}">${n}人</button>`).join('')}</div>
    <div class="lbl">画面の明るさ <span class="hint">（自動＝iPhoneの設定に合わせる）</span></div>
    <div class="seg sTheme">${[['auto','自動'],['light','ライト'],['dark','ダーク']].map(([k,l]) => `<button data-t="${k}" class="${state.theme===k?'on':''}">${l}</button>`).join('')}</div>
    <div class="lbl">バックアップ <span class="hint">（最後に書き出した日：${esc(lb)}）</span></div>
    <div class="hint">データはこのiPhoneの中だけに保存されています。機種変更やアプリの削除に備えて、ときどき書き出して「ファイル」アプリやLINEに保存してください。</div>
    <div class="inl"><button class="primary sExp">💾 書き出し</button><button class="sImp">📂 読み込み</button><input type="file" class="sFile" accept=".json,application/json" hidden></div>
    <div class="lbl">ゴミ箱 <span class="hint">（削除してから30日間は戻せます）</span></div>
    ${state.trash.length ? `<div class="liblist">${state.trash.map(t => `<div class="libitem"><span>${esc(tLabel(t))}<br><small>${md(new Date(t.at))} に削除</small></span><button class="small" data-rest="${t.id}">戻す</button></div>`).join('')}</div>` : '<div class="hint">空です</div>'}
    ${hidden.length ? `<div class="lbl">非表示にしたひな形</div><div class="liblist">${hidden.map(n => `<div class="libitem"><span>${esc(n)}</span><button class="small" data-unhide="${esc(n)}">表示する</button></div>`).join('')}</div>` : ''}
    ${driveSettingsHtml()}
    ${extraSettingsHtml()}
    <div class="aiSet">${aiSettingsHtml()}</div>
    <div class="lbl">リセット</div>
    <button class="danger sReset">すべてのデータを削除</button>
    <div class="ver">献立管理 ver.${APP_VERSION}　アプリ更新：${APP_UPDATED}</div>
  </div>`);
  const root = M.el;
  const reopen = () => { M.close(true); openSettings(); };
  bindAiSettings(root, () => { M.close(true); openSettings(true); });
  bindExtraSettings(root, M);
  bindDriveSettings(root, reopen);
  if (gdSupported()) gdLoadLib();
  if (focusAi) setTimeout(() => { const a = $('.aiSet', root); if (a) a.scrollIntoView({ block:'start' }); }, 50);
  $('.sPeople', root).addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (!b) return; state.people = +b.dataset.n; save(); reopen(); toast(`${state.people}人分にしました`); });
  $('.sTheme', root).addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; state.theme = b.dataset.t; save(); applyTheme(); reopen(); });
  $('.sExp', root).addEventListener('click', exportBackup);
  $('.sImp', root).addEventListener('click', () => $('.sFile', root).click());
  $('.sFile', root).addEventListener('change', ev => {
    const f = ev.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const data = JSON.parse(rd.result); if (!data || !Array.isArray(data.meals)) throw 0;
        confirmBox('今のデータをバックアップの内容で置き換えます。よろしいですか？', ['置き換える'], () => {
          localStorage.setItem(LS_KEY, JSON.stringify(data)); state = load(); save(); applyTheme(); famDraft = null; M.close(true); render(); toast('読み込みました');
        });
      } catch(e) { toast('このファイルは読み込めませんでした'); }
    };
    rd.readAsText(f);
  });
  root.addEventListener('click', e => {
    const r = e.target.closest('[data-rest]');
    if (r) {
      const t = state.trash.find(x => x.id === r.dataset.rest); if (!t) return;
      if (t.type === 'meal') state.meals.push(t.data);
      else if (t.type === 'pantry') state.pantry.push(t.data);
      else if (t.type === 'recipe') { state.library[t.data.name] = t.data.lib; if (t.data.meta) state.recipeMeta[t.data.name] = t.data.meta; }
      state.trash = state.trash.filter(x => x !== t); save(); render(); reopen(); toast('元に戻しました'); return;
    }
    const u = e.target.closest('[data-unhide]');
    if (u) { delete state.hiddenPresets[u.dataset.unhide]; save(); render(); reopen(); }
  });
  $('.sReset', root).addEventListener('click', () => confirmBox('献立・在庫・保存した料理など、すべてのデータを削除します。元に戻せません。', ['すべて削除'], () => {
    const keepTheme = state.theme; state = defaultState(); state.theme = keepTheme; save(); famDraft = null; M.close(true); render(); toast('削除しました');
  }, true));
}
function openHelp(){
  const [title, items] = HELP[state.tab] || HELP.plan;
  openModal(`${mhead(title)}<div class="mbody help"><ol>${items.map(t => `<li>${esc(t)}</li>`).join('')}</ol>
    <div class="hint">右上の 💾 でバックアップ、⚙ で人数・画面の明るさ・ゴミ箱などを設定できます。</div>
    <div class="ver">献立管理 ver.${APP_VERSION}　アプリ更新：${APP_UPDATED}</div></div>`);
}

/* =========================================================
   スワイプ・長押し
   ========================================================= */
let swallowClick = false;
document.addEventListener('click', e => { if (swallowClick) { swallowClick = false; e.stopPropagation(); e.preventDefault(); } }, true);
(function setupGestures(){
  let sw = null, lp = null;
  document.addEventListener('pointerdown', e => {
    const row = e.target.closest('[data-swipe]');
    if (row && !e.target.closest('button:not([data-act="scheck"]), input, a')) sw = { row, x:e.clientX, y:e.clientY, dx:0, locked:false, dead:false };
    const meal = e.target.closest('#main .meal[data-meal]');
    if (meal && state.tab === 'plan' && !plan.moveId && !e.target.closest('button, a')) {
      lp = { x:e.clientX, y:e.clientY, t: setTimeout(() => {
        lp = null; plan.moveId = meal.dataset.meal; swallowClick = true;
        if (navigator.vibrate) navigator.vibrate(20);
        render(); toast('移動先の日をタップしてください');
      }, 550) };
    }
  });
  document.addEventListener('pointermove', e => {
    if (lp && (Math.abs(e.clientX - lp.x) > 10 || Math.abs(e.clientY - lp.y) > 10)) { clearTimeout(lp.t); lp = null; }
    if (!sw || sw.dead) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if (!sw.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { sw.dead = true; return; }
      if (Math.abs(dx) > 12) sw.locked = true; else return;
    }
    const kind = sw.row.dataset.swipe;
    sw.dx = kind === 'pantry' ? Math.min(0, dx) : dx;
    if (kind === 'shop') sw.row.parentNode.classList.toggle('toleft', dx < 0);
    sw.row.style.transition = 'none';
    sw.row.style.transform = `translateX(${sw.dx}px)`;
  });
  const end = () => {
    if (lp) { clearTimeout(lp.t); lp = null; }
    if (!sw) return;
    const { row, dx, locked } = sw; sw = null;
    row.style.transition = ''; row.style.transform = '';
    if (!locked) return;
    swallowClick = true; setTimeout(() => { swallowClick = false; }, 400);
    if (row.dataset.swipe === 'pantry' && dx < -90) { const p = state.pantry.find(x => x.id === row.dataset.id); if (p) deletePantry(p); }
    if (row.dataset.swipe === 'shop' && dx < -90) {
      const k = row.dataset.key, nm = row.querySelector('.sname')?.textContent || '';
      const snap = snapState(); (state.shopSkip ||= {})[k] = true; delete state.shopChecked[k];
      save(); render(); showUndo(`${nm} を「今回は買わない」にしました`, snap);
    }
    if (row.dataset.swipe === 'shop' && dx > 90) {
      const k = row.dataset.key, nm = row.querySelector('.sname')?.textContent || '';
      if (state.shopChecked[k] && isNoStock(k, nm)) { delete state.shopChecked[k]; delete (state.shopNoStock || {})[k]; save(); render(); toast('チェックを外しました'); }
      else { state.shopChecked[k] = true; (state.shopNoStock ||= {})[k] = true; save(); render(); toast(`${nm} をチェックだけにしました（在庫に入れません）`); }
    }
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('contextmenu', e => { if (e.target.closest('#main .meal')) e.preventDefault(); });
})();

/* =========================================================
   クリック操作（画面のボタンをまとめて受け付け）
   ========================================================= */
document.addEventListener('click', e => {
  if (e.target.closest('.ov, .pk-ov')) return;
  if (e.target.closest('[data-stop]')) return;
  if (plan.moveId && state.tab === 'plan') {
    const day = e.target.closest('[data-day], .mc[data-date]');
    if (day && !e.target.closest('[data-act="movecancel"]')) { moveMealTo(day.dataset.day || day.dataset.date); return; }
  }
  const t = e.target.closest('[data-act]'); if (!t) return;
  const a = t.dataset.act, id = t.dataset.id;
  const p = id ? state.pantry.find(x => x.id === id) : null;
  switch (a) {
    case 'tab': starting = false; state.tab = t.dataset.tab; plan.moveId = null; save(); render(); scrollTo(0,0); break;
    case 'chat': openChat(); break;
    case 'drive': gdSaveNow(true); break;
    case 'rsearch': openRecipeSearch(t.dataset.ctx); break;
    case 'staples': openStaples(); break;
    case 'hist': openHistory(t.dataset.id); break;
    case 'sqr': openQrShare(); break;
    case 'rcook': { const r = getRecipe(t.dataset.n); if (r) openCookMode({ name: r.name, items: scaledItems(r), memo: r.memo }); break; }
    case 'scat': {
      const sh = computeShop(), list = sh.buy.filter(b => catOf(b.name) === t.dataset.cat), all = list.every(b => state.shopChecked[b.key]);
      const snap = snapState();
      for (const b of list) { if (all) delete state.shopChecked[b.key]; else state.shopChecked[b.key] = true; }
      save(); render(); showUndo(`${t.dataset.cat}を${all ? 'すべて外しました' : 'まとめてチェックしました'}`, snap); break;
    }
    case 'xfreq': {
      const n = t.dataset.n, ua = (state.buyAmt || {})[n], la = state.lastAmt[n];
      const tmp = ua ? { name:n, ...ua } : { name:n, qty: la ? la.qty : null, unit: la ? la.unit : defUnit(n), per: la?.per, perUnit: la?.perUnit };
      openPicker(tmp, () => { state.extras.push({ id:uid(), name:n, qty:tmp.qty, unit:tmp.unit, per:tmp.per, perUnit:tmp.perUnit }); save(); render(); toast(`${n} をリストに追加しました`); });
      break;
    }
    case 'help': openHelp(); break;
    case 'backup': exportBackup(); break;
    case 'settings': openSettings(); break;
    /* 献立 */
    case 'pview': state.planView = t.dataset.v; save(); render(); break;
    case 'ppast': plan.past = 14; render(); break;
    case 'pmore': plan.ahead += 14; render(); break;
    case 'pnopast': plan.past = 0; render(); scrollTo(0, 0); break;
    case 'pless': plan.ahead = 14; render(); break;
    case 'mprev': case 'mnext': {
      const base = plan.month || todayStr().slice(0, 7); const [y, m] = base.split('-').map(Number);
      plan.month = ymd(new Date(y, m - 1 + (a === 'mnext' ? 1 : -1), 1)).slice(0, 7); render(); break;
    }
    case 'dayopen': openDaySheet(t.dataset.date); break;
    case 'movecancel': plan.moveId = null; render(); break;
    case 'hints': openHints(); break;
    case 'aiweek': openAiWeek(); break;
    case 'aireceipt': aiReceipt(); break;
    case 'airecipeimg': openRecipeImageImport(t.dataset.ctx); break;
    case 'new': openEditor(null, { date:t.dataset.date, slot:t.dataset.slot === '他' ? '他' : t.dataset.slot }); break;
    case 'edit': openEditor(state.meals.find(m => m.id === id)); break;
    case 'done': toggleDone(id); break;
    /* 在庫 */
    case 'pplace': state.pantryPlace = t.dataset.pl; save(); render(); break;
    case 'pminus': if (p) { stepPantry(p, -1); save(); render(); } break;
    case 'pplus': if (p) { stepPantry(p, 1); save(); render(); } break;
    case 'pamt': if (p) { const wasOut = !isAvail(p); openPicker(p, () => {
      if (p.per && p.perUnit) { p.pack = { unit:p.unit, n:p.per }; p.qty = p.qty == null ? null : r3(p.qty * p.per); p.unit = p.perUnit; }
      delete p.per; delete p.perUnit;
      /* 在庫切れから補充したときは、前の期限を引き継がずに目安を付け直す */
      if (p.qty) p.exp = (wasOut || !p.exp) ? autoExp(p.name) : p.exp; save(); render();
    }); } break;
    case 'ppres': if (p) { const wasOut = p.qty === 0; p.qty = wasOut ? null : 0; if (wasOut) p.exp = autoExp(p.name); save(); render(); } break;
    case 'plevel': if (p) { const wasOut = p.level === 'なし'; p.level = t.dataset.l; if (wasOut && p.level !== 'なし') p.exp = autoExp(p.name); save(); render(); } break;
    case 'pinfo': if (p) openPantryDetail(p); break;
    case 'pfreq': {
      const n = t.dataset.n, la = state.lastAmt[n];
      const tmp = { name:n, qty: la ? la.qty : null, unit: la ? la.unit : defUnit(n), per: la?.per, perUnit: la?.perUnit };
      openPicker(tmp, () => { const x = toInner(tmp); const pp = addToPantry(n, x.qty, x.unit); if (pp && x.pack) pp.pack = x.pack; bumpUsage(n); if (tmp.qty != null) state.lastAmt[n] = { qty:tmp.qty, unit:tmp.unit, per:tmp.per, perUnit:tmp.perUnit }; save(); render(); toast(`${n} を在庫に追加しました`); });
      break;
    }
    /* 買い出し */
    case 'samt': {
      const k = t.dataset.key, sh = computeShop();
      if (k.startsWith('e:')) { const x = state.extras.find(x => 'e:' + x.id === k); if (x) { if (!x.unit) x.unit = defUnit(x.name); openPicker(x, () => { save(); render(); }); } break; }
      const it = [...sh.buy, ...sh.check, ...sh.low].find(x => x.key === k); if (!it) break;
      const tmp = { name: it.name, qty: it.amount ?? null, unit: it.unit || (it.p && it.p.unit) || defUnit(it.name), per: it.per, perUnit: it.perUnit };
      if (tmp.qty == null && it.p && it.p.mode === 'qty') { if (it.p.pack) { tmp.qty = 1; tmp.unit = it.p.pack.unit; tmp.per = it.p.pack.n; tmp.perUnit = it.p.unit; } else tmp.qty = it.p.min ?? 1; }
      const snapA = snapState();
      openPicker(tmp, () => { (state.shopAmt ||= {})[k] = { qty: tmp.qty, unit: tmp.unit, per: tmp.per, perUnit: tmp.perUnit }; save(); render(); showUndo(`${it.name} を ${amtLabel(tmp.qty, tmp.unit, tmp.per, tmp.perUnit)} にしました`, snapA); });
      break;
    }
    case 'stockt': {
      const k = t.dataset.key, nm = t.dataset.name, now = isNoStock(k, nm);
      (state.shopNoStock ||= {})[k] = !now;
      save(); render(); toast(!now ? `${nm} はチェックだけにしました（在庫に入れません）` : `${nm} は在庫に入れます`); break;
    }
    case 'sdel': {
      const k = t.dataset.key, nm = t.dataset.name || '', snap = snapState();
      { const b0 = computeShop().buy.find(x => x.key === k); if (b0 && b0.mergedExtras) state.extras = state.extras.filter(x => !b0.mergedExtras.includes(x.id)); }
      if (k.startsWith('o:') || k.startsWith('h:')) (state.lowDismiss ||= {})[k] = todayStr();
      else (state.shopDismiss ||= {})[k] = todayStr();
      delete state.shopChecked[k]; if (state.shopAmt) delete state.shopAmt[k]; if (state.shopSkip) delete state.shopSkip[k];
      save(); render(); showUndo(`${nm} をリストから削除しました`, snap); break;
    }
    case 'sskip': { const snapS = snapState(); (state.shopSkip ||= {})[t.dataset.key] = true; delete state.shopChecked[t.dataset.key]; save(); render(); showUndo('「今回は買わない」にしました', snapS); break; }
    case 'sunskip': delete state.shopSkip[t.dataset.key]; save(); render(); break;
    case 'scheck': {
      const k = t.dataset.key;
      if (state.shopChecked[k]) { delete state.shopChecked[k]; delete (state.shopNoStock || {})[k]; }
      else { state.shopChecked[k] = true; if (!k.startsWith('e:') || getIng(t.querySelector('.sname')?.textContent || '')) (state.shopNoStock ||= {})[k] = false; }
      save(); render(); break;
    }
    case 'xdel': { const snapX = snapState(); const x = state.extras.find(x => x.id === id); state.extras = state.extras.filter(x => x.id !== id); save(); render(); showUndo(`${x ? x.name : ''} をリストから消しました`, snapX); break; }
    case 'sdays': state.shopDays = +t.dataset.days; if (state.shopDays === 0 && !state.shopFrom) { state.shopFrom = todayStr(); state.shopTo = ymd(addDays(today0(), 6)); } save(); render(); break;
    case 'sapply': openApply(); break;
    case 'sshare': shareShop(); break;
    case 'scopy': copyText(shopText()); break;
    case 'wake': toggleWake(); break;
    case 'spdel': state.spend = state.spend.filter(x => x.id !== id); state._spendOpen = true; save(); render(); break;
    /* レシピ帳 */
    case 'rtype': rv.type = t.dataset.t; render(); break;
    case 'ravoid': rv.showAvoid = !rv.showAvoid; render(); break;
    case 'todaypick': openTodayPick(); break;
    case 'rtag': rv.tag = rv.tag === t.dataset.t ? '' : t.dataset.t; render(); break;
    case 'rnew': openRecipeEditor(null); break;
    case 'redit': openRecipeEditor(t.dataset.n); break;
    case 'rfav': { const n = t.dataset.n; state.recipeMeta[n] = { ...(state.recipeMeta[n] || {}), fav: !getRecipe(n).fav }; save(); render(); break; }
    case 'ruse': { const n = t.dataset.n; datePrompt(`「${n}」を献立に入れる`, todayStr(), '夜', '次へ', (d, s) => openEditor(null, { date:d, slot:s, recipe:n })); break; }
    case 'rhide': state.hiddenPresets[t.dataset.n] = true; save(); render(); toast('非表示にしました（設定から戻せます）'); break;
    case 'rreset': { const n = t.dataset.n; confirmBox(`「${n}」を最初のひな形の内容に戻しますか？`, ['戻す'], () => { toTrash('recipe', { name:n, lib: state.library[n], meta: state.recipeMeta[n] }); delete state.library[n]; save(); render(); }); break; }
    case 'rdel': { const n = t.dataset.n; confirmBox(`「${n}」をレシピ帳から削除しますか？\n（ゴミ箱から30日以内なら戻せます）`, ['削除'], () => { toTrash('recipe', { name:n, lib: state.library[n], meta: state.recipeMeta[n] }); delete state.library[n]; delete state.recipeMeta[n]; save(); render(); toast('削除しました'); }, true); break; }
  }
});

/* =========================================================
   起動
   ========================================================= */
state = load();
/* 作った確認の記録は、消えた献立や古い物を整理 */
{ const ids = new Set(state.meals.map(m => m.id)); for (const k in (state.askedDone || {})) if (!ids.has(k)) delete state.askedDone[k]; }
applyTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
acInit();
starting = state.startMenu !== false;
const imported = checkHashImport();
if (imported) starting = false;
render();
if (!imported) setTimeout(checkPastMeals, 400);
setTimeout(() => autoCleanup(false), 3000);
/* アプリを開いたままQRのリンクを開いたときも受け取る */
window.addEventListener('hashchange', () => { if (checkHashImport()) { starting = false; render(); } });
/* Googleドライブ：部品を先に読み込み、未保存があれば保存する */
if (gdOn() && gdSupported()) { gdLoadLib(); setTimeout(gdAutoUpload, 1500); }
gdUpdateBtn();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && gdOn()) { clearTimeout(gdTimer); gdAutoUpload(); } else gdUpdateBtn(); });
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wakeLock === null && state.tab === 'shop') render(); });
