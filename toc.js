// 自分の質問の目次(isolated world)。開いている会話の、自分が送ったメッセージの冒頭を並べたパネル。
// - 開き方: Alt+O(設定で変更可)/ コマンドパレットの「自分の質問の目次を開く」
// - 項目を押すと、そのメッセージへ移動する(M.scrollToMessage)。今見えているメッセージの項目に印を付ける
// - Muse が読み込んでいるメッセージだけを並べる(古いメッセージは、会話を上へスクロールして読み込むと増える)
// - 会話を切り替えたり、メッセージが増えたりしたら、開いたまま並べ直す
MuseHelper.feature('toc', () => {
  'use strict';
  const M = MuseHelper;
  const PANEL = 'muse-helper-toc';
  const el = M.el;
  let query = '';

  const style = document.createElement('style');
  style.textContent = `
    #${PANEL} { position: fixed; top: 64px; right: 16px; z-index: 2147483000; width: min(360px, calc(100vw - 32px));
      max-height: min(70vh, 640px); display: flex; flex-direction: column; box-sizing: border-box;
      font: 13px/1.45 ${M.FONT}; color: #1a1a19; background: #fff; border: 1px solid rgba(0,0,0,.1);
      border-radius: 14px; box-shadow: 0 8px 32px rgba(0,0,0,.18); pointer-events: auto; }
    html.dark #${PANEL} { color: #f0efec; background: #262624; border-color: rgba(255,255,255,.1); }
    #${PANEL} button { all: unset; box-sizing: border-box; cursor: pointer; }
    #${PANEL} button:focus-visible { outline: 2px solid #2a78d6; outline-offset: -2px; }
    #${PANEL} .toc-tools { padding: 10px 10px 8px 14px; }
    #${PANEL} .toc-q { all: unset; box-sizing: border-box; width: 100%; padding: 4px 8px; font-size: 12px;
      border: 1px solid rgba(128,128,128,.4); border-radius: 6px; }
    #${PANEL} .toc-q:focus { border-color: #2a78d6; }
    #${PANEL} .toc-body { overflow-y: auto; padding: 0 6px 6px; }
    #${PANEL} .toc-empty, #${PANEL} .toc-note { padding: 4px 8px 8px; font-size: 12px; opacity: .65; }
    #${PANEL} .toc-note { font-size: 11px; padding: 6px 14px 10px; border-top: 1px solid rgba(128,128,128,.2); }
    #${PANEL} .toc-item { display: flex; gap: 8px; width: 100%; padding: 6px 8px; border-radius: 8px; border-left: 3px solid transparent; }
    #${PANEL} .toc-item:hover { background: rgba(128,128,128,.12); }
    #${PANEL} .toc-item.toc-here { border-left-color: #2a78d6; background: rgba(42,120,214,.08); }
    #${PANEL} .toc-no { flex: none; min-width: 1.6em; font-size: 11px; opacity: .55; text-align: right; padding-top: 1px; font-variant-numeric: tabular-nums; }
    #${PANEL} .toc-main { flex: 1; min-width: 0; }
    #${PANEL} .toc-text { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
    #${PANEL} .toc-meta { font-size: 11px; opacity: .6; }
  `;
  document.documentElement.appendChild(style);

  const panel = () => document.getElementById(PANEL);

  function open() {
    if (panel()) { M.unfold(panel()); M.raise(panel()); return render(); }
    const p = el('div');
    p.id = PANEL;
    p.lang = 'ja';
    p.setAttribute('role', 'region');
    p.setAttribute('aria-label', '自分の質問の目次');
    const head = M.titleBar('自分の質問', hide);
    head.firstChild.className = 'toc-title';
    const tools = el('div', 'toc-tools');
    const q = el('input', 'toc-q');
    q.type = 'search';
    q.placeholder = '本文で絞り込み';
    q.setAttribute('aria-label', '自分の質問を絞り込む');
    q.value = query;
    q.addEventListener('input', () => { query = q.value; render(); });
    tools.appendChild(q);
    p.append(head, tools, el('div', 'toc-body'),
      el('div', 'toc-note', '読み込まれているメッセージだけを表示します。古い質問は、会話を上へスクロールすると読み込まれます。'));
    document.body.appendChild(p);
    M.avoidBadge(p);
    render();
    q.focus();
  }
  function hide() {
    const p = panel();
    if (p) p.remove();
  }
  const toggle = () => (panel() && !M.unfold(panel()) ? hide() : open());

  // 自分のメッセージ [{ el, id, at, text }]
  function questions() {
    return M.messages().filter((m) => m.user).map((m) => ({ ...m, text: M.messageText(m.el) }));
  }

  // 今読んでいるところの質問: 画面の上から4割より上で始まる、最後の自分のメッセージ
  // (どれもそれより下なら、一番上の質問)
  function current(list) {
    let here = null, first = null;
    for (const m of list) {
      const r = m.el.getBoundingClientRect();
      if (!r.height) continue;
      if (!first) first = m.id;
      if (r.top <= innerHeight * 0.4) here = m.id;
    }
    return here || first;
  }

  let lastKey = '';
  function render(force = true) {
    const p = panel();
    if (!p) return;
    const list = questions();
    const key = `${M.fmt12()}|${location.pathname}|${query}|${list.map((m) => `${m.id}:${m.text.length}`).join(',')}`;
    if (!force && key === lastKey) return mark(p, list);
    lastKey = key;
    p.querySelector('.toc-title').textContent = `自分の質問(${list.length}件)`;
    const body = p.querySelector('.toc-body');
    const here = body.contains(document.activeElement) ? document.activeElement.dataset.id : null; // キーボードで選んでいた項目
    body.textContent = '';
    if (!list.length) {
      body.appendChild(el('div', 'toc-empty', M.isThreadPath(location.pathname) || location.pathname === '/'
        ? 'この会話で読み込まれている自分のメッセージはありません。' : '会話を開くと、自分の質問を並べます。'));
      return;
    }
    const q = query.trim().toLowerCase();
    let shown = 0;
    list.forEach((m, i) => {
      if (q && !m.text.toLowerCase().includes(q)) return;
      const b = el('button', 'toc-item');
      b.type = 'button';
      b.dataset.id = m.id;
      b.title = 'このメッセージへ移動します';
      const main = el('div', 'toc-main');
      main.append(el('div', 'toc-text', m.text.length > 200 ? `${m.text.slice(0, 200)}…` : m.text || '(文字なし)'));
      if (m.at != null) main.append(el('div', 'toc-meta', `${M.fullDate(m.at, M.fmt12())}・${M.charCount(m.text.replace(/\s+/g, '')).toLocaleString()}文字`));
      b.append(el('div', 'toc-no', String(i + 1)), main);
      b.addEventListener('click', () => {
        const target = M.findMessage(m.id);
        if (target) M.scrollToMessage(target, 'start');
      });
      body.appendChild(b);
      shown++;
    });
    if (!shown) body.appendChild(el('div', 'toc-empty', '一致する質問はありません。'));
    const again = here && [...body.querySelectorAll('.toc-item')].find((b) => b.dataset.id === here);
    if (again) again.focus({ preventScroll: true });
    mark(p, list);
  }
  function mark(p, list) {
    const here = current(list);
    p.querySelectorAll('.toc-item').forEach((b) => b.classList.toggle('toc-here', b.dataset.id === here));
  }

  // 開いている間は、会話の変化(メッセージの追加・会話の切り替え)とスクロールに合わせる
  let timer = 0;
  new MutationObserver(() => {
    if (!panel() || timer) return;
    timer = setTimeout(() => { timer = 0; if (M.alive()) render(false); }, 500);
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  // 時刻の表記を変えたとき(content.js が <html> の data-muse-ts-format を変える)
  new MutationObserver(() => { if (panel() && M.alive()) render(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-muse-ts-format'] });
  let scrollTimer = 0;
  document.addEventListener('scroll', () => {
    const p = panel();
    if (!p || scrollTimer) return;
    scrollTimer = setTimeout(() => { scrollTimer = 0; if (panel()) mark(panel(), M.messages().filter((m) => m.user)); }, 150);
  }, true);

  M.toc = { open, hide, toggle };
});
