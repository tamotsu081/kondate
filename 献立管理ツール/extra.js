'use strict';
/* =========================================================
   献立管理：追加機能（改善案 第2弾）
   元に戻す／買い物の履歴／常備品の管理／入り数の一覧／スタート画面／
   作った記録の確認／QRで渡す／調理モード／相談チャット／レシピ検索・URL読み込み
   ========================================================= */

/* ---------- 元に戻す（直前の操作だけ） ---------- */
let undoTimer = null;
function snapState(){ return JSON.stringify(state); }
function showUndo(label, snap){
  let bar = document.getElementById('undobar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'undobar'; bar.className = 'undobar'; document.body.appendChild(bar); }
  bar.innerHTML = `<span>${esc(label)}</span><button>↶ 元に戻す</button>`;
  bar.hidden = false;
  bar.querySelector('button').onclick = () => {
    state = JSON.parse(snap); save(); bar.hidden = true; render(); toast('元に戻しました');
  };
  clearTimeout(undoTimer); undoTimer = setTimeout(() => { bar.hidden = true; }, 6000);
}
function withUndo(label, fn){ const snap = snapState(); const r = fn(); showUndo(label, snap); return r; }

/* ---------- 入り数：在庫を「1パックと3個」で表示・一覧で編集 ---------- */
function stockPackOf(p){
  if (p.pack && p.pack.n) return { unit: p.pack.unit, n: p.pack.n, inner: p.unit };
  const pk = packOf(p.name); return pk && pk.inner === p.unit ? pk : null;
}
function packStockText(p){
  const pk = stockPackOf(p);
  if (!pk || p.mode !== 'qty' || p.qty == null) return '';
  const whole = Math.floor(p.qty / pk.n + 1e-9), rest = r3(p.qty - whole * pk.n);
  if (!whole) return `1${pk.unit}=${fmtAmount(pk.n, pk.inner)}`;
  return `${whole}${pk.unit}${rest > 0 ? 'と' + fmtAmount(rest, pk.inner) : ''}（1${pk.unit}=${pk.n}${pk.inner}）`;
}
function openPackList(){
  const draw = () => {
    const names = [...new Set([...Object.keys(DEFAULT_PACKS), ...Object.keys(state.packs || {})])].filter(n => packOf(n)).sort((a,b) => a.localeCompare(b, 'ja'));
    return `${mhead('入り数の一覧')}<div class="mbody">
      <div class="hint">1パック・1袋・1束に何個入っているかの設定です。買い出しリストで「1パック(10個)」「1束(2本)」のように表示するのに使います。</div>
      <div class="lbl">入り数を追加</div>
      <div class="inl"><input class="pkName" placeholder="食材名（例：長ねぎ、ヨーグルト）" style="flex:1"><button class="small primary pkAdd">設定する</button></div>
      <div class="lbl">設定済み</div>
      <div class="liblist" style="max-height:none">${names.map(n => { const pk = packOf(n); return `<div class="libitem"><span>${esc(n)}</span><button class="amt small" data-pe="${esc(n)}">1${esc(pk.unit)}=${esc(fmtAmount(pk.n, pk.inner))}</button><button class="idel" data-pd="${esc(n)}" aria-label="削除">×</button></div>`; }).join('') || '<div class="libitem"><span class="hint">まだありません</span></div>'}</div>
    </div>`;
  };
  const M = openModal(draw(), { onClose: () => render() });
  const editPack = name => {
    const pk = packOf(name) || { unit:'パック', n:null, inner: (INNER_UNITS.includes(defUnit(name)) ? defUnit(name) : '個') };
    const tmp = { name, qty:1, unit: pk.unit, per: pk.n, perUnit: pk.inner };
    openPicker(tmp, () => {
      if (tmp.per && tmp.perUnit && PACK_UNITS.includes(tmp.unit)) { (state.packs ||= {})[name] = { unit: tmp.unit, n: tmp.per, inner: tmp.perUnit }; toast(`${name}：1${tmp.unit}=${tmp.per}${tmp.perUnit}`); }
      else toast('単位を「袋・パック・箱・缶」にして、中身の数を選んでください');
      save(); $('.modal', M.el).innerHTML = draw(); bindAdd();
    });
  };
  const bindAdd = () => {
    const inp = $('.pkName', M.el);
    attachAC(inp, { source: ingSource, onPick: it => { inp.value = it.name; }, onEnter: () => {} });
    $('.pkAdd', M.el).onclick = () => { const n = canonName(inp.value); if (!n) { toast('食材名を入れてください'); return; } learn(n, defUnit(n)); editPack(n); };
  };
  bindAdd();
  M.el.addEventListener('click', e => {
    const ed = e.target.closest('[data-pe]'); if (ed) { editPack(ed.dataset.pe); return; }
    const dl = e.target.closest('[data-pd]');
    if (dl) { (state.packs ||= {})[dl.dataset.pd] = null; save(); $('.modal', M.el).innerHTML = draw(); bindAdd(); toast('削除しました'); }
  });
}

/* ---------- いつも買う量 ---------- */
function usualLabel(name){ const u = (state.buyAmt || {})[name]; return u ? amtLabel(u.qty, u.unit, u.per, u.perUnit) : '未設定（タップで設定）'; }
/* 「知らせるタイミング」を文章で出す */
function alertLineHtml(p, attr){
  if (p.mode === 'level') return '🔔 残りが「少ない」か「なし」になったら、買い出しリストに出します';
  if (p.mode === 'presence') return '🔔 「なし」になったら、買い出しリストに出します';
  return `🔔 残りが <input type="number" inputmode="decimal" min="0" step="any" ${attr} value="${p.min ?? ''}" placeholder="0" style="width:4.5em;padding:4px 6px;font-size:16px"> ${esc(p.unit)}より少なくなったら、買い出しリストに出します<br><span class="hint">空欄のときは、なくなったら出します</span>`;
}
function pickUsual(name, after){
  const u = (state.buyAmt || {})[name], pk = packOf(name);
  const tmp = u ? { name, ...u } : pk ? { name, qty:1, unit: pk.unit, per: pk.n, perUnit: pk.inner } : { name, qty:null, unit: defUnit(name) };
  openPicker(tmp, () => {
    if (tmp.qty == null) delete (state.buyAmt ||= {})[name];
    else (state.buyAmt ||= {})[name] = { qty: tmp.qty, unit: tmp.unit, per: tmp.per, perUnit: tmp.perUnit };
    save(); after && after();
    toast(tmp.qty == null ? `${name} の買うときの量を消しました` : `${name} は買うときの量を ${amtLabel(tmp.qty, tmp.unit, tmp.per, tmp.perUnit)} にしました`);
  });
}

/* ---------- 常備品の管理 ---------- */
function openStaples(){
  const draw = () => {
    const st = state.pantry.filter(p => p.staple).sort((a,b) => a.name.localeCompare(b.name, 'ja'));
    const others = state.pantry.filter(p => !p.staple).sort((a,b) => (state.usage[b.name]||0) - (state.usage[a.name]||0)).slice(0, 16);
    return `${mhead('⭐ 常備品の管理')}<div class="mbody">
      <div class="hint">常備品は、いつも家に置いておきたい物です。残りが少なくなると、買い出しの「補充の候補」に自動で出ます。</div>
      <div class="lbl">常備品を追加</div>
      <div class="inl"><input class="stName" placeholder="食材名（例：卵、牛乳、醤油）" style="flex:1"><button class="small primary stAdd">追加</button></div>
      ${others.length ? `<div class="freq">${others.map(p => `<button data-mkst="${p.id}">＋${esc(p.name)}</button>`).join('')}</div>` : ''}
      <div class="lbl">登録済みの常備品</div>
      ${st.length ? st.map(p => `<div class="stcard">
          <div class="sthead"><b>${esc(p.name)}</b><span class="tag">今の在庫 ${esc(fmtPantry(p))}</span><span class="sp"></span><button class="idel" data-unst="${p.id}" aria-label="常備品から外す" title="常備品から外す">×</button></div>
          <div class="stline">${alertLineHtml(p, `data-min="${p.id}"`)}</div>
          <div class="stline">🛒 買うときの量：<button class="amt small" data-usual="${esc(p.name)}">${esc(usualLabel(p.name))}</button><br><span class="hint">買い出しリストに、この量で出ます（例：卵は1パック）</span></div>
        </div>`).join('') : '<div class="empty-msg" style="padding:14px">まだ常備品はありません</div>'}
    </div>`;
  };
  const M = openModal(draw(), { onClose: () => render() });
  const redraw = () => { $('.modal', M.el).innerHTML = draw(); bind(); };
  const bind = () => {
    const inp = $('.stName', M.el);
    attachAC(inp, { source: ingSource, panel: true, onPick: it => { inp.value = it.name; }, onEnter: () => $('.stAdd', M.el).click() });
    $('.stAdd', M.el).onclick = () => {
      const n = canonName(inp.value); if (!n) { toast('食材名を入れてください'); return; }
      let p = pantryOf(n)[0];
      if (!p) { p = addToPantry(n, defaultMode(n) === 'qty' ? 0 : null, defUnit(n)); if (p) { if (p.mode === 'level') p.level = 'なし'; else p.qty = 0; p.exp = ''; } }
      if (p) p.staple = true;
      save(); redraw(); toast(`${n} を常備品にしました`);
    };
  };
  bind();
  M.el.addEventListener('click', e => {
    const u = e.target.closest('[data-usual]'); if (u) { pickUsual(u.dataset.usual, redraw); return; }
    const x = e.target.closest('[data-unst]'); if (x) { const p = state.pantry.find(p => p.id === x.dataset.unst); if (p) p.staple = false; save(); redraw(); return; }
    const m = e.target.closest('[data-mkst]'); if (m) { const p = state.pantry.find(p => p.id === m.dataset.mkst); if (p) p.staple = true; save(); redraw(); }
  });
  M.el.addEventListener('change', e => {
    const m = e.target.closest('[data-min]'); if (!m) return;
    const p = state.pantry.find(p => p.id === m.dataset.min); if (!p) return;
    const v = parseFloat(m.value); p.min = isNaN(v) ? null : v; save();
  });
}

/* ---------- 買い物の履歴 ---------- */
function recordHistory(rows, onlyCheck){
  const items = [
    ...rows.map(r => ({ name: r.name, qty: r.qty ?? null, unit: r.unit || '', per: r.per, perUnit: r.perUnit, stocked: true })),
    ...onlyCheck.map(x => ({ name: x.name, qty: x.amount ?? x.qty ?? null, unit: x.unit || '', per: x.per, perUnit: x.perUnit, stocked: false }))
  ];
  if (!items.length) return;
  (state.shopHistory ||= []).unshift({ id: uid(), at: new Date().toISOString(), items });
  state.shopHistory = state.shopHistory.slice(0, 60);
}
const histDate = h => { const d = new Date(h.at); return `${mdw(d)} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; };
function historyHtml(){
  const hs = (state.shopHistory || []).slice(0, 12);
  if (!hs.length) return '';
  return `<details class="box"><summary>🧾 買い物の履歴（${(state.shopHistory || []).length}回）</summary>
    ${hs.map(h => { const ns = h.items.filter(i => !i.stocked).length; return `<div class="okrow"><span>${esc(histDate(h))}　${h.items.length}品${ns ? `<small style="color:var(--sub)">（チェックだけ ${ns}品）</small>` : ''}</span><button class="small" data-act="hist" data-id="${h.id}">見る</button></div>`; }).join('')}
  </details>`;
}
function lastUnstockedNotice(){
  const h = (state.shopHistory || [])[0]; if (!h) return '';
  if (Date.now() - new Date(h.at).getTime() > 3 * 86400000) return '';
  const ns = h.items.filter(i => !i.stocked); if (!ns.length) return '';
  return `<div class="notice">前回「チェックだけ」にした物：${ns.slice(0, 5).map(i => esc(i.name)).join('、')}${ns.length > 5 ? ' ほか' : ''}　<button class="small" data-act="hist" data-id="${h.id}">在庫に入れる</button></div>`;
}
function openHistory(id){
  const h = (state.shopHistory || []).find(x => x.id === id); if (!h) return;
  const draw = () => `${mhead('🧾 ' + histDate(h) + ' の買い物')}<div class="mbody">
    ${h.items.map((it, i) => `<div class="mrow"><span class="sp"><b>${esc(it.name)}</b> <span class="hint">${esc(it.qty != null || it.unit ? amtLabel(it.qty, it.unit, it.per, it.perUnit) : '')}</span></span>
      ${it.stocked ? '<span class="tag ok">在庫に追加済み</span>' : `<button class="small" data-hs="${i}">📦 在庫へ</button>`}</div>`).join('')}
    <div class="hint" style="margin-top:8px">「チェックだけ」にした物は、ここから後で在庫に入れられます。</div></div>`;
  const M = openModal(draw(), { onClose: () => render() });
  M.el.addEventListener('click', e => {
    const b = e.target.closest('[data-hs]'); if (!b) return;
    const it = h.items[+b.dataset.hs];
    const y = toInner({ ...it, unit: it.unit || defUnit(it.name) });
    const pp = addToPantry(it.name, y.qty, y.unit); if (pp && y.pack) pp.pack = y.pack;
    it.stocked = true; save(); $('.modal', M.el).innerHTML = draw(); toast(`${it.name} を在庫に入れました`);
  });
}
/* 履歴から「そろそろ買う時期」の物を見つける */
function freqSuggestions(exclude){
  const map = {}, t = todayStr();
  for (const h of (state.shopHistory || [])) {
    const d = ymd(new Date(h.at));
    for (const it of h.items) { const m = (map[it.name] ||= { days: new Set(), unit: it.unit }); m.days.add(d); }
  }
  const out = [];
  for (const [name, m] of Object.entries(map)) {
    if (exclude.has(name)) continue;
    const ds = [...m.days].sort(); if (ds.length < 2) continue;
    const avg = daysBetween(ds[0], ds[ds.length - 1]) / (ds.length - 1);
    const since = daysBetween(ds[ds.length - 1], t);
    if (avg < 1 || since < Math.max(3, Math.round(avg * 0.9))) continue;
    if (pantryOf(name).some(p => isAvail(p) && !isLow(p))) continue;
    out.push({ key: 'h:' + name, name, unit: m.unit || defUnit(name), p: null, freq: { avg: Math.round(avg), since } });
  }
  return out;
}

/* ---------- スタート画面 ---------- */
let starting = false;
function renderStart(){
  const t = todayStr(), d = new Date();
  const todays = state.meals.filter(m => m.date === t).sort((a,b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
  const sh = computeShop();
  const remain = sh.buy.filter(b => !state.shopChecked[b.key]).length + sh.extras.filter(x => !state.shopChecked[x.key]).length;
  const soon = state.pantry.filter(p => p.exp && isAvail(p) && daysBetween(t, p.exp) <= 2).length;
  const rs = recipeNames();
  const card = (tab, icon, title, sub) => `<button class="startcard" data-act="tab" data-tab="${tab}"><span class="si">${icon}</span><span class="st"><b>${title}</b><small>${sub}</small></span><span class="sa">›</span></button>`;
  $('#main').innerHTML = `<div class="start">
    <div class="startdate">${d.getMonth()+1}月${d.getDate()}日（${WD[d.getDay()]}）</div>
    <button class="primary todayBtn" data-act="todaypick">🍳 今日何作る？</button>
    ${card('plan', '📅', '献立', todays.length ? '今日：' + esc(todays.map(m => m.slot + ' ' + (m.name || (m.kind === 'eatout' ? '外食' : '—'))).join('、')) : '今日の献立はまだありません')}
    ${card('pantry', '🧊', '在庫', `${state.pantry.filter(isAvail).length}品${soon ? `・期限が近い物 ${soon}品` : ''}`)}
    ${card('shop', '🛒', '買い出し', remain ? `買う物 ${remain}品` : '買う物はありません')}
    ${card('recipe', '📖', 'レシピ', `${rs.length}品`)}
    <div class="hint" style="text-align:center;margin-top:14px">この画面は ⚙ 設定の「スタート画面」で表示しないようにできます</div>
  </div>
  <div class="startver">ver.${esc(APP_VERSION)}</div>`;
}

/* ---------- 作った記録の確認（日付が過ぎた献立） ---------- */
let pastAsked = false;
function checkPastMeals(){
  if (pastAsked) return; pastAsked = true;
  const t = todayStr(), from = ymd(addDays(today0(), -7));
  const asked = state.askedDone || {};
  const list = state.meals.filter(m => m.kind === 'cook' && !m.done && m.date < t && m.date >= from && !asked[m.id])
    .sort((a,b) => a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
  if (!list.length) return;
  const on = list.map(() => true);
  const M = openModal(`${mhead('この献立、作りましたか？')}<div class="mbody">
      <div class="hint">日付が過ぎた献立です。作った物にチェックすると「作った」になり、在庫から材料を差し引きます。</div>
      ${list.map((m, i) => `<label class="mrow"><input type="checkbox" data-pm="${i}" checked><span class="sp">${mdw(parseYmd(m.date))} ${esc(m.slot)}　<b>${esc(m.name || '(名前なし)')}</b></span></label>`).join('')}
    </div><div class="mfoot"><button data-close>あとで</button><span class="sp"></span><button class="primary pmOk">記録する</button></div>`, { backdrop:false });
  M.el.addEventListener('change', e => { const c = e.target.closest('[data-pm]'); if (c) on[+c.dataset.pm] = c.checked; });
  $('.pmOk', M.el).addEventListener('click', () => {
    const snap = snapState(); let n = 0;
    list.forEach((m, i) => { (state.askedDone ||= {})[m.id] = true; if (on[i]) { m.done = true; m.consumed = consume(m.items); n++; } });
    save(); M.close(); render(); showUndo(`${n}品を「作った」にしました`, snap);
  });
}

/* ---------- QRコードで買い出しリストを渡す ---------- */
const b64u = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
function loadQrLib(){
  if (window.qrcode) return Promise.resolve(true);
  return new Promise(res => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
    s.onload = () => res(!!window.qrcode); s.onerror = () => res(false);
    document.head.appendChild(s);
  });
}
async function openQrShare(){
  const sh = computeShop(), C = state.shopChecked, { s, e } = shopRange();
  const items = [
    ...sh.buy.filter(b => !C[b.key]).map(b => [b.name, b.amount != null ? fmtPack(b.amount, b.unit, b.per, b.perUnit) : '']),
    ...sh.extras.filter(x => !C[x.key]).map(x => [x.name, x.qty != null && x.unit ? fmtPack(x.qty, x.unit, x.per, x.perUnit) : ''])
  ];
  if (!items.length) { toast('渡す物がありません（チェック済みの物は含めません）'); return; }
  const ok = await loadQrLib();
  if (!ok) { toast('QRコードを作れませんでした（ネット接続を確認してください）'); return; }
  const url = location.origin + location.pathname + '#list=' + b64u(JSON.stringify({ t: `${md(s)}〜${md(e)}`, i: items }));
  let img;
  try { const qr = window.qrcode(0, 'L'); qr.addData(url); qr.make(); img = qr.createDataURL(5, 12); }
  catch(err) { toast('品数が多すぎてQRコードにできませんでした。「📤 送る」を使ってください'); return; }
  const M = openModal(`${mhead('📱 QRコードで渡す')}<div class="mbody" style="text-align:center">
      <img src="${img}" alt="買い出しリストのQRコード" style="width:min(300px,80vw);image-rendering:pixelated;background:#fff;padding:6px;border-radius:8px">
      <div style="margin-top:8px;font-weight:bold">${items.length}品の買い出しリスト</div>
      <div class="hint" style="margin-top:6px;text-align:left">家族のiPhoneのカメラでこのQRコードを読み取ると、Safariで買い出しリストが開き、チェックしながら買い物できます。<br>チェック済みの物と「補充の候補」は含めていません。</div>
      <div class="inl" style="justify-content:center"><button class="small qrCopy">🔗 リンクをコピー</button></div>
    </div>`);
  $('.qrCopy', M.el).addEventListener('click', () => copyText(url));
}
function checkHashImport(){
  const h = location.hash || '';
  if (!h.startsWith('#list=')) return false;
  let data;
  try { data = JSON.parse(unb64u(h.slice(6))); } catch(e) { toast('受け取ったリストを読み込めませんでした'); return false; }
  try { history.replaceState(null, '', location.pathname + location.search); } catch(e) {}
  const items = Array.isArray(data.i) ? data.i.filter(x => Array.isArray(x) && x[0]).slice(0, 200) : [];
  if (!items.length) return false;
  const done = items.map(() => false);
  const draw = () => items.map((x, i) => `<div class="srow ${done[i] ? 'checked' : ''}" data-ri="${i}"><span class="box"></span><span class="sname">${esc(x[0])}</span><span class="samt">${esc(x[1] || '')}</span><span></span></div>`).join('<div style="height:6px"></div>');
  const M = openModal(`${mhead('🛒 受け取った買い出しリスト' + (data.t ? '（' + String(data.t) + '）' : ''))}<div class="mbody">
      <div class="rlist">${draw()}</div>
      <div class="hint" style="margin-top:10px">タップでチェックできます。この端末の買い出しリストにも入れたいときは下のボタンを押してください（ホーム画面のアプリとSafariでは、保存されるデータが別になります）。</div>
    </div><div class="mfoot"><button data-close>閉じる</button><span class="sp"></span><button class="primary riAdd">この端末のリストに追加</button></div>`, { backdrop:false });
  M.el.addEventListener('click', e => {
    const r = e.target.closest('[data-ri]'); if (r) { const i = +r.dataset.ri; done[i] = !done[i]; $('.rlist', M.el).innerHTML = draw(); return; }
    if (!e.target.closest('.riAdd')) return;
    let n = 0;
    for (const [name, amt] of items) {
      if (state.extras.some(x => x.name === name)) continue;
      const p = amt ? parseLine(`${name} ${amt.replace(/\(.*\)$/, '')}`) : null;
      state.extras.push({ id: uid(), name: String(name).slice(0, 40), qty: p && p.name === canonName(name) ? p.qty : null, unit: p && p.name === canonName(name) ? p.unit : '' });
      n++;
    }
    save(); M.close(); state.tab = 'shop'; starting = false; render(); toast(`${n}品を「献立以外で買うもの」に追加しました`);
  });
  return true;
}

/* ---------- 調理モード ---------- */
function stepsOf(memo){
  const lines = String(memo || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const num = lines.filter(l => /^\d+[\.\)．、]/.test(l));
  return (num.length ? num : lines).map(l => l.replace(/^\d+[\.\)．、]\s*/, ''));
}
let cookAudio = null;
function beep(times = 3){
  try {
    cookAudio ||= new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < times; i++) {
      const o = cookAudio.createOscillator(), g = cookAudio.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(cookAudio.destination);
      const t0 = cookAudio.currentTime + i * 0.5; g.gain.setValueAtTime(0.25, t0); g.gain.setValueAtTime(0, t0 + 0.3);
      o.start(t0); o.stop(t0 + 0.32);
    }
  } catch(e) {}
  if (navigator.vibrate) navigator.vibrate([300, 200, 300, 200, 300]);
}
function openCookMode(rec){
  const st = { idx: 0, view: 'steps', timers: [], lock: null };
  let steps = stepsOf(rec.memo);
  if (!steps.length) st.view = 'items';
  const ov = document.createElement('div'); ov.className = 'cook';
  document.body.appendChild(ov);
  if ('wakeLock' in navigator) navigator.wakeLock.request('screen').then(l => { st.lock = l; }).catch(() => {});
  const timerHtml = text => {
    const out = []; const re = /(\d+(?:\.\d+)?)\s*(分|秒)/g; let m;
    while ((m = re.exec(text))) out.push(`<button class="small" data-tm="${Math.round(+m[1] * (m[2] === '分' ? 60 : 1))}" data-tl="${esc(m[0])}">⏱ ${esc(m[0])}</button>`);
    return out.length ? `<div class="inl" style="justify-content:center;margin-top:16px">${out.join('')}</div>` : '';
  };
  const fmtSec = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  function draw(){
    const now = Date.now();
    ov.innerHTML = `<div class="cookhead"><b>${esc(rec.name || '調理モード')}</b><button class="x cookClose" aria-label="閉じる">×</button></div>
      ${st.timers.length ? `<div class="cooktimers">${st.timers.map((t, i) => { const left = Math.max(0, Math.round((t.end - now) / 1000)); return `<span class="ctimer ${left === 0 ? 'done' : ''}">⏱ ${esc(t.label)} ${left ? fmtSec(left) : '終了！'} <button class="small" data-tx="${i}">×</button></span>`; }).join('')}</div>` : ''}
      <div class="seg cookseg" style="margin:8px 12px"><button data-cv="items" class="${st.view==='items'?'on':''}">材料（${rec.items.length}）</button><button data-cv="steps" class="${st.view==='steps'?'on':''}">作り方（${steps.length}）</button></div>
      <div class="cookbody">${st.view === 'items'
        ? `<div class="cookitems">${rec.items.map(it => `<div class="okrow"><span><b>${esc(it.name)}</b></span><span>${esc(amtLabel(it.qty, it.unit, it.per, it.perUnit))}</span></div>`).join('')}</div>`
        : steps.length ? `<div class="cookstepno">手順 ${st.idx + 1} / ${steps.length}</div><div class="cookstep">${esc(steps[st.idx])}</div>${timerHtml(steps[st.idx])}`
        : `<div class="empty-msg">作り方が登録されていません。${hasAI() ? '<br><button class="primary cookAi" style="margin-top:10px">🤖 Geminiで作り方を作る</button>' : '<br>料理の編集画面のメモに手順を書くと、ここに表示されます。'}</div>`}</div>
      ${st.view === 'steps' && steps.length ? `<div class="cooknav"><button class="cookPrev" ${st.idx === 0 ? 'disabled' : ''}>◀ 前へ</button><button class="primary cookNext">${st.idx === steps.length - 1 ? '完成！' : '次へ ▶'}</button></div>` : ''}`;
  }
  const tick = setInterval(() => {
    if (!st.timers.length) return;
    const now = Date.now();
    for (const t of st.timers) if (!t.rung && t.end <= now) { t.rung = true; beep(); toast(`⏰ ${t.label}のタイマーが終わりました`); }
    draw();
  }, 1000);
  const close = () => { clearInterval(tick); if (st.lock) st.lock.release().catch(() => {}); ov.remove(); };
  ov.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('cookClose')) {
      if (st.timers.some(t => !t.rung)) { confirmBox('動いているタイマーがあります。調理モードを閉じますか？', ['閉じる'], close); return; }
      close(); return;
    }
    if (b.dataset.cv) { st.view = b.dataset.cv; draw(); return; }
    if (b.classList.contains('cookPrev')) { st.idx = Math.max(0, st.idx - 1); draw(); return; }
    if (b.classList.contains('cookNext')) { if (st.idx < steps.length - 1) { st.idx++; draw(); } else { toast('おつかれさまでした！'); close(); } return; }
    if (b.dataset.tm) {
      try { cookAudio ||= new (window.AudioContext || window.webkitAudioContext)(); cookAudio.resume(); } catch(err) {}
      st.timers.push({ label: b.dataset.tl, end: Date.now() + (+b.dataset.tm) * 1000 }); draw(); toast(`${b.dataset.tl}のタイマーを開始しました`); return;
    }
    if (b.dataset.tx) { st.timers.splice(+b.dataset.tx, 1); draw(); return; }
    if (b.classList.contains('cookAi')) {
      const r = await aiRecipeFromName(rec.name || '料理'); if (!r || !r.memo) return;
      rec.memo = r.memo; steps = stepsOf(r.memo); st.view = 'steps'; st.idx = 0;
      if (rec.name && state.library[rec.name] && !state.library[rec.name].memo) { state.library[rec.name].memo = r.memo; save(); }
      draw();
    }
  });
  draw();
}

/* ---------- 相談チャット ---------- */
let chatLog = [];
function familyLine(){
  const f = state.family || {};
  return [f.dislike ? `家族が避けたい食材・アレルギー：${f.dislike}（必ず避ける）` : '', f.like ? `家族の好み：${f.like}` : ''].filter(Boolean).join('\n');
}
function chatSystem(){
  const t = today0();
  const upcoming = state.meals.filter(m => m.date >= ymd(t) && m.date <= ymd(addDays(t, 7)) && m.kind === 'cook').sort((a,b) => a.date.localeCompare(b.date)).map(m => `${m.date} ${m.slot}：${m.name}`).join('\n') || '（なし）';
  return `あなたは日本の家庭料理に詳しい、やさしい料理アシスタントです。日本語で、短く具体的に答えます。箇条書きは使ってよいですが、見出し記号（#）は使いません。
人数：${state.people}人分
${familyLine()}
【今の在庫】
${pantryText()}
【これからの献立】
${upcoming}`;
}
function chatHtml(text){ return esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^\s*[\*\-]\s+/gm, '・').replace(/\n/g, '<br>'); }
function openChat(initial){
  if (!hasAI()) { aiNeedKey(); return; }
  const M = openModal(`${mhead('🤖 料理の相談')}<div class="mbody chatbody"><div class="chatlog"></div></div>
    <div class="mfoot chatfoot">
      <div class="quick chatchips" style="width:100%;margin:0">${['今ある材料で作れる物は？','15分で作れる夕飯は？','期限が近い物の使い道は？','今週の献立のバランスはどう？'].map(q => `<button data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <div class="inl" style="width:100%;margin:0"><textarea class="chatIn" rows="1" placeholder="例：鶏むね肉を柔らかくするコツは？" style="flex:1;font-size:16px"></textarea><button class="primary chatSend">送信</button></div>
    </div>`, { backdrop:false });
  const log = $('.chatlog', M.el), body = $('.chatbody', M.el), inp = $('.chatIn', M.el);
  let busy = false;
  const draw = (thinking) => {
    log.innerHTML = (chatLog.length ? '' : '<div class="hint" style="text-align:center;padding:10px">在庫や献立を見て答えます。下のボタンか、自由に質問してください。</div>')
      + chatLog.map(m => `<div class="bubble ${m.role === 'user' ? 'me' : 'ai'}">${m.err ? `<span style="color:var(--ng)">${chatHtml(m.text)}</span>` : chatHtml(m.text)}</div>`).join('')
      + (thinking ? '<div class="bubble ai"><span class="hint">考えています…</span> <button class="small chatStop">中止</button></div>' : '');
    body.scrollTop = body.scrollHeight;
  };
  const send = async q => {
    q = String(q || '').trim(); if (!q || busy) return;
    busy = true; chatLog.push({ role:'user', text:q }); inp.value = ''; draw(true);
    try {
      const contents = chatLog.filter(m => !m.err).slice(-12).map(m => ({ role: m.role === 'user' ? 'user' : 'model', parts:[{ text: m.text }] }));
      const ans = await callGemini({ contents, system: chatSystem(), temperature: 0.7, timeoutMs: 90000 });
      chatLog.push({ role:'model', text: String(ans).trim() });
    } catch(e) { chatLog.push({ role:'model', text: aiErrorText(e), err:true }); }
    busy = false; draw(false);
  };
  M.el.addEventListener('click', e => {
    const q = e.target.closest('[data-q]'); if (q) { send(q.dataset.q); return; }
    if (e.target.closest('.chatSend')) { send(inp.value); return; }
    if (e.target.closest('.chatStop')) { if (aiCtrl) aiCtrl.abort(); }
  });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(inp.value); } });
  draw(false);
  if (initial) send(initial);
}

/* ---------- レシピを探す・URLから読み込む ---------- */
const RECIPE_SCHEMA_URL = { type:'OBJECT', properties:{ title:{type:'STRING'}, servings:{type:'NUMBER', nullable:true}, type:{type:'STRING', enum:RECIPE_TYPES},
  items:{ type:'ARRAY', items:S_ITEM }, steps:{ type:'ARRAY', items:{type:'STRING'} } }, required:['items'] };
function recipeTaskText(src){
  return `${src}から、レシピを読み取ってください。
・title：料理名、servings：何人分か（数値。分からなければ null）、type：主菜・副菜・汁物・主食 のどれか
・items：材料と分量をすべて。「A」「★」などのグループ記号や見出しは材料に含めず、中の材料だけを入れます。「塩・こしょう」のように1行に複数の材料があるときは分けます。「適量」「少々」「お好みで」は unit を「適量」「少々」に。
・steps：作り方の手順
${aiRules()}`;
}
const isYouTube = u => /(?:youtube\.com\/(?:watch|shorts|live)|youtu\.be\/)/i.test(u);
async function openUrlImport(url, ctx, onUse){
  if (!hasAI()) { aiNeedKey(); return; }
  url = String(url || '').trim();
  if (!/^https?:\/\/\S+$/i.test(url)) { toast('URLを確認してください（https:// から始まるもの）'); return; }
  const yt = isYouTube(url);
  const r = await aiRun(yt ? 'YouTube動画からレシピを読み取っています（1〜3分かかることがあります）' : 'ページからレシピを読み取っています（1分ほどかかることがあります）', async () => {
    if (yt) return callGemini({ parts:[ { fileData:{ fileUri: url } }, { text: recipeTaskText('このYouTube動画（映像・音声・説明文）') } ], schema: RECIPE_SCHEMA_URL, temperature: 0.1, timeoutMs: 240000 });
    const text = await callGemini({ parts:[{ text: recipeTaskText(`次のURLのページ（${url}）`) + `
結果は、説明なしで次の形のJSONだけを出力してください：
{"title":"料理名","servings":2,"type":"主菜","items":[{"name":"玉ねぎ","qty":1,"unit":"個"}],"steps":["手順1","手順2"]}
ページが読めなかった・レシピがなかったときは items を空の配列にします。` }], tools:[{ url_context:{} }], temperature: 0.1, timeoutMs: 180000 });
    return parseJsonLoose(text);
  });
  if (!r) return;
  const items = normItems(r.items);
  if (!items.length) {
    if (yt) { toast('動画から材料を見つけられませんでした。概要欄や材料が映っている画面のスクショから読み込んでください'); return; }
    confirmBox(`このページはGeminiが直接読めませんでした。${/cookpad\./i.test(url) ? 'クックパッドは、サイト側がGeminiの読み取りを受け付けていません。' : '一部のサイトは読み取りを受け付けていません。'}
材料が写っている部分のスクショを撮って、画像から読み込みますか？`, ['📷 画像から読み込む'], () => openRecipeImageImport(ctx, onUse));
    return;
  }
  showRecipeImport({ name: String(r.title || '').trim(), servings: typeof r.servings === 'number' && r.servings > 0 ? r.servings : null,
    type: RECIPE_TYPES.includes(r.type) ? r.type : '主菜', items, memo: stepsToMemo(r.steps) }, ctx, onUse);
}
function openRecipeSearch(ctx, onUse){
  const M = openModal(`${mhead('🔍 レシピを探して読み込む')}<div class="mbody">
      <div class="lbl" style="margin-top:4px">① レシピを探す</div>
      <input class="rsQ" placeholder="料理名や食材（例：鶏むね 照り焼き）">
      <div class="inl"><a class="linkbtn rsCp" target="_blank" rel="noopener">🍳 クックパッド</a><a class="linkbtn rsYt" target="_blank" rel="noopener">▶ YouTube</a><a class="linkbtn rsGg" target="_blank" rel="noopener">🔎 Google</a></div>
      <div class="hint" style="margin-top:6px">ボタンを押すとアプリの上にブラウザが開きます。良いレシピが見つかったら、共有ボタンから「コピー」でURLをコピーし、「完了」でアプリに戻ってください。</div>
      <div class="lbl">② URLを貼り付けて読み込む</div>
      <div class="inl" style="margin-top:0"><input class="rsUrl" inputmode="url" placeholder="https://..." style="flex:1"><button class="small rsPaste">📋 貼り付け</button></div>
      <div class="hint" style="margin-top:6px">YouTubeの動画URLや、多くのレシピサイトのURLに対応しています（Gemini。1〜3分かかることがあります）。<b>クックパッドはURLから読めない</b>ため、材料の部分のスクショを撮って「📷 画像から読み込む」を使ってください。</div>
    </div><div class="mfoot"><button data-close>閉じる</button><span class="sp"></span><button class="primary rsGo">読み込む</button></div>`);
  const root = M.el, q = $('.rsQ', root);
  const upd = () => {
    const k = q.value.trim() || 'レシピ';
    $('.rsCp', root).href = 'https://cookpad.com/jp/search/' + encodeURIComponent(k);
    $('.rsYt', root).href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(k + ' レシピ');
    $('.rsGg', root).href = 'https://www.google.com/search?q=' + encodeURIComponent(k + ' レシピ');
  };
  q.addEventListener('input', upd); upd();
  $('.rsPaste', root).addEventListener('click', async () => {
    try { const t = await navigator.clipboard.readText(); const u = (t.match(/https?:\/\/\S+/) || [])[0]; if (u) $('.rsUrl', root).value = u; else toast('コピーした中にURLがありません'); }
    catch(e) { toast('貼り付けできませんでした。入力欄を長押しして「ペースト」してください'); }
  });
  $('.rsGo', root).addEventListener('click', () => { const u = $('.rsUrl', root).value.trim(); if (!u) { toast('URLを貼り付けてください'); return; } M.close(); openUrlImport(u, ctx, onUse); });
}

/* ---------- 設定画面の追加欄 ---------- */
function extraSettingsHtml(){
  const f = state.family || {};
  return `<div class="lbl">スタート画面</div>
    <label class="swrow"><input type="checkbox" class="xsStart" ${state.startMenu !== false ? 'checked' : ''}>アプリを開いたときにスタート画面（献立・在庫・買い出し・レシピ）を表示する</label>
    <div class="lbl">家族の好み <span class="hint">（保存すると、苦手・アレルギーの料理をレシピや提案から外します）</span></div>
    <textarea class="xsDislike" rows="2" placeholder="苦手な食材・アレルギー（例：エビカニ、セロリ）">${esc(famVal('dislike'))}</textarea>
    <textarea class="xsLike" rows="2" placeholder="好きな物・好み（例：和食が好き、辛い物は控えめ）" style="margin-top:6px">${esc(famVal('like'))}</textarea>
    <div class="swrow" style="margin-top:6px"><span class="hint">1週間の食費の予算</span><input type="number" inputmode="numeric" class="xsBudget" value="${esc(famVal('budget'))}" placeholder="例：10000" style="width:8em"><span>円</span></div>
    <div class="inl"><button class="small primary xsFamSave">💾 好みを保存</button><span class="hint xsFamState"></span></div>
    ${(familyAvoid() && f.avoid.ings.length) ? `<div class="hint" style="margin-top:4px">避ける食材：${esc(f.avoid.ings.join('・'))}${f.avoid.local ? '（アプリ内の判断。保存を押すとGeminiでも確かめます）' : '（Geminiで確認済み）'}</div>` : ''}
    <div class="lbl">食材の設定</div>
    <div class="inl"><button class="small xsStaples">⭐ 常備品の管理</button><button class="small xsPacks">📦 入り数の一覧</button><button class="small xsCatOrder">🏪 売り場の順番</button></div>
    <div class="lbl">古いデータの整理</div>
    <div class="hint">半年以上前の献立は、日付と料理名だけ残して材料やメモを消し、古い買い物の履歴は回数だけ残します（1日1回、自動）。${(typeof gdGet === 'function' && gdGet('on')) ? 'ドライブに接続しているので、整理の前にそのときのデータを別ファイルで保存します。' : 'ドライブに接続すると、整理の前にデータを別ファイルで保存します。'}${state.lastCleanupDone ? `<br>前回の整理：${esc(state.lastCleanupDone)}` : ''}</div>
    <div class="inl"><button class="small xsClean">🧹 今すぐ整理</button></div>`;
}
/* 家族の好み：保存するまでは下書き（設定を開き直しても残る）。保存したときだけ反映 */
let famDraft = null;
const famSaved = () => { const f = state.family || {}; return { dislike: f.dislike || '', like: f.like || '', budget: f.budget ? String(f.budget) : '' }; };
const famVal = k => (famDraft || famSaved())[k];
const famDirty = () => { if (!famDraft) return false; const s = famSaved(); return ['dislike','like','budget'].some(k => famDraft[k].trim() !== s[k]); };
async function saveFamily(){
  const d = famDraft || famSaved(), f = (state.family ||= {});
  const changed = d.dislike.trim() !== (f.dislike || '') || !f.avoid || f.avoid.local || f.avoid.text !== (f.dislike || '');
  f.dislike = d.dislike.trim(); f.like = d.like.trim();
  const b = parseInt(d.budget, 10); f.budget = b > 0 ? b : null;
  famDraft = null; save();
  if (changed) await updateFamilyAvoid();
  render();
  toast('家族の好みを保存しました');
}
/* 避ける食材・料理を決める（アプリ内の判断＋Gemini） */
function localAvoidIngs(text){
  const t = loose(text); if (!t) return [];
  const out = new Set();
  for (const it of allIngs()) { const n = loose(it.name), r = it.r || n; if ((n.length >= 2 && t.includes(n)) || (r.length >= 2 && t.includes(r))) out.add(it.name); }
  for (const a of ALIAS) if (a.k.length >= 2 && t.includes(a.k)) a.names.forEach(n => out.add(n));
  for (const w of String(text).split(/[、,，・\s\/／]+/)) { const c = canonName(w); if (c && getIng(c)) out.add(c); }
  return [...out];
}
async function updateFamilyAvoid(){
  const f = (state.family ||= {}), text = f.dislike || '';
  if (!text) { f.avoid = null; save(); return; }
  const ings = new Set(localAvoidIngs(text)), recipes = {}; let local = true;
  if (hasAI()) {
    const rs = sortedRecipes(true);
    const r = await aiRun('家族の苦手・アレルギーに合わせてレシピを確認しています', () => callGemini({
      parts:[{ text:
`家族が「避けたい」と言っている食材・アレルギー：「${text}」
1. avoidIngredients：これに当てはまる食材を、次の食材名一覧からすべて選んでください（例：「エビカニ」なら えび・カニカマ など甲殻類を含む物。「乳製品」なら牛乳・バター・チーズ類など）。一覧にない物は一般的な食材名で書いてください。
食材名一覧：${allIngs().map(i => i.name).join('、')}
2. excludeRecipes：次の料理のうち、避けたい食材を使う・含む可能性が高い料理を選び、reason に短い理由を書いてください（材料に書かれていなくても、料理名から明らかな物を含めます。例：エビチリ）。
料理：
${rs.map(x => `・${x.name}：${x.items.map(i => i.name).join('、')}`).join('\n')}` }],
      schema: { type:'OBJECT', properties:{ avoidIngredients:{ type:'ARRAY', items:{type:'STRING'} }, excludeRecipes:{ type:'ARRAY', items:{ type:'OBJECT', properties:{ name:{type:'STRING'}, reason:{type:'STRING'} }, required:['name'] } } }, required:['avoidIngredients'] },
      temperature: 0.1
    }));
    if (r) {
      local = false;
      (r.avoidIngredients || []).forEach(n => { const c = canonName(n); if (c) ings.add(c); });
      const names = new Set(rs.map(x => x.name));
      (r.excludeRecipes || []).forEach(x => { if (names.has(x.name)) recipes[x.name] = x.reason || '苦手・アレルギー'; });
    }
  }
  f.avoid = { ings: [...ings], recipes, text, at: new Date().toISOString(), local };
  save();
  const n = sortedRecipes(true).filter(r => familyAvoidOf(r).length).length;
  toast(n ? `苦手・アレルギーに当てはまる${n}品をレシピや提案から外しました` : '当てはまる料理はありませんでした');
}
/* 料理が家族の苦手・アレルギーに当てはまる理由（なければ空） */
/* 保存済みの苦手・アレルギーに判断がまだない（前の版で入れた等）ときは、アプリ内の判断ですぐ作る */
function familyAvoid(){
  const f = state.family; if (!f) return null;
  if (!f.dislike) return null;
  if (!f.avoid || f.avoid.text !== f.dislike) { f.avoid = { ings: localAvoidIngs(f.dislike), recipes: {}, text: f.dislike, at: new Date().toISOString(), local: true }; save(); }
  return f.avoid;
}
const familyAvoidIngs = () => new Set((familyAvoid() || {}).ings || []);
function familyAvoidOf(r){
  const av = familyAvoid(); if (!av || !r) return [];
  const set = new Set(av.ings || []), out = new Set();
  for (const it of r.items || []) if (set.has(it.name)) out.add(it.name);
  const ln = loose(r.name);
  for (const n of set) { const k = loose(n); if (k.length >= 2 && ln.includes(k)) out.add(n); }
  if (!out.size && av.recipes && av.recipes[r.name]) out.add(av.recipes[r.name]);
  return [...out];
}
function bindExtraSettings(root, M){
  const fam = () => (state.family ||= {});
  const s = $('.xsStart', root); if (!s) return;
  s.addEventListener('change', () => { state.startMenu = s.checked; save(); toast(s.checked ? '次から開いたときにスタート画面を表示します' : 'スタート画面を表示しないようにしました'); });
  const st = $('.xsFamState', root);
  const upd = () => { st.textContent = famDirty() ? '保存していない変更があります' : ''; st.style.color = famDirty() ? 'var(--ng)' : ''; };
  const onIn = () => { famDraft = { dislike: $('.xsDislike', root).value, like: $('.xsLike', root).value, budget: $('.xsBudget', root).value }; upd(); };
  ['.xsDislike', '.xsLike', '.xsBudget'].forEach(s => $(s, root).addEventListener('input', onIn));
  upd();
  $('.xsFamSave', root).addEventListener('click', async () => { onIn(); await saveFamily(); if (M) { M.close(true); openSettings(); } });
  /* 好みを変えて保存していないときだけ、閉じる前に確認する */
  if (M) M.beforeClose = () => {
    if (!famDirty()) { famDraft = null; return true; }
    confirmBox('家族の好みの変更が保存されていません。', ['保存して閉じる', '保存せずに閉じる'], async ch => {
      if (ch === 0) { await saveFamily(); M.close(true); }
      else { famDraft = null; M.close(true); toast('変更を取り消しました'); }
    });
    return false;
  };
  $('.xsStaples', root).addEventListener('click', openStaples);
  $('.xsPacks', root).addEventListener('click', openPackList);
  $('.xsCatOrder', root).addEventListener('click', openCatOrder);
  $('.xsClean', root).addEventListener('click', () => autoCleanup(true));
}

/* =========================================================
   売り場の順番（買い出しリストの並び）
   ========================================================= */
function shopCats(){
  const o = (state.catOrder || []).filter(c => CATS.includes(c));
  return [...o, ...CATS.filter(c => !o.includes(c))];
}
function openCatOrder(){
  let order = shopCats();
  const M = openModal(`${mhead('🏪 売り場の順番')}<div class="mbody">
      <div class="hint">よく行くお店で回る順に並べると、買い出しリストがこの順になります。</div>
      <div class="liblist coList" style="margin-top:8px"></div>
    </div><div class="mfoot"><button class="coReset">元の順に戻す</button><span class="sp"></span><button class="primary" data-close>閉じる</button></div>`);
  const draw = () => {
    $('.coList', M.el).innerHTML = order.map((c, i) => `<div class="libitem"><span>${i + 1}. ${esc(c)}</span><span class="inl" style="margin:0;flex-wrap:nowrap">
      <button class="small" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="上へ">▲</button><button class="small" data-down="${i}" ${i === order.length - 1 ? 'disabled' : ''} aria-label="下へ">▼</button></span></div>`).join('');
  };
  const keep = () => { state.catOrder = order.slice(); save(); render(); draw(); };
  draw();
  M.el.addEventListener('click', e => {
    const u = e.target.closest('[data-up]'), d = e.target.closest('[data-down]');
    if (u) { const i = +u.dataset.up; [order[i - 1], order[i]] = [order[i], order[i - 1]]; keep(); }
    else if (d) { const i = +d.dataset.down; [order[i + 1], order[i]] = [order[i], order[i + 1]]; keep(); }
    else if (e.target.closest('.coReset')) { order = CATS.slice(); state.catOrder = null; save(); render(); draw(); toast('元の順に戻しました'); }
  });
}

/* =========================================================
   今日何作る？（スタート画面から1タップ）
   ========================================================= */
function todayCandidates(){
  const t = todayStr();
  const soon = new Set(state.pantry.filter(p => p.exp && isAvail(p) && daysBetween(t, p.exp) <= 3).map(p => p.name));
  const lm = lastMadeMap(), recent = ymd(addDays(today0(), -3));
  return sortedRecipes()
    .map(r => ({ r, miss: missingOf(r), soon: r.items.filter(it => soon.has(it.name)).map(it => it.name),
                 used: r.items.filter(it => catOf(it.name) !== '調味料' && covered(it.name)).length }))
    .filter(x => x.miss.length <= 1 && x.used >= 1 && !(lm[x.r.name] && lm[x.r.name] >= recent))
    .map(x => ({ ...x, score: x.used + x.soon.length * 2 - x.miss.length * 3 + (x.r.fav ? 1 : 0) + (x.r.type === '主菜' ? 0.5 : 0) }))
    .sort((a, b) => b.score - a.score || (b.r.count - a.r.count))
    .slice(0, 6);
}
function addMealNow(src, slot){
  const items = cleanItems(src.items || []);
  const meal = { id: uid(), date: todayStr(), slot, name: src.name, items, memo: src.memo || '', done: false, consumed: [], kind: 'cook' };
  const snap = snapState();
  rememberItems(items);
  const prev = state.library[src.name];
  if (prev) prev.count = (prev.count || 0) + 1;
  else if (!PRESETS[src.name]) state.library[src.name] = { items: clone(items), memo: meal.memo, servings: state.people || 2, count: 1 };
  state.meals.push(meal);
  save(); render();
  showUndo(`今日の${slot}を「${src.name}」にしました`, snap);
}
function openTodayPick(){
  let slot = '夜';
  const cands = todayCandidates();
  const row = (name, sub, attr) => `<div class="mrow"><span class="sp"><b>${esc(name)}</b><br><span class="hint">${esc(sub)}</span></span><button class="small primary" ${attr}>これにする</button></div>`;
  const M = openModal(`${mhead('🍳 今日何作る？')}<div class="mbody">
      <div class="seg tpSlot">${SLOTS.map(s => `<button data-slot="${s}" class="${s === slot ? 'on' : ''}">${s}</button>`).join('')}</div>
      ${hasAI() ? `<button class="primary tpAi" style="width:100%;margin-top:10px">🤖 Geminiに在庫と期限から提案してもらう</button>` : ''}
      <div class="tpAiList"></div>
      <h3 style="font-size:15px;margin:14px 0 6px">🧊 在庫で作れる料理</h3>
      ${cands.length ? cands.map((x, i) => row(x.r.name, [x.miss.length ? `足りない：${x.miss.join('・')}` : '在庫でそろいます', x.soon.length ? `期限が近い${x.soon.join('・')}を使う` : ''].filter(Boolean).join('／'), `data-tp="${i}"`)).join('')
        : '<div class="hint">在庫でそろう料理が見つかりませんでした。在庫を登録するか、Geminiの提案を使ってください。</div>'}
      <div class="hint" style="margin-top:8px">「これにする」を押すと、今日の献立にそのまま入ります。</div>
    </div>`);
  let aiList = [];
  M.el.addEventListener('click', async e => {
    const s = e.target.closest('.tpSlot [data-slot]');
    if (s) { slot = s.dataset.slot; $$('.tpSlot button', M.el).forEach(b => b.classList.toggle('on', b === s)); return; }
    const c = e.target.closest('[data-tp]');
    if (c) { const r = cands[+c.dataset.tp].r; M.close(); addMealNow({ name: r.name, items: scaledItems(r), memo: r.memo }, slot); return; }
    const a = e.target.closest('[data-tpai]');
    if (a) { const r = aiList[+a.dataset.tpai]; M.close(); saveAiRecipe(r); addMealNow(r, slot); return; }
    if (e.target.closest('.tpAi')) {
      const r = await aiRun('今日の献立を考えています', () => callGemini({
        parts:[{ text:
`今日の${slot}ごはんに作る家庭料理を1〜3品提案してください。今ある在庫、特に期限が近い食材をできるだけ使い、足りない材料はなるべく少なくします。最近作った料理とは重ならないようにします。
人数：${state.people}人分
${familyLine()}
【在庫】
${pantryText()}

【最近・予定の献立】
${recentMealsText()}

各料理には、選んだ理由（どの在庫を使うか）を reason に短く書き、材料（${state.people}人分）と、簡単な作り方の手順を入れてください。
${aiRules()}` }],
        schema: { type:'OBJECT', properties:{ recipes:{ type:'ARRAY', items:S_RECIPE } }, required:['recipes'] },
        temperature: 0.8
      }));
      if (!r || !r.recipes || !r.recipes.length) { if (r) toast('提案がありませんでした'); return; }
      aiList = r.recipes.slice(0, 3).map(x => ({ name: x.name, type: RECIPE_TYPES.includes(x.type) ? x.type : '主菜', reason: x.reason || '', items: normItems(x.items), memo: stepsToMemo(x.steps) }));
      $('.tpAiList', M.el).innerHTML = `<h3 style="font-size:15px;margin:14px 0 6px">🤖 Geminiの提案</h3>` +
        aiList.map((x, i) => row(x.name, x.reason || x.items.map(it => it.name).join('・'), `data-tpai="${i}"`)).join('');
    }
  });
}

/* =========================================================
   古いデータの整理（半年以上前）
   ========================================================= */
const OLD_DAYS = 183;
async function autoCleanup(force){
  const today = todayStr();
  if (!force && state.lastCleanup === today) return;
  const lim = ymd(addDays(today0(), -OLD_DAYS)), limT = Date.now() - OLD_DAYS * 86400000;
  const meals = state.meals.filter(m => m.date < lim && !m.archived && ((m.items && m.items.length) || m.memo || (m.consumed && m.consumed.length)));
  const hist = (state.shopHistory || []).filter(h => new Date(h.at).getTime() < limT);
  if (!meals.length && !hist.length) {
    state.lastCleanup = today; save();
    if (force) toast('半年以上前の、整理するデータはありませんでした');
    return;
  }
  /* ドライブを使っているときは、整理の前に別ファイルで残す（つながっていないときは次の機会に） */
  if (typeof gdGet === 'function' && gdGet('on')) {
    if (!gdToken()) { if (force) toast('ドライブへの接続が切れています。☁ボタンで接続してから整理します'); return; }
    try { await gdUploadArchive(`献立管理_整理前_${today.replace(/-/g, '')}.json`); }
    catch (e) { if (force) toast('ドライブへの保存に失敗したので、整理しませんでした'); return; }
  }
  for (const m of meals) { m.items = []; m.memo = ''; m.consumed = []; m.archived = true; }
  if (hist.length) {
    const st = (state.archived ||= {});
    st.shopTrips = (st.shopTrips || 0) + hist.length;
    state.shopHistory = state.shopHistory.filter(h => !hist.includes(h));
  }
  state.lastCleanup = today; state.lastCleanupDone = `${md(today0())} 献立${meals.length}件・買い物の履歴${hist.length}回`;
  save();
  toast(`半年以上前のデータを整理しました（献立${meals.length}件・買い物の履歴${hist.length}回）`);
}
