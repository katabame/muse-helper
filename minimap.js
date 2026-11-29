// 会話のミニマップ(isolated world)。
// - 会話の右端に細い縦の帯を出し、読み込まれているメッセージの位置を印で示す(自分 / 相手 / ブックマーク)
// - 今見えている範囲を枠で示す。印を押すとそのメッセージへ、帯のほかの場所を押す(ドラッグする)とその位置へスクロールする
// - 位置は、メッセージの列のスクロール全体に対する割合。Muse のメッセージの列は下から積む(column-reverse)ので、
//   scrollTop は一番下で 0、上へ行くほど負になる。向きを見て計算する
// - 設定の「ミニマップ」(museMinimap)でオフにできる。チャット以外の画面(フィード・ライブラリなど)、画面が狭いとき(640px 未満)、
//   スクロールしないほど短い会話では出さない
MuseHelper.feature('minimap', () => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.MINIMAP_KEY;
  const BAR = 'muse-helper-minimap';
  const HIDE_SB = 'data-muse-minimap'; // ミニマップを出している間、メッセージの列に付けて Muse のスクロールバーを隠す

  let enabled = true;
  let marked = new Set(); // ブックマークしたメッセージの ID
  let bar = null, view = null;
  let scroller = null;
  let sig = '';
  let dragging = false;

  const style = document.createElement('style');
  style.textContent = `
    #${BAR} { position: fixed; z-index: 30; width: 10px; box-sizing: border-box; border-radius: 5px;
      background: rgba(128,128,128,.08); opacity: .75; cursor: pointer; touch-action: none; transition: opacity .15s; }
    #${BAR}:hover, #${BAR}.mm-drag { opacity: 1; }
    #${BAR} .mm-mark { position: absolute; left: 2px; right: 2px; min-height: 2px; border-radius: 1px; background: rgba(128,128,128,.55); }
    /* 自分のメッセージは、Muse の自分の吹き出しと同じ色(テーマに合わせて変わる --chat-user-bubble。なければ紫) */
    #${BAR} .mm-mark.mm-user { background: var(--chat-user-bubble, rgba(124,108,230,.85)); }
    #${BAR} .mm-mark.mm-bm { background: #f5a524; }
    #${BAR} .mm-mark:hover { left: -2px; right: -2px; }
    #${BAR} .mm-view { position: absolute; left: -2px; right: -2px; min-height: 6px; box-sizing: border-box; border-radius: 3px;
      border: 1px solid rgba(128,128,128,.6); background: rgba(128,128,128,.14); pointer-events: none; }
    [${HIDE_SB}] { scrollbar-width: none !important; }
    [${HIDE_SB}]::-webkit-scrollbar { display: none !important; }`;
  document.documentElement.appendChild(style);

  // Markdown の記号を外して、1行の文にする(Muse が記号のまま表示しているメッセージの説明用)。
  // Muse の部品を埋め込む印 [[hatch_widget:…]]・見出し・引用・区切り線・コードの囲みの記号は消し、箇条書きは「・」、**太字** などは中の文字、[文字](URL) は文字にする
  function plain(text) {
    return text
      .replace(/\[\[hatch_[\w-]+:[^\]]*\]\]/g, '') // Muse の部品(スペースのカードなど)を埋め込む印
      .replace(/^[ \t]*(```|~~~).*$/gm, '')
      .replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/gm, '') // 表の区切りの行
      .replace(/^[ \t]{0,3}([-*_])([ \t]*\1){2,}[ \t]*$/gm, '')
      .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/gm, '$1')
      .replace(/^[ \t]*(>[ \t]?)+/gm, '')
      .replace(/^[ \t]*[-*+][ \t]+(\[[ xX]\][ \t]+)?/gm, '・')
      .replace(/!?\[([^\]]*)\]\((?:[^()\s]|\([^()\s]*\))+\)/g, '$1')
      .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
      .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, '$1$2')
      .replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w])/g, '$1$2')
      .replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (m, f, c) => c.trim())
      .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (m, c) => c.split('|').map((x) => x.trim()).join(' / '))
      .replace(/\s+/g, ' ')
      .trim();
  }

  // メッセージの列(スクロールする要素)
  function findScroller() {
    const m = document.querySelector('[data-message-id]');
    return m ? M.scrollerOf(m) : null;
  }

  // スクロールの位置関係。top は、スクロールの中身の一番上が画面のどこにあるか
  function geo(s) {
    const r = s.getBoundingClientRect();
    const sh = s.scrollHeight, ch = s.clientHeight;
    const min = getComputedStyle(s).flexDirection === 'column-reverse' ? -(sh - ch) : 0;
    return { r, sh, ch, min, top: r.top - (s.scrollTop - min) };
  }

  // 帯の位置: 列の右端(スクロールバーの内側)、上は見出しの下、下は入力欄の上まで
  function place(s) {
    const r = s.getBoundingClientRect();
    const comp = document.querySelector('[data-hatch-shell-composer-layer]');
    const ct = comp ? comp.getBoundingClientRect().top : r.bottom;
    const top = Math.round(r.top + 72);
    const bottom = Math.round(Math.min(r.bottom, ct > r.top + 200 ? ct : r.bottom) - 12);
    const left = Math.round(r.left + s.clientWidth - 18);
    return { top, left, height: Math.max(0, bottom - top) };
  }

  function build() {
    bar = M.el('div');
    bar.id = BAR;
    view = M.el('div', 'mm-view');
    bar.appendChild(view);
    // 印を押して(動かさずに)離したらそのメッセージへ。ほかの場所を押したときと、ドラッグしたとき(印の上から始めても)は、
    // その位置が見える範囲の真ん中に来るようにスクロールする
    let press = null; // { mark, y }
    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const mark = e.target.closest('.mm-mark');
      press = { mark, y: e.clientY };
      dragging = !mark;
      bar.classList.add('mm-drag');
      bar.setPointerCapture(e.pointerId);
      if (dragging) scrollToY(e.clientY);
    });
    bar.addEventListener('pointermove', (e) => {
      if (!press) return;
      if (!dragging && Math.abs(e.clientY - press.y) > 4) dragging = true;
      if (dragging) scrollToY(e.clientY);
    });
    bar.addEventListener('pointerup', () => {
      if (press && press.mark && !dragging) {
        const el = document.querySelector(`[data-message-id="${CSS.escape(press.mark.dataset.id)}"]`);
        if (el) M.scrollToMessage(el, 'start');
      }
      press = null;
      dragging = false;
      bar.classList.remove('mm-drag');
    });
    bar.addEventListener('pointercancel', () => { press = null; dragging = false; bar.classList.remove('mm-drag'); });
    document.body.appendChild(bar);
  }

  function scrollToY(y) {
    const s = scroller;
    if (!s || !bar) return;
    const b = bar.getBoundingClientRect();
    const g = geo(s);
    const f = Math.min(1, Math.max(0, (y - b.top) / b.height));
    const to = Math.min(g.min + g.sh - g.ch, Math.max(g.min, g.min + f * g.sh - g.ch / 2));
    s.scrollTo({ top: to, behavior: 'auto' });
  }

  // 帯を隠すときは、Muse のスクロールバーも元に戻す
  const hideBar = () => {
    if (bar) bar.style.display = 'none';
    if (scroller) scroller.removeAttribute(HIDE_SB);
  };

  // 見えている範囲の枠(スクロールのたびに)
  function renderView() {
    if (!bar || !scroller || bar.style.display === 'none') return;
    const g = geo(scroller);
    const H = bar.clientHeight;
    view.style.top = `${((scroller.scrollTop - g.min) / g.sh) * H}px`;
    view.style.height = `${(g.ch / g.sh) * H}px`;
  }

  // 印(メッセージの数・高さ・ブックマーク・画面の大きさが変わったときだけ描き直す)
  function render() {
    if (!M.alive()) return;
    const s = findScroller();
    if (s !== scroller) {
      if (scroller) { scroller.removeEventListener('scroll', onScroll); scroller.removeAttribute(HIDE_SB); }
      scroller = s;
      if (s) s.addEventListener('scroll', onScroll, { passive: true });
      sig = '';
    }
    // チャット(メイン・サイド)の画面だけ。フィードやライブラリなどでは、裏に会話のメッセージが残っているが入力欄がない
    const chat = !!document.querySelector('[data-hatch-shell-composer-layer]');
    if (!enabled || !chat || !s || innerWidth < 640 || s.scrollHeight <= s.clientHeight + 40) { hideBar(); sig = ''; return; }
    if (!bar) build();
    const p = place(s);
    if (p.height < 80) { hideBar(); sig = ''; return; }
    const list = M.messages();
    const next = [p.top, p.left, p.height, s.scrollHeight, list.length, list[0] && list[0].id, list.length && list[list.length - 1].id, [...marked].join()].join('|');
    bar.style.display = '';
    if (!s.hasAttribute(HIDE_SB)) s.setAttribute(HIDE_SB, '');
    if (next !== sig) {
      sig = next;
      Object.assign(bar.style, { top: `${p.top}px`, left: `${p.left}px`, height: `${p.height}px` });
      const g = geo(s);
      const old = new Map([...bar.querySelectorAll('.mm-mark')].map((n) => [n.dataset.id, n]));
      for (const m of list) {
        const r = m.el.getBoundingClientRect();
        let n = old.get(m.id);
        if (n) old.delete(m.id);
        else {
          n = M.el('div', 'mm-mark');
          n.dataset.id = m.id;
          // 乗せたときに、誰の・いつの・どんなメッセージかを出す(tooltip.js が title を自前の表示にする)
          n.addEventListener('pointerenter', () => {
            const msg = document.querySelector(`[data-message-id="${CSS.escape(n.dataset.id)}"]`);
            if (!msg) return;
            const it = M.messages().find((x) => x.id === n.dataset.id);
            const who = it && it.user ? '自分' : M.otherName();
            const at = it && it.at ? ` ・ ${M.when(it.at, M.fmt12(), true)}` : '';
            // 読み上げ用の「ユーザーメッセージ: 」などは除く
            const text = plain(M.messageText(msg, true)).replace(/^\S{0,20}メッセージ[:：]\s*/, '');
            n.title = `${marked.has(n.dataset.id) ? '★ ' : ''}${who}${at}\n${text.length > 60 ? text.slice(0, 60) + '…' : text}`;
          });
          bar.insertBefore(n, view);
        }
        n.className = 'mm-mark' + (m.user ? ' mm-user' : '') + (marked.has(m.id) ? ' mm-bm' : '');
        n.style.top = `${((r.top - g.top) / g.sh) * p.height}px`;
        n.style.height = `${(r.height / g.sh) * p.height}px`;
      }
      old.forEach((n) => n.remove());
    }
    renderView();
  }

  let raf = 0;
  function onScroll() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; renderView(); });
  }

  M.everyTick(render);
  addEventListener('resize', () => { sig = ''; render(); });

  try {
    chrome.storage.local.get([KEY, M.BOOKMARKS_KEY], (v) => {
      enabled = !(v && v[KEY] === false);
      marked = new Set(Object.keys((v && v[M.BOOKMARKS_KEY]) || {}));
      render();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[KEY]) enabled = changes[KEY].newValue !== false;
      if (changes[M.BOOKMARKS_KEY]) marked = new Set(Object.keys(changes[M.BOOKMARKS_KEY].newValue || {}));
      if (changes[KEY] || changes[M.BOOKMARKS_KEY]) { sig = ''; render(); }
    });
  } catch (e) {}
});
