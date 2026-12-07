// 引用して返信(isolated world)。
// - 会話のメッセージの一部を選ぶと、選んだ範囲のそばに「引用」ボタンを出す
// - 押すと、選んだ文章を Markdown の引用(各行の頭に「> 」)にして、入力欄のカーソルの位置に入れる
//   (前に文字があれば改行を挟み、後ろに空の行を1つ入れて、続けて書けるようにする)
// - 入れるのは M.insertText(元に戻す(Ctrl+Z / ⌘Z)が効き、Muse にも入力として伝わる)。送信はしない
MuseHelper.feature('quote', () => {
  'use strict';
  const M = MuseHelper;
  const ID = 'muse-helper-quote';
  let btn = null, picked = '';

  // 選んだ文章を引用の形に(前後の空行は除き、途中の空行は「>」だけの行にする)
  function quoteOf(text) {
    const lines = text.replace(/\r\n?/g, '\n').replace(/ /g, ' ').split('\n').map((l) => l.trimEnd());
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    const out = [];
    for (const l of lines) {
      if (!l.trim() && out.length && out[out.length - 1] === '>') continue; // 空行は続けない
      out.push(l.trim() ? `> ${l}` : '>');
    }
    return out.join('\n');
  }

  function build() {
    btn = document.createElement('button');
    btn.id = ID;
    btn.type = 'button';
    btn.className = 'muse-helper-surface';
    btn.title = '選んだ文章を入力欄に引用します';
    btn.style.cssText = 'position:fixed;z-index:2147483000;display:none;align-items:center;gap:4px;padding:4px 10px;' +
      'border:1px solid;border-radius:999px;font:12px/1.4 ' + M.FONT + ';cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.18);';
    // 引用符のアイコン
    btn.append(M.icon('M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6', { size: 13 }), document.createTextNode('引用'));
    // 押しても選択が外れないように
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      const text = picked;
      hide();
      if (text) insert(text);
    });
    document.body.appendChild(btn);
  }
  function hide() {
    if (btn) btn.style.display = 'none';
    picked = '';
  }

  // 選んでいる範囲が1つのメッセージの中にあれば、その文章と範囲の位置
  function selected() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const e = node.nodeType === 1 ? node : node.parentElement;
    if (!e || !e.closest('[data-message-id]')) return null; // 自分のメッセージの Markdown 表示(own-markdown.js)の中も選べる
    const text = sel.toString();
    if (!text.trim()) return null;
    const rects = [...range.getClientRects()].filter((r) => r.width || r.height);
    return rects.length ? { text, rect: rects[rects.length - 1], first: rects[0] } : null;
  }

  function update() {
    const s = selected();
    if (!s || !M.chatInput()) return hide();
    if (!btn) build();
    picked = s.text;
    btn.style.display = 'inline-flex';
    // 選んだ範囲の最後の行の下に。画面の下にはみ出すなら、最初の行の上に
    const w = btn.offsetWidth, h = btn.offsetHeight;
    let top = s.rect.bottom + 6;
    if (top + h > innerHeight - 8) top = Math.max(8, s.first.top - h - 6);
    const left = Math.min(Math.max(8, s.rect.right - w), innerWidth - w - 8);
    btn.style.left = `${left}px`;
    btn.style.top = `${top}px`;
  }

  function insert(text) {
    const t = M.chatInput();
    if (!t) return;
    const q = quoteOf(text);
    if (!q) return;
    t.focus();
    const before = t.value.slice(0, t.selectionStart);
    const after = t.value.slice(t.selectionEnd);
    const lead = !before ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const tail = after.startsWith('\n') ? '\n' : '\n\n';
    M.insertText(t, `${lead}${q}${tail}`);
    getSelection().removeAllRanges();
  }

  // 選び終わったとき(マウスを離した・キーで選んだ)に出す。選んでいる途中は出さない
  let timer = 0;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (M.alive()) update(); }, 120); };
  document.addEventListener('mouseup', later, true);
  document.addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift') later(); }, true);
  document.addEventListener('selectionchange', () => { if (btn && btn.style.display !== 'none' && !selected()) hide(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); }, true);
  // スクロールすると位置がずれるので合わせ直す
  document.addEventListener('scroll', () => { if (btn && btn.style.display !== 'none') update(); }, true);

  M.quote = { quoteOf }; // 調査・テスト用
});
