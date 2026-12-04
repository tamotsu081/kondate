'use strict';
/* =========================================================
   献立管理：Gemini（AI）連携
   APIキーはこの端末の中だけに保存し、バックアップにも含めない
   ========================================================= */
const AI_KEY_LS = 'kondate-gemini-key';
const AI_MODEL_LS = 'kondate-gemini-model';
/* 「最新（自動）」は上から順に試し、上限・混雑・未対応のときは次へ切り替える */
const AI_AUTO_ORDER = ['gemini-4-neon','gemini-4-hydrogen','gemini-4-carbon','gemini-4-argon','gemini-3.8-flash','gemini-3.7-flash','gemini-3.5-flash','gemini-flash-latest','gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-flash-lite-latest'];
const AI_MODELS = [['auto','最新（自動）'],['gemini-pro-latest','Pro'],['gemini-3.8-flash','安定']];
const AI_COOL_LS = 'kondate-gemini-cool', AI_LAST_LS = 'kondate-gemini-last';
const aiCool = () => { try { return JSON.parse(localStorage.getItem(AI_COOL_LS)) || {}; } catch(e) { return {}; } };
function aiSetCool(model, ms){ const c = aiCool(); c[model] = Date.now() + ms; try { localStorage.setItem(AI_COOL_LS, JSON.stringify(c)); } catch(e) {} }
const aiLastModel = () => { try { return localStorage.getItem(AI_LAST_LS) || ''; } catch(e) { return ''; } };
const aiKey = () => { try { return localStorage.getItem(AI_KEY_LS) || ''; } catch(e) { return ''; } };
const aiModel = () => { try { const m = localStorage.getItem(AI_MODEL_LS); return (m && m !== 'gemini-2.5-flash') ? m : AI_MODELS[0][0]; } catch(e) { return AI_MODELS[0][0]; } };
const hasAI = () => !!aiKey();

/* ---------- 返事の形（JSONの型） ---------- */
const S_ITEM = { type:'OBJECT', properties:{ name:{type:'STRING'}, qty:{type:'NUMBER', nullable:true}, unit:{type:'STRING', enum:UNITS} }, required:['name','unit'] };
const S_RECIPE = { type:'OBJECT', properties:{
  name:{type:'STRING'}, type:{type:'STRING', enum:RECIPE_TYPES}, reason:{type:'STRING'},
  items:{type:'ARRAY', items:S_ITEM}, steps:{type:'ARRAY', items:{type:'STRING'}} }, required:['name','type','items'] };

/* ---------- 共通の説明文 ---------- */
const AI_SYSTEM = 'あなたは日本の家庭料理に詳しいアシスタントです。答えは必ず指定のJSON形式で、日本語で返します。';
function aiRules(){
  return [
    `食材名は、次の一覧にあるものはこの表記に合わせてください：${[...DICT.keys()].join('、')}`,
    `単位は次から選びます：${UNITS.join('、')}。大さじ・小さじ・カップは qty に杯数を入れます。「少々」「適量」は qty を null にします。`,
    '分量は 1/2 なら 0.5 のように数値で書きます。'
  ].join('\n');
}
function pantryText(){
  const t = todayStr();
  const av = state.pantry.filter(isAvail);
  if (!av.length) return '（在庫の登録なし）';
  return av.map(p => {
    const d = p.exp ? daysBetween(t, p.exp) : null;
    return `・${p.name} ${fmtPantry(p)}${d == null ? '' : d < 0 ? `（期限を${-d}日過ぎている）` : `（期限まで${d}日）`}`;
  }).join('\n');
}
function recentMealsText(days=14){
  const t = today0(), from = ymd(addDays(t, -days)), to = ymd(addDays(t, days));
  const ms = state.meals.filter(m => m.kind === 'cook' && m.name && m.date >= from && m.date <= to).sort((a,b) => a.date.localeCompare(b.date));
  return ms.length ? ms.map(m => `${m.date} ${m.slot}：${m.name}`).join('\n') : '（なし）';
}
function normItems(items){
  return (items || []).map(it => {
    const name = canonName(String(it.name || '').trim());
    let unit = UNITS.includes(it.unit) ? it.unit : defUnit(name);
    let qty = typeof it.qty === 'number' && isFinite(it.qty) && it.qty > 0 ? r3(it.qty) : null;
    if (unitKind(unit) === 'free') qty = null;
    return { name, qty, unit };
  }).filter(it => it.name);
}
const stepsToMemo = steps => (steps || []).filter(Boolean).map((s, i) => `${i+1}. ${String(s).replace(/^\d+[\.\)．、]\s*/, '')}`).join('\n');

/* ---------- Gemini を呼ぶ ---------- */
let aiCtrl = null;
async function callGemini(opts){
  const key = aiKey(); if (!key) throw { code:'nokey' };
  const sel = aiModel();
  let list = sel === 'auto' ? AI_AUTO_ORDER.slice() : [sel, ...AI_AUTO_ORDER.filter(m => m !== sel)];
  const cool = aiCool(), now = Date.now();
  const ready = list.filter(m => !(cool[m] > now));
  list = ready.length ? ready : list;
  let lastErr = null;
  const rank = e => { const c = e && e.code; return c === 503 || c === 500 || c === 'timeout' ? 3 : c === 429 ? 2 : c === 'empty' || c === 'parse' ? 1 : 0; };
  for (const model of list) {
    try {
      const r = await callGeminiOnce(model, key, opts);
      try { localStorage.setItem(AI_LAST_LS, model); } catch(e) {}
      return r;
    } catch(e) {
      if (!lastErr || rank(e) >= rank(lastErr)) lastErr = e;
      const c = e && e.code;
      if (c === 429) aiSetCool(model, 6*3600*1000);            /* 上限：6時間は後回し */
      else if (c === 404 || c === 400 && /model/i.test(e.msg || '')) aiSetCool(model, 7*86400*1000); /* 使えないモデル */
      else if (c === 400 && /(tool|url|not supported|unsupported|file|video|mime)/i.test(e.msg || '')) continue; /* その機能に対応していないモデルは次へ */
      else if (c === 503 || c === 500 || c === 'empty' || c === 'parse' || c === 'timeout') aiSetCool(model, 3*60*1000); /* 混雑・応答なしなど：3分 */
      else throw e;                                            /* キーの誤り・中止・通信切れはすぐ知らせる */
    }
  }
  throw lastErr || { code:'empty' };
}
async function callGeminiOnce(model, key, { parts, contents, schema, temperature=0.4, tools, timeoutMs=75000, system }){
  aiCtrl = new AbortController();
  let timedOut = false;
  /* 1つのモデルが時間内に答えなければ、次のモデルに切り替える（通常75秒） */
  const timer = setTimeout(() => { timedOut = true; aiCtrl && aiCtrl.abort(); }, timeoutMs);
  try {
    const gen = schema ? { responseMimeType:'application/json', responseSchema: schema, temperature } : { temperature };
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method:'POST', signal: aiCtrl.signal,
      headers:{ 'Content-Type':'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction:{ parts:[{ text: system || AI_SYSTEM }] },
        contents: contents || [{ role:'user', parts }],
        generationConfig: gen,
        ...(tools ? { tools } : {})
      })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw { code: res.status, msg: d.error?.message || '' };
    const text = (d.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
    if (!text) throw { code:'empty', msg: d.promptFeedback?.blockReason || d.candidates?.[0]?.finishReason || '' };
    if (!schema) return text;
    try { return JSON.parse(text); } catch(e) { throw { code:'parse' }; }
  } catch(e) {
    if (e && e.name === 'AbortError') throw { code: timedOut ? 'timeout' : 'abort' };
    if (e instanceof TypeError) throw { code:'network' };
    throw e;
  } finally { clearTimeout(timer); aiCtrl = null; }
}
/* 文章の中から JSON を取り出す（ツール使用時など形式指定できないとき用） */
function parseJsonLoose(text){
  const t = String(text || '').replace(/```(?:json)?/gi, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw { code:'parse' };
  try { return JSON.parse(t.slice(a, b + 1)); } catch(e) { throw { code:'parse' }; }
}
function aiErrorText(e){
  const c = e && e.code;
  if (c === 'nokey') return 'GeminiのAPIキーが設定されていません（⚙ 設定 → Gemini）';
  if (c === 'abort') return '中止しました';
  if (c === 'timeout') return 'Geminiが混み合っていて時間内に答えが返りませんでした。少し待ってからお試しください';
  if (c === 'network') return 'ネットにつながっていないか、Geminiに接続できませんでした';
  if (c === 400) return /api key/i.test(e.msg || '') ? 'APIキーが正しくないようです（⚙ 設定で確認してください）' : 'Geminiが内容を受け付けませんでした';
  if (c === 401 || c === 403) return 'APIキーが無効か、権限がありません（⚙ 設定で確認してください）';
  if (c === 404) return '選んだモデルが使えません（⚙ 設定でモデルを変えてください）';
  if (c === 429) return 'Geminiの無料枠の上限に達しました（どのモデルも使えませんでした）。時間をおいてお試しください';
  if (c >= 500) return 'Geminiが混み合っています（どのモデルも応答しませんでした）。少し待ってからお試しください';
  if (c === 'empty' || c === 'parse') return 'Geminiから使える答えが返ってきませんでした。もう一度お試しください';
  return 'Geminiでエラーが起きました';
}
/* 考えている間の表示（中止ボタンつき） */
async function aiRun(label, fn){
  if (!hasAI()) { aiNeedKey(); return null; }
  const M = openModal(`<div class="mbody" style="text-align:center;padding:26px 16px">
      <div class="spinner"></div><div style="margin-top:12px;font-weight:bold">🤖 ${esc(label)}</div>
      <div class="hint" style="margin-top:4px">Geminiが考えています（30秒〜1分ほどかかります）</div></div>
    <div class="mfoot"><span class="sp"></span><button class="aiStop">中止</button></div>`, { backdrop:false });
  $('.aiStop', M.el).addEventListener('click', () => { if (aiCtrl) aiCtrl.abort(); });
  try { const r = await fn(); M.close(); return r; }
  catch(e) { M.close(); toast(aiErrorText(e)); if (e && e.code === 'nokey') aiNeedKey(); return null; }
}
function aiNeedKey(){
  confirmBox('Geminiの機能を使うには、最初にAPIキーの設定が必要です。\n設定画面を開きますか？', ['設定を開く'], () => openSettings(true));
}

/* ---------- 写真を選んで小さくする ---------- */
function pickImage(){
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.style.display = 'none'; document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      inp.remove();
      const f = inp.files && inp.files[0]; if (!f) { resolve(null); return; }
      const url = URL.createObjectURL(f), img = new Image();
      img.onload = () => {
        const max = 1600, sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.naturalWidth * sc); cv.height = Math.round(img.naturalHeight * sc);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        resolve({ mime:'image/jpeg', data: cv.toDataURL('image/jpeg', 0.85).split(',')[1] });
      };
      img.onerror = () => { URL.revokeObjectURL(url); toast('この写真は読み込めませんでした'); resolve(null); };
      img.src = url;
    });
    inp.click();
  });
}
const imgPart = im => ({ inlineData:{ mimeType: im.mime, data: im.data } });

/* =========================================================
   ① 文章・写真から材料を読み取る
   ========================================================= */
async function aiParseItems({ text, image }){
  const r = await aiRun(image ? '写真から材料を読み取っています' : '文章から材料を読み取っています', () => callGemini({
    parts: [
      ...(image ? [imgPart(image)] : []),
      { text: `${image ? 'この写真（レシピやメモのスクショ）' : '次の文章'}から、料理の材料と分量をすべて抜き出してください。見出し・作り方・人数の表記は材料に含めません。\n${aiRules()}${text ? '\n\n--- 文章 ---\n' + text : ''}` }
    ],
    schema: { type:'OBJECT', properties:{ items:{ type:'ARRAY', items:S_ITEM } }, required:['items'] },
    temperature: 0.1
  }));
  return r ? normItems(r.items) : null;
}
/* 取り込み欄に付けるAIボタン：onItems(items) で結果を渡す */
function aiImportButtons(){ return `<button class="small aiTxt">🤖 Geminiで読み取る</button><button class="small aiImg">📷 写真から読み取る</button>`; }
function bindAiImport(root, getText, onItems){
  const t = $('.aiTxt', root), i = $('.aiImg', root);
  if (t) t.addEventListener('click', async () => {
    const text = getText().trim(); if (!text) { toast('先に文章を貼り付けてください'); return; }
    const items = await aiParseItems({ text }); if (items && items.length) onItems(items); else if (items) toast('材料が見つかりませんでした');
  });
  if (i) i.addEventListener('click', async () => {
    if (!hasAI()) { aiNeedKey(); return; }
    const image = await pickImage(); if (!image) return;
    const items = await aiParseItems({ image }); if (items && items.length) onItems(items); else if (items) toast('材料が見つかりませんでした');
  });
}

/* =========================================================
   ② 料理名から材料を作る
   ========================================================= */
async function aiRecipeFromName(name){
  const r = await aiRun(`「${name}」の材料を考えています`, () => callGemini({
    parts:[{ text: `「${name}」の${state.people}人分の材料と、簡単な作り方の手順（5つ程度）を作ってください。家庭で手に入る材料にしてください。\n${familyLine()}\n${aiRules()}` }],
    schema: S_RECIPE, temperature: 0.4
  }));
  if (!r) return null;
  return { name: name, type: RECIPE_TYPES.includes(r.type) ? r.type : '主菜', items: normItems(r.items), memo: stepsToMemo(r.steps), servings: state.people };
}

/* =========================================================
   ③ 在庫から献立を提案してもらう
   ========================================================= */
function openAiSuggest(){
  if (!hasAI()) { aiNeedKey(); return; }
  const M = openModal(`${mhead('🤖 在庫から料理を提案')}<div class="mbody">
      <div class="hint">冷蔵庫の中身（特に期限が近い物）を使った料理を、Geminiが提案します。</div>
      <label class="lbl">リクエスト（任意）</label>
      <input class="aiReq" placeholder="例：さっぱり系、20分以内、子どもが食べやすい">
      <div class="seg aiCnt" style="margin-top:10px">${[3,5].map(n => `<button data-n="${n}" class="${n===3?'on':''}">${n}品</button>`).join('')}</div>
    </div><div class="mfoot"><span class="sp"></span><button data-close>閉じる</button><button class="primary aiGo">提案してもらう</button></div>`);
  let n = 3;
  $('.aiCnt', M.el).addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (!b) return; n = +b.dataset.n; $$('.aiCnt button', M.el).forEach(x => x.classList.toggle('on', x === b)); });
  $('.aiGo', M.el).addEventListener('click', async () => {
    const req = $('.aiReq', M.el).value.trim();
    M.close();
    const r = await aiRun('在庫から料理を考えています', () => callGemini({
      parts:[{ text:
`今ある在庫を活かした家庭料理を${n}品提案してください。期限が近い食材をできるだけ使い、足りない材料はなるべく少なくします。最近作った料理とは重ならないようにします。
人数：${state.people}人分
${familyLine()}
${req ? 'リクエスト：' + req + '\n' : ''}
【在庫】
${pantryText()}

【最近・予定の献立】
${recentMealsText()}

各料理には、選んだ理由（どの在庫を使うか）を reason に短く書き、材料（${state.people}人分）と、簡単な作り方の手順を入れてください。
${aiRules()}` }],
      schema: { type:'OBJECT', properties:{ recipes:{ type:'ARRAY', items:S_RECIPE } }, required:['recipes'] },
      temperature: 0.8
    }));
    if (r && r.recipes) showAiRecipes((r.recipes || []).map(x => ({ name:x.name, type: RECIPE_TYPES.includes(x.type) ? x.type : '主菜', reason:x.reason || '', items:normItems(x.items), memo:stepsToMemo(x.steps) })));
  });
}
function showAiRecipes(list){
  if (!list.length) { toast('提案がありませんでした'); return; }
  const card = (r, i) => {
    const miss = r.items.filter(it => !covered(it.name) && unitKind(it.unit) !== 'free' && catOf(it.name) !== '調味料').map(it => it.name);
    return `<div class="rcard"><div class="rtop"><span class="rname">${esc(r.name)}</span><span class="tag">${esc(r.type)}</span></div>
      ${r.reason ? `<div class="hint" style="margin-top:4px">💬 ${esc(r.reason)}</div>` : ''}
      <div class="pmeta" style="margin-top:4px"><span class="tag ${miss.length ? '' : 'ok'}">${miss.length ? `足りない：${esc(miss.join('・'))}` : '在庫でそろう'}</span></div>
      <div class="ritems">${r.items.map(it => esc(it.name + ' ' + fmtAmount(it.qty, it.unit))).join('・')}</div>
      ${r.memo ? `<details style="margin-top:6px"><summary class="hint" style="cursor:pointer">作り方</summary><div style="white-space:pre-wrap;font-size:13px;margin-top:4px">${esc(r.memo)}</div></details>` : ''}
      <div class="racts"><button class="primary" data-use="${i}">献立に入れる</button><button data-save="${i}">レシピ帳に保存</button></div></div>`;
  };
  const M = openModal(`${mhead('🤖 Geminiの提案')}<div class="mbody">${list.map(card).join('')}</div>`);
  M.el.addEventListener('click', e => {
    const u = e.target.closest('[data-use]'), s = e.target.closest('[data-save]');
    if (u) { const r = list[+u.dataset.use]; M.close(); datePrompt(`「${r.name}」を献立に入れる`, todayStr(), '夜', '次へ', (d, sl) => openEditor(null, { date:d, slot:sl, ai:r })); }
    if (s) { const r = list[+s.dataset.save]; saveAiRecipe(r); s.disabled = true; s.textContent = '保存しました'; }
  });
}
function saveAiRecipe(r){
  const prev = state.library[r.name];
  state.library[r.name] = { items: clone(r.items), memo: r.memo || prev?.memo || '', count: prev?.count || 0 };
  state.recipeMeta[r.name] = { ...(state.recipeMeta[r.name] || {}), type: r.type, tags: (state.recipeMeta[r.name]?.tags || []).concat(state.recipeMeta[r.name]?.tags?.includes('AI') ? [] : ['AI']) };
  save();
}

/* =========================================================
   ④ 1週間の献立を自動で作る
   ========================================================= */
function openAiWeek(){
  if (!hasAI()) { aiNeedKey(); return; }
  const opt = { start: ymd(addDays(today0(), 1)), end: ymd(addDays(today0(), 7)), slots: ['夜'], side: true, usePantry: true, offDays: [] };
  const M = openModal(`${mhead('🤖 献立を自動で作る')}<div class="mbody">
      <div class="row2"><div><label class="lbl" style="margin-top:4px">開始日</label><input type="date" class="awStart" value="${opt.start}"></div>
        <div><label class="lbl" style="margin-top:4px">終了日</label><input type="date" class="awEnd" value="${opt.end}"></div></div>
      <div class="tabs2" style="margin-top:8px">${[1,2,3,4,5,6,7,10,14].map(n => `<button data-n="${n}">${n}日分</button>`).join('')}</div>
      <div class="hint awSpan"></div>
      <div class="lbl">作らない曜日（外食・給食など）</div>
      <div class="seg awOff">${['日','月','火','水','木','金','土'].map(w => `<button data-o="${w}">${w}</button>`).join('')}</div>
      <div class="lbl">作る食事</div><div class="seg awSlots">${['朝','昼','夜'].map(s => `<button data-s="${s}" class="${opt.slots.includes(s)?'on':''}">${s}</button>`).join('')}</div>
      <label class="swrow" style="margin-top:12px"><input type="checkbox" class="awSide" checked>夜は主菜に副菜か汁物を1品付ける</label>
      <label class="swrow" style="margin-top:8px"><input type="checkbox" class="awPantry" checked>在庫（特に期限が近い物）を優先して使う</label>
      <div class="lbl">作り置きの日（任意）</div>
      <div class="seg awBatch">${['なし', ...['日','月','火','水','木','金','土']].map(w => `<button data-w="${w}" class="${w==='なし'?'on':''}">${w}</button>`).join('')}</div>
      ${(state.family || {}).budget ? `<label class="swrow" style="margin-top:10px"><input type="checkbox" class="awBudget" checked>1週間の予算（${(state.family.budget).toLocaleString()}円）を考えて作る</label>` : '<div class="hint" style="margin-top:8px">⚙ 設定で1週間の予算を入れると、予算を考えた献立にできます。</div>'}
      <label class="lbl">リクエスト（任意）</label>
      <input class="awReq" placeholder="例：和食多め、魚を2回、平日は時短">
      <div class="hint" style="margin-top:8px">すでに献立が入っている日・食事はそのままにして、空いている所だけ作ります。</div>
    </div><div class="mfoot"><span class="sp"></span><button data-close>閉じる</button><button class="primary awGo">作ってもらう</button></div>`);
  const root = M.el;
  const span = () => { const a = $('.awStart', root).value, b = $('.awEnd', root).value; const n = a && b ? daysBetween(a, b) + 1 : 0; $('.awSpan', root).textContent = n > 0 ? `${md(parseYmd(a))}〜${md(parseYmd(b))}の${n}日間` : '終了日は開始日より後にしてください'; return n; };
  $('.awStart', root).addEventListener('change', span); $('.awEnd', root).addEventListener('change', span); span();
  root.querySelector('.tabs2').addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (!b) return; const a = $('.awStart', root).value || opt.start; $('.awEnd', root).value = ymd(addDays(parseYmd(a), +b.dataset.n - 1)); span(); });
  $('.awOff', root).addEventListener('click', e => { const b = e.target.closest('[data-o]'); if (!b) return; const w = b.dataset.o; opt.offDays = opt.offDays.includes(w) ? opt.offDays.filter(x => x !== w) : [...opt.offDays, w]; b.classList.toggle('on', opt.offDays.includes(w)); });
  let batchDay = 'なし';
  $('.awBatch', root).addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (!b) return; batchDay = b.dataset.w; $$('.awBatch button', root).forEach(x => x.classList.toggle('on', x === b)); });
  $('.awSlots', root).addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; const s = b.dataset.s; opt.slots = opt.slots.includes(s) ? opt.slots.filter(x => x !== s) : [...opt.slots, s]; b.classList.toggle('on', opt.slots.includes(s)); });
  $('.awGo', root).addEventListener('click', async () => {
    if (!opt.slots.length) { toast('作る食事を選んでください'); return; }
    opt.start = $('.awStart', root).value || opt.start; opt.end = $('.awEnd', root).value || opt.end;
    const days = daysBetween(opt.start, opt.end) + 1;
    if (days < 1) { toast('終了日は開始日より後にしてください'); return; }
    if (days > 31) { toast('一度に作れるのは31日分までです'); return; }
    opt.side = $('.awSide', root).checked; opt.usePantry = $('.awPantry', root).checked;
    const req = $('.awReq', root).value.trim();
    const useBudget = !!($('.awBudget', root) && $('.awBudget', root).checked);
    const priceList = Object.entries(state.prices || {}).filter(([n, p]) => p && p.price).slice(0, 60).map(([n, p]) => `${n} ${fmtAmount(p.qty, p.unit)}=${p.price}円`).join('、');
    const filled = new Set(state.meals.map(m => m.date + '|' + m.slot));
    const targets = [];
    for (let i = 0; i < days; i++) { const d = addDays(parseYmd(opt.start), i), ds = ymd(d); if (opt.offDays.includes(WD[d.getDay()])) continue; for (const s of ['朝','昼','夜']) if (opt.slots.includes(s) && !filled.has(ds + '|' + s)) targets.push({ ds, s, label: `${ds}（${WD[d.getDay()]}）${s}` }); }
    if (!targets.length) { toast('選んだ期間はすでに献立が入っています'); return; }
    M.close();
    const r = await aiRun(`${targets.length}食分の献立を考えています`, () => callGemini({
      parts:[{ text:
`次の日付・食事の家庭の献立を作ってください。同じ料理や似た料理が続かないよう、主菜の肉・魚・卵・豆腐の種類や調理法をばらけさせてください。
人数：${state.people}人分
${opt.side ? '夜は「主菜（または主食）1品＋副菜か汁物1品」の2品にします。朝・昼は1〜2品の簡単なものにします。' : '各食事は1品にします。'}
${opt.usePantry ? '在庫、特に期限が近い食材を優先して使い、買い足す物を少なくしてください。' : ''}
${familyLine()}
${batchDay !== 'なし' ? `${batchDay}曜日は作り置きの日です。その日は日持ちする料理を多めの量で作り、次の2〜3日の献立でその作り置きを使ってください（材料を二重に買わないように）。` : ''}
${useBudget ? `1週間の食費の予算は${state.family.budget}円です。この期間の分として予算内に収まるよう、手頃な食材を中心にしてください。${priceList ? '参考の値段：' + priceList : ''}` : ''}
${req ? 'リクエスト：' + req : ''}

【作る日付と食事】（slot には「朝」「昼」「夜」を、date には YYYY-MM-DD を入れる）
${targets.map(t => '・' + t.label).join('\n')}

【在庫】
${pantryText()}

【最近・予定の献立（重ならないように）】
${recentMealsText()}

各料理には材料（${state.people}人分）と、簡単な作り方の手順を入れてください。
${aiRules()}` }],
      schema: { type:'OBJECT', properties:{ meals:{ type:'ARRAY', items:{ type:'OBJECT', properties:{ date:{type:'STRING'}, slot:{type:'STRING', enum:['朝','昼','夜']}, dishes:{ type:'ARRAY', items:S_RECIPE } }, required:['date','slot','dishes'] } } }, required:['meals'] },
      temperature: 0.9
    }));
    if (!r) return;
    const ok = new Set(targets.map(t => t.ds + '|' + t.s));
    const plan = [];
    for (const m of (r.meals || [])) {
      if (!ok.has(m.date + '|' + m.slot)) continue;
      for (const x of (m.dishes || [])) plan.push({ date:m.date, slot:m.slot, name:x.name, type: RECIPE_TYPES.includes(x.type) ? x.type : '主菜', items:normItems(x.items), memo:stepsToMemo(x.steps), on:true });
    }
    if (!plan.length) { toast('献立を作れませんでした。もう一度お試しください'); return; }
    showAiWeek(plan);
  });
}
function showAiWeek(plan){
  plan.sort((a,b) => a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
  const draw = () => {
    let last = '', html = '';
    plan.forEach((p, i) => {
      const head = p.date + p.slot;
      if (head !== last) { html += `<div class="catttl">${mdw(parseYmd(p.date))} ${esc(p.slot)}</div>`; last = head; }
      html += `<label class="mrow"><input type="checkbox" data-i="${i}" ${p.on ? 'checked' : ''}><span class="sp"><b>${esc(p.name)}</b> <span class="tag">${esc(p.type)}</span><br><span class="hint">${esc(p.items.map(it => it.name).join('・'))}</span></span></label>`;
    });
    return html;
  };
  const M = openModal(`${mhead('🤖 献立の案')}<div class="mbody"><div class="hint">入れたくない料理はチェックを外してください。追加した料理はレシピ帳にも保存されます。</div><div class="awList">${draw()}</div></div>
    <div class="mfoot"><span class="sp"></span><button data-close>やめる</button><button class="primary awAdd">献立に追加</button></div>`, { backdrop:false });
  M.el.addEventListener('change', e => { const c = e.target.closest('[data-i]'); if (c) plan[+c.dataset.i].on = c.checked; });
  $('.awAdd', M.el).addEventListener('click', () => {
    const add = plan.filter(p => p.on);
    for (const p of add) {
      state.meals.push({ id:uid(), date:p.date, slot:p.slot, name:p.name, items:clone(p.items), memo:p.memo, done:false, consumed:[], kind:'cook' });
      if (!state.library[p.name] && !PRESETS[p.name]) saveAiRecipe(p);
      rememberItems(p.items);
    }
    save(); M.close(); render();
    toast(`${add.length}品を献立に追加しました。足りない材料は「買い出し」に出ています`);
  });
}

/* =========================================================
   ⑤ レシートを読み取る
   ========================================================= */
async function aiReceipt(){
  if (!hasAI()) { aiNeedKey(); return; }
  const image = await pickImage(); if (!image) return;
  const r = await aiRun('レシートを読み取っています', () => callGemini({
    parts:[ imgPart(image), { text:
`このレシートを読み取ってください。
・store：店名、date：購入日（YYYY-MM-DD、読めなければ null）、total：支払合計（税込、円、数値）
・items：買った品物を1行ずつ。rawName はレシートの表記のまま、name は一般的な食材名に直したもの（例：「国産若鶏もも」→「鶏もも肉」、「ﾀﾏﾈｷﾞ」→「玉ねぎ」）。
・food：食材・調味料・飲み物なら true、日用品（ティッシュ・洗剤など）や袋代なら false。
・qty と unit：パックや袋の数。重さ（g）が書いてあれば g で。分からなければ qty=1、unit は「個」「袋」「パック」などそれらしいもの。
・1つの袋・パック・箱に複数入っている物（卵10個入り、プリン3個パック、ヨーグルト4個パックなど）は、unit を「パック」や「袋」にし、per に中身の数、perUnit に中身の単位（個など）を入れます。それ以外は per と perUnit を null にします。
・price：その品物の金額（値引き後、税込が分かれば税込）。値引きや割引の行は品物に含めず金額に反映します。
${aiRules()}` } ],
    schema: { type:'OBJECT', properties:{
      store:{type:'STRING', nullable:true}, date:{type:'STRING', nullable:true}, total:{type:'NUMBER', nullable:true},
      items:{ type:'ARRAY', items:{ type:'OBJECT', properties:{ rawName:{type:'STRING'}, name:{type:'STRING'}, qty:{type:'NUMBER', nullable:true}, unit:{type:'STRING', enum:UNITS}, per:{type:'NUMBER', nullable:true}, perUnit:{type:'STRING', nullable:true, enum:['個','本','枚','切れ','玉','g','ml']}, price:{type:'NUMBER', nullable:true}, food:{type:'BOOLEAN'} }, required:['name','unit','food'] } }
    }, required:['items'] },
    temperature: 0.1
  }));
  if (!r) return;
  const rows = (r.items || []).map(it => {
    const n = normItems([it])[0] || { name: it.name, qty:null, unit:'個' };
    const packOk = PACK_UNITS.includes(n.unit) && typeof it.per === 'number' && it.per > 1 && INNER_UNITS.includes(it.perUnit);
    return { ...n, ...(packOk ? { per: Math.round(it.per), perUnit: it.perUnit } : {}), raw: it.rawName || '', price: typeof it.price === 'number' ? Math.round(it.price) : null, on: !!it.food };
  });
  showReceipt({ store: r.store || '', date: /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') ? r.date : todayStr(), total: typeof r.total === 'number' ? Math.round(r.total) : null, rows });
}
function showReceipt(rc){
  const draw = () => rc.rows.map((x, i) => `<div class="mrow"><input type="checkbox" data-on="${i}" ${x.on ? 'checked' : ''}>
      <span class="sp"><input data-nm="${i}" value="${esc(x.name)}" style="padding:5px 8px;font-size:15px">${x.raw ? `<span class="hint">${esc(x.raw)}</span>` : ''}</span>
      <button class="amt small" data-am="${i}">${esc(amtLabel(x.qty, x.unit, x.per, x.perUnit))}</button><span class="money" style="min-width:4.5em;text-align:right">${x.price != null ? yen(x.price) : ''}</span></div>`).join('');
  const M = openModal(`${mhead('📷 レシートの読み取り結果')}<div class="mbody">
      <div class="hint">チェックした物を在庫に入れます。名前や量が違うときは直してください（日用品は最初からチェックを外しています）。</div>
      <div class="rcList" style="margin-top:6px">${draw()}</div>
      <div class="kv" style="margin-top:12px">
        <label>お店</label><input class="rcStore" value="${esc(rc.store)}">
        <label>日付</label><input type="date" class="rcDate" value="${esc(rc.date)}">
        <label>合計</label><div class="swrow"><input type="number" inputmode="numeric" class="rcTotal" value="${rc.total ?? ''}" style="width:8em"><span>円</span></div>
      </div>
      <label class="swrow" style="margin-top:12px"><input type="checkbox" class="rcPantry" checked>チェックした物を在庫に追加</label>
      <label class="swrow" style="margin-top:8px"><input type="checkbox" class="rcSpend" ${rc.total ? 'checked' : ''}>合計金額を食費に記録</label>
      <label class="swrow" style="margin-top:8px"><input type="checkbox" class="rcPrice" checked>食材の値段メモを更新（買い出しの金額の目安に使います）</label>
    </div><div class="mfoot"><span class="sp"></span><button data-close>やめる</button><button class="primary rcOk">反映する</button></div>`, { backdrop:false });
  const root = M.el;
  root.addEventListener('change', e => { const c = e.target.closest('[data-on]'); if (c) rc.rows[+c.dataset.on].on = c.checked; });
  root.addEventListener('input', e => { const n = e.target.closest('[data-nm]'); if (n) rc.rows[+n.dataset.nm].name = n.value; });
  root.addEventListener('click', e => {
    const a = e.target.closest('[data-am]'); if (!a) return;
    const x = rc.rows[+a.dataset.am]; x.name = canonName(x.name);
    openPicker(x, () => { a.textContent = amtLabel(x.qty, x.unit, x.per, x.perUnit); });
  });
  $('.rcOk', root).addEventListener('click', () => {
    const doPantry = $('.rcPantry', root).checked, doSpend = $('.rcSpend', root).checked, doPrice = $('.rcPrice', root).checked;
    let n = 0;
    for (const x of rc.rows) {
      if (!x.on) continue;
      const name = canonName(x.name); if (!name) continue;
      if (x.per && x.perUnit) rememberPack(name, x.unit, x.per, x.perUnit);
      if (doPantry) { const y = toInner(x); const pp = addToPantry(name, y.qty, y.unit); if (pp && y.pack) pp.pack = y.pack; bumpUsage(name); n++; }
      if (doPrice && x.price) state.prices[name] = { price: x.price, qty: x.qty ?? 1, unit: x.unit };
      state.extras = state.extras.filter(e => e.name !== name);
    }
    const total = parseFloat($('.rcTotal', root).value);
    if (doSpend && !isNaN(total) && total > 0) state.spend.push({ id:uid(), date: $('.rcDate', root).value || todayStr(), amount: Math.round(total), memo: $('.rcStore', root).value.trim() || 'レシート' });
    save(); M.close(); render();
    toast([doPantry ? `${n}品を在庫に追加` : '', doSpend && total > 0 ? `食費 ${yen(total)} を記録` : ''].filter(Boolean).join('・') || '反映しました');
  });
}

/* =========================================================
   ⑥ レシピの画像（クックパッド・YouTubeのスクショなど）から読み込む
   ========================================================= */
/* 複数の写真を選んで小さくする */
function pickImages(){
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true; inp.style.display = 'none'; document.body.appendChild(inp);
    inp.addEventListener('change', async () => {
      inp.remove();
      const fs = [...(inp.files || [])].slice(0, 6);
      if (!fs.length) { resolve([]); return; }
      if ((inp.files || []).length > 6) toast('写真は6枚までにしました');
      const out = [];
      for (const f of fs) out.push(await new Promise(res => {
        const url = URL.createObjectURL(f), img = new Image();
        img.onload = () => {
          const max = 1600, sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
          const cv = document.createElement('canvas');
          cv.width = Math.round(img.naturalWidth * sc); cv.height = Math.round(img.naturalHeight * sc);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          URL.revokeObjectURL(url);
          res({ mime:'image/jpeg', data: cv.toDataURL('image/jpeg', 0.85).split(',')[1] });
        };
        img.onerror = () => { URL.revokeObjectURL(url); res(null); };
        img.src = url;
      }));
      const ok = out.filter(Boolean);
      if (ok.length < out.length) toast('読み込めない写真がありました');
      resolve(ok);
    });
    inp.click();
  });
}
async function readRecipeImages(imgs){
  const r = await aiRun(`画像${imgs.length}枚からレシピを読み取っています`, () => callGemini({
    parts: [ ...imgs.map(imgPart), { text:
`これらの画像は、クックパッド・YouTube（動画の画面や概要欄）・レシピサイト・料理本などのレシピのスクリーンショットです（複数枚のときは同じレシピの続きです）。
・title：料理名（分からなければ空文字）
・servings：何人分か（数値。分からなければ null）
・items：材料と分量をすべて。「A」「★」などのグループ記号や見出しは材料に含めず、中の材料だけを入れます。「塩・こしょう」のように1行に複数の材料があるときは別々の材料に分けます。「適量」「少々」「お好みで」は unit を「適量」「少々」に。
・steps：作り方の手順（書いてあれば。なければ空）
・type：主菜・副菜・汁物・主食 のどれか
${aiRules()}` } ],
    schema: { type:'OBJECT', properties:{ title:{type:'STRING'}, servings:{type:'NUMBER', nullable:true}, type:{type:'STRING', enum:RECIPE_TYPES},
      items:{ type:'ARRAY', items:S_ITEM }, steps:{ type:'ARRAY', items:{type:'STRING'} } }, required:['items'] },
    temperature: 0.1
  }));
  if (!r) return null;
  const items = normItems(r.items);
  if (!items.length) { toast('画像から材料が見つかりませんでした。材料が写っている画面を選んでください'); return null; }
  return { name: String(r.title || '').trim(), servings: typeof r.servings === 'number' && r.servings > 0 ? r.servings : null,
           type: RECIPE_TYPES.includes(r.type) ? r.type : '主菜', items, memo: stepsToMemo(r.steps) };
}
/* ボタンから呼ぶ：ctx = 'pantry'（在庫）/ 'editor'（献立の入力画面）/ 'recipe'（レシピ帳） */
async function openRecipeImageImport(ctx, onUse){
  if (!hasAI()) { aiNeedKey(); return; }
  const imgs = await pickImages(); if (!imgs.length) return;
  const rec = await readRecipeImages(imgs); if (!rec) return;
  showRecipeImport(rec, ctx, onUse);
}
function showRecipeImport(rec, ctx, onUse){
  const rows = rec.items.map(it => ({ ...it, on:true }));
  let scale = !!(rec.servings && rec.servings !== state.people);
  const f = () => scale && rec.servings ? state.people / rec.servings : 1;
  const finalItems = () => rows.filter(x => x.on).map(x => {
    const it = { name: canonName(x.name), qty: x.qty, unit: x.unit, per: x.per, perUnit: x.perUnit };
    if (it.qty != null && f() !== 1 && !x.edited) it.qty = roundQty(it.qty * f(), it.unit);
    return it;
  }).filter(x => x.name);
  const shownQty = x => (x.qty != null && f() !== 1 && !x.edited) ? roundQty(x.qty * f(), x.unit) : x.qty;
  const draw = () => rows.map((x, i) => {
    const have = pantryHas(canonName(x.name));
    return `<div class="mrow"><input type="checkbox" data-on="${i}" ${x.on ? 'checked' : ''}>
      <span class="sp"><input data-nm="${i}" value="${esc(x.name)}" style="padding:5px 8px;font-size:15px"></span>
      <span class="tag ${have ? 'ok' : ''}">${have ? '在庫あり' : '在庫なし'}</span>
      <button class="amt small" data-am="${i}">${esc(amtLabel(shownQty(x), x.unit, x.per, x.perUnit))}</button></div>`;
  }).join('');
  const btns = ctx === 'editor' ? '<button class="primary riUse">材料に入れる</button>'
    : ctx === 'recipe' ? '<button class="riSave">📖 レシピ帳に保存</button><button class="primary riPlan">📅 献立に入れる</button>'
    : '<button class="riShop">🛒 足りない物を買い出しへ</button><button class="riStock">📦 在庫に追加</button><button class="riSave">📖 レシピ帳に保存</button><button class="primary riPlan">📅 献立に入れる</button>';
  const M = openModal(`${mhead('📷 レシピ画像の読み取り結果')}<div class="mbody">
      <label class="lbl" style="margin-top:4px">料理名</label><input class="riName" value="${esc(rec.name)}" placeholder="料理名">
      ${rec.servings ? `<label class="swrow" style="margin-top:10px"><input type="checkbox" class="riScale" ${scale ? 'checked' : ''}>元のレシピは${rec.servings}人分 → 家族の人数（${state.people}人分）に換算する</label>` : ''}
      <div class="lbl">材料 <span class="hint">使わない物はチェックを外し、名前や量が違えば直してください</span></div>
      <div class="riList">${draw()}</div>
      ${rec.memo ? `<details style="margin-top:10px"><summary class="hint" style="cursor:pointer">作り方（${rec.memo.split('\n').length}手順）</summary><div style="white-space:pre-wrap;font-size:13px;margin-top:4px">${esc(rec.memo)}</div></details>` : ''}
    </div><div class="mfoot"><button data-close>やめる</button><span class="sp"></span>${btns}</div>`, { backdrop:false });
  const root = M.el, list = $('.riList', root);
  const redraw = () => { list.innerHTML = draw(); };
  const name = () => $('.riName', root).value.trim() || rec.name || 'レシピ';
  const recipe = () => ({ name: name(), type: rec.type, items: finalItems(), memo: rec.memo, servings: (scale && rec.servings) ? state.people : (rec.servings || state.people) });
  const sc = $('.riScale', root); if (sc) sc.addEventListener('change', () => { scale = sc.checked; redraw(); });
  root.addEventListener('change', e => { const c = e.target.closest('[data-on]'); if (c) rows[+c.dataset.on].on = c.checked; });
  root.addEventListener('input', e => { const n = e.target.closest('[data-nm]'); if (n) rows[+n.dataset.nm].name = n.value; });
  root.addEventListener('click', e => {
    const a = e.target.closest('[data-am]');
    if (a) { const x = rows[+a.dataset.am]; const tmp = { name: canonName(x.name), qty: shownQty(x), unit: x.unit, per: x.per, perUnit: x.perUnit };
      openPicker(tmp, () => { x.qty = tmp.qty; x.unit = tmp.unit; x.per = tmp.per; x.perUnit = tmp.perUnit; x.edited = true; redraw(); }); return; }
    if (e.target.closest('.riUse')) { const r = recipe(); if (!r.items.length) { toast('材料が選ばれていません'); return; } M.close(); onUse && onUse(r); return; }
    if (e.target.closest('.riSave')) { const r = recipe(); if (!r.items.length) { toast('材料が選ばれていません'); return; } saveAiRecipe({ ...r, items: cleanItems(r.items) }); save(); render(); e.target.closest('.riSave').disabled = true; toast(`「${r.name}」をレシピ帳に保存しました`); return; }
    if (e.target.closest('.riPlan')) { const r = recipe(); if (!r.items.length) { toast('材料が選ばれていません'); return; } M.close();
      datePrompt(`「${r.name}」を献立に入れる`, todayStr(), '夜', '次へ', (d, s) => openEditor(null, { date:d, slot:s, ai:r })); return; }
    if (e.target.closest('.riStock')) {
      const its = finalItems(); let n = 0;
      for (const it of its) { const y = toInner(it); const pp = addToPantry(y.name, y.qty, y.unit); if (pp && y.pack) pp.pack = y.pack; bumpUsage(y.name); n++; }
      save(); render(); e.target.closest('.riStock').disabled = true; toast(`${n}品を在庫に追加しました`); return;
    }
    if (e.target.closest('.riShop')) {
      const its = finalItems().filter(it => !covered(it.name) && unitKind(it.unit) !== 'free');
      let n = 0;
      for (const it of its) { if (state.extras.some(x => x.name === it.name)) continue; const sl = SEASON_LIKE(it.name) && ["spoon","free"].includes(unitKind(it.unit)); state.extras.push(sl ? { id:uid(), name:it.name, qty:null, unit:"" } : { id:uid(), name:it.name, qty:it.qty, unit:it.unit, per:it.per, perUnit:it.perUnit }); n++; }
      save(); render(); e.target.closest('.riShop').disabled = true;
      toast(n ? `${n}品を買い出しリスト（献立以外で買うもの）に追加しました` : '足りない物はありませんでした'); return;
    }
  });
}

/* =========================================================
   設定画面の Gemini 欄
   ========================================================= */
function aiSettingsHtml(){
  const k = aiKey(), m = aiModel();
  return `<div class="lbl">🤖 Gemini（AI）連携 <span class="hint">${k ? '：設定済み' : '：未設定'}</span></div>
    <div class="hint">レシートの読み取り、在庫からの料理提案、献立の自動作成、料理名からの材料作成、写真や文章からの材料の読み取りが使えるようになります。</div>
    <div class="inl"><input type="password" class="aiKeyIn" placeholder="${k ? '（設定済み・変更するときだけ入力）' : 'APIキーを貼り付け'}" autocomplete="off" style="flex:1"><button class="small primary aiKeySave">保存</button>${k ? '<button class="small danger aiKeyDel">削除</button>' : ''}</div>
    <div class="lbl">モデル <span class="hint">${aiLastModel() ? '（前回使ったモデル：' + esc(aiLastModel()) + '）' : ''}</span></div>
    <div class="seg aiModelSeg">${AI_MODELS.map(([id, l]) => `<button data-m="${id}" class="${m===id?'on':''}">${l}</button>`).join('')}</div>
    <div class="inl"><button class="small aiTest" ${k ? '' : 'disabled'}>接続テスト</button><a class="linkbtn" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">🔑 APIキーを作る（Google AI Studio）</a></div>
    <div class="hint" style="margin-top:6px">・APIキーはこのiPhoneの中だけに保存され、バックアップのファイルにも含まれません。<br>・AIの機能を使ったときだけ、在庫・献立・写真の内容がGoogleに送られます。無料の枠で使う場合、送った内容がGoogleのサービス改善に使われることがあります。<br>・「最新（自動）」は、いちばん新しいモデルから順に試し、上限や混雑で使えないときは自動で次のモデルに切り替えます。「Pro」は高性能ですが、無料枠では使えないことがあります。</div>`;
}
function bindAiSettings(root, reopen){
  const save1 = $('.aiKeySave', root);
  if (!save1) return;
  save1.addEventListener('click', () => {
    const v = $('.aiKeyIn', root).value.trim();
    if (!v) { toast('APIキーを入力してください'); return; }
    try { localStorage.setItem(AI_KEY_LS, v); } catch(e) {}
    toast('APIキーを保存しました'); reopen();
  });
  const del = $('.aiKeyDel', root);
  if (del) del.addEventListener('click', () => confirmBox('このiPhoneからAPIキーを削除しますか？', ['削除'], () => { try { localStorage.removeItem(AI_KEY_LS); } catch(e) {} reopen(); toast('削除しました'); }, true));
  $('.aiModelSeg', root).addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b) return; try { localStorage.setItem(AI_MODEL_LS, b.dataset.m); } catch(e) {} $$('.aiModelSeg button', root).forEach(x => x.classList.toggle('on', x === b)); });
  const test = $('.aiTest', root);
  if (test) test.addEventListener('click', async () => {
    const r = await aiRun('接続をテストしています', () => callGemini({ parts:[{ text:'「接続OK」とだけ message に入れて返してください。' }], schema:{ type:'OBJECT', properties:{ message:{type:'STRING'} }, required:['message'] }, temperature:0 }));
    if (r) toast('✅ Geminiにつながりました');
  });
}
