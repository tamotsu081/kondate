'use strict';
/* =========================================================
   献立管理：Googleドライブへの自動保存
   ・保存先：ドライブの「献立管理バックアップ.json」（このアプリが作ったファイルだけを扱う権限）
   ・ログイン（アクセス許可）は約1時間で切れるため、切れたら右上の ☁ から再接続する
   ========================================================= */
const GDRIVE_CLIENT_ID = '316799664216-lr8q6tomdq21ioroirkrd05gai1sdtu6.apps.googleusercontent.com';
const GDRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GDRIVE_FILE_NAME = '献立管理バックアップ.json';
const GD_LS = { on:'kondate-gdrive-on', tok:'kondate-gdrive-token', file:'kondate-gdrive-file', last:'kondate-gdrive-last', dirty:'kondate-gdrive-dirty' };
const gdGet = k => { try { return localStorage.getItem(GD_LS[k]); } catch(e) { return null; } };
const gdSet = (k, v) => { try { if (v == null) localStorage.removeItem(GD_LS[k]); else localStorage.setItem(GD_LS[k], v); } catch(e) {} };
const gdOn = () => gdGet('on') === '1';
function gdToken(){
  try { const t = JSON.parse(gdGet('tok') || 'null'); return t && t.exp > Date.now() + 60000 ? t.token : null; } catch(e) { return null; }
}
const gdSupported = () => /^https:$/.test(location.protocol);

/* Googleのログイン部品を読み込む */
let gdLib = null;
function gdLoadLib(){
  if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve(true);
  if (gdLib) return gdLib;
  gdLib = new Promise(res => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(!!(window.google && google.accounts && google.accounts.oauth2));
    s.onerror = () => { gdLib = null; res(false); };
    document.head.appendChild(s);
  });
  return gdLib;
}
/* アクセス許可をもらう（ボタンを押したときだけ呼ぶ）
   iPhoneではボタンを押した瞬間にログイン画面を開く必要があるため、部品が読み込み済みならすぐ開く */
const gdLibReady = () => !!(window.google && google.accounts && google.accounts.oauth2);
function gdRequest(){
  return new Promise((resolve, reject) => {
    try {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: GDRIVE_CLIENT_ID, scope: GDRIVE_SCOPE,
        callback: r => {
          if (r && r.access_token) { gdSet('tok', JSON.stringify({ token: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 })); resolve(r.access_token); }
          else reject({ code:'denied', msg: r && r.error });
        },
        error_callback: e => reject({ code: (e && e.type) || 'popup', msg: e && e.message })
      });
      client.requestAccessToken({ prompt: gdGet('file') ? '' : 'consent' });
    } catch(e) { reject({ code:'lib', msg: String(e) }); }
  });
}
function gdAuthorize(){
  if (gdLibReady()) return gdRequest();
  return gdLoadLib().then(ok => { if (!ok) throw { code:'lib' }; return gdRequest(); });
}
async function gdFetch(url, opt={}){
  const token = gdToken(); if (!token) throw { code:'notoken' };
  const res = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + token } });
  if (res.status === 401) { gdSet('tok', null); throw { code:'notoken' }; }
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw { code: res.status, msg: d.error && d.error.message }; }
  return res;
}
/* 保存先ファイルを探す（前に作った物があればそれを使う） */
async function gdFindFile(){
  const id = gdGet('file'); if (id) return id;
  const q = encodeURIComponent(`name='${GDRIVE_FILE_NAME}' and trashed=false`);
  const r = await gdFetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&spaces=drive`);
  const d = await r.json();
  if (d.files && d.files[0]) { gdSet('file', d.files[0].id); return d.files[0].id; }
  return null;
}
async function gdUpload(){
  const body = JSON.stringify({ app:'献立管理', savedAt: new Date().toISOString(), state }, null, 1);
  let id = await gdFindFile();
  if (id) {
    try { await gdFetch(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method:'PATCH', headers:{ 'Content-Type':'application/json' }, body }); }
    catch(e) { if (e.code === 404) { gdSet('file', null); id = null; } else throw e; }
  }
  if (!id) {
    const boundary = 'kondate' + Date.now();
    const meta = JSON.stringify({ name: GDRIVE_FILE_NAME, mimeType: 'application/json' });
    const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
    const r = await gdFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method:'POST', headers:{ 'Content-Type':'multipart/related; boundary=' + boundary }, body: multipart });
    const d = await r.json(); gdSet('file', d.id);
  }
  gdSet('last', new Date().toISOString()); gdSet('dirty', null);
  gdUpdateBtn();
}
async function gdDownload(){
  const id = await gdFindFile(); if (!id) throw { code:'nofile' };
  const r = await gdFetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
  return r.json();
}
function gdErrorText(e){
  const c = e && e.code;
  if (c === 'popup_closed' || c === 'denied') return 'Googleの接続がキャンセルされました';
  if (c === 'popup_failed_to_open') return 'Googleのログイン画面を開けませんでした。もう一度タップしてください';
  if (c === 'lib') return 'Googleに接続できませんでした（ネット接続を確認してください）';
  if (c === 'notoken') return 'Googleのログインが切れました。右上の ☁ から再接続してください';
  if (c === 'nofile') return 'ドライブにバックアップが見つかりませんでした';
  if (c === 403) return 'ドライブへの保存が許可されていません（接続し直してください）';
  if (c === undefined) return 'ドライブに保存できませんでした（ネット接続を確認してください）';
  return 'ドライブへの保存でエラーが起きました';
}

/* ---------- 自動保存 ---------- */
let gdTimer = null, gdBusy = false;
/* データを保存するたびに呼ばれる（app.js の save から） */
function gdOnSave(){
  if (!gdOn() || !gdSupported()) return;
  gdSet('dirty', '1');
  clearTimeout(gdTimer);
  gdTimer = setTimeout(gdAutoUpload, 8000);
  gdUpdateBtn();
}
async function gdAutoUpload(){
  if (gdBusy || !gdOn() || gdGet('dirty') !== '1') { gdUpdateBtn(); return; }
  if (!gdToken()) { gdUpdateBtn(); return; }
  gdBusy = true;
  try { await gdUpload(); } catch(e) { if (e.code !== 'notoken') console.warn('drive', e); }
  gdBusy = false; gdUpdateBtn();
}
/* ☁ ボタン：ログインが切れていて未保存の変更があるときだけ出す */
function gdUpdateBtn(){
  const b = document.getElementById('driveBtn'); if (!b) return;
  const need = gdOn() && gdSupported() && gdGet('dirty') === '1' && !gdToken();
  b.hidden = !need;
}
async function gdSaveNow(fromBtn){
  try {
    if (!gdToken()) await gdAuthorize();
    gdBusy = true; await gdUpload(); gdBusy = false;
    if (fromBtn) toast('☁ Googleドライブに保存しました');
    return true;
  } catch(e) { gdBusy = false; toast(gdErrorText(e)); gdUpdateBtn(); return false; }
}
async function gdConnect(){
  try {
    await gdAuthorize();
    gdSet('on', '1');
    gdBusy = true; await gdUpload(); gdBusy = false;
    toast('☁ Googleドライブに接続して保存しました');
    return true;
  } catch(e) { gdBusy = false; toast(gdErrorText(e)); return false; }
}
async function gdRestore(after){
  try {
    if (!gdToken()) await gdAuthorize();
    const d = await gdDownload();
    const st = d && (d.state || d);
    if (!st || !Array.isArray(st.meals)) { toast('バックアップの中身を読み込めませんでした'); return; }
    const when = d.savedAt ? new Date(d.savedAt) : null;
    confirmBox(`Googleドライブのバックアップ${when ? `（${when.getMonth()+1}/${when.getDate()} ${String(when.getHours()).padStart(2,'0')}:${String(when.getMinutes()).padStart(2,'0')} 保存）` : ''}で、今のデータを置き換えます。よろしいですか？`, ['置き換える'], () => {
      localStorage.setItem(LS_KEY, JSON.stringify(st)); state = load(); save(); applyTheme(); render(); toast('ドライブのデータに戻しました'); after && after();
    });
  } catch(e) { toast(gdErrorText(e)); }
}
function gdDisconnect(){
  const t = gdToken();
  if (t && window.google && google.accounts && google.accounts.oauth2) { try { google.accounts.oauth2.revoke(t, () => {}); } catch(e) {} }
  gdSet('on', null); gdSet('tok', null); gdSet('dirty', null);
  gdUpdateBtn();
}

/* ---------- 設定画面の欄 ---------- */
function driveSettingsHtml(){
  if (!gdSupported()) return '';
  const last = gdGet('last'), on = gdOn();
  const lastTxt = last ? (d => `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`)(new Date(last)) : 'まだありません';
  return `<div class="lbl">☁ Googleドライブに自動保存 <span class="hint">${on ? '：オン' : '：オフ'}</span></div>
    <div class="hint">オンにすると、データを変更するたびにGoogleドライブの「${GDRIVE_FILE_NAME}」に自動で保存します（最後に保存：${esc(lastTxt)}）。Googleのログインは約1時間で切れるので、切れているときは右上の ☁ をタップすると保存されます。</div>
    <div class="inl">${on
      ? '<button class="small primary gdNow">☁ 今すぐ保存</button><button class="small gdRestore">⤓ ドライブから復元</button><button class="small danger gdOff">接続を解除</button>'
      : '<button class="small primary gdOn">☁ Googleドライブに接続</button><button class="small gdRestore">⤓ ドライブから復元</button>'}</div>
    <div class="hint" style="margin-top:4px">初めて接続するとき「このアプリは Google で確認されていません」と出ることがあります。ご自身で作った設定なので、「詳細」→「献立管理（安全ではないページ）に移動」で進んでください。</div>`;
}
function bindDriveSettings(root, reopen){
  const q = s => root.querySelector(s);
  if (q('.gdOn')) q('.gdOn').addEventListener('click', async () => { if (await gdConnect()) reopen(); });
  if (q('.gdNow')) q('.gdNow').addEventListener('click', async () => { if (await gdSaveNow(true)) reopen(); });
  if (q('.gdRestore')) q('.gdRestore').addEventListener('click', () => gdRestore(reopen));
  if (q('.gdOff')) q('.gdOff').addEventListener('click', () => confirmBox('Googleドライブへの自動保存をやめますか？（ドライブのファイルは消えません）', ['やめる'], () => { gdDisconnect(); reopen(); toast('自動保存をオフにしました'); }, true));
}

/* 古いデータを整理する前に、そのときのデータを別ファイルでドライブに残す */
async function gdUploadArchive(name){
  const body = JSON.stringify({ app:'献立管理', kind:'整理前の保存', savedAt: new Date().toISOString(), state }, null, 1);
  const boundary = 'kondate' + Date.now();
  const meta = JSON.stringify({ name, mimeType: 'application/json' });
  const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
  await gdFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method:'POST', headers:{ 'Content-Type':'multipart/related; boundary=' + boundary }, body: multipart });
}
