// 更新の前後のバックアップの確認(isolated world)。common.js の「更新の前後のバックアップ」と background.js の onInstalled が
// museUpdateRestore に残した結果を、muse.ai を開いたときに左下のパネルで知らせる。
// - 更新でなくなっていた項目を自動で戻したとき: 何を戻したかを知らせる(「OK」で閉じる)
// - 更新の前と中身が変わった項目があるとき: 一覧を見せ、「更新前に戻す」を押したときだけ戻す(「このままにする」で閉じる)
// - 入れ直したあと、フォルダに自動更新のバックアップ(muse-helper-backup.json)があったとき: 「戻す」を押したときだけ戻す
// どれかを押したら museUpdateRestore を消す(ほかのタブのパネルも閉じる)。機能のオン/オフでは止めない(データを守るため)
(() => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.UPDATE_RESTORE_KEY, BACKUP = M.UPDATE_BACKUP_KEY;
  const ID = 'muse-helper-restore';

  const style = document.createElement('style');
  style.textContent = `
    #${ID} { position: fixed; left: 88px; bottom: 96px; z-index: 2147482995; width: min(380px, calc(100vw - 32px)); box-sizing: border-box;
      padding: 14px 16px; font: 13px/1.5 ${M.FONT}; color: #1a1a19; background: #fff; border: 1px solid rgba(0,0,0,.1);
      border-radius: 14px; box-shadow: 0 8px 28px rgba(0,0,0,.22); pointer-events: auto; }
    html.dark #${ID} { color: #f0efec; background: #262624; border-color: rgba(255,255,255,.1); }
    #${ID} > .muse-helper-titlebar { top: -14px; margin: -14px -16px 12px; }
    #${ID} .rs-title { font-weight: 600; font-size: 14px; margin-bottom: 4px; }
    #${ID} .rs-sub { opacity: .75; font-size: 12px; }
    #${ID} .rs-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
    #${ID} button { all: unset; box-sizing: border-box; cursor: pointer; }
    #${ID} button:focus-visible { outline: 2px solid #2a78d6; outline-offset: 2px; }
    #${ID} .rs-btn { padding: 5px 12px; border-radius: 8px; font-weight: 600; background: rgba(128,128,128,.16); }
    #${ID} .rs-btn:hover { background: rgba(128,128,128,.26); }
    #${ID} .rs-btn.primary { color: #fff; background: #2a78d6; }
    #${ID} .rs-btn.primary:hover { background: #1f68c2; }`;
  document.documentElement.appendChild(style);

  const panel = () => document.getElementById(ID);
  const hide = () => { const p = panel(); if (p) p.remove(); };
  const titleBar = () => M.titleBar('Muse Helper のバックアップ', hide, false); // 選ばずに閉じたときは、次にページを開いたときにまた聞く
  const clear = () => { try { chrome.storage.local.remove(KEY); } catch (e) {} };
  const fmt = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

  function button(cls, text, fn) {
    const b = M.el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }

  // 戻したあと: このタブを読み込み直すと反映される(入力中の文章は content.js が預けて戻す)
  function done(p, text) {
    p.textContent = '';
    p.dataset.done = '1';
    p.appendChild(titleBar());
    p.appendChild(M.el('div', 'rs-title', text));
    p.appendChild(M.el('div', 'rs-sub', 'ページを再読み込みすると反映されます。ほかの muse.ai のタブも再読み込みしてください。'));
    const bar = M.el('div', 'rs-bar');
    bar.append(button('rs-btn primary', '再読み込み', () => location.reload()), button('rs-btn', '閉じる', hide));
    p.appendChild(bar);
  }

  async function restore(p, keys, text) {
    const snap = await new Promise((r) => { try { chrome.storage.local.get(BACKUP, (v) => r(v && v[BACKUP])); } catch (e) { r(null); } });
    if (!snap || !snap.data) { p.querySelector('.rs-sub').textContent = 'バックアップが見つからないため、戻せませんでした。'; return; }
    const back = {};
    for (const k of keys) if (k in snap.data && M.backupKey(k)) back[k] = snap.data[k];
    try { await chrome.storage.local.set(back); } catch (e) { p.querySelector('.rs-sub').textContent = `戻せませんでした: ${(e && e.message) || e}`; return; }
    clear();
    done(p, text);
  }

  function show(r) {
    hide();
    if (!r || !r.to || r.to !== M.version()) return; // まだ古い版で動いている(再読み込み待ち)
    const restored = r.restored || [], changed = r.changed || [];
    if (!restored.length && !changed.length) return;
    const p = M.el('div');
    p.id = ID;
    p.lang = 'ja';
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', 'Muse Helper のバックアップ');
    p.appendChild(titleBar());
    const bar = M.el('div', 'rs-bar');
    if (r.install) {
      p.appendChild(M.el('div', 'rs-title', '以前の設定とデータのバックアップがあります'));
      p.appendChild(M.el('div', 'rs-sub',
        `インストールしたフォルダに、自動更新のときに保存したバックアップ(${r.from ? `v${r.from}、` : ''}${fmt(r.at)}ごろ)がありました。` +
        `戻すと、${M.describeKeys(changed)} がバックアップの内容になります。`));
      bar.append(button('rs-btn primary', '戻す', () => restore(p, changed, 'バックアップから戻しました')),
        button('rs-btn', 'このままにする', () => { clear(); hide(); }));
    } else if (changed.length) {
      p.appendChild(M.el('div', 'rs-title', `v${r.to} への更新の前と中身が違う項目があります`));
      p.appendChild(M.el('div', 'rs-sub',
        (restored.length ? `更新でなくなっていた ${M.describeKeys(restored)} は、自動で戻しました。` : '') +
        `${M.describeKeys(changed)} の中身が更新の前と違います。新しい版で変わった可能性もあります。更新の前の内容に戻しますか?`));
      bar.append(button('rs-btn primary', '更新前に戻す', () => restore(p, changed, '更新の前の内容に戻しました')),
        button('rs-btn', 'このままにする', () => { clear(); hide(); }));
    } else {
      p.appendChild(M.el('div', 'rs-title', '更新でなくなっていた項目を戻しました'));
      p.appendChild(M.el('div', 'rs-sub', `v${r.to} への更新のあと、${M.describeKeys(restored)} がなくなっていたので、更新の前に保存したバックアップから戻しました。`));
      bar.append(button('rs-btn primary', 'OK', () => { clear(); hide(); }));
    }
    p.appendChild(bar);
    document.body.appendChild(p);
  }

  try {
    chrome.storage.local.get(KEY, (v) => show(v && v[KEY]));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[KEY]) return;
      const v = changes[KEY].newValue;
      // ほかのタブで押して消えたら閉じる(このタブで「戻しました」を出しているときはそのまま)
      if (!v) { const p = panel(); if (p && !p.dataset.done) hide(); return; }
      show(v);
    });
  } catch (e) {}
})();
