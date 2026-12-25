// GitHub の新しい版(リリース。上級者モードで開発版(main)にもできる)を1時間ごと(変更可)に確認し、結果を chrome.storage に保存する。
// Firefox は service worker の代わりに manifest の background.scripts(common.js が先)で動くので、importScripts がない
if (typeof importScripts === 'function') importScripts('common.js');
const { UPDATE_KEY, API_LATEST, ADVANCED_KEY } = MuseHelper;
const ALARM = 'museUpdateCheck';
// 消した機能のデータを消す(起動のたびに。バックアップから戻したときに入っても、次の起動で消える)
chrome.storage.local.remove(MuseHelper.RETIRED_KEYS).catch(() => {});
const DISK_ALARM = 'museDiskCheck'; // フォルダの確認(1分ごと。muse.ai のタブを表示していない間の予備。GitHub には通信しない)

async function check() {
  const prev = (await chrome.storage.local.get(UPDATE_KEY))[UPDATE_KEY] || {};
  const { channel } = await settings();
  const next = channel === 'main' ? await checkMain(prev) : await checkRelease(prev);
  next.channel = channel;
  next.checkedAt = Date.now();
  Object.assign(next, await diskState());
  await chrome.storage.local.set({ [UPDATE_KEY]: next });
  return next;
}

// GitHub の応答のエラーの表示。ログインなしの API は、同じ回線(IP アドレス)全体で1時間に60回まで。
// 使い切ったときは、また確認できる時刻を添える
function httpError(r) {
  const h = (k) => r.headers.get(k);
  const wait = Number(h('Retry-After')) * 1000;
  const until = wait ? Date.now() + wait : h('X-RateLimit-Remaining') === '0' ? Number(h('X-RateLimit-Reset')) * 1000 : 0;
  if (![403, 429].includes(r.status) || !until) return `HTTP ${r.status}`;
  const d = new Date(Math.ceil(until / 60000) * 60000);
  return `GitHub の回数制限です。${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')} 以降にもう一度確認してください`;
}

// 起動したときの確認を省けるか: 少し前に、同じチャンネルで、今のフォルダのファイルについて確認できている
// (デベロッパーモードで再読み込みを繰り返したときに、回数制限を使い切らないように)
const RECENT_CHECK = 10 * 60 * 1000;
async function checkedRecently(channel) {
  const u = (await chrome.storage.local.get(UPDATE_KEY))[UPDATE_KEY];
  const age = u ? Date.now() - u.checkedAt : -1;
  if (!(age >= 0 && age < RECENT_CHECK) || u.error || u.channel !== channel) return false;
  return channel !== 'main' || !!(u.main && u.main.base === (await mainBase()));
}

async function checkRelease(prev) {
  const headers = { Accept: 'application/vnd.github+json' };
  // ETag 付きの条件付きリクエストにする(変わっていなければ中身を受け取らない。ログインなしでは 304 も回数制限に数えられる)
  if (prev.etag) headers['If-None-Match'] = prev.etag;
  let next;
  try {
    const r = await fetch(API_LATEST, { headers, cache: 'no-store' });
    if (r.status === 304) {
      next = { ...prev, error: '' };
    } else if (r.status === 404) {
      next = { latest: null, url: '', etag: '', error: '' }; // リリースがまだ無い
    } else if (r.ok) {
      const j = await r.json();
      next = { latest: j.tag_name || null, url: j.html_url || '', etag: r.headers.get('ETag') || '', error: '' };
    } else {
      next = { ...prev, error: httpError(r) };
    }
  } catch (e) {
    next = { ...prev, error: String((e && e.message) || e) };
  }
  return next;
}

// 開発版で比べる元: フォルダのファイルのコミット(分からなければ、そのバージョンのタグ)
async function mainBase() {
  return (await diskBuild()).sha || `v${await diskVersion()}`;
}

// 開発版: main の最新のコミットが、フォルダのファイルのコミット(分からなければ、そのバージョンのタグ)より何コミット新しいか
async function checkMain(prev) {
  const old = prev.main || {};
  const get = (path, etag) => fetch(`${MuseHelper.API_REPO}/${path}`, {
    headers: { Accept: 'application/vnd.github+json', ...(etag ? { 'If-None-Match': etag } : {}) }, cache: 'no-store',
  });
  try {
    let r = await get('commits/main', old.etag);
    if (!r.ok && r.status !== 304) throw new Error(httpError(r));
    const { sha, etag } = r.status === 304 ? old : { sha: (await r.json()).sha, etag: r.headers.get('ETag') || '' };
    const base = await mainBase();
    let ahead = 0;
    if (old.sha === sha && old.base === base) ahead = old.ahead; // 前に比べた結果を使う
    else if (base !== sha) {
      r = await get(`compare/${base}...${sha}?per_page=1`);
      // 404: GitHub にないコミット(git で管理していて、まだ push していない)。比べられないので、新しい版はないものとする
      if (r.ok) ahead = (await r.json()).ahead_by || 0;
      else if (r.status !== 404) throw new Error(httpError(r));
    }
    return { ...prev, main: { sha, etag, base, ahead }, error: '' };
  } catch (e) {
    return { ...prev, error: String((e && e.message) || e) };
  }
}

// ---------- 再読み込みして更新(パッケージ化されていない拡張機能) ----------
// フォルダのファイル(manifest.json)のバージョン。git pull などで新しくなっていれば、拡張機能の再読み込みで反映できる
async function diskVersion() {
  try {
    const r = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' });
    return (await r.json()).version || null;
  } catch (e) {
    return null;
  }
}
// フォルダのファイルのコミット { sha, git }。GitHub の zip では build.json に入っている(.gitattributes の export-subst)。
// git clone したフォルダでは置き換わらないので、.git から読む(git: true)。分からなければ sha は空
async function diskBuild() {
  const read = async (f) => {
    try { const r = await fetch(chrome.runtime.getURL(f), { cache: 'no-store' }); return r.ok ? await r.text() : ''; } catch (e) { return ''; }
  };
  const { isCommit } = MuseHelper;
  const text = await read('build.json');
  const zip = (text.match(/"commit":\s*"([^"]*)"/) || [])[1];
  if (isCommit(zip)) return { sha: zip, git: false };
  if (!text) return { sha: '', git: false };
  const head = (await read('.git/HEAD')).trim();
  if (isCommit(head)) return { sha: head, git: true };
  const ref = (head.match(/^ref: (\S+)$/) || [])[1];
  if (!ref) return { sha: '', git: false };
  let sha = (await read(`.git/${ref}`)).trim();
  if (!sha) sha = ((await read('.git/packed-refs')).split('\n').find((l) => l.endsWith(` ${ref}`)) || '').split(' ')[0];
  return { sha: isCommit(sha) ? sha : '', git: true };
}
// 拡張機能が起動したときの build.json のコミット(storage.session)。フォルダのものと違えば、再読み込みで反映できる。
// git のフォルダでは、コミットするたびに変わるので比べない
const RUNNING_BUILD_KEY = 'museRunningBuild';
async function recordBuild() {
  const b = await diskBuild();
  try { await chrome.storage.session.set({ [RUNNING_BUILD_KEY]: b.git ? '' : b.sha }); } catch (e) {}
}
// フォルダのファイルの状態(museUpdate に入れるもの)
async function diskState() {
  const [disk, unpacked, b, s] = await Promise.all([diskVersion(), isUnpacked(), diskBuild(), chrome.storage.session.get(RUNNING_BUILD_KEY)]);
  const running = s[RUNNING_BUILD_KEY];
  return { disk, unpacked, build: b.sha, rebuilt: !!(running && b.sha && !b.git && b.sha !== running) };
}
// リアクションの絵文字の名前(emoji-ja.json)。一度読んだら使い回す
let emojiCache = null;
async function emojiNames() {
  if (!emojiCache) {
    emojiCache = fetch(chrome.runtime.getURL('emoji-ja.json')).then((r) => r.json()).catch(() => { emojiCache = null; return null; });
  }
  return emojiCache;
}

// ---------- デベロッパーモード: ファイルが変わったら自動で再読み込み ----------
// デベロッパーモードのとき、muse.ai のタブ(content.js)が1.5秒ごと(上級者モードで変更可)に museDevCheck を送ってくる。
// 拡張機能のファイル(manifest.json・background・content scripts・同梱のデータ)の中身のハッシュを、
// 拡張機能が起動したときのもの(storage.session に保存。service worker が止まって起き直しても引き継ぐ)と比べ、
// 変わっていれば、書き込みの途中で読まないよう 0.5 秒おいてもう一度確かめてから再読み込みする。
// 再読み込みすると、開いている muse.ai のタブは content.js が入力中の文章を預けて自動で読み込み直す。
const DEV_BASE_KEY = 'museDevFilesHash';
let devChecking = null;
let devLastAt = 0;
function devFiles() {
  const m = chrome.runtime.getManifest();
  const files = new Set(['manifest.json', 'emoji-ja.json']);
  if (m.background && m.background.service_worker) files.add(m.background.service_worker);
  for (const cs of m.content_scripts || []) for (const f of cs.js || []) files.add(f);
  return [...files];
}
async function devHash() {
  let h = 0x811c9dc5;
  for (const f of devFiles()) {
    let text = '';
    try { text = await (await fetch(chrome.runtime.getURL(f), { cache: 'no-store' })).text(); } catch (e) { text = '(missing)'; }
    const s = f + '\n' + text;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  }
  return h.toString(16);
}
// intervalMs: タブの確認の間隔(上級者モード)。複数のタブから頼まれても、この間隔に1回だけ確かめる
async function devCheck(intervalMs) {
  if (devChecking) return devChecking;
  if (await updating()) return { changed: false }; // 自動更新でファイルを書き込んでいる途中は、途中の状態で再読み込みしない
  const gap = Math.min(5000, Math.max(400, (Number(intervalMs) || 1500) - 200)); // タイマーのずれのぶん少し短く
  if (Date.now() - devLastAt < gap) return { changed: false };
  devChecking = (async () => {
    devLastAt = Date.now();
    const base = (await chrome.storage.session.get(DEV_BASE_KEY))[DEV_BASE_KEY];
    const now = await devHash();
    // 起動時の記録がなければ(記録の前に確認が来たとき)、今の中身を基準にする
    if (!base) { await chrome.storage.session.set({ [DEV_BASE_KEY]: now }); return { changed: false }; }
    if (now === base) return { changed: false };
    await new Promise((r) => setTimeout(r, 500));
    if ((await devHash()) !== now) return { changed: false }; // まだ書き込み中。次の確認で
    await recordReload('auto');
    await snapshotIfNewer();
    chrome.runtime.reload(); // storage.session は再読み込みで消えるので、起動後に新しい中身で記録し直される
    return { changed: true };
  })();
  try { return await devChecking; } finally { devChecking = null; }
}

// フォルダだけを確認する(muse.ai のタブを表示している間は1.5秒ごと・ページを開いたとき・1分ごと)。変わったときだけ保存する
// (毎回保存すると、すべてのタブでバッジの描き直しが起きるため)
async function checkDisk() {
  const writing = await updating(); // 自動更新でファイルを書き込んでいる途中の状態は見ない
  const state = writing ? {} : await diskState();
  const prev = (await chrome.storage.local.get(UPDATE_KEY))[UPDATE_KEY] || {};
  if (Object.keys(state).every((k) => prev[k] === state[k])) return prev;
  const { disk } = state;
  const next = { ...prev, ...state };
  await chrome.storage.local.set({ [UPDATE_KEY]: next });
  // フォルダに新しい版が置かれた(zip の上書き・git pull)。chrome://extensions の ↻ で再読み込みされる前に、設定とデータを写しておく
  if (disk && disk !== prev.disk && MuseHelper.isNewer(disk, chrome.runtime.getManifest().version)) await snapshotIfNewer();
  return next;
}
// フォルダの版が今動いている版より新しければ(これから更新される)、設定とデータを museUpdateBackup に写す(更新のあとに比べる)
async function snapshotIfNewer() {
  try {
    const disk = await diskVersion();
    if (disk && MuseHelper.isNewer(disk, chrome.runtime.getManifest().version)) await MuseHelper.snapshotForUpdate();
  } catch (e) {}
}
// パッケージ化されていない(フォルダから読み込んだ)拡張機能か。
// management が使えなければ manifest で判断する(ストアからインストールした拡張機能の manifest には update_url が入る)
async function isUnpacked() {
  try { return (await chrome.management.getSelf()).installType === 'development'; } catch (e) {}
  return !chrome.runtime.getManifest().update_url;
}
// 自動更新のウィンドウを開く。すでに開いていれば、新しく開かずに前に出す(2つのウィンドウが同時に書き込まないように)
const UPDATER_WIN_KEY = 'museUpdaterWindow';
async function openUpdater(tag) {
  const url = chrome.runtime.getURL('updater.html' + (tag ? `?tag=${encodeURIComponent(tag)}` : ''));
  try {
    const id = (await chrome.storage.session.get(UPDATER_WIN_KEY))[UPDATER_WIN_KEY];
    if (id != null) {
      const w = await chrome.windows.get(id, { populate: true }).catch(() => null);
      if (w) {
        // 頼まれた内容(設定だけ / 版の指定)が違えば、書き込みの途中でないときだけ開き直す
        const tab = w.tabs && w.tabs[0];
        if (tab && tab.url !== url && !(await updating())) await chrome.tabs.update(tab.id, { url });
        await chrome.windows.update(id, { focused: true });
        return;
      }
    }
  } catch (e) {}
  const w = await chrome.windows.create({ url, type: 'popup', width: 520, height: 520 });
  try { await chrome.storage.session.set({ [UPDATER_WIN_KEY]: w.id }); } catch (e) {}
}

// 自動更新でファイルを書き込んでいる途中か(updater.js が museUpdating で知らせる)
const UPDATING_KEY = 'museUpdating';
async function updating() {
  try { return ((await chrome.storage.session.get(UPDATING_KEY))[UPDATING_KEY] || 0) > Date.now(); } catch (e) { return false; }
}
// 拡張機能を再読み込みする(開いている muse.ai のタブは、content.js が古いスクリプトになったことに気づいて読み込み直す)
async function reloadSelf(by, sender) {
  await recordReload(by === 'update' ? 'update' : 'manual');
  // 更新のための再読み込み(開発版ではバージョンが同じこともある)なら、必ず設定とデータを写す
  if (by === 'update' || (await diskState()).rebuilt) await MuseHelper.snapshotForUpdate(true).catch(() => {});
  else await snapshotIfNewer();
  // 自動更新のあと: 再読み込みすると自動更新のウィンドウは中のページだけが消えて(about:blank)残るので、先に閉じる。
  // 閉じるのは、updater.html から頼まれ、そのページがこちらで開いたポップアップ(タブ1つ)にあるときだけ
  if (by === 'update' && sender && sender.tab && (sender.url || '').startsWith(chrome.runtime.getURL('updater.html'))) {
    try {
      const w = await chrome.windows.get(sender.tab.windowId, { populate: true });
      if (w.type === 'popup' && w.tabs && w.tabs.length === 1) await chrome.windows.remove(w.id);
    } catch (e) {}
  }
  chrome.runtime.reload();
}
// 再読み込みした時刻を残す(設定画面の「開発者向け」に「最後の再読み込み」として出す)
async function recordReload(by) {
  try { await chrome.storage.local.set({ [MuseHelper.DEV_RELOAD_KEY]: { at: Date.now(), by } }); } catch (e) {}
}

// 拡張機能が起動したときのファイルの中身を記録する(デベロッパーモードをあとからオンにしても、
// それまでに書き換えたファイルを検出できるように)
async function recordDevBase() {
  try { await chrome.storage.session.set({ [DEV_BASE_KEY]: await devHash() }); } catch (e) {}
}

// 確認の間隔(上級者モードの設定)に合わせてアラームを作る。間隔が変わっていなければ作り直さない
// (作り直すと次の確認までの時間が最初からになるため)。0 なら自動では確認しない
async function settings() {
  try { return MuseHelper.advanced((await chrome.storage.local.get(ADVANCED_KEY))[ADVANCED_KEY]); } catch (e) { return MuseHelper.advanced(null); }
}
async function setAlarm(name, minutes) {
  const cur = await chrome.alarms.get(name);
  if (!minutes) { if (cur) await chrome.alarms.clear(name); return; }
  if (!cur || cur.periodInMinutes !== minutes) chrome.alarms.create(name, { periodInMinutes: minutes });
}
async function applyAlarms() {
  const a = await settings();
  await setAlarm(ALARM, a.releaseMin);
  // フォルダの確認は予備なので、1分より短くはしない
  await setAlarm(DISK_ALARM, a.diskSec ? Math.max(1, a.diskSec / 60) : 0);
  return a;
}

async function schedule() {
  await recordBuild();
  const a = await applyAlarms();
  if (a.releaseMin && !(await checkedRecently(a.channel))) check();
  else checkDisk(); // GitHub には確認しなくても、フォルダの状態は新しくする
  scheduleReset();
  recordDevBase();
}

chrome.runtime.onInstalled.addListener((d) => { // インストール時・拡張機能の更新時
  schedule();
  if (d && d.reason === 'update') {
    rememberUpdate(d.previousVersion);
    // 更新の前に写した設定とデータと比べ、なくなったものは戻す(変わったものは restore.js が戻すかを聞く)
    MuseHelper.checkAfterUpdate(d.previousVersion, chrome.runtime.getManifest().version).catch(() => {});
  }
  // 入れ直したとき: フォルダに自動更新のバックアップ(muse-helper-backup.json)があれば、戻すかを聞けるようにする
  if (d && d.reason === 'install') MuseHelper.checkAfterInstall().catch(() => {});
});

// ---------- 更新後の変更点(whatsnew.js) ----------
// 新しい版になったら { from: 前の版, to: 今の版 } を残す。まだ見ていない変更点が残っていれば、前の版はそちらを使う
// (見ないまま2回更新したときに、両方の変更点を出すため)。デベロッパーモードの再読み込み(同じ版)では残さない
async function rememberUpdate(prev) {
  const cur = chrome.runtime.getManifest().version;
  if (!prev || !MuseHelper.isNewer(cur, prev)) return;
  const key = MuseHelper.WHATS_NEW_KEY;
  const old = (await chrome.storage.local.get(key))[key];
  const from = old && old.from && MuseHelper.isNewer(cur, old.from) && MuseHelper.isNewer(prev, old.from) ? old.from : prev;
  await chrome.storage.local.set({ [key]: { from, to: cur } });
}
// GitHub Releases から、from より新しく to 以下の版のリリースノートを新しい順に返す(from が空なら to だけ)。
// [{ tag, url, body, at }]。読めなければ null
const notesCache = new Map();
function releaseNotes(from, to) {
  const k = `${from || ''}..${to}`;
  if (!notesCache.has(k)) {
    const p = (async () => {
      const r = await fetch(MuseHelper.API_RELEASES, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const list = await r.json();
      const { isNewer } = MuseHelper;
      return (Array.isArray(list) ? list : [])
        .filter((x) => x && !x.draft && !x.prerelease && x.tag_name)
        .filter((x) => !isNewer(x.tag_name, to) && (from ? isNewer(x.tag_name, from) : !isNewer(to, x.tag_name)))
        .sort((a, b) => (isNewer(a.tag_name, b.tag_name) ? -1 : 1))
        .map((x) => ({ tag: x.tag_name, url: x.html_url || '', body: x.body || '', at: Date.parse(x.published_at) || null }));
    })().catch(() => { notesCache.delete(k); return null; });
    notesCache.set(k, p);
  }
  return notesCache.get(k);
}
chrome.runtime.onStartup.addListener(schedule); // Chrome 起動時
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes[ADVANCED_KEY]) return;
  applyAlarms();
  // リリースチャンネルを変えたら、すぐに確認する
  const { oldValue, newValue } = changes[ADVANCED_KEY];
  if (MuseHelper.advanced(oldValue).channel !== MuseHelper.advanced(newValue).channel) check();
});
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === ALARM) check();
  if (a.name === DISK_ALARM) checkDisk();
  if (a.name.startsWith(RESET_ALARM)) onReset(Number(a.name.slice(RESET_ALARM.length)));
});

// ---------- 通知 ----------
// content.js などから { id, title, message, pref } が届く。id は「種類:週」などで、同じ id は一度だけ通知する。
// pref は、オフにできる設定のキー(省略時は使用率の通知の設定)。
const { NOTIFY_KEY, NOTIFIED_KEY } = MuseHelper;
const CLICK_KEY = 'museNotifyTabs'; // 通知 ID → 押したときに前面に出すタブ(storage.session)
let notifyQueue = Promise.resolve(); // 複数のタブから同時に届いても重複させないよう順番に処理する

function notify({ id, title, message, force, pref }, tab) {
  notifyQueue = notifyQueue.then(async () => {
    const key = pref || NOTIFY_KEY;
    const v = await chrome.storage.local.get([key, NOTIFIED_KEY]);
    if (!force && v[key] === false) return { shown: false, reason: 'disabled' };
    const done = v[NOTIFIED_KEY] || {};
    if (!force && done[id]) return { shown: false, reason: 'already' };
    const nid = force ? `muse-test-${Date.now()}` : `muse-${id}`;
    if (tab && tab.id != null) {
      try {
        const m = (await chrome.storage.session.get(CLICK_KEY))[CLICK_KEY] || {};
        m[nid] = { tabId: tab.id, windowId: tab.windowId };
        await chrome.storage.session.set({ [CLICK_KEY]: m });
      } catch (e) {}
    }
    await chrome.notifications.create(nid, {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message,
      priority: 1,
    });
    if (!force) {
      // 古い記録(2週間より前の週)は消す
      const limit = Date.now() - 14 * 24 * 60 * 60 * 1000;
      for (const k of Object.keys(done)) if (done[k] < limit) delete done[k];
      done[id] = Date.now();
      await chrome.storage.local.set({ [NOTIFIED_KEY]: done });
    }
    return { shown: true };
  }).catch((e) => ({ shown: false, reason: String((e && e.message) || e) }));
  return notifyQueue;
}

// 通知をクリックしたら閉じる(返信の通知なら、そのタブを前面に出す)
chrome.notifications.onClicked.addListener(async (id) => {
  chrome.notifications.clear(id);
  try {
    const m = (await chrome.storage.session.get(CLICK_KEY))[CLICK_KEY] || {};
    const t = m[id];
    if (!t) return;
    delete m[id];
    await chrome.storage.session.set({ [CLICK_KEY]: m });
    await chrome.tabs.update(t.tabId, { active: true });
    await chrome.windows.update(t.windowId, { focused: true });
  } catch (e) {}
});

// ---------- リセットの通知 ----------
// 使用率のデータに正確なリセット日時(resetAt)があれば、その時刻にアラームを仕掛けて通知する
// (muse.ai のタブを閉じていても届く)。
const { USAGE_KEY, RESET_NOTIFY_KEY, SUMMARY_PROMPT_KEY } = MuseHelper;
const RESET_ALARM = 'museReset:'; // 後ろにリセット日時(ms)を付ける(通知時に、その後に取り直した次週の日時と混ざらないように)

async function scheduleReset() {
  const u = (await chrome.storage.local.get(USAGE_KEY))[USAGE_KEY];
  const at = u && Number.isFinite(u.resetAt) && u.resetAt > Date.now() ? u.resetAt : null;
  const name = at ? RESET_ALARM + at : '';
  for (const a of await chrome.alarms.getAll()) {
    // 予定が変わった古いアラームは消す(すでに過ぎて鳴る前のものは残す)
    if (a.name.startsWith(RESET_ALARM) && a.name !== name && Number(a.name.slice(RESET_ALARM.length)) > Date.now()) chrome.alarms.clear(a.name);
  }
  // リセット直後は Muse 側の切り替えに少し時間がかかることがあるので、1分あとに通知する
  if (at && !(await chrome.alarms.get(name))) chrome.alarms.create(name, { when: at + 60 * 1000 });
}

async function onReset(resetAt) {
  if (!Number.isFinite(resetAt)) return;
  const v = await chrome.storage.local.get(['museTsFormat', SUMMARY_PROMPT_KEY]);
  const t = MuseHelper.when(resetAt, v.museTsFormat === '12', true);
  notify({ id: `reset:${resetAt}`, pref: RESET_NOTIFY_KEY, title: 'Muse の使用率がリセットされました',
    message: `${t} に週の使用量がリセットされました。` +
      (v[SUMMARY_PROMPT_KEY] === false ? '' : 'muse.ai を開くと、先週のサマリーを画像にできます。') });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[USAGE_KEY]) scheduleReset();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // 設定パネルの「今すぐ確認」
  if (msg && msg.type === 'museCheckUpdate') {
    check().then(sendResponse);
    return true;
  }
  // リアクションの絵文字の名前(reactions.js)。ページ側から拡張機能のファイルを読めないので、ここで読んで渡す
  if (msg && msg.type === 'museEmojiNames') {
    emojiNames().then(sendResponse);
    return true;
  }
  // デベロッパーモードのファイルの確認
  if (msg && msg.type === 'museDevCheck') {
    devCheck(msg.intervalMs).then(sendResponse, () => sendResponse({ changed: false }));
    return true;
  }
  // muse.ai のページを開いたときのフォルダの確認
  if (msg && msg.type === 'museCheckDisk') {
    checkDisk().then(sendResponse);
    return true;
  }
  // 更新後の変更点(whatsnew.js)
  if (msg && msg.type === 'museReleaseNotes' && msg.to) {
    releaseNotes(msg.from, msg.to).then(sendResponse);
    return true;
  }
  // 「再読み込みして更新」(by: 'update' は自動更新の書き込みのあと)
  if (msg && msg.type === 'museReloadSelf') {
    reloadSelf(msg.by, sender);
    return;
  }
  // 自動更新のウィンドウを開く(tag があればその版に更新、なければフォルダの設定だけ)
  if (msg && msg.type === 'museOpenUpdater') {
    openUpdater(msg.tag);
    return;
  }
  // 自動更新でファイルを書き込んでいる間(on: true)は、デベロッパーモードの自動の再読み込みを止める(最長2分)
  if (msg && msg.type === 'museUpdating') {
    chrome.storage.session.set({ [UPDATING_KEY]: msg.on ? Date.now() + 120000 : 0 }).then(() => sendResponse(true));
    return true;
  }
  if (msg && msg.type === 'museNotify' && msg.id && msg.title) {
    notify(msg, msg.focusTab ? sender.tab : null).then(sendResponse);
    return true;
  }
});

// アラームは、Chrome の再起動や拡張機能のオフ・オンでなくなることがあるので、service worker が動き始めるたびに、なければ作り直す
applyAlarms();
scheduleReset();
