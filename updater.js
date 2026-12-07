// 自動更新(updater.html。拡張機能のページ)。
// - Muse Helper をインストールしたフォルダを一度選んでもらい(File System Access API)、フォルダの扱い(handle)を IndexedDB に覚える
// - 更新するときは、新しい版の zip を GitHub(codeload)から読み、ここで展開して、フォルダのファイルを上書きし、
//   書き終わったら拡張機能を再読み込みする(開いている muse.ai のタブは content.js が読み込み直す。このページは閉じる)
// - 安全のため:
//   - 選んだフォルダの manifest.json が、今動いている Muse Helper の manifest.json と同じ中身のときだけ書き込む
//   - .git があるフォルダ(git で管理している)には書き込まない(git pull と混ざるため)
//   - zip は全部展開して、Muse Helper の目的の版であることを確かめてから書き始める。manifest.json は最後に書く
//   - 書き込みの間は、デベロッパーモードの自動の再読み込みを止める(途中の状態で再読み込みしないように)
//   - ダウンロードと書き込みの一時的な失敗は、少し待って自動でやり直す(書き込みは失敗したファイルから)。
//     書き込みの途中でウィンドウを閉じようとしたら確かめる
//   - 書き込む前に、設定とデータを拡張機能の中(museUpdateBackup)とフォルダ(muse-helper-backup.json)に写す(common.js の「更新の前後のバックアップ」)
//   - 新しい版にないファイルは消さない(利用者が置いたファイルを消さないように。古いファイルが残っても動きには影響しない)
// - ?tag=v0.9.1(開発版は main のコミット ID)で開くと、その版に更新する(書き込みの許可が残っていれば、すぐに始める)。tag がなければフォルダの設定だけ
(() => {
  'use strict';
  const M = MuseHelper;
  const $ = (id) => document.getElementById(id);
  const tag = new URLSearchParams(location.search).get('tag') || '';
  const label = M.refLabel(tag); // 表示用
  const DB = 'muse-helper-updater', STORE = 'kv', HANDLE = 'folder';

  // ---------- IndexedDB(フォルダの handle は chrome.storage に入れられないので) ----------
  function db() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function idb(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req && req.result);
      t.onerror = () => reject(t.error);
    });
  }
  const loadHandle = () => idb('readonly', (s) => s.get(HANDLE)).catch(() => null);
  const saveHandle = (h) => idb('readwrite', (s) => s.put(h, HANDLE));
  const clearHandle = () => idb('readwrite', (s) => s.delete(HANDLE));

  // ---------- 表示 ----------
  let handle = null;
  let busy = false;
  let stale = false; // 開いたときの tag が今の版より新しくない
  function status(text, cls) {
    const s = $('status');
    s.textContent = text;
    s.className = cls || '';
  }
  function progress(v) {
    const p = $('progress');
    p.hidden = v == null;
    if (v != null) p.value = v;
  }
  function render() {
    $('folder').textContent = handle ? handle.name : '未設定';
    $('forget').hidden = !handle || busy;
    $('pick').disabled = busy;
    $('pick').textContent = handle ? 'フォルダを選び直す' : 'フォルダを選ぶ';
    $('update').hidden = !tag || !handle || stale;
    $('update').disabled = busy;
    $('update').textContent = `${label} に更新する`;
    // 更新するときにフォルダが未設定なら、フォルダを選ばずに zip で更新する方法も示す
    $('alt').hidden = !tag || !!handle || stale;
  }

  // ---------- フォルダの確認 ----------
  async function readText(dir, name) {
    try { return await (await (await dir.getFileHandle(name)).getFile()).text(); } catch (e) { return null; }
  }
  async function exists(dir, name) {
    try { await dir.getDirectoryHandle(name); return true; } catch (e) {}
    try { await dir.getFileHandle(name); return true; } catch (e) {}
    return false;
  }
  // 今動いている Muse Helper のフォルダか。問題があれば理由を返す
  async function checkFolder(dir) {
    const text = await readText(dir, 'manifest.json');
    if (text == null) return 'このフォルダには manifest.json がありません。Muse Helper をインストールしたフォルダを選んでください。';
    let name = '';
    try { name = JSON.parse(text).name; } catch (e) {}
    if (name !== 'Muse Helper') return 'このフォルダは Muse Helper のフォルダではありません。';
    if (await exists(dir, '.git')) return 'このフォルダは git で管理されています。git pull で更新してください(自動更新は git と混ざるため使えません)。';
    const running = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).text();
    if (text !== running) return 'このフォルダは、今動いている Muse Helper とは別のフォルダのようです(manifest.json の中身が違います)。chrome://extensions で読み込んだフォルダを選んでください。';
    return '';
  }

  async function permitted(h, ask) {
    const opts = { mode: 'readwrite' };
    if ((await h.queryPermission(opts)) === 'granted') return true;
    return ask && (await h.requestPermission(opts)) === 'granted';
  }

  async function pick() {
    let dir;
    try {
      dir = await window.showDirectoryPicker({ id: 'muse-helper', mode: 'readwrite' });
    } catch (e) {
      return; // 取り消した
    }
    const bad = await checkFolder(dir);
    if (bad) { status(bad, 'bad'); return; }
    handle = dir;
    await saveHandle(dir);
    try { await chrome.storage.local.set({ [M.UPDATER_KEY]: { folder: dir.name, at: Date.now() } }); } catch (e) {}
    status(tag ? `「${dir.name}」に展開します。` : `「${dir.name}」を設定しました。次からは、新しい版があるときにバッジや設定画面のボタンを押すだけで更新できます。`, 'good');
    render();
  }

  async function forget() {
    handle = null;
    await clearHandle();
    try { await chrome.storage.local.remove(M.UPDATER_KEY); } catch (e) {}
    status('フォルダの設定を解除しました。新しい版は zip のダウンロードで更新できます。');
    render();
  }

  // ---------- zip の展開(DecompressionStream を使う。zip64 は使わない大きさなので扱わない) ----------
  async function inflate(raw) {
    const s = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function unzip(buf) {
    const v = new DataView(buf), u8 = new Uint8Array(buf);
    let end = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
      if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) throw new Error('zip の形式が正しくありません');
    const count = v.getUint16(end + 10, true);
    let p = v.getUint32(end + 16, true);
    const dec = new TextDecoder();
    const files = [];
    for (let k = 0; k < count; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('zip の形式が正しくありません');
      const method = v.getUint16(p + 10, true);
      const csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true);
      const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
      const off = v.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + xlen + clen;
      if (name.endsWith('/')) continue; // フォルダ
      if (v.getUint32(off, true) !== 0x04034b50) throw new Error('zip の形式が正しくありません');
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      const raw = u8.subarray(start, start + csize);
      let data;
      if (method === 0) data = raw.slice();
      else if (method === 8) data = await inflate(raw);
      else throw new Error(`対応していない圧縮方式です(${name})`);
      if (data.length !== usize) throw new Error(`展開に失敗しました(${name})`);
      files.push({ name, data });
    }
    return files;
  }

  // GitHub の zip は「muse-helper-0.9.1/…」の1つのフォルダに入っているので、それを外す。おかしなパスは受け付けない
  function strip(files) {
    const top = files.length && files[0].name.split('/')[0];
    return files.map((f) => {
      if (!f.name.startsWith(top + '/')) throw new Error('zip の中身が想定と違います');
      const path = f.name.slice(top.length + 1);
      const parts = path.split('/');
      if (!path || path.includes('\\') || parts.some((s) => !s || s === '.' || s === '..')) throw new Error(`zip の中のパスが正しくありません(${f.name})`);
      return { path, parts, data: f.data };
    });
  }

  async function writeFile(root, parts, data) {
    let d = root;
    for (const s of parts.slice(0, -1)) d = await d.getDirectoryHandle(s, { create: true });
    const w = await (await d.getFileHandle(parts[parts.length - 1], { create: true })).createWritable();
    await w.write(data);
    await w.close(); // 書き終えたときに置き換わる(途中の中身にはならない)
  }

  const send = (msg) => new Promise((resolve) => {
    try { chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; resolve(r); }); } catch (e) { resolve(null); }
  });

  // ---------- やり直し ----------
  // 一時的な失敗(通信の切断・同期フォルダの一時的なロックなど)は、少し待ってやり直す。
  // やり直しても同じ結果になる失敗(許可がない・空き容量がない・見つからない)は、すぐにあきらめる
  const TRIES = 3; // 1回目 + やり直し2回
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  class Permanent extends Error {}
  const permanent = (e) => e instanceof Permanent || ['NotAllowedError', 'SecurityError', 'QuotaExceededError', 'NotFoundError', 'TypeMismatchError'].includes(e && e.name);
  async function retry(what, fn) {
    for (let i = 1; ; i++) {
      try { return await fn(); } catch (e) {
        if (i >= TRIES || permanent(e)) throw e;
        status(`${what}に失敗したので、やり直しています…(${i}回目。${(e && e.message) || e})`);
        await sleep(1500 * i);
      }
    }
  }

  // 書き込みの途中でウィンドウを閉じようとしたら確かめる(閉じると新旧のファイルが混ざったままになる)
  let writing = false;
  addEventListener('beforeunload', (e) => { if (writing) { e.preventDefault(); e.returnValue = ''; } });

  async function run(ask) {
    if (busy || !handle || !tag) return;
    busy = true;
    render();
    writing = false;
    try {
      if (!(await permitted(handle, ask))) {
        status('フォルダへの書き込みが許可されませんでした。「更新する」を押して許可してください。', 'bad');
        return;
      }
      const bad = await checkFolder(handle);
      if (bad) { status(bad, 'bad'); return; }

      status(`${label} をダウンロードしています…`);
      progress(0);
      // 通信の失敗と、サーバー側の一時的な失敗(5xx・429)はやり直す。見つからない(404 など)はやり直さない
      const buf = await retry('ダウンロード', async () => {
        const r = await fetch(M.codeloadUrl(tag), { cache: 'no-store' });
        if (!r.ok) {
          const E = r.status >= 500 || r.status === 429 ? Error : Permanent;
          throw new E(`ダウンロードできませんでした(HTTP ${r.status})`);
        }
        return r.arrayBuffer();
      });

      status('展開しています…');
      const files = strip(await unzip(buf));
      const mf = files.find((f) => f.path === 'manifest.json');
      let next = null;
      try { next = JSON.parse(new TextDecoder().decode(mf.data)); } catch (e) {}
      if (!next || next.name !== 'Muse Helper') throw new Error('ダウンロードした zip は Muse Helper ではありません');
      if (M.isCommit(tag)) {
        if (M.isNewer(M.version(), next.version)) throw new Error(`ダウンロードした開発版(v${next.version})は、今の版より古いものです`);
      } else if (next.version !== tag.replace(/^v/i, '')) throw new Error(`ダウンロードした zip の版(${next.version})が ${tag} と違います`);

      // 更新の前に、設定とデータを写す(拡張機能の中と、フォルダの muse-helper-backup.json)。
      // フォルダのファイルは、拡張機能を削除して入れ直したときに戻すためのもの。書けなくても更新は続ける
      let backupNote = '';
      try {
        const data = await M.snapshotForUpdate();
        await writeFile(handle, [M.BACKUP_FILE], new TextEncoder().encode(M.backupJson(data)));
      } catch (e) {
        backupNote = `(設定とデータのバックアップをフォルダに書き込めませんでした: ${(e && e.message) || e})`;
      }

      // 書き込み(build.json と manifest.json は最後。途中で失敗したときに、新しい版が入ったと判断されないように)
      writing = true;
      await send({ type: 'museUpdating', on: true });
      let marked = Date.now();
      const bf = files.filter((f) => f.path === 'build.json');
      const order = files.filter((f) => f !== mf && !bf.includes(f)).concat(bf, mf);
      for (let i = 0; i < order.length; i++) {
        status(`書き込んでいます… ${i + 1} / ${order.length}`);
        progress((i + 1) / order.length);
        // 失敗したファイルは、そのファイルから書き直す(書き終えたファイルはそのまま)
        await retry(`「${order[i].path}」の書き込み`, async () => {
          if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
            throw new Permanent('フォルダへの書き込みの許可がなくなりました');
          }
          await writeFile(handle, order[i].parts, order[i].data);
        });
        // やり直しで長くかかっても、自動の再読み込みを止めたままにする(museUpdating は2分で切れる)
        if (Date.now() - marked > 30000) { marked = Date.now(); await send({ type: 'museUpdating', on: true }); }
      }
      status(`${label} に更新しました。再読み込みしています…${backupNote}`, 'good');
      // 再読み込みすると、このページは閉じ、muse.ai のタブは読み込み直されて変更点が表示される
      await send({ type: 'museUpdating', on: false });
      writing = false;
      setTimeout(() => send({ type: 'museReloadSelf', by: 'update' }), 400);
    } catch (e) {
      status(`更新できませんでした: ${(e && e.message) || e}` +
        (writing ? '(一部のファイルだけ新しくなっている可能性があります。原因を取り除いてから、もう一度「更新する」を押してください)' : ''), 'bad');
      progress(null);
      if (writing) send({ type: 'museUpdating', on: false });
      writing = false;
    } finally {
      busy = false;
      render();
    }
  }

  // ---------- 開いたとき ----------
  $('pick').addEventListener('click', pick);
  $('forget').addEventListener('click', forget);
  $('update').addEventListener('click', () => run(true));
  $('close').addEventListener('click', () => window.close());

  (async () => {
    const cur = M.version();
    if (tag) $('zip').href = M.zipUrl(tag);
    if (tag) {
      $('title').textContent = `Muse Helper を ${label} に更新`;
      $('lead').textContent = `現在の版は v${cur} です。zip をダウンロードしてフォルダに展開し、自動で再読み込みします。`;
    } else {
      $('title').textContent = '自動更新の設定';
      $('lead').textContent = 'インストールしたフォルダを選んでおくと、新しい版があるときにボタンを押すだけで、zip のダウンロード・展開・再読み込みまで自動で行います。';
    }
    handle = await loadHandle();
    render();
    if (!handle) {
      if (tag) status('まず、Muse Helper をインストールしたフォルダを選んでください。一度選んでおくと、次からはバッジや設定画面のボタンを押すだけで更新できます。');
      return;
    }
    if (M.isCommit(tag)) {
      const b = await fetch(chrome.runtime.getURL('build.json'), { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
      if (b && b.commit === tag) { stale = true; render(); status(`${label} はすでに入っています。`); return; }
    } else if (tag && !M.isNewer(tag, cur)) { stale = true; render(); status(`${tag} は今の版(v${cur})より新しくありません。`); return; }
    // 書き込みの許可が残っていれば、すぐに始める(残っていなければ「更新する」を押して許可してもらう)
    if (tag && (await permitted(handle, false))) run(false);
    else if (tag) status('「更新する」を押すと、フォルダへの書き込みの許可を確認してから更新します。');
  })();
})();
