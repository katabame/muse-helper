// メッセージとフィードの記事のブックマーク(isolated world)。
// - メッセージの時刻ラベル(timestamps.js が付ける)の横に ☆ ボタンを足し、押すと保存する
// - 一覧は画面右上のパネル(Alt+B / 設定画面から開く)。項目を押すとそのメッセージへ移動する
//   別の会話のメッセージなら、その会話を開いてから移動する(sessionStorage で移動先を引き継ぐ)
// - 本文は書式ごと保存し(許可したタグだけの木構造)、読み込まれていないメッセージでもパネルで全文を読める
// - 一覧の下の「ダイジェスト書き出し」で、ブックマークした発言だけを1つの Markdown にする(絞り込み中は、出ている分だけ)
// - 読み込まれていないメッセージへ移動するときは、見つかるまで会話を上へ読み込む(設定でオフにできる)
// - タグ(「あとで読む」「重要」「アイデア」「済み」)を付けられ、一覧の上のタグで絞り込める(tags: [タグの id])
MuseHelper.feature('bookmarks', () => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.BOOKMARKS_KEY;
  const JUMP = 'museHelperJump';
  const BTN = 'muse-bm-btn';
  const PANEL = 'muse-helper-bookmarks';
  const FEED = 'feed:'; // フィードの記事のブックマークの ID の頭(後ろは記事の data-unit-id)
  const FEED_BTN = 'muse-feed-bm';
  const ARTICLE = 'article[data-unit-id]';
  const isFeed = (b) => !!b && b.kind === 'feed';
  const SVG = 'http://www.w3.org/2000/svg';
  const STAR = 'M12 3.6l2.55 5.17 5.7.83-4.12 4.02.97 5.68L12 16.62l-5.1 2.68.97-5.68L3.75 9.6l5.7-.83z';

  let marks = {}; // { [メッセージID]: { path, title(会話の名前), text, body, len, at, user, savedAt, memo, tags } }
  let viewing = null; // 全文を表示中のブックマーク ID
  let autoLoad = true; // 読み込まれていないメッセージへ移動するとき、過去のメッセージを自動で読み込む
  let loading = null; // 自動で読み込み中 { id, count, still, timer }
  let editing = null; // メモを編集中のブックマーク ID
  let query = ''; // 一覧の絞り込み
  let sort = 'chat'; // 'chat'(会話ごと)| 'added'(追加した順)
  let sidebarBadge = true; // サイドバーの会話にブックマーク数を出す
  let names = {}; // { [会話のパス]: サイドバーでの名前 }
  let loaded = false;
  let note = ''; // パネルに出す一時的なお知らせ
  let tagFilter = ''; // 一覧をこのタグで絞り込む(空ならすべて)
  let tagging = null; // タグを選んでいるブックマーク ID
  // タグ: [id, 名前, 色](色は明暗どちらの地でも読める濃さ)
  const TAGS = [['later', 'あとで読む', '#2a78d6'], ['important', '重要', '#dc2626'], ['idea', 'アイデア', '#16a34a'], ['done', '済み', '#78716c']];
  const tagsOf = (b) => (Array.isArray(b && b.tags) ? b.tags.filter((t) => TAGS.some(([id]) => id === t)) : []);

  const style = document.createElement('style');
  style.textContent = `
    .${BTN} { all: unset; box-sizing: border-box; pointer-events: auto; cursor: pointer; display: inline-flex; vertical-align: -2px;
      margin: 0 2px 0 6px; padding: 1px; border-radius: 4px; color: inherit; visibility: hidden; }
    .${BTN} svg { width: 12px; height: 12px; display: block; }
    .${BTN} path { fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linejoin: round; }
    [data-message-id]:hover .${BTN}, .${BTN}:focus-visible, .${BTN}[aria-pressed="true"] { visibility: visible; }
    .${BTN}[aria-pressed="true"] { color: #c98500; }
    .${BTN}[aria-pressed="true"] path { fill: currentColor; }
    .${BTN}:focus-visible { outline: 2px solid #2a78d6; }
    /* フィードの記事の「ディスカッション」の右隣の ☆ */
    .${FEED_BTN} { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; justify-content: center;
      padding: 8px; border-radius: 999px; color: inherit; }
    .${FEED_BTN}:hover { background: rgba(128,128,128,.16); }
    .${FEED_BTN}:focus-visible { outline: 2px solid #2a78d6; }
    .${FEED_BTN} svg { width: 20px; height: 20px; display: block; }
    .${FEED_BTN} path { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linejoin: round; }
    .${FEED_BTN}[aria-pressed="true"] { color: #c98500; }
    .${FEED_BTN}[aria-pressed="true"] path { fill: currentColor; }

    #${PANEL} { position: fixed; top: 64px; right: 16px; z-index: 2147483000; width: min(360px, calc(100vw - 32px));
      max-height: min(70vh, 640px); display: flex; flex-direction: column; box-sizing: border-box;
      font: 13px/1.45 ${M.FONT}; color: #1a1a19; background: #fff; border: 1px solid rgba(0,0,0,.1);
      border-radius: 14px; box-shadow: 0 8px 32px rgba(0,0,0,.18); pointer-events: auto; }
    html.dark #${PANEL} { color: #f0efec; background: #262624; border-color: rgba(255,255,255,.1); }
    #${PANEL} button { all: unset; box-sizing: border-box; cursor: pointer; }
    #${PANEL} button:focus-visible { outline: 2px solid #2a78d6; outline-offset: -2px; }
    #${PANEL} .bm-body { overflow-y: auto; padding: 0 6px 8px; }
    #${PANEL} .bm-tools { display: flex; gap: 6px; padding: 10px 10px 8px 14px; }
    #${PANEL} .bm-q { all: unset; box-sizing: border-box; flex: 1; min-width: 0; padding: 4px 8px; font-size: 12px;
      border: 1px solid rgba(128,128,128,.4); border-radius: 6px; }
    #${PANEL} .bm-q:focus { border-color: #2a78d6; }
    #${PANEL} .bm-sort { font: 12px ${M.FONT}; color: inherit; background: transparent; border: 1px solid rgba(128,128,128,.4); border-radius: 6px; padding: 2px 4px; }
    html.dark #${PANEL} .bm-sort option { background: #262624; }
    .muse-bm-count { flex: none; margin-left: auto; padding-left: 6px; font: 11px/1 ${M.FONT}; color: #c98500; pointer-events: none; }
    .muse-bm-count::before { content: "★" attr(data-count); }
    #${PANEL} .bm-note { margin: 0 8px 8px; padding: 6px 8px; border-radius: 8px; font-size: 12px; background: rgba(217,119,6,.14); }
    #${PANEL} .bm-digest { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 14px; font-size: 12px; border-top: 1px solid rgba(128,128,128,.2); }
    #${PANEL} .bm-digest span { flex: 1; opacity: .75; }
    #${PANEL} .bm-empty { padding: 4px 8px 8px; font-size: 12px; opacity: .65; }
    #${PANEL} .bm-group { margin: 8px 8px 2px; font-size: 11px; opacity: .6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #${PANEL} .bm-item { display: flex; align-items: flex-start; gap: 4px; border-radius: 8px; }
    #${PANEL} .bm-item:hover { background: rgba(128,128,128,.12); }
    #${PANEL} .bm-go { flex: 1; min-width: 0; padding: 6px 8px; border-radius: 8px; }
    #${PANEL} .bm-text { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
    #${PANEL} .bm-meta { font-size: 11px; opacity: .6; }
    #${PANEL} .bm-memo { margin-top: 2px; font-size: 12px; padding-left: 8px; border-left: 2px solid #c98500; word-break: break-word; white-space: pre-wrap; }
    #${PANEL} .bm-memo-input { all: unset; box-sizing: border-box; display: block; width: 100%; margin: 4px 0 2px; padding: 4px 8px;
      font-size: 12px; border: 1px solid rgba(128,128,128,.45); border-radius: 6px; }
    #${PANEL} .bm-memo-input:focus { border-color: #2a78d6; }
    #${PANEL} .bm-memo-hint { font-size: 11px; opacity: .55; }
    #${PANEL} .bm-del { width: 24px; height: 24px; margin: 6px 4px 0 0; display: grid; place-items: center; border-radius: 6px; opacity: 0; }
    #${PANEL} .bm-actions { display: flex; margin: 6px 4px 0 0; }
    #${PANEL} .bm-del { margin: 0; }
    #${PANEL} .bm-item:hover .bm-del, #${PANEL} .bm-del:focus-visible { opacity: .6; }
    #${PANEL} .bm-del:hover { opacity: 1 !important; background: rgba(128,128,128,.18); }
    #${PANEL}.bm-wide { width: min(600px, calc(100vw - 32px)); max-height: min(80vh, 820px); }
    #${PANEL}.bm-wide .bm-body { padding-top: 10px; } /* 全文の表示は絞り込みの欄がないので、タイトルバーとの間を空ける */
    #${PANEL} .bm-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 0 8px 8px; }
    #${PANEL} .bm-btn { padding: 3px 10px; font-size: 12px; border-radius: 6px; background: rgba(128,128,128,.16); }
    #${PANEL} .bm-btn:hover { background: rgba(128,128,128,.26); }
    #${PANEL} .bm-btn.primary { color: #fff; background: #2a78d6; }
    #${PANEL} .bm-btn.primary:hover { background: #1f66bd; }
    #${PANEL} .bm-note .bm-btn { margin-left: 8px; }
    #${PANEL} .bm-view-meta { padding: 0 10px; font-size: 11px; opacity: .6; }
    #${PANEL} .bm-view-memo { margin: 6px 10px 0; }
    #${PANEL} .bm-doc { padding: 6px 10px 12px; font-size: 13.5px; line-height: 1.65; word-break: break-word; overflow-wrap: anywhere; }
    #${PANEL} .bm-doc > :first-child { margin-top: 0; }
    #${PANEL} .bm-doc p, #${PANEL} .bm-doc ul, #${PANEL} .bm-doc ol, #${PANEL} .bm-doc pre, #${PANEL} .bm-doc blockquote, #${PANEL} .bm-doc table { margin: .6em 0; }
    #${PANEL} .bm-doc h1, #${PANEL} .bm-doc h2, #${PANEL} .bm-doc h3, #${PANEL} .bm-doc h4, #${PANEL} .bm-doc h5, #${PANEL} .bm-doc h6 { margin: 1em 0 .4em; font-weight: 700; line-height: 1.35; }
    #${PANEL} .bm-doc h1 { font-size: 1.35em; } #${PANEL} .bm-doc h2 { font-size: 1.2em; } #${PANEL} .bm-doc h3 { font-size: 1.08em; }
    #${PANEL} .bm-doc h4, #${PANEL} .bm-doc h5, #${PANEL} .bm-doc h6 { font-size: 1em; }
    #${PANEL} .bm-doc ul { list-style: disc; padding-left: 1.5em; } #${PANEL} .bm-doc ol { list-style: decimal; padding-left: 1.6em; }
    #${PANEL} .bm-doc ul ul { list-style: circle; } #${PANEL} .bm-doc li { margin: .2em 0; display: list-item; }
    #${PANEL} .bm-doc strong, #${PANEL} .bm-doc b { font-weight: 700; } #${PANEL} .bm-doc em, #${PANEL} .bm-doc i { font-style: italic; }
    #${PANEL} .bm-doc del, #${PANEL} .bm-doc s { text-decoration: line-through; }
    #${PANEL} .bm-doc a { color: #2a78d6; text-decoration: underline; }
    #${PANEL} .bm-doc code { font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; padding: 1px 4px; border-radius: 4px; background: rgba(128,128,128,.15); }
    #${PANEL} .bm-doc pre { white-space: pre-wrap; padding: 8px 10px; border-radius: 8px; background: rgba(128,128,128,.12); }
    #${PANEL} .bm-doc pre code { padding: 0; background: none; }
    #${PANEL} .bm-doc blockquote { padding-left: 10px; border-left: 3px solid rgba(128,128,128,.45); opacity: .85; }
    #${PANEL} .bm-doc hr { border: 0; border-top: 1px solid rgba(128,128,128,.35); margin: 1em 0; }
    #${PANEL} .bm-doc table { border-collapse: collapse; display: block; overflow-x: auto; font-size: 12.5px; }
    #${PANEL} .bm-doc th, #${PANEL} .bm-doc td { border: 1px solid rgba(128,128,128,.35); padding: 3px 8px; text-align: left; vertical-align: top; }
    #${PANEL} .bm-doc th { font-weight: 700; background: rgba(128,128,128,.1); }
    #${PANEL} .bm-doc .bm-pre { white-space: pre-wrap; }
    #${PANEL} .bm-partial { margin: 0 10px 10px; font-size: 11px; opacity: .6; }
    #${PANEL} .bm-feed-head { display: flex; align-items: center; gap: 8px; padding: 8px 10px 0; font-size: 15px; font-weight: 700; line-height: 1.4; word-break: break-word; }
    #${PANEL} .bm-feed-head img { width: 32px; height: 32px; flex: none; object-fit: contain; }
    #${PANEL} .bm-tags { display: flex; flex-wrap: wrap; gap: 4px; padding: 0 10px 8px 14px; }
    #${PANEL} .bm-chip { display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; font-size: 11px; line-height: 18px;
      border-radius: 999px; border: 1px solid rgba(128,128,128,.35); }
    #${PANEL} .bm-chip::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--bm-tag, transparent); }
    #${PANEL} .bm-chip.bm-all::before { display: none; }
    #${PANEL} button.bm-chip:hover { background: rgba(128,128,128,.14); }
    #${PANEL} button.bm-chip[aria-pressed="true"] { border-color: var(--bm-tag, #2a78d6); background: rgba(128,128,128,.16); font-weight: 600; }
    #${PANEL} .bm-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 3px; }
    #${PANEL} .bm-chips .bm-chip { border: 0; padding: 0 6px 0 4px; background: rgba(128,128,128,.12); }
    #${PANEL} .bm-picker { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin: 0 8px 6px; padding: 6px 8px;
      border-radius: 8px; background: rgba(128,128,128,.08); font-size: 11px; }
    #${PANEL} .bm-imgs { display: flex; flex-direction: column; gap: 8px; padding: 0 10px 12px; }
    #${PANEL} .bm-imgs img { display: block; max-width: 100%; height: auto; border-radius: 10px; border: 1px solid rgba(128,128,128,.2); }
  `;
  document.documentElement.appendChild(style);

  function star() {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', STAR);
    svg.appendChild(p);
    return svg;
  }
  const pencil = () => M.icon('M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4', { strokeWidth: 1.8 });
  const cross = () => M.icon(M.ICON_CROSS);
  const tagIcon = () => M.icon('M3 12V4h8l10 10-8 8zM7.5 7.5h.01', { strokeWidth: 1.8 });
  const docIcon = () => M.icon('M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5', { strokeWidth: 1.7 });
  const reuseIcon = () => M.icon('M5 4h14v12H5zM8 8h8M8 12h5M12 16v5M9.5 18.5h5', { strokeWidth: 1.7 });
  const el = M.el;

  // ---------- 本文の保存(書式つき) ----------
  // 本文を、許可したタグだけの木構造にして保存する: 文字列 | { t: タグ, c: [子], h?: リンク先, w?: 1(改行を保つ) }
  // 表示するときは createElement で組み立て直す(HTML の文字列は使わない)
  const KEEP = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'code', 'pre',
    'blockquote', 'a', 'br', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'del', 's', 'sup', 'sub']);
  const ALLOWED = new Set([...KEEP, 'div']);
  // sr-only: Muse が読み上げ用に入れている見えない文字(「自分:」「アシスタントメッセージ:」など。タブや状況で変わる)
  const SKIP = `${M.OWN_IN_MESSAGE}, .muse-collapse-btn, .sr-only, button, svg, script, style, textarea, input, select, [aria-hidden="true"]`;
  const MAX_CHARS = 50000; // 1件に保存する本文の上限(文字)

  function serialize(root) {
    let budget = MAX_CHARS;
    const walk = (node) => {
      if (budget <= 0) return [];
      if (node.nodeType === Node.TEXT_NODE) {
        let t = node.textContent;
        if (!t) return [];
        if (t.length > budget) t = t.slice(0, budget) + '…';
        budget -= t.length;
        return [t];
      }
      if (node.nodeType !== Node.ELEMENT_NODE || node.matches(SKIP)) return [];
      const cs = getComputedStyle(node);
      if (cs.display === 'none') return [];
      const kids = [];
      for (const c of node.childNodes) kids.push(...walk(c));
      const tag = node.tagName.toLowerCase();
      if (KEEP.has(tag)) {
        const n = { t: tag, c: kids };
        if (tag === 'a') {
          const h = node.getAttribute('href') || '';
          if (/^https?:/i.test(h)) n.h = h;
        }
        if (tag !== 'pre' && tag !== 'code' && cs.whiteSpace.startsWith('pre')) n.w = 1;
        return [n];
      }
      if (!kids.length) return [];
      // そのほかの要素: ブロックなら div として区切りを保ち、インラインなら中身だけ残す
      if (/^(inline|contents)/.test(cs.display) && !cs.whiteSpace.startsWith('pre')) return kids;
      if (kids.length === 1 && typeof kids[0] === 'object' && kids[0].t === 'div') return kids; // 入れ子の div をまとめる
      const n = { t: 'div', c: kids };
      if (cs.whiteSpace.startsWith('pre')) n.w = 1;
      return [n];
    };
    return walk(root);
  }

  function build(nodes, parent, depth = 0) {
    if (!Array.isArray(nodes) || depth > 60) return;
    for (const n of nodes) {
      if (typeof n === 'string') { parent.appendChild(document.createTextNode(n)); continue; }
      if (!n || typeof n !== 'object' || !ALLOWED.has(n.t)) continue;
      const e = document.createElement(n.t);
      if (n.t === 'a' && typeof n.h === 'string' && /^https?:/i.test(n.h)) {
        e.href = n.h;
        e.target = '_blank';
        e.rel = 'noopener noreferrer';
      }
      if (n.w) e.className = 'bm-pre';
      build(n.c, e, depth + 1);
      parent.appendChild(e);
    }
  }

  // ---------- Markdown の表示 ----------
  // Muse が本文を Markdown の記号のまま表示しているメッセージ(書式のタグを含まない本文)は、ここで整えて表示する
  const RICH = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'pre', 'table', 'blockquote', 'strong', 'b', 'em', 'i', 'code', 'a', 'hr', 'del', 's']);
  function hasRich(nodes) {
    return Array.isArray(nodes) && nodes.some((n) => n && typeof n === 'object' && (RICH.has(n.t) || hasRich(n.c)));
  }
  // 改行を保って文字を取り出す(ブロックの区切りと br は改行にする)
  function sourceText(nodes) {
    let out = '';
    const nl = () => { if (out && !out.endsWith('\n')) out += '\n'; };
    const walk = (ns) => {
      for (const n of ns || []) {
        if (typeof n === 'string') out += n;
        else if (n && n.t === 'br') out += '\n';
        else if (n && (n.t === 'div' || n.t === 'p' || n.t === 'li')) { nl(); walk(n.c); nl(); }
        else if (n) walk(n.c);
      }
    };
    walk(nodes);
    return out.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  }

  function inline(text, parent) {
    // `コード` / **太字** / __太字__ / *斜体* / _斜体_ / ~~取り消し~~ / [文字](URL) / https://...
    const RE = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\*(?!\s)([\s\S]+?)\*|(?<![\w])_(?!\s)([\s\S]+?)_(?![\w])|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,、。!?！？])/g;
    let last = 0;
    for (let m; (m = RE.exec(text));) {
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      let e;
      if (m[1]) { e = el('code', '', m[2]); }
      else if (m[3] != null || m[4] != null) { e = el('strong'); inline(m[3] != null ? m[3] : m[4], e); }
      else if (m[5] != null) { e = el('del'); inline(m[5], e); }
      else if (m[6] != null || m[7] != null) { e = el('em'); inline(m[6] != null ? m[6] : m[7], e); }
      else {
        e = el('a');
        e.href = m[9] || m[10];
        e.target = '_blank';
        e.rel = 'noopener noreferrer';
        if (m[8] != null) inline(m[8], e); else e.textContent = m[10];
      }
      parent.appendChild(e);
      last = RE.lastIndex;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }
  // 段落の中の改行は br にする(チャットの文章は1行ずつ改行していることが多いので)
  function inlineLines(lines, parent) {
    lines.forEach((l, i) => { if (i) parent.appendChild(el('br')); inline(l, parent); });
  }

  const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

  function markdown(src, parent, depth = 0) {
    const lines = src.split('\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }
      let m;
      if ((m = line.match(/^\s*(```+|~~~+)\s*([\w+-]*)/))) { // コードブロック
        const fence = m[1];
        const body = [];
        for (i++; i < lines.length && !lines[i].trim().startsWith(fence); i++) body.push(lines[i]);
        i++;
        const pre = el('pre');
        pre.appendChild(el('code', '', body.join('\n')));
        parent.appendChild(pre);
        continue;
      }
      if ((m = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/))) { // 見出し
        const h = el('h' + m[1].length);
        inline(m[2], h);
        parent.appendChild(h);
        i++;
        continue;
      }
      if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { parent.appendChild(el('hr')); i++; continue; } // 区切り線
      if (/^\s*>/.test(line)) { // 引用
        const body = [];
        for (; i < lines.length && /^\s*>/.test(lines[i]); i++) body.push(lines[i].replace(/^\s*>\s?/, ''));
        const q = el('blockquote');
        if (depth < 8) markdown(body.join('\n'), q, depth + 1);
        parent.appendChild(q);
        continue;
      }
      if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) { // 表
        const table = el('table');
        const thead = el('thead');
        const hr = el('tr');
        for (const c of cells(line)) { const th = el('th'); inline(c, th); hr.appendChild(th); }
        thead.appendChild(hr);
        const tbody = el('tbody');
        for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) {
          const tr = el('tr');
          for (const c of cells(lines[i])) { const td = el('td'); inline(c, td); tr.appendChild(td); }
          tbody.appendChild(tr);
        }
        table.append(thead, tbody);
        parent.appendChild(table);
        continue;
      }
      if (LIST.test(line)) { // リスト(字下げで入れ子)
        const stack = []; // [{ indent, list, li }]
        for (; i < lines.length; i++) {
          const l = lines[i];
          const lm = l.match(LIST);
          if (!lm) {
            // 項目の続きの行(字下げされている)。空行のあとに字下げのない行が来たら終わり
            if (l.trim() && /^\s/.test(l) && stack.length) { stack[stack.length - 1].li.appendChild(el('br')); inline(l.trim(), stack[stack.length - 1].li); continue; }
            if (!l.trim() && i + 1 < lines.length && (LIST.test(lines[i + 1]) || /^\s+\S/.test(lines[i + 1]))) continue;
            break;
          }
          const indent = lm[1].replace(/\t/g, '    ').length;
          const ordered = /\d/.test(lm[2]);
          while (stack.length && indent < stack[stack.length - 1].indent) stack.pop();
          // 同じ字下げで番号つき / 箇条書きが切り替わったら、別のリストにする
          if (stack.length && indent === stack[stack.length - 1].indent && (stack[stack.length - 1].list.tagName === 'OL') !== ordered) stack.pop();
          let top = stack[stack.length - 1];
          if (!top || indent > top.indent) {
            const list = el(ordered ? 'ol' : 'ul');
            if (ordered && parseInt(lm[2], 10) !== 1) list.start = parseInt(lm[2], 10);
            (top ? top.li : parent).appendChild(list);
            top = { indent, list, li: null };
            stack.push(top);
          }
          const li = el('li');
          inline(lm[3], li);
          top.list.appendChild(li);
          top.li = li;
        }
        continue;
      }
      // 段落: 空行や、ほかのブロックの始まりまで
      const para = [];
      for (; i < lines.length; i++) {
        const l = lines[i];
        if (!l.trim() || /^\s*(```|~~~|#{1,6}\s|>)/.test(l) || LIST.test(l) || /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) break;
        if (l.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) break;
        para.push(l);
      }
      const p = el('p');
      inlineLines(para, p);
      parent.appendChild(p);
    }
  }

  // ---------- Markdown への書き戻し ----------
  // 書式つきで保存した本文(木構造)を Markdown の文章にする(「Markdownとしてコピー」で、画面にないメッセージのとき)
  const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'pre', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'hr']);
  const kids = (n) => (n && Array.isArray(n.c) ? n.c : []);
  // 入れ子の深さの上限(表示の build と同じ)。読み込んだバックアップなどの極端に深いデータで止まらないように
  const MD_DEPTH = 60;
  function plainOf(ns, d = 0) { // コードブロックの中身(改行を保つ)
    if (d > MD_DEPTH) return '';
    return ns.map((n) => (typeof n === 'string' ? n : n && n.t === 'br' ? '\n' : n ? plainOf(kids(n), d + 1) : '')).join('');
  }
  // インラインのコード: 中のバッククォートより長い囲みにし、端がバッククォートなら空白をはさむ
  function mdCode(t) {
    const run = Math.max(0, ...(t.match(/`+/g) || []).map((x) => x.length));
    const fence = '`'.repeat(run + 1);
    const pad = /^`|`$/.test(t) ? ' ' : '';
    return fence + pad + t + pad + fence;
  }
  function mdInline(ns, d = 0) {
    if (d > MD_DEPTH) return '';
    return ns.map((n) => {
      if (typeof n === 'string') return n;
      if (!n || typeof n !== 'object') return '';
      const c = mdInline(kids(n), d + 1);
      const wrap = (m) => (c.trim() ? c.replace(/^(\s*)([\s\S]*?)(\s*)$/, `$1${m}$2${m}$3`) : c);
      switch (n.t) {
        case 'strong': case 'b': return wrap('**');
        case 'em': case 'i': return wrap('*');
        case 'del': case 's': return wrap('~~');
        case 'code': return mdCode(plainOf(kids(n)));
        case 'a': return n.h ? `[${c}](${n.h})` : c;
        case 'br': return '\n';
        default: return c;
      }
    }).join('');
  }
  // sep: ブロックの区切り(リストの項目の中では空行にしない)
  function mdBlocks(ns, depth = 0, sep = '\n\n') {
    const out = [];
    let run = [];
    const flush = () => {
      const t = mdInline(run).replace(/[ \t]+\n/g, '\n').replace(/^\n+|\s+$/g, '');
      if (t.trim()) out.push(t);
      run = [];
    };
    for (const n of ns) {
      if (typeof n === 'string' || !n || !BLOCK.has(n.t)) { run.push(n); continue; }
      flush();
      const t = depth > 40 ? '' : mdBlock(n, depth + 1);
      if (t.trim()) out.push(t);
    }
    flush();
    return out.join(sep);
  }
  function mdBlock(n, depth) {
    const h = /^h([1-6])$/.exec(n.t);
    if (h) return '#'.repeat(+h[1]) + ' ' + mdInline(kids(n)).replace(/\s+/g, ' ').trim();
    if (n.t === 'hr') return '---';
    if (n.t === 'pre') return '```\n' + plainOf(kids(n)).replace(/\n+$/, '') + '\n```';
    if (n.t === 'blockquote') return mdBlocks(kids(n), depth).split('\n').map((l) => (l ? '> ' + l : '>')).join('\n');
    if (n.t === 'ul' || n.t === 'ol') {
      let k = 1;
      return kids(n).filter((li) => li && li.t === 'li').map((li) => {
        const mark = n.t === 'ol' ? `${k++}. ` : '- ';
        // 項目の中の段落や入れ子のリストは、空行をはさまずに字下げする(コードブロックの中の空行はそのまま)
        const inner = mdBlocks(kids(li), depth, '\n');
        const pad = ' '.repeat(mark.length);
        return mark + inner.split('\n').map((l, i) => (i && l ? pad + l : l)).join('\n');
      }).join('\n');
    }
    if (n.t === 'table') {
      const rows = [];
      const walk = (ns) => ns.forEach((r) => { if (r && r.t === 'tr') rows.push(r); else if (r && typeof r === 'object') walk(kids(r)); });
      walk(kids(n));
      const lines = rows.map((r) => '| ' + kids(r).filter((c) => c && (c.t === 'th' || c.t === 'td'))
        .map((c) => mdInline(kids(c)).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()).join(' | ') + ' |');
      if (lines.length) {
        const cols = (lines[0].match(/ \| /g) || []).length + 1;
        lines.splice(1, 0, '|' + ' --- |'.repeat(cols));
      }
      return lines.join('\n');
    }
    return mdBlocks(kids(n), depth); // p・div・はぐれた li・tr など
  }
  function toMarkdown(nodes) {
    return mdBlocks(nodes).replace(/\n{3,}/g, '\n\n').trim();
  }

  // 絞り込み用の文字(保存した本文から)
  function flat(nodes) {
    let out = '';
    const walk = (ns) => { if (Array.isArray(ns)) for (const n of ns) { if (typeof n === 'string') out += n; else if (n && n.c) { walk(n.c); out += ' '; } } };
    walk(nodes);
    return out;
  }

  // 画面にあるメッセージから本文を取り込む。
  // 保存し直すのは、まだ全文がないとき・古い形式のとき・本文が伸びたとき(返信の途中で保存した)だけにする。
  // 「違ったら上書き」にすると、muse.ai を複数のタブで開いているときに、タブごとに少しだけ違う本文で
  // 互いに上書きし合って止まらなくなる
  const BODY_VERSION = 2;
  function capture(id, msgEl) {
    const b = marks[id];
    if (!b || M.isBoxed(msgEl)) return false; // 画面から離れていて描かれていないものは、近づいて描かれたら取り込む
    const quick = M.messageText(msgEl).length;
    if (b.body && b.v === BODY_VERSION && msgEl.__museBmSeen === quick) return false; // このタブで前回から変わっていない
    msgEl.__museBmSeen = quick;
    const body = serialize(msgEl);
    const plain = flat(body).replace(/\s+/g, ' ').trim();
    if (!plain) return false;
    if (b.body && b.v === BODY_VERSION && plain.length <= (b.len || 0)) return false;
    b.text = plain.slice(0, 160);
    b.body = body;
    b.len = plain.length;
    b.v = BODY_VERSION;
    return true;
  }

  function save() {
    try { chrome.storage.local.set({ [KEY]: marks }); } catch (e) {}
  }

  function toggle(msgEl) {
    const id = msgEl.getAttribute('data-message-id');
    if (!id) return;
    if (marks[id]) {
      removeMark(id);
    } else {
      const m = M.messages().find((x) => x.el === msgEl);
      marks[id] = {
        path: location.pathname,
        title: M.chatName(),
        text: M.messageText(msgEl).slice(0, 160),
        at: m && m.at,
        user: !!(m && m.user),
        agent: (m && !m.user && M.assistantName()) || undefined, // 保存したときのアシスタントの名前
        savedAt: Date.now(),
      };
      capture(id, msgEl);
    }
    save();
    ensure();
    render();
  }

  // ブックマークを外す(フィードの記事なら、保存した画像も消す)
  function removeMark(id) {
    const b = marks[id];
    delete marks[id];
    if (isFeed(b) && b.unit) try { chrome.storage.local.remove(M.FEED_IMG_PREFIX + b.unit); } catch (e) {}
  }

  // ---------- フィードの記事のブックマーク ----------
  // 記事(article[data-unit-id])の見出し・本文・時刻を、メッセージと同じ一覧(museBookmarks)に「feed:記事の ID」で保存する。
  // フィードの記事は入れ替わってあとから見られなくなるので、画像も縮小して保存する。画像は大きいので記事ごとに
  // 別のキー(museFeedImg:記事の ID)に分け、全文を表示するときだけ読む
  const feedArticle = (unit) => { try { return document.querySelector(`${ARTICLE}[data-unit-id="${CSS.escape(unit)}"]`); } catch (e) { return null; } };
  function feedBody(a) {
    const h = a.querySelector('h2');
    const box = h && h.parentElement && h.parentElement.parentElement;
    return (box && box.querySelector(':scope > [dir="auto"]')) || null;
  }
  const feedIcon = (a) => a.querySelector('[data-testid="hatch-feed-unit-icon"] img');
  const feedImages = (a) => [...a.querySelectorAll('img')].filter((i) => !i.closest('[data-testid="hatch-feed-unit-icon"]'));
  const loadedImg = (i) => !!i && i.complete && i.naturalWidth > 0;

  // 見出しと本文を取り込む。変わったら true
  function captureFeed(id, a) {
    const b = marks[id];
    if (!b) return false;
    const h = a.querySelector('h2');
    const box = feedBody(a);
    const body = box ? serialize(box) : [];
    // 本文の下のカード(締め切りまでの日数など)の文字も残す(画像はボタンの中にあるので入らない)
    const col = box && box.parentElement;
    for (let x = col && col.nextElementSibling; x && x.tagName !== 'FOOTER'; x = x.nextElementSibling) body.push(...serialize(x));
    const plain = flat(body).replace(/\s+/g, ' ').trim();
    const headline = (h ? h.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!headline && !plain) return false;
    if (b.v === BODY_VERSION && b.headline === headline && b.len === plain.length) return false;
    Object.assign(b, { headline, text: plain.slice(0, 160), body, len: plain.length, v: BODY_VERSION });
    return true;
  }
  // 画像を縮小して data URL に(読めなければ空)
  function shrink(img, max, type, quality) {
    try {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * s));
      c.height = Math.max(1, Math.round(img.naturalHeight * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL(type, quality);
    } catch (e) { return ''; }
  }
  // 画像を保存する。画面の外の画像はまだ読み込まれていないことがあるので、前より多く読み込まれていたら保存し直す。変わったら true
  function captureFeedImages(id, a) {
    const b = marks[id];
    if (!b) return false;
    const list = feedImages(a).filter(loadedImg);
    const icon = feedIcon(a);
    const hasIcon = loadedImg(icon);
    const had = b.imgs || 0;
    if (list.length < had || (list.length === had && (b.ic || !hasIcon))) return false;
    const images = list.map((i) => shrink(i, 1000, 'image/jpeg', 0.85)).filter(Boolean);
    const ic = hasIcon ? shrink(icon, 96, 'image/png') : '';
    b.imgs = list.length; // 読めなかった画像も数える(何度も試さないように)
    b.ic = !!ic || !!b.ic;
    const key = M.FEED_IMG_PREFIX + b.unit;
    if (images.length || ic) try {
      // 画像が増えたが、今はアイコンが読めないとき: 前に保存したアイコンを残す
      if (!ic && b.ic) chrome.storage.local.get(key).then((v) => chrome.storage.local.set({ [key]: { icon: (v[key] && v[key].icon) || '', images } })).catch(() => {});
      else chrome.storage.local.set({ [key]: { icon: ic, images } });
    } catch (e) {}
    return true;
  }
  function toggleFeed(a) {
    const unit = a && a.getAttribute('data-unit-id');
    if (!unit) return;
    const id = FEED + unit;
    if (marks[id]) removeMark(id);
    else {
      const t = a.querySelector('time[datetime]');
      const at = t ? Date.parse(t.getAttribute('datetime')) : NaN;
      marks[id] = { kind: 'feed', unit, path: '/feed', at: Number.isFinite(at) ? at : undefined, savedAt: Date.now() };
      captureFeed(id, a);
      save(); // 画像より先にブックマークを書く(cleanFeedImages が、ブックマークのない画像と見なして消さないように)
      captureFeedImages(id, a);
    }
    save();
    ensure();
    render();
  }
  // 記事の「ディスカッション」の右隣に ☆ を置き、ブックマークした記事の内容を取り込み直す
  function ensureFeed() {
    let changed = false;
    for (const a of document.querySelectorAll(ARTICLE)) {
      const foot = a.querySelector('footer');
      const unit = a.getAttribute('data-unit-id');
      if (!foot || !unit) continue;
      const id = FEED + unit;
      if (marks[id]) {
        if (captureFeed(id, a)) changed = true;
        if (captureFeedImages(id, a)) changed = true;
      }
      // ♡ と「ディスカッション」の並び(footer の最初の子)の最後に置く
      const row = foot.firstElementChild || foot;
      let b = foot.querySelector('.' + FEED_BTN);
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.className = FEED_BTN;
        b.appendChild(star());
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleFeed(b.closest(ARTICLE));
        });
        row.appendChild(b);
      }
      const on = String(!!marks[id]);
      if (b.getAttribute('aria-pressed') !== on) {
        b.setAttribute('aria-pressed', on);
        const t = on === 'true' ? 'ブックマークを外す' : 'ブックマークに追加';
        b.setAttribute('aria-label', t);
        b.title = t;
      }
    }
    return changed;
  }
  // ブックマークを外した記事の画像が残っていたら消す(ほかのタブや、設定画面の削除で外したとき)
  function cleanFeedImages() {
    try {
      if (!chrome.storage.local.getKeys) return;
      // 画像のキーを見たあとでブックマークを読み直す(ほかのタブが今追加した記事は、画像より先にブックマークが書かれているので消さない)
      chrome.storage.local.getKeys().then(async (keys) => {
        const imgs = keys.filter((k) => k.startsWith(M.FEED_IMG_PREFIX));
        if (!imgs.length) return;
        const cur = (await chrome.storage.local.get(KEY))[KEY] || {};
        const units = new Set(Object.values(cur).filter(isFeed).map((b) => b.unit));
        const gone = imgs.filter((k) => !units.has(k.slice(M.FEED_IMG_PREFIX.length)));
        if (gone.length) await chrome.storage.local.remove(gone);
      }).catch(() => {});
    } catch (e) {}
  }
  // 保存した画像を表示できる URL に(ページの CSP で data: の画像が使えないことがあるので blob: にする)
  function blobUrl(data) {
    try {
      const [head, b64] = String(data).split(',');
      const bin = atob(b64);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return URL.createObjectURL(new Blob([u8], { type: (head.match(/^data:([^;]+)/) || [])[1] || 'image/jpeg' }));
    } catch (e) { return ''; }
  }
  function savedImage(data, alt) {
    const src = blobUrl(data);
    if (!src) return null;
    const img = el('img');
    img.alt = alt;
    img.addEventListener('load', () => URL.revokeObjectURL(src), { once: true });
    img.src = src;
    return img;
  }

  // ---------- 時刻ラベルの ☆ ボタン ----------
  // ボタンには文字を入れない(timestamps.js はラベルの textContent で描き直しの要否を判断するため)
  function ensure() {
    if (!loaded) return;
    badges();
    let changed = ensureFeed();
    for (const m of M.messages()) {
      // 本文をまだ全部保存していないブックマーク(以前に保存したもの・返信の途中で保存したもの)は取り込み直す
      if (marks[m.id] && capture(m.id, m.el)) changed = true;
      const label = m.el.querySelector(':scope > .muse-ts-label');
      if (!label) continue;
      let b = label.querySelector(':scope > .' + BTN);
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.className = BTN;
        b.appendChild(star());
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const msg = b.closest('[data-message-id]');
          if (msg) toggle(msg);
        });
        label.appendChild(b);
      }
      const on = String(!!marks[m.id]);
      if (b.getAttribute('aria-pressed') !== on) {
        b.setAttribute('aria-pressed', on);
        const t = on === 'true' ? 'ブックマークを外す' : 'ブックマークに追加';
        b.setAttribute('aria-label', t);
        b.title = t;
      }
    }
    if (changed) save();
  }

  // ---------- サイドバーの会話のブックマーク数 ----------
  // サイドバーの会話の行(data-testid="hatch-thread-row")はリンクではなく、会話の ID も持っていない。
  // そこで、開いている会話の行(aria-current="page")の名前を、今のパスと組にして覚えておき(museThreadNames)、
  // 名前で行を見分けて「★2」を出す。文字は CSS で出す(行の textContent は変えない)
  const ROW = '[data-testid="hatch-thread-row"]';
  const rowName = M.threadRowName; // 行の名前(時刻の部分は除く)

  // 画面の切り替えの途中は、パスと「開いている行」が一瞬食い違うことがあるので、
  // 表示中の会話(data-hatch-route-key="thread:<ID>")がパスと一致し、同じ組を1秒以上続けて見たときだけ覚える
  let seenPair = null; // { path, name, at }
  // 画面に出ている会話が、今のパスの会話に替わったか(移った直後は、読み込みが終わるまで前の会話が出ていることがある)。
  // 目印の data-hatch-route-key は、トップの会話が「main」、ほかは「thread:<ID>」。どちらでもなければ見分けられないので、替わったとみなす
  function paneReady() {
    const keys = [...document.querySelectorAll('[data-hatch-route-key]')].map((x) => x.getAttribute('data-hatch-route-key')).filter((k) => /^(main$|thread:)/.test(k));
    const path = location.pathname;
    return !keys.length || keys.includes(path === '/' ? 'main' : `thread:${path.split('/').pop()}`);
  }
  function learn() {
    const path = location.pathname;
    // 会話のページ(/thread/<ID>)のときだけ。フィードなどのページでも、サイドバーでは直前の会話の行が選ばれたままになっている
    const name = M.isThreadPath(path) ? M.chatName() : '';
    if (!name || !paneReady()) { seenPair = null; return; }
    if (names[path] === name) return;
    if (!seenPair || seenPair.path !== path || seenPair.name !== name) { seenPair = { path, name, at: Date.now() }; return; }
    if (Date.now() - seenPair.at < 1000) return;
    names = { ...names, [path]: name };
    try { chrome.storage.local.set({ [M.THREAD_NAMES_KEY]: names }); } catch (e) {}
  }
  setInterval(() => { if (loaded && M.alive()) badges(); }, 2000);

  function setBadge(host, n, before) {
    let badge = host.querySelector(':scope > .muse-bm-count');
    if (!n) { if (badge) badge.remove(); return; }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'muse-bm-count';
      if (before && before.parentElement === host) host.insertBefore(badge, before); else host.appendChild(badge);
    }
    if (badge.dataset.count !== String(n)) {
      badge.dataset.count = String(n);
      badge.title = `ブックマーク ${n}件`;
    }
  }

  function badges() {
    learn();
    const counts = {};
    if (sidebarBadge) for (const b of Object.values(marks)) if (!isFeed(b)) counts[b.path] = (counts[b.path] || 0) + 1;
    // 名前 → パス(覚えた名前と、ブックマークを保存したときの名前)
    const byName = {};
    // 以前に時刻ごと覚えた名前(「お部屋づくりWed」)も、時刻を外して行の名前と突き合わせる
    const add = (name, path) => {
      for (const n of new Set([name, M.threadDisplayName(name)])) if (n) (byName[n] = byName[n] || new Set()).add(path);
    };
    add(M.MAIN_CHAT, '/');
    for (const [path, name] of Object.entries(names)) add(name, path);
    for (const b of Object.values(marks)) if (!names[b.path]) add(M.titleName(b.title), b.path);
    const inChat = location.pathname === '/' || M.isThreadPath(location.pathname);
    for (const r of document.querySelectorAll(ROW)) {
      let n = 0;
      if (sidebarBadge) {
        // 開いている会話の行は今のパスで確実に分かる(フィードなどでは、直前の会話の行が選ばれたままなので除く)。
        // ほかは名前で(同じ名前の会話が複数あるときは出さない)
        const paths = inChat && r.getAttribute('aria-current') === 'page' ? [location.pathname] : [...(byName[rowName(r)] || [])];
        if (paths.length === 1) n = counts[paths[0]] || 0;
      }
      setBadge(r, n, r.querySelector(':scope > button[data-slot="dropdown-menu-trigger"]'));
    }
    // リンク(a 要素)で作られた会話の一覧にも対応しておく
    for (const a of document.querySelectorAll('a[href]')) {
      if (a.closest(`[role="dialog"], [data-message-id], #${PANEL}`)) continue;
      let path = '';
      try { const u = new URL(a.href, location.href); if (u.origin === location.origin) path = u.pathname; } catch (e) {}
      setBadge(a, path && path !== '/' ? counts[path] || 0 : 0);
    }
  }

  // 会話の名前: サイドバーで覚えた名前、なければ保存したときの名前
  const fullName = (b) => (isFeed(b) ? 'フィード' : b.path === '/' ? M.MAIN_CHAT
    : (names[b.path] && M.threadDisplayName(names[b.path])) || M.titleName(b.title) || '別の会話');
  // 一覧に出す名前: 今の会話なら「この会話」
  const chatName = (b) => (!isFeed(b) && b.path === location.pathname ? 'この会話' : fullName(b));

  // ---------- 一覧のパネル ----------
  const panel = () => document.getElementById(PANEL);

  function open() {
    if (panel()) { M.unfold(panel()); M.raise(panel()); return render(); }
    const p = el('div');
    p.id = PANEL;
    p.setAttribute('role', 'region');
    p.setAttribute('aria-label', 'ブックマーク');
    const head = M.titleBar('ブックマーク', hide, onEsc);
    head.firstChild.className = 'bm-title';
    const tools = el('div', 'bm-tools');
    const q = el('input', 'bm-q');
    q.type = 'search';
    q.placeholder = '本文・メモ・会話名で絞り込み';
    q.setAttribute('aria-label', 'ブックマークを絞り込む');
    q.value = query;
    q.addEventListener('input', () => { query = q.value; render(); });
    const so = el('select', 'bm-sort');
    so.setAttribute('aria-label', '並び順');
    for (const [v, t] of [['chat', '会話ごと'], ['added', '追加した順']]) {
      const o = el('option', '', t);
      o.value = v;
      so.appendChild(o);
    }
    so.value = sort;
    so.addEventListener('change', () => {
      sort = so.value;
      try { chrome.storage.local.set({ [M.BOOKMARK_SORT_KEY]: sort }); } catch (e) {}
      render();
    });
    tools.append(q, so);
    p.append(head, tools, el('div', 'bm-tags'), el('div', 'bm-body'), digestBar());
    document.body.appendChild(p);
    M.avoidBadge(p);
    render();
    head.lastChild.focus();
  }
  function hide() {
    const p = panel();
    editing = null;
    viewing = null;
    tagging = null;
    stopLoad();
    if (p) p.remove();
    note = '';
  }
  const toggleOpen = () => (panel() && !M.unfold(panel()) ? hide() : open());

  // 絞り込みに一致するブックマーク(絞り込みがなければ全部)
  function matched() {
    const list = Object.entries(marks).map(([id, b]) => ({ id, ...b }));
    const q = query.trim().toLowerCase();
    const tagged = tagFilter ? list.filter((b) => tagsOf(b).includes(tagFilter)) : list;
    return q ? tagged.filter((b) => `${b.headline || ''}\n${b.body ? flat(b.body) : b.text}\n${b.memo || ''}\n${fullName(b)}`.toLowerCase().includes(q)) : tagged;
  }

  function render() {
    const p = panel();
    if (!p) return;
    if (viewing && !marks[viewing]) viewing = null;
    if (editing && !marks[editing]) editing = null;
    const list = Object.keys(marks);
    p.querySelector('.bm-title').textContent = `ブックマーク(${list.length}件)`;
    // ほかの変更(ほかのタブでの追加など)が届いても、次の間は作り直さない
    // - メモを書いているとき(書きかけの文字が消えないように。書き終わると描き直す)
    const memo = p.querySelector('.bm-memo-input');
    if (memo && memo.dataset.id === editing && document.activeElement === memo) return;
    // - 全文を表示していて、内容が同じとき(選んでいる文字や、読んでいる位置が変わらないように)
    const body = p.querySelector('.bm-body');
    const sig = viewing && !loading ? JSON.stringify([viewing, note, marks[viewing], chatName(marks[viewing]), M.fmt12()]) : '';
    if (sig && body.__mhSig === sig) return;
    body.__mhSig = sig;
    const shown = matched();
    body.textContent = '';
    p.classList.toggle('bm-wide', !!viewing);
    p.querySelector('.bm-tools').style.display = viewing ? 'none' : '';
    renderTagFilter(p.querySelector('.bm-tags'), list.length);
    p.querySelector('.bm-digest').style.display = viewing || !shown.length ? 'none' : '';
    p.querySelector('.bm-digest span').textContent = `ダイジェスト書き出し(${query.trim() || tagFilter ? '絞り込み中の ' : ''}${shown.length}件)`;
    if (loading) {
      const n = el('div', 'bm-note bm-loading');
      n.appendChild(el('span', '', loadingText()));
      const stop = el('button', 'bm-btn', '中止');
      stop.type = 'button';
      stop.addEventListener('click', () => { const id = loading && loading.id; stopLoad(); if (id) view(id, ''); });
      n.appendChild(stop);
      body.appendChild(n);
    } else if (note) body.appendChild(el('div', 'bm-note', note));
    if (viewing) return renderView(body, viewing);
    if (!list.length) {
      body.appendChild(el('div', 'bm-empty', 'メッセージにマウスを乗せ、時刻の横の ☆ を押すと追加できます。フィードの記事は、「ディスカッション」の右隣の ☆ で追加できます。'));
      return;
    }
    if (!shown.length) {
      body.appendChild(el('div', 'bm-empty', '一致するブックマークはありません。'));
      return;
    }
    // 会話ごと: 今の会話を先頭に、ほかは新しく追加した順。会話の中は発言の順
    // 追加した順: 新しく追加したものから、会話の名前を添えて
    const groups = new Map();
    if (sort === 'added') {
      groups.set('', shown.sort((a, b) => b.savedAt - a.savedAt));
    } else {
      shown.sort((a, b) => (a.at || a.savedAt) - (b.at || b.savedAt));
      for (const b of shown) {
        if (!groups.has(b.path)) groups.set(b.path, []);
        groups.get(b.path).push(b);
      }
    }
    const order = [...groups.keys()].sort((a, b) => {
      if (a === location.pathname) return -1;
      if (b === location.pathname) return 1;
      return Math.max(...groups.get(b).map((x) => x.savedAt)) - Math.max(...groups.get(a).map((x) => x.savedAt));
    });
    const fmt12 = M.fmt12();
    for (const path of order) {
      const items = groups.get(path);
      if (sort !== 'added') body.appendChild(el('div', 'bm-group', chatName(items[0])));
      for (const b of items) {
        const row = el('div', 'bm-item');
        const go = el('button', 'bm-go');
        go.type = 'button';
        go.append(el('div', 'bm-text', (isFeed(b) && b.headline) || b.text || '(本文なし)'),
          el('div', 'bm-meta', [sort === 'added' ? chatName(b) : '', b.at ? M.when(b.at, fmt12, true) : '時刻不明', isFeed(b) ? '' : b.user ? '自分' : b.agent || M.otherName()].filter(Boolean).join(' ・ ')));
        if (b.memo && editing !== b.id) go.appendChild(el('div', 'bm-memo', b.memo));
        if (tagsOf(b).length) {
          const chips = el('div', 'bm-chips');
          for (const t of tagsOf(b)) chips.appendChild(chip(t));
          go.appendChild(chips);
        }
        go.addEventListener('click', () => jump(b.id));
        if (editing === b.id) {
          // メモの編集(Enter で保存、Esc で取り消し、欄の外を押しても保存)
          const box = el('div', 'bm-go');
          box.append(el('div', 'bm-text', (isFeed(b) && b.headline) || b.text || '(本文なし)'));
          const input = el('input', 'bm-memo-input');
          input.dataset.id = b.id;
          input.type = 'text';
          input.maxLength = 200;
          input.value = b.memo || '';
          input.placeholder = 'メモ(例: あとで聞き直す)';
          input.setAttribute('aria-label', 'メモ');
          const commit = (keep) => {
            if (editing !== b.id) return;
            editing = null;
            if (keep && marks[b.id]) {
              const v = input.value.trim();
              if (v) marks[b.id].memo = v; else delete marks[b.id].memo;
              save();
            }
            render();
          };
          input.addEventListener('keydown', (e) => {
            if (e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') { e.preventDefault(); commit(true); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); commit(false); }
          });
          input.addEventListener('blur', () => commit(true));
          box.append(input, el('div', 'bm-memo-hint', 'Enter で保存 ・ Esc で取り消し'));
          row.append(box);
          body.appendChild(row);
          setTimeout(() => input.focus());
          continue;
        }
        const edit = el('button', 'bm-del');
        edit.type = 'button';
        edit.setAttribute('aria-label', b.memo ? 'メモを編集' : 'メモを追加');
        edit.title = b.memo ? 'メモを編集' : 'メモを追加';
        edit.appendChild(pencil());
        edit.addEventListener('click', () => { editing = b.id; render(); });
        const del = el('button', 'bm-del');
        del.type = 'button';
        del.setAttribute('aria-label', 'ブックマークを削除');
        del.title = '削除';
        del.appendChild(cross());
        del.addEventListener('click', () => {
          removeMark(b.id);
          save();
          ensure();
          render();
        });
        const full = el('button', 'bm-del');
        full.type = 'button';
        full.setAttribute('aria-label', '全文を表示');
        full.title = '全文を表示';
        full.appendChild(docIcon());
        full.addEventListener('click', () => view(b.id, ''));
        const tagBtn = el('button', 'bm-del');
        tagBtn.type = 'button';
        tagBtn.setAttribute('aria-label', 'タグを付ける');
        tagBtn.setAttribute('aria-expanded', String(tagging === b.id));
        tagBtn.title = 'タグを付ける';
        tagBtn.appendChild(tagIcon());
        tagBtn.addEventListener('click', () => { tagging = tagging === b.id ? null : b.id; render(); });
        if (tagging === b.id) tagBtn.style.opacity = '1';
        const actions = el('div', 'bm-actions');
        actions.append(tagBtn);
        if (isFeed(b)) actions.append(edit, del); // 押すと全文を表示するので、全文のボタンは出さない
        else actions.append(full, edit, del);
        // 自分の発言は、定型文の追加のフォーム(設定画面)に入れて登録できる
        if (b.user && M.snippets) {
          const reuse = el('button', 'bm-del');
          reuse.type = 'button';
          reuse.setAttribute('aria-label', '定型文にする');
          reuse.title = '定型文にする';
          reuse.appendChild(reuseIcon());
          reuse.addEventListener('click', async () => {
            const text = (await markdownOf(b.id)).trim();
            M.newSnippet({ title: text.split('\n')[0].trim().slice(0, 40), text });
          });
          actions.prepend(reuse);
        }
        row.append(go, actions);
        body.appendChild(row);
        if (tagging === b.id) body.appendChild(tagPicker(b));
      }
    }
  }

  // ---------- タグ ----------
  function chip(id, button) {
    const t = TAGS.find(([x]) => x === id);
    const c = el(button ? 'button' : 'span', 'bm-chip', t ? t[1] : id);
    if (t) c.style.setProperty('--bm-tag', t[2]);
    if (button) c.type = 'button';
    return c;
  }
  // 一覧の上の絞り込み(タグが1つでも付いているときだけ出す)
  function renderTagFilter(box, total) {
    box.textContent = '';
    const counts = Object.fromEntries(TAGS.map(([id]) => [id, 0]));
    for (const b of Object.values(marks)) for (const t of tagsOf(b)) counts[t]++;
    if (tagFilter && !counts[tagFilter]) tagFilter = '';
    if (viewing || !total || !Object.values(counts).some((n) => n)) { box.style.display = 'none'; return; }
    box.style.display = '';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'タグで絞り込む');
    const all = chip('', true);
    all.classList.add('bm-all');
    all.textContent = 'すべて';
    all.setAttribute('aria-pressed', String(!tagFilter));
    all.addEventListener('click', () => { tagFilter = ''; render(); });
    box.appendChild(all);
    for (const [id, name] of TAGS) {
      if (!counts[id]) continue;
      const c = chip(id, true);
      c.textContent = `${name} ${counts[id]}`;
      c.setAttribute('aria-pressed', String(tagFilter === id));
      c.addEventListener('click', () => { tagFilter = tagFilter === id ? '' : id; render(); });
      box.appendChild(c);
    }
  }
  // ブックマークの下に出す、タグを付け外しするボタンの列
  function tagPicker(b) {
    const box = el('div', 'bm-picker');
    box.appendChild(el('span', '', 'タグ:'));
    for (const [id] of TAGS) {
      const c = chip(id, true);
      const on = tagsOf(b).includes(id);
      c.setAttribute('aria-pressed', String(on));
      c.title = on ? 'このタグを外す' : 'このタグを付ける';
      c.addEventListener('click', () => {
        const m = marks[b.id];
        if (!m) return;
        const cur = tagsOf(m);
        const next = cur.includes(id) ? cur.filter((x) => x !== id) : TAGS.map(([x]) => x).filter((x) => x === id || cur.includes(x));
        if (next.length) m.tags = next; else delete m.tags;
        save();
        render();
      });
      box.appendChild(c);
    }
    const close = el('button', 'bm-btn', '閉じる');
    close.type = 'button';
    close.style.marginLeft = 'auto';
    close.addEventListener('click', () => { tagging = null; render(); });
    box.appendChild(close);
    return box;
  }

  // ---------- 全文の表示 ----------
  function view(id, msg) {
    if (!marks[id]) return;
    editing = null;
    viewing = id;
    note = msg || '';
    open();
    const p = panel();
    if (p) { p.querySelector('.bm-body').scrollTop = 0; const back = p.querySelector('.bm-back'); if (back) back.focus(); }
  }
  function backToList() {
    viewing = null;
    note = '';
    render();
  }

  function renderView(body, id) {
    const b = marks[id];
    const bar = el('div', 'bm-bar');
    const back = el('button', 'bm-btn bm-back', '← 一覧へ');
    back.type = 'button';
    back.addEventListener('click', backToList);
    const feed = isFeed(b);
    const go = el('button', 'bm-btn primary', feed ? 'フィードで表示' : 'メッセージへ移動');
    go.type = 'button';
    go.addEventListener('click', () => (feed ? showInFeed(id) : jump(id)));
    // 本文のコピー: 「コピー」は表示している文字を、「Markdownとしてコピー」は **太字** や箇条書きなどの記号つきの文章をコピーする
    const copy = el('button', 'bm-btn', 'コピー');
    copy.type = 'button';
    const copyMd = el('button', 'bm-btn', 'Markdownとしてコピー');
    copyMd.type = 'button';
    copyMd.title = '**太字** や箇条書きなどの書式を、記号のままコピーします';
    const done = (btn, label, ok) => {
      btn.textContent = ok ? 'コピーしました' : 'コピーできませんでした';
      clearTimeout(btn.__museT);
      btn.__museT = setTimeout(() => { btn.textContent = label; }, 1500);
    };
    copy.addEventListener('click', async () => {
      const text = `${feed && b.headline ? b.headline + '\n\n' : ''}${doc.innerText || doc.textContent || ''}`.replace(/\n{3,}/g, '\n\n').trim();
      done(copy, 'コピー', !!text && await M.copyText(text));
    });
    copyMd.addEventListener('click', async () => {
      const md = await markdownOf(id);
      const text = feed && b.headline ? `# ${b.headline}\n\n${md}`.trim() : md;
      done(copyMd, 'Markdownとしてコピー', !!text && await M.copyText(text));
    });
    bar.append(back, go, copy, copyMd);
    body.appendChild(bar);
    const chat = chatName(b);
    body.appendChild(el('div', 'bm-view-meta', [chat, b.at ? M.when(b.at, M.fmt12(), true) : '時刻不明', feed ? '' : b.user ? '自分' : b.agent || M.otherName()].filter(Boolean).join(' ・ ')));
    if (b.memo) body.appendChild(el('div', 'bm-memo bm-view-memo', b.memo));
    const head = feed ? el('div', 'bm-feed-head') : null;
    if (head) { head.appendChild(el('span', '', b.headline || '(見出しなし)')); body.appendChild(head); }
    const doc = el('div', 'bm-doc');
    if (Array.isArray(b.body) && b.body.length) {
      if (hasRich(b.body)) build(b.body, doc);
      else markdown(sourceText(b.body), doc); // Markdown の記号のままの本文は整えて表示する
    }
    else doc.textContent = b.text || '(本文なし)';
    body.appendChild(doc);
    if (feed) {
      // 保存した画像(アイコンは見出しの左に)
      const imgs = el('div', 'bm-imgs');
      body.appendChild(imgs);
      const key = M.FEED_IMG_PREFIX + b.unit;
      try {
        chrome.storage.local.get(key, (v) => {
          const d = v && v[key];
          if (!d || viewing !== id || !imgs.isConnected) return;
          const ic = d.icon && savedImage(d.icon, '');
          if (ic) head.prepend(ic);
          for (const src of d.images || []) { const img = savedImage(src, '記事の画像'); if (img) imgs.appendChild(img); }
        });
      } catch (e) {}
      return;
    }
    if (!b.body) body.appendChild(el('div', 'bm-partial', '保存されているのは冒頭の一部だけです。このメッセージが画面に読み込まれると、全文が保存されます。'));
    else if (b.len >= MAX_CHARS) body.appendChild(el('div', 'bm-partial', `とても長いメッセージのため、先頭の約${MAX_CHARS.toLocaleString()}文字だけを保存しています。`));
  }

  // ブックマークの本文を Markdown で。画面にあるメッセージなら Muse の元の文章を、なければ保存した本文から組み立てる
  async function markdownOf(id) {
    const b = marks[id];
    if (!b) return '';
    if (findMessage(id)) {
      const t = await M.requestMarkdown(id);
      if (t != null && t.trim()) return t;
    }
    if (Array.isArray(b.body) && b.body.length) return hasRich(b.body) ? toMarkdown(b.body) : sourceText(b.body);
    return b.text || '';
  }

  // ---------- ダイジェスト書き出し ----------
  // ブックマークした発言を1つの Markdown に。会話ごと(最初の発言が古い会話から)にまとめ、会話の中は発言の順。
  // 発言の形は会話の書き出しと同じ(common.js の mdMessage)
  async function digest() {
    const time = (b) => b.at || b.savedAt;
    const items = matched().sort((a, b) => time(a) - time(b));
    const texts = new Map(await Promise.all(items.map(async (b) => {
      const text = await markdownOf(b.id);
      // 保存した本文が途中までのとき(古い形式・とても長い発言)は、そのことを書き添える
      const cut = !findMessage(b.id) && (!b.body || b.len >= MAX_CHARS);
      return [b.id, cut ? `${text}\n\n*(保存されているのはここまでです)*` : text];
    })));
    const groups = new Map();
    for (const b of items) groups.set(b.path, [...(groups.get(b.path) || []), b]);
    const out = ['# ブックマーク', '', `- 書き出し日時: ${M.mdStamp(Date.now())}`, `- メッセージ: ${items.length}件`];
    for (const list of groups.values()) {
      out.push('', `## ${fullName(list[0])}`);
      for (const b of list) out.push(...M.mdMessage(isFeed(b) ? b.headline || 'フィードの記事' : b.user ? '自分' : b.agent || M.otherName(), b.at, texts.get(b.id)));
    }
    return M.mdDocument(out);
  }
  function digestBar() {
    const bar = el('div', 'bm-digest');
    const button = (label, done, run) => {
      const b = el('button', 'bm-btn', label);
      b.type = 'button';
      b.addEventListener('click', async () => {
        let ok = false;
        try { ok = await run(await digest()); } catch (e) {}
        b.textContent = ok ? done : 'できませんでした';
        clearTimeout(b.__museT);
        b.__museT = setTimeout(() => { b.textContent = label; }, 1500);
      });
      return b;
    };
    bar.append(el('span'),
      button('ファイルに保存', '保存しました', (md) => {
        const d = new Date(), two = (n) => String(n).padStart(2, '0');
        M.saveMarkdown(`muse-bookmarks-${M.dayKey(d).replace(/-/g, '')}-${two(d.getHours())}${two(d.getMinutes())}.md`, md);
        return true;
      }),
      button('コピー', 'コピーしました', (md) => M.copyText(md)));
    return bar;
  }

  // ---------- 移動 ----------
  const findMessage = M.findMessage;
  const NOT_LOADED = 'このメッセージはまだ読み込まれていないため、保存した本文を表示しています。';

  // 見つからなかったとき: 自動で読み込むか、全文を表示する
  function fallback(id) {
    if (autoLoad) startLoad(id);
    else view(id, NOT_LOADED);
  }

  function jump(id) {
    const b = marks[id];
    if (!b) return;
    if (isFeed(b)) return view(id, ''); // フィードの記事は入れ替わるので、まず保存した内容を見せる
    stopLoad();
    if (b.path === location.pathname) {
      const target = findMessage(id);
      if (target) {
        // 読み込み済みでも、離れた位置へのスムーズスクロールは途中で Muse が表示を組み立て直してずれるので、
        // 自動読み込みのあとと同じく、すぐに動かして落ち着くまで合わせ直す
        if (viewing || note) backToList();
        settle(id);
      } else {
        fallback(id);
      }
      return;
    }
    // 別の会話: Muse(Next.js)の画面の切り替えで移動し(再読み込みしない)、メッセージが出るのを待つ。
    // 切り替えが使えなければ、ページを読み込み直して移動する
    M.navigate(b.path).then((ok) => {
      if (ok) {
        backToList(); // 「この会話」の表示を、移動先に合わせる
        return waitAndScroll(id);
      }
      try { sessionStorage.setItem(JUMP, id); } catch (e) {}
      location.assign(b.path);
    });
  }

  // 読み込み直して移動してきたとき
  function resumeJump() {
    let id = null;
    try { id = sessionStorage.getItem(JUMP); sessionStorage.removeItem(JUMP); } catch (e) {}
    if (id) (id.startsWith(FEED) ? waitFeed(id) : waitAndScroll(id));
  }

  // フィードの記事を画面で示す。今のフィードになければ(入れ替わった)、保存した内容を表示したまま知らせる
  const NOT_IN_FEED = 'この記事は今のフィードに見つかりませんでした(新しい記事に入れ替わった可能性があります)。保存した内容を表示しています。';
  function showInFeed(id) {
    const b = marks[id];
    if (!b) return;
    const a = feedArticle(b.unit);
    if (a) return M.scrollToMessage(a, 'center', 'smooth');
    if (location.pathname === '/feed') return view(id, NOT_IN_FEED);
    M.navigate('/feed').then((ok) => {
      if (ok) return waitFeed(id);
      try { sessionStorage.setItem(JUMP, id); } catch (e) {}
      location.assign('/feed');
    });
  }
  // フィードを開いたあと、記事が出るのを待つ。記事が並んでから 2 秒たっても見つからなければあきらめる
  function waitFeed(id) {
    const until = Date.now() + 15000;
    let shownAt = 0;
    (function wait() {
      const b = marks[id];
      if (!b) return;
      const a = feedArticle(b.unit);
      if (a) return M.scrollToMessage(a, 'center');
      if (!shownAt && document.querySelector(ARTICLE)) shownAt = Date.now();
      if ((shownAt && Date.now() - shownAt > 2000) || Date.now() > until) return view(id, NOT_IN_FEED);
      setTimeout(wait, 300);
    })();
  }

  // 会話を開いたあと、メッセージが表示されるまで待って移動する。
  // 会話のメッセージが出てから1.5秒たっても見つからなければ(まだ読み込まれていない)、自動で読み込むか全文を表示する
  function waitAndScroll(id) {
    const until = Date.now() + 15000;
    let shownAt = 0, arrived = false;
    (function wait() {
      if (!marks[id]) return;
      const there = location.pathname === marks[id].path;
      if (arrived && !there) return; // 待っている間に、ほかの会話やページへ移った
      arrived = arrived || there;
      const target = findMessage(id);
      if (target) return settle(id);
      const ready = there && M.messages().length && paneReady();
      if (ready && !shownAt) shownAt = Date.now();
      if (shownAt && Date.now() - shownAt > 1500) return fallback(id);
      if (Date.now() < until) return setTimeout(wait, 300);
      if (there) fallback(id); else view(id, NOT_LOADED);
    })();
  }

  // ---------- 過去のメッセージの自動読み込み ----------
  // 会話の一覧を一番上までスクロールして、Muse に過去のメッセージを読み込ませる。見つかったら移動する。
  // 6秒続けて件数が増えなければ(会話の先頭まで読み込んだ)、あきらめて全文を表示する
  const LOAD_LIMIT = 120000;
  const scroller = () => M.scrollerOf(document.querySelector('[data-message-id]'));
  const loadingText = () => `過去のメッセージを読み込んでいます…(読み込み済み ${loading.count} 件)`;
  function startLoad(id) {
    stopLoad();
    const st = { id, path: location.pathname, count: document.querySelectorAll('[data-message-id]').length, still: 0, timer: 0, until: Date.now() + LOAD_LIMIT };
    loading = st;
    viewing = null;
    note = '';
    if (panel()) render(); else open();
    const step = () => {
      if (loading !== st) return;
      if (location.pathname !== st.path) { // 読み込んでいる間に、ほかの会話やページへ移った
        loading = null;
        render();
        return;
      }
      const target = findMessage(id);
      if (target) {
        loading = null;
        backToList();
        settle(id);
        return;
      }
      const n = document.querySelectorAll('[data-message-id]').length;
      if (n > st.count) { st.count = n; st.still = 0; } else st.still++;
      if (st.still >= 12 || Date.now() > st.until) {
        loading = null;
        view(id, '会話を読み込みましたが、このメッセージは見つかりませんでした(削除されたか、ほかの会話へ移された可能性があります)。保存した本文を表示しています。');
        return;
      }
      const s = scroller();
      if (s) {
        // 一番上へ(下から積み上げる並びでは scrollTop が負になるので、十分に小さい値を入れる)。
        // すでに一番上なら少し戻して、次の回にもう一度上へ動かす(読み込みのきっかけを作る)
        const before = s.scrollTop;
        s.scrollTop = -s.scrollHeight;
        if (s.scrollTop === before) s.scrollTop = before + 80;
      }
      // 件数だけを書き換える(一覧ごと作り直すと、「中止」を押している途中のボタンが入れ替わって効かないことがある)
      const text = panel() && panel().querySelector('.bm-loading > span');
      if (text) text.textContent = loadingText(); else render();
      st.timer = setTimeout(step, 500);
    };
    st.timer = setTimeout(step, 100);
  }
  // 見つけたメッセージを画面の中央に合わせる。
  // 見つけた直後は、Muse が過去のメッセージを読み込んだり、新しい側のメッセージの表示を組み立て直したりして
  // 位置がずれ続ける(下から積み上げる並びなので、下側の高さが変わると上下に動く)。そこで、
  // - スムーズスクロールを使わず、すぐに動かす(途中の位置で測って合わせ直すと行き過ぎるため)
  // - 位置と件数が 1.2 秒続けて変わらなくなるまで合わせ直す(最短 1.5 秒・最長 10 秒)
  // - その間にユーザーがスクロールやキー操作をしたら、すぐにやめる
  // 見えている範囲(入力欄が会話の上に重なっている分は除く)
  function visibleBox(s) {
    const sr = s.getBoundingClientRect();
    let top = Math.max(sr.top, 0), bottom = Math.min(sr.bottom, window.innerHeight);
    const input = M.composerInput && M.composerInput();
    if (input) {
      const cr = M.composerLayout(input).card.getBoundingClientRect();
      if (cr.top > top + 100 && cr.top < bottom) bottom = cr.top - 8;
    }
    return { top, bottom, height: bottom - top };
  }
  let settling = null;
  function settle(id) {
    if (settling) settling.stop();
    const started = Date.now();
    let calm = 0, lastCount = -1, timer = 0;
    const stop = () => {
      clearTimeout(timer);
      ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((t) => window.removeEventListener(t, stop, true));
      if (settling === me) settling = null;
    };
    const me = { stop };
    settling = me;
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((t) => window.addEventListener(t, stop, { capture: true, passive: true }));
    const tick = () => {
      if (settling !== me) return;
      const target = findMessage(id);
      const s = target && M.scrollerOf(target);
      if (!target || !s) { stop(); if (target) M.scrollToMessage(target, 'center'); return; }
      const r = target.getBoundingClientRect();
      const v = visibleBox(s);
      // 画面より長いメッセージは先頭を見える範囲の上に合わせる
      const delta = r.height > v.height - 48 ? r.top - v.top - 24 : (r.top + r.height / 2) - (v.top + v.height / 2);
      const count = document.querySelectorAll('[data-message-id]').length;
      if (Math.abs(delta) > 2) {
        s.scrollTo({ top: s.scrollTop + delta, behavior: 'instant' });
        calm = 0;
      } else if (count === lastCount) calm++;
      else calm = 0;
      lastCount = count;
      const elapsed = Date.now() - started;
      if ((calm >= 8 && elapsed > 1500) || elapsed > 10000) {
        stop();
        target.classList.add('muse-helper-flash'); // 位置は動かさずに光らせる
        clearTimeout(target.__museFlash);
        target.__museFlash = setTimeout(() => target.classList.remove('muse-helper-flash'), 1600);
        return;
      }
      timer = setTimeout(tick, 150);
    };
    tick();
  }

  function stopLoad() {
    if (!loading) return;
    clearTimeout(loading.timer);
    loading = null;
  }

  function onEsc(e) {
    if (e.target.classList.contains('bm-memo-input')) return false; // メモの入力の取り消し
    if (viewing && !loading) backToList(); else hide();
  }

  // ほかのスクリプト(keys.js・settings.js)から使う
  M.bookmarks = {
    open, hide, toggle: toggleOpen, count: () => Object.keys(marks).length,
    // コマンドパレット(palette.js)から: 一覧(保存した新しい順)と、そのメッセージへの移動
    list: () => Object.entries(marks)
      .map(([id, b]) => ({ id, path: b.path, chat: chatName(b), text: (isFeed(b) && b.headline) || b.text || '', memo: b.memo || '', user: !!b.user, savedAt: b.savedAt || 0 }))
      .sort((a, b) => b.savedAt - a.savedAt),
    jump,
  };

  // ---------- 起動 ----------
  const ensureSoon = M.settled(() => { if (M.alive()) ensure(); }, 250);
  new MutationObserver((list) => {
    if (!list.every((m) => m.target.closest && m.target.closest(`.${BTN}, .${FEED_BTN}, #${PANEL}`))) ensureSoon();
  }).observe(document.documentElement, { childList: true, subtree: true });

  try {
    chrome.storage.local.get([KEY, M.BOOKMARK_SORT_KEY, M.SIDEBAR_BADGE_KEY, M.THREAD_NAMES_KEY, M.BOOKMARK_AUTOLOAD_KEY], (v) => {
      autoLoad = !(v && v[M.BOOKMARK_AUTOLOAD_KEY] === false);
      names = (v && v[M.THREAD_NAMES_KEY]) || {};
      // v0.9.5 までに、会話ではないページ(/feed など)の組を覚えてしまっていたものは消す
      const bad = Object.keys(names).filter((p) => !M.isThreadPath(p));
      if (bad.length) {
        names = Object.fromEntries(Object.entries(names).filter(([p]) => M.isThreadPath(p)));
        try { chrome.storage.local.set({ [M.THREAD_NAMES_KEY]: names }); } catch (e) {}
      }
      marks = (v && v[KEY] && typeof v[KEY] === 'object' && v[KEY]) || {};
      sort = v && v[M.BOOKMARK_SORT_KEY] === 'added' ? 'added' : 'chat';
      sidebarBadge = !(v && v[M.SIDEBAR_BADGE_KEY] === false);
      loaded = true;
      ensure();
      render();
      resumeJump();
      cleanFeedImages();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[M.SIDEBAR_BADGE_KEY]) { sidebarBadge = changes[M.SIDEBAR_BADGE_KEY].newValue !== false; badges(); }
      if (changes[M.BOOKMARK_AUTOLOAD_KEY]) autoLoad = changes[M.BOOKMARK_AUTOLOAD_KEY].newValue !== false;
      if (changes[M.THREAD_NAMES_KEY]) { names = changes[M.THREAD_NAMES_KEY].newValue || {}; badges(); }
      if (!changes[KEY]) return;
      marks = changes[KEY].newValue || {};
      ensure();
      render();
    });
  } catch (e) {}
});
