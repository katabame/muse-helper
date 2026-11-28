// 更新後の変更点(isolated world)。
// - 新しい版にしたあと(background.js が { from, to } を museWhatsNew に残す)、最初に muse.ai を開いたときに、
//   その間の版のリリースノート(GitHub Releases)をパネルで表示する。閉じたら消す(ほかのタブのパネルも閉じる)
// - 設定画面の「アップデート」の「この版の変更点」からも開ける(MuseHelper.whatsNew.show())
// - リリースノートの Markdown は、見出し・箇条書き・段落と、**太字**・`コード`・[リンク](https://…) だけを表示する。
//   「更新方法」の節は、もう更新したあとなので出さない
(() => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.WHATS_NEW_KEY;
  const PANEL = 'muse-helper-whatsnew';
  const el = M.el;

  const style = document.createElement('style');
  style.textContent = `
    #${PANEL} { position: fixed; top: 64px; left: 50%; transform: translateX(-50%); z-index: 2147483000;
      width: min(520px, calc(100vw - 32px)); max-height: min(75vh, 720px); display: flex; flex-direction: column; box-sizing: border-box;
      font: 13px/1.6 ${M.FONT}; color: #1a1a19; background: #fff; border: 1px solid rgba(0,0,0,.1);
      border-radius: 14px; box-shadow: 0 8px 32px rgba(0,0,0,.18); pointer-events: auto; }
    html.dark #${PANEL} { color: #f0efec; background: #262624; border-color: rgba(255,255,255,.1); }
    #${PANEL} button { all: unset; box-sizing: border-box; cursor: pointer; }
    #${PANEL} button:focus-visible, #${PANEL} a:focus-visible { outline: 2px solid #2a78d6; outline-offset: 2px; }
    #${PANEL} .wn-head { display: flex; align-items: center; gap: 8px; padding: 12px 10px 6px 18px; font-size: 15px; font-weight: 600; }
    #${PANEL} .wn-head span { flex: 1; }
    #${PANEL} .wn-close { width: 28px; height: 28px; display: grid; place-items: center; border-radius: 6px; opacity: .6; }
    #${PANEL} .wn-close:hover { opacity: 1; background: rgba(128,128,128,.15); }
    #${PANEL} .wn-body { overflow-y: auto; overscroll-behavior: contain; min-height: 0; padding: 0 18px 8px; }
    #${PANEL} .wn-ver { display: flex; align-items: baseline; gap: 8px; margin: 12px 0 2px; font-size: 14px; font-weight: 600; }
    #${PANEL} .wn-ver small { font-size: 11px; font-weight: 400; opacity: .6; }
    #${PANEL} .wn-h { margin: 8px 0 2px; font-size: 12px; font-weight: 600; opacity: .75; }
    #${PANEL} ul { margin: 0; padding-left: 1.3em; list-style: disc; }
    #${PANEL} li { margin: 2px 0; display: list-item; }
    #${PANEL} li.wn-sub { margin-left: 1.2em; list-style: circle; }
    #${PANEL} p { margin: 4px 0; }
    #${PANEL} code { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; padding: 0 4px; border-radius: 4px; background: rgba(128,128,128,.15); }
    #${PANEL} a { color: #2a78d6; }
    #${PANEL} .wn-msg { padding: 8px 0; opacity: .75; }
    #${PANEL} .wn-foot { display: flex; align-items: center; gap: 12px; padding: 8px 12px 12px 18px; border-top: 1px solid rgba(128,128,128,.18); }
    #${PANEL} .wn-foot a { flex: 1; font-size: 12px; }
    #${PANEL} .wn-ok { padding: 6px 16px; border-radius: 8px; font-weight: 600; color: #fff; background: #2a78d6; }
    #${PANEL} .wn-ok:hover { background: #1f66bd; }`;
  document.documentElement.appendChild(style);

  let pending = null; // 自動で開いたときの { from, to }(閉じたら消す)

  // **太字**・`コード`・[リンク](https://…) を要素にして box に足す(ほかは文字のまま)
  function inline(box, text) {
    const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
    let i = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > i) box.append(text.slice(i, m.index));
      if (m[1] != null) box.appendChild(el('b', '', m[1]));
      else if (m[2] != null) box.appendChild(el('code', '', m[2]));
      else if (/^https:\/\//.test(m[4])) {
        const a = el('a', '', m[3]);
        a.href = m[4];
        a.target = '_blank';
        a.rel = 'noopener';
        box.appendChild(a);
      } else box.append(m[3]);
      i = re.lastIndex;
    }
    if (i < text.length) box.append(text.slice(i));
    return box;
  }

  // リリースノート(Markdown)を box に描く
  function renderNotes(box, body) {
    let skip = false, list = null;
    for (const raw of String(body || '').replace(/\r/g, '').split('\n')) {
      const line = raw.trimEnd();
      const h = /^(#{1,6})\s+(.*)$/.exec(line.trim());
      if (h) {
        list = null;
        const t = h[2].trim();
        if (h[1].length <= 2) {
          // 大きな見出し: 「更新方法」は飛ばす。「変更点」は版の見出しと重なるので出さない
          skip = /更新方法/.test(t);
          if (!skip && !/^変更点$/.test(t)) box.appendChild(inline(el('div', 'wn-h'), t));
        } else if (!skip) box.appendChild(inline(el('div', 'wn-h'), t));
        continue;
      }
      if (skip) continue;
      const li = /^(\s*)[-*+]\s+(.*)$/.exec(line);
      if (li) {
        if (!list) list = box.appendChild(el('ul'));
        list.appendChild(inline(el('li', li[1].length >= 2 ? 'wn-sub' : ''), li[2]));
        continue;
      }
      list = null;
      if (line.trim()) box.appendChild(inline(el('p'), line.trim()));
    }
  }

  function hide(done) {
    const p = document.getElementById(PANEL);
    if (p) p.remove();
    // 自動で開いたものを閉じたら、見たことにする(ほかのタブのパネルも閉じる)
    if (done && pending) {
      pending = null;
      try { chrome.storage.local.remove(KEY); } catch (e) {}
    }
  }

  // from より新しく to 以下の版の変更点を表示する(from が空なら to の版だけ)
  function show(from, to) {
    hide(false);
    to = to || M.version();
    const panel = el('div');
    panel.id = PANEL;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Muse Helper の変更点');
    const head = el('div', 'wn-head');
    head.appendChild(el('span', '', from ? `Muse Helper を v${to} に更新しました` : `Muse Helper v${to} の変更点`));
    const close = el('button', 'wn-close');
    close.setAttribute('aria-label', '閉じる');
    close.appendChild(M.icon(M.ICON_CROSS));
    close.addEventListener('click', () => hide(true));
    head.appendChild(close);
    const body = el('div', 'wn-body');
    body.appendChild(el('div', 'wn-msg', '変更点を読み込んでいます…'));
    const foot = el('div', 'wn-foot');
    const link = el('a', '', 'GitHub のリリースページを開く');
    link.href = `https://github.com/${M.REPO}/releases`;
    link.target = '_blank';
    link.rel = 'noopener';
    const ok = el('button', 'wn-ok', '閉じる');
    ok.addEventListener('click', () => hide(true));
    foot.append(link, ok);
    panel.append(head, body, foot);
    // 設定画面(Radix のダイアログ)の上で開いたとき、パネルを押してもダイアログが閉じないように
    // (Radix は document の pointerdown(bubble)で「外を押した」と判断する)
    panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    // Muse はダイアログやメニューを開いている間、ページのスクロールを止める(document で wheel・touchmove を取り消す)。
    // パネルの中のスクロールまで止められないよう、パネルの外へは伝えない(スクロールそのものはブラウザーが行う)
    for (const t of ['wheel', 'touchmove']) panel.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); hide(true); }
    });
    document.body.appendChild(panel);

    const fill = (notes) => {
      if (!panel.isConnected) return;
      body.textContent = '';
      if (!notes || !notes.length) {
        body.appendChild(el('div', 'wn-msg', notes ? 'この版のリリースノートは見つかりませんでした。' : '変更点を読み込めませんでした(GitHub に接続できないか、回数の制限に達しています)。'));
        return;
      }
      for (const n of notes) {
        const v = el('div', 'wn-ver', n.tag);
        if (n.at) v.appendChild(el('small', '', new Date(n.at).toLocaleDateString('ja-JP')));
        body.appendChild(v);
        renderNotes(body, n.body);
      }
      if (notes.length === 1 && notes[0].url) link.href = notes[0].url;
    };
    try {
      chrome.runtime.sendMessage({ type: 'museReleaseNotes', from: from || null, to }, (res) => {
        void chrome.runtime.lastError;
        fill(res || null);
      });
    } catch (e) {
      fill(null);
    }
    ok.focus({ preventScroll: true });
  }

  M.whatsNew = { show: () => show(null, M.version()), hide: () => hide(false) };

  // 更新後に一度だけ自動で開く(「更新後の変更点の表示」をオフにしていなければ)
  M.feature('whatsnew', () => {
    const check = (v) => {
      if (!v || !v.to) return;
      if (v.to !== M.version()) return; // まだ古い版で動いている(再読み込み待ち)
      if (pending && pending.from === v.from && pending.to === v.to) return;
      pending = v;
      show(v.from, v.to);
    };
    try {
      chrome.storage.local.get(KEY, (v) => check(v && v[KEY]));
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes[KEY]) {
          const v = changes[KEY].newValue;
          if (!v && document.getElementById(PANEL) && pending) { pending = null; hide(false); }
          else check(v);
        }
      });
    } catch (e) {}
  });
})();
