// Markdown を要素にする共通の部品(isolated world)。自分のメッセージの表示(own-markdown.js)と、
// 入力欄のプレビュー・色付け(composer-markdown.js)で使う。MuseHelper.markdown = { BOX, HL, render, container, highlight }
// - render(src): 書式を付けた要素の DocumentFragment(書式を1つも使っていなければ null。URL を自動でリンクにしたものは数えない)。
//   要素は DOM で組み立て、文字は文字として入れる(HTML としては読まない)。リンクは http(s) と mailto だけ
// - container(frag, { own }): render の結果を、Muse が返信の Markdown を入れているのと同じ入れ物(.prose > .ur-sm)に入れた要素
//   (外側は .muse-helper-md)。own は自分のメッセージの吹き出しの中に置くとき(文字の色を吹き出しに合わせる)
// - highlight(src): 入力欄の色付け用。src の文字を1文字も変えずに、記号や書式の部分を span で包んだ DocumentFragment
//   (textContent は src と同じ。入力欄の文字と重ねるので、文字の幅が変わる太字・等幅・斜体は使わず、色と下線だけで表す)
// - 見た目は Muse の返信と同じにするため、Muse が返信の Markdown に使っている要素の形とクラス(.prose・.ur-sm・.hatch-md-code・
//   Tailwind のクラス)をそのまま使い、Muse の CSS で描かせる(色・明るい表示/暗い表示も Muse に従う)。
//   Muse の返信の吹き出し(.hatch-chat-groupable-bubble)が中の .prose に付けている調整のクラスも、外側の .muse-helper-md に付ける
(() => {
  'use strict';
  const M = MuseHelper;
  if (M.markdown) return;
  const BOX = 'muse-helper-md';
  const OWN = 'muse-helper-md-own-colors';

  // Muse の返信の吹き出し・本文・Markdown の入れ物のクラス(2026-12 の muse.ai の返信から写したもの)
  const BUBBLE_CLS = 'break-words [&_.prose]:!text-[16px] [&_.prose]:!leading-[22px] [&_.prose_h1]:!mt-2 [&_.prose_h2]:!mt-2 ' +
    '[&_.prose_h3]:!mt-2 [&_.prose_h4]:!mt-2 [&_.prose_h5]:!mt-2 [&_.prose_h6]:!mt-2 [&_.prose_li]:!my-0 [&_.prose_ol]:!mt-0 ' +
    '[&_.prose_ol]:!mb-1 [&_.prose_p]:!my-0 [&_.prose_ul]:!mt-0 [&_.prose_ul]:!mb-1 [&_.prose>div]:!mb-0 [&_.prose>div]:!gap-2';
  const PROSE_CLS = 'prose !text-[15px] !leading-[24px] text-text-primary [&_a]:text-hatch-accent [&_code]:bg-fill-code-block ' +
    '[&_code]:text-hatch-accent-hover [&_strong]:text-text-primary';
  const ROOT_CLS = 'ur-sm mb-6 flex flex-col gap-5';
  const LIST_CLS = 'list-inside whitespace-normal [li_&]:ps-6';
  const LI_CLS = 'py-1 [&>p]:inline';
  const HEAD_CLS = ['text-3xl', 'text-2xl', 'text-xl', 'text-lg', 'text-base', 'text-sm'];
  const QUOTE_CLS = 'border-muted-foreground/30 text-muted-foreground my-4 border-s-4 ps-4 italic';
  const LINK_CLS = 'text-text-primary-link no-underline hover:!underline';
  const BTN_CLS = 'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full focus:not-focus-visible:outline-none ' +
    'transition-transform duration-150 ease-in-out disabled:cursor-not-allowed disabled:opacity-50 select-none size-7 ' +
    'hover:enabled:bg-fill-secondary-elevated enabled:active:filter-[brightness(0.965)] dark:enabled:active:filter-[brightness(0.9)]';
  const CODE_STYLE = 'content-visibility: auto; contain-intrinsic-block-size: auto calc(var(--hatch-md-code-header-size) + ' +
    'var(--hatch-md-code-end-padding) + 2 * var(--hatch-md-code-font-size) * var(--hatch-md-code-line-height)); ' +
    '--hatch-md-code-scrollbar-reserve: clamp(0px, (196px + 2 * var(--hatch-md-code-inline-padding) - 100%) * 1000, 10px);';
  // Muse の「コードをコピー」のアイコン
  const COPY_ICON = [
    ['M18.63 16.11C18.8 16.11 18.96 16.1 19.1 16.09C19.55 16.05 19.79 15.98 19.96 15.89C20.36 15.69 20.69 15.36 20.89 14.96C20.98 14.79 21.05 14.55 21.09 14.1C21.12 13.64 21.13 13.05 21.13 12.2L21.13 5.8C21.13 4.95 21.12 4.36 21.09 3.9C21.05 3.45 20.98 3.21 20.89 3.04C20.69 2.64 20.36 2.31 19.96 2.11C19.79 2.02 19.55 1.95 19.1 1.91C18.64 1.88 18.05 1.88 17.2 1.88L12.8 1.88C11.95 1.88 11.36 1.88 10.9 1.91C10.45 1.95 10.21 2.02 10.04 2.11C9.64 2.31 9.31 2.64 9.11 3.04C9.02 3.21 8.95 3.45 8.91 3.9C8.9 4.04 8.89 4.2 8.89 4.38L7.14 4.38C7.15 4.15 7.15 3.95 7.17 3.76C7.21 3.2 7.31 2.71 7.55 2.24C7.92 1.51 8.51 0.92 9.24 0.55C9.71 0.31 10.2 0.21 10.76 0.17C11.3 0.12 11.97 0.13 12.8 0.13L17.2 0.13C18.03 0.13 18.7 0.12 19.24 0.17C19.8 0.21 20.29 0.31 20.76 0.55C21.49 0.92 22.08 1.51 22.45 2.24C22.69 2.71 22.79 3.2 22.83 3.76C22.88 4.3 22.88 4.97 22.88 5.8L22.88 12.2C22.88 13.03 22.88 13.7 22.83 14.24C22.79 14.8 22.69 15.29 22.45 15.76C22.08 16.49 21.49 17.08 20.76 17.45C20.29 17.69 19.8 17.79 19.24 17.83C19.05 17.85 18.85 17.86 18.63 17.86V16.11Z', false],
    ['M6.8 23.88C5.97 23.88 5.3 23.88 4.76 23.83C4.2 23.79 3.71 23.69 3.24 23.45C2.51 23.08 1.92 22.49 1.55 21.76C1.31 21.29 1.21 20.8 1.17 20.24C1.12 19.7 1.13 19.03 1.13 18.2L1.13 11.8C1.13 10.97 1.12 10.3 1.17 9.76C1.21 9.2 1.31 8.71 1.55 8.24C1.92 7.51 2.51 6.92 3.24 6.55C3.71 6.31 4.2 6.21 4.76 6.17C5.3 6.12 5.97 6.13 6.8 6.13L11.2 6.13C12.03 6.13 12.7 6.12 13.24 6.17C13.8 6.21 14.29 6.31 14.76 6.55C15.49 6.92 16.08 7.51 16.45 8.24C16.69 8.71 16.79 9.2 16.83 9.76C16.88 10.3 16.88 10.97 16.88 11.8L16.88 18.2C16.88 19.03 16.88 19.7 16.83 20.24C16.79 20.8 16.69 21.29 16.45 21.76C16.08 22.49 15.49 23.08 14.76 23.45C14.29 23.69 13.8 23.79 13.24 23.83C12.7 23.88 12.03 23.88 11.2 23.88H6.8ZM11.2 22.13C12.05 22.13 12.64 22.12 13.1 22.09C13.55 22.05 13.79 21.98 13.96 21.89C14.36 21.69 14.69 21.36 14.89 20.96C14.98 20.79 15.05 20.55 15.09 20.1C15.12 19.64 15.13 19.05 15.13 18.2L15.13 11.8C15.13 10.95 15.12 10.36 15.09 9.9C15.05 9.45 14.98 9.21 14.89 9.04C14.69 8.64 14.36 8.31 13.96 8.11C13.79 8.02 13.55 7.95 13.1 7.91C12.64 7.88 12.05 7.88 11.2 7.88L6.8 7.88C5.95 7.88 5.36 7.88 4.9 7.91C4.45 7.95 4.21 8.02 4.04 8.11C3.64 8.31 3.31 8.64 3.11 9.04C3.02 9.21 2.95 9.45 2.91 9.9C2.88 10.36 2.88 10.95 2.88 11.8L2.88 18.2C2.88 19.05 2.88 19.64 2.91 20.1C2.95 20.55 3.02 20.79 3.11 20.96C3.31 21.36 3.64 21.69 4.04 21.89C4.21 21.98 4.45 22.05 4.9 22.09C5.36 22.12 5.95 22.13 6.8 22.13H11.2Z', true],
  ];

  // Muse の CSS に任せない分だけ。自分のメッセージの吹き出しの中では、文字の色を吹き出しの色(text-chat-user-text)に合わせる
  const style = document.createElement('style');
  style.textContent = `
    .${BOX} { min-width: 0; text-align: start; }
    .${OWN} .prose, .${OWN} .prose :is(h1, h2, h3, h4, h5, h6, strong, em, del, th, td, li, blockquote, a) { color: inherit !important; }
    .${OWN} .prose blockquote { opacity: .8; border-color: currentColor; }
    .${OWN} .prose a { text-decoration: underline !important; text-underline-offset: 2px; }
    .${OWN} .prose ul > li::marker, .${OWN} .prose ol > li::marker, .${OWN} .prose ul > li::before { color: inherit; }
    /* コードは Muse の地の色(黒・白)だと吹き出しのアクセントの色に合わないので、吹き出しの色を暗くした半透明にする */
    .${OWN} .prose code { background-color: rgba(0,0,0,.2) !important; color: inherit !important; }
    .${OWN} .prose .hatch-md-code { background-color: rgba(0,0,0,.2) !important; }
    .${OWN} .prose .hatch-md-code pre, .${OWN} .prose .hatch-md-code code { background-color: transparent !important; color: inherit !important; }
    .${OWN} .prose .hatch-md-code-header { color: inherit !important; opacity: .7; }`;
  document.documentElement.appendChild(style);

  // ---------- Markdown を要素にする ----------
  const h = (tag, ...kids) => {
    const e = document.createElement(tag);
    for (const k of kids) if (k != null) e.append(k);
    return e;
  };
  const hc = (tag, cls, ...kids) => {
    const e = h(tag, ...kids);
    if (cls) e.className = cls;
    return e;
  };
  // 文字の中の改行を <br> にする(Muse は段落の中の改行を <br> で出す)。<code> の中はそのまま
  function breaks(node) {
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && n.parentElement.closest('code') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const hits = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data.includes('\n')) hits.push(n);
    for (const n of hits) {
      const parts = n.data.split('\n');
      const frag = document.createDocumentFragment();
      parts.forEach((t, k) => { if (k) frag.append(h('br')); if (t) frag.append(t); });
      n.replaceWith(frag);
    }
    return node;
  }

  function copyButton(getText) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    for (const [d, evenodd] of COPY_ICON) {
      const p = document.createElementNS(NS, 'path');
      if (evenodd) { p.setAttribute('fill-rule', 'evenodd'); p.setAttribute('clip-rule', 'evenodd'); }
      p.setAttribute('d', d);
      svg.append(p);
    }
    const icon = hc('span', 'inline-flex shrink-0 items-center justify-center m-0.5', svg);
    icon.style.cssText = 'width: 20px; height: 20px;';
    const b = hc('button', BTN_CLS, icon);
    b.type = 'button';
    b.setAttribute('aria-label', 'コードをコピー');
    b.dataset.slot = 'button';
    b.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const ok = await M.copyText(getText());
      if (M.toast) M.toast(ok ? 'コードをコピーしました' : 'コピーできませんでした');
    });
    return hc('span', 'contents', b);
  }

  // Muse の返信のコードブロックと同じ形(見出しに言語とコピーのボタン。色分けは code-highlight.js。対応していない言語はそのまま)
  function codeBlock(text, lang) {
    let colored = null;
    try { colored = M.highlightCode ? M.highlightCode(text, lang) : null; } catch (e) { colored = null; }
    const code = h('code', colored || text);
    const body = hc('div', 'ur-sm-code', h('div', h('div', hc('pre', 'chl', code))));
    body.setAttribute('dir', 'ltr');
    if (lang) body.dataset.lang = lang;
    const actions = hc('div', 'hatch-md-code-actions', copyButton(() => text));
    actions.dataset.copyExclude = 'true';
    const wrap = hc('div', 'hatch-md-code', hc('div', 'hatch-md-code-header', h('span', lang || ''), actions), body);
    wrap.dataset.hatchCodeBlock = 'true';
    wrap.style.cssText = CODE_STYLE;
    return wrap;
  }

  // 行の中の書式。marked.used に、書式を1つでも使ったか(URL を自動でリンクにしたものは数えない)を残す
  const INLINE = [
    ['esc', /\\([!-/:-@[-`{-~])/y],
    ['code', /(`+)([^`][\s\S]*?)\1(?!`)/y],
    ['link', /\[([^\]\n]+)\]\(\s*(https?:\/\/[^\s)]+|mailto:[^\s)]+)\s*\)/y],
    ['url', /https?:\/\/[^\s<>"'「」『』（）【】]+/y],
    ['strong', /\*\*(?=\S)([\s\S]*?\S)\*\*/y],
    ['strong_', /__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}])/uy],
    ['del', /~~(?=\S)([\s\S]*?\S)~~/y],
    ['em', /\*(?=[^\s*])([\s\S]*?[^\s*])\*(?!\*)/y],
    ['em_', /_(?=[^\s_])([\s\S]*?[^\s_])_(?![\p{L}\p{N}])/uy],
  ];
  const WORD = /[\p{L}\p{N}]/u;
  function inline(text, marked) {
    const out = document.createDocumentFragment();
    let buf = '';
    const flush = () => { if (buf) { out.append(buf); buf = ''; } };
    for (let i = 0; i < text.length;) {
      const c = text[i];
      let hit = null;
      if ('\\`[h*_~'.includes(c)) {
        for (const [kind, re] of INLINE) {
          // 単語の途中の _ と、英数字に続く URL は書式として読まない(snake_case など)
          if ((kind === 'strong_' || kind === 'em_' || kind === 'url') && i > 0 && WORD.test(text[i - 1])) continue;
          re.lastIndex = i;
          const m = re.exec(text);
          if (m) { hit = [kind, m]; break; }
        }
      }
      if (!hit) { buf += c; i++; continue; }
      const [kind, m] = hit;
      let len = m[0].length;
      flush();
      if (kind === 'esc') { out.append(m[1]); marked.used = true; } // \* などは記号そのもの
      else if (kind === 'code') {
        let t = m[2];
        if (/^ .* $/.test(t) && t.trim()) t = t.slice(1, -1);
        out.append(h('code', t));
        marked.used = true;
      } else if (kind === 'link' || kind === 'url') {
        let href = kind === 'link' ? m[2] : m[0];
        if (kind === 'url') { // 文の終わりの句読点や閉じかっこは URL に含めない
          const trimmed = href.replace(/[.,;:!?。、，．！？)\]}'"]+$/, '');
          len = trimmed.length;
          href = trimmed;
        }
        const a = hc('a', LINK_CLS, kind === 'link' ? inline(m[1], marked) : href);
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer nofollow';
        out.append(h('span', a)); // Muse もリンクを <span> で包んでいる
        if (kind === 'link') marked.used = true;
      } else {
        const tag = kind.startsWith('strong') ? 'strong' : kind.startsWith('em') ? 'em' : 'del';
        out.append(h(tag, inline(m[1], marked)));
        marked.used = true;
      }
      i += len;
    }
    flush();
    return out;
  }

  const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/;
  const fenceEnd = (mark) => new RegExp(`^ {0,3}${mark[0]}{${mark.length},}\\s*$`); // コードブロックを閉じる行
  const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
  const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  const QUOTE = /^ {0,3}> ?/;
  const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
  const TABLE_SEP = /^ *\|? *:?-+:? *(\| *:?-+:? *)+\|? *$|^ *\| *:?-+:? *\| *$/;
  const indentOf = (s) => s.replace(/\t/g, '    ').match(/^ */)[0].length;
  // 行の頭の空白を、n 文字ぶんまで取る(タブは4文字と数える)
  function dedent(s, n) {
    let i = 0;
    for (let w = 0; w < n && (s[i] === ' ' || s[i] === '\t'); i++) w += s[i] === '\t' ? 4 : 1;
    return s.slice(i);
  }
  const blank = (s) => !s.trim();
  const startsBlock = (s) => FENCE.test(s) || HEADING.test(s) || HR.test(s) || QUOTE.test(s) || ITEM.test(s);

  function cells(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  }

  // 行の並びをブロックの要素にする
  function blocks(lines, marked) {
    const out = document.createDocumentFragment();
    for (let i = 0; i < lines.length;) {
      const line = lines[i];
      if (blank(line)) { i++; continue; }
      let m;
      if ((m = FENCE.exec(line))) { // コードブロック(閉じていなければ最後まで)
        const close = fenceEnd(m[1]);
        const body = [];
        for (i++; i < lines.length && !close.test(lines[i]); i++) body.push(lines[i]);
        i++;
        out.append(codeBlock(body.join('\n'), m[2]));
        marked.used = true;
        continue;
      }
      if ((m = HEADING.exec(line))) {
        const hd = hc(`h${m[1].length}`, `mt-6 mb-2 font-semibold ${HEAD_CLS[m[1].length - 1]}`, inline(m[2], marked));
        hd.setAttribute('dir', 'auto');
        out.append(hd);
        marked.used = true;
        i++;
        continue;
      }
      if (HR.test(line)) { out.append(hc('div', 'ur-sm-atom', h('hr'))); marked.used = true; i++; continue; }
      if (QUOTE.test(line)) {
        const body = [];
        for (; i < lines.length && QUOTE.test(lines[i]); i++) body.push(lines[i].replace(QUOTE, ''));
        const q = hc('blockquote', QUOTE_CLS, blocks(body, marked));
        q.setAttribute('dir', 'ltr');
        out.append(q);
        marked.used = true;
        continue;
      }
      if (ITEM.test(line)) {
        const end = listEnd(lines, i);
        out.append(list(lines.slice(i, end), marked));
        marked.used = true;
        i = end;
        continue;
      }
      if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
        const head = cells(line);
        const aligns = cells(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : /^:-/.test(c) ? 'left' : ''));
        const row = (vals, tag) => h('tr', ...head.map((_, k) => {
          const td = hc(tag, aligns[k] ? `ur-sm-${aligns[k]}` : '', inline(vals[k] || '', marked));
          td.setAttribute('dir', 'auto');
          return td;
        }));
        const tbody = h('tbody');
        for (i += 2; i < lines.length && lines[i].includes('|') && !blank(lines[i]); i++) tbody.append(row(cells(lines[i]), 'td'));
        const thead = h('thead', row(head, 'th'));
        thead.setAttribute('data-sticky-header', '');
        const table = h('table', thead, tbody);
        table.setAttribute('dir', 'ltr');
        const wrap = hc('div', 'ur-sm-table', table);
        wrap.style.overflow = 'clip';
        out.append(wrap);
        marked.used = true;
        continue;
      }
      // 段落: 空の行かほかのブロックが始まるまで。改行は <br>(Muse と同じ)
      const body = [line];
      for (i++; i < lines.length && !blank(lines[i]) && !startsBlock(lines[i]) &&
        !(lines[i].includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])); i++) body.push(lines[i]);
      out.append(breaks(h('p', inline(body.join('\n'), marked))));
    }
    return out;
  }

  // 箇条書きが続く範囲(項目と、字下げした続きの行。空の行は、その次も項目か字下げした行のときだけ含める)。
  // 字下げせずに書いた次の行は、チャットでは新しい段落のつもりのことが多いので、リストに含めない
  function listEnd(lines, i) {
    const base = indentOf(lines[i]);
    let j = i + 1;
    while (j < lines.length) {
      const s = lines[j];
      if (blank(s)) {
        let k = j;
        while (k < lines.length && blank(lines[k])) k++;
        if (k < lines.length && (ITEM.test(lines[k]) ? indentOf(lines[k]) >= base : indentOf(lines[k]) > base)) { j = k; continue; }
        break;
      }
      if (ITEM.test(s) ? indentOf(s) >= base : indentOf(s) > base) { j++; continue; }
      break;
    }
    while (j > i && blank(lines[j - 1])) j--;
    return j;
  }

  // 項目を字下げで入れ子にする。同じ深さで種類(記号 / 番号)が変わったら別のリストにする
  function list(lines, marked) {
    const items = []; // { indent, ordered, num, parts: [{ text: [行] } か { code: [行], lang }] }
    let fence = null; // 項目の中のコードブロックを読んでいる途中 { close, indent(中身の字下げ), code }
    // 項目の中の1行を足す。at: 中身の字下げ
    const add = (it, s, at) => {
      const m = FENCE.exec(s);
      if (m) {
        const part = { code: [], lang: m[2] };
        it.parts.push(part);
        fence = { close: fenceEnd(m[1]), indent: at, code: part.code };
        return;
      }
      const last = it.parts[it.parts.length - 1];
      if (last && last.text) last.text.push(s); else it.parts.push({ text: [s] });
    };
    for (const s of lines) {
      if (fence) { // コードブロックの中は、「- 」で始まる行も項目にしない
        const t = dedent(s, fence.indent);
        if (fence.close.test(t)) fence = null; else fence.code.push(t);
        continue;
      }
      const m = ITEM.exec(s);
      if (m) {
        const it = { indent: indentOf(s), ordered: /\d/.test(m[2]), num: parseInt(m[2], 10), parts: [] };
        items.push(it);
        add(it, m[3], it.indent + s.trimStart().length - m[3].length);
      } else if (items.length) add(items[items.length - 1], s.trim(), indentOf(s));
    }
    const root = document.createDocumentFragment();
    const stack = []; // 深さごとの { indent, el(ul/ol), ordered, li(最後の項目) }
    const open = (it, place) => {
      const l = hc(it.ordered ? 'ol' : 'ul', `${LIST_CLS} ${it.ordered ? 'list-decimal' : 'list-disc'}`);
      l.setAttribute('dir', 'ltr');
      if (it.ordered && it.num !== 1) l.start = it.num;
      place(l);
      return { indent: it.indent, el: l, ordered: it.ordered, li: null };
    };
    for (const it of items) {
      while (stack.length > 1 && it.indent < stack[stack.length - 1].indent) stack.pop();
      const top = stack[stack.length - 1];
      if (!top) stack.push(open(it, (l) => root.append(l)));
      else if (it.indent > top.indent && top.li) stack.push(open(it, (l) => top.li.append(l))); // 一つ前の項目の下に入れる
      else if (top.ordered !== it.ordered) stack[stack.length - 1] = open(it, (l) => top.el.after(l));
      const cur = stack[stack.length - 1];
      const li = hc('li', LI_CLS);
      it.parts.forEach((part, k) => {
        if (part.code) { li.append(codeBlock(part.code.join('\n'), part.lang)); return; }
        let text = part.text.join('\n').replace(/\n+$/, '');
        const task = k ? null : /^\[([ xX])\][ \t]+/.exec(text);
        if (task) { // Muse と同じく、押せないチェックボックス
          li.className = `ur-sm-task ${LI_CLS}`;
          const box = h('input');
          box.type = 'checkbox';
          box.disabled = true;
          box.readOnly = true;
          box.checked = task[1] !== ' ';
          li.append(box, ' ');
          text = text.slice(task[0].length);
        }
        li.append(breaks(inline(k ? text.replace(/^\n+/, '') : text, marked)));
      });
      cur.el.append(li);
      cur.li = li;
    }
    return root;
  }

  function render(src) {
    const marked = { used: false };
    const frag = blocks(src.replace(/\r\n?/g, '\n').split('\n'), marked);
    return marked.used ? frag : null;
  }

  // Muse の返信と同じ入れ物(吹き出しの調整のクラス > .prose > .ur-sm)に入れる
  // 自分のメッセージの吹き出しは明るい表示でもアクセントの色(紫など)なので、コードの色は明るい表示でも暗い表示用(.dark .chl-d*)を使う。
  // 色は Muse の CSS から写す(見つからなければ、次のコードブロックのときにもう一度探す)。地の文字(chl-l1)は吹き出しの文字の色にする
  let ownCodeStyle = null;
  function ownCodeColors() {
    if (ownCodeStyle) return;
    const rules = [];
    for (const ss of document.styleSheets) {
      let list;
      try { list = ss.cssRules; } catch (e) { continue; }
      const walk = (l) => {
        for (const r of l) {
          const m = r.selectorText && /^\.dark \.chl-d(\d+)$/.exec(r.selectorText.trim());
          if (m && r.style.color) rules.push(`.${OWN} .chl-d${m[1]} { color: ${r.style.color} !important; }`);
          else if (r.cssRules && !r.selectorText) walk(r.cssRules);
        }
      };
      walk(list);
    }
    if (!rules.length) return;
    ownCodeStyle = document.createElement('style');
    ownCodeStyle.textContent = `${rules.join('\n')}\n.${OWN} .chl-l1 { color: inherit !important; }`;
    document.documentElement.appendChild(ownCodeStyle);
  }

  function container(frag, { own = false } = {}) {
    if (own && frag.querySelector && frag.querySelector('.chl-line')) ownCodeColors();
    const box = hc('div', `${BOX} ${BUBBLE_CLS}${own ? ` ${OWN}` : ''}`,
      hc('div', PROSE_CLS, hc('div', ROOT_CLS, frag)));
    box.setAttribute('dir', 'auto');
    return box;
  }

  // ---------- 入力欄の色付け ----------
  // src の文字をそのまま(1文字も足し引きせずに)、書式の部分だけ span で包む。記号は .mh-hl-mark(薄く)
  const HL = 'muse-helper-md-hl';
  const hlStyle = document.createElement('style');
  hlStyle.textContent = `
    .${HL} { --mh-hl-accent: #0969da; --mh-hl-em: #8250df; --mh-hl-code: #cf222e; }
    html.dark .${HL} { --mh-hl-accent: #58a6ff; --mh-hl-em: #d2a8ff; --mh-hl-code: #ff7b72; }
    .${HL} .mh-hl-mark { opacity: .45; }
    .${HL} .mh-hl-strong { text-shadow: .4px 0 0 currentColor, -.4px 0 0 currentColor; }
    .${HL} .mh-hl-heading { color: var(--mh-hl-accent); text-shadow: .4px 0 0 currentColor, -.4px 0 0 currentColor; }
    .${HL} .mh-hl-em { color: var(--mh-hl-em); }
    .${HL} .mh-hl-del { text-decoration: line-through; opacity: .7; }
    .${HL} .mh-hl-code { color: var(--mh-hl-code); background: rgba(127,127,127,.2); border-radius: 3px; }
    .${HL} .mh-hl-link { color: var(--mh-hl-accent); text-decoration: underline; text-underline-offset: 2px; }
    .${HL} .mh-hl-list { color: var(--mh-hl-accent); }
    .${HL} .mh-hl-quote { opacity: .75; }`;
  document.documentElement.appendChild(hlStyle);

  function inlineHL(text, out, st) {
    const add = (t, cls, to = out) => {
      if (!t) return;
      if (!cls) { to.append(t); return; }
      const s = document.createElement('span');
      s.className = cls;
      s.textContent = t;
      to.append(s);
      st.used = true;
    };
    const wrap = (cls, inner) => {
      const s = document.createElement('span');
      s.className = cls;
      inlineHL(inner, s, st);
      out.append(s);
      st.used = true;
    };
    let buf = '';
    const flush = () => { if (buf) { out.append(buf); buf = ''; } };
    for (let i = 0; i < text.length;) {
      const c = text[i];
      let hit = null;
      if ('\\`[h*_~'.includes(c)) {
        for (const [kind, re] of INLINE) {
          if ((kind === 'strong_' || kind === 'em_' || kind === 'url') && i > 0 && WORD.test(text[i - 1])) continue;
          re.lastIndex = i;
          const m = re.exec(text);
          if (m) { hit = [kind, m]; break; }
        }
      }
      if (!hit) { buf += c; i++; continue; }
      const [kind, m] = hit;
      let len = m[0].length;
      flush();
      if (kind === 'esc') { add('\\', 'mh-hl-mark'); out.append(m[1]); }
      else if (kind === 'code') {
        add(m[1], 'mh-hl-mark');
        add(m[2], 'mh-hl-code');
        add(m[1], 'mh-hl-mark');
      } else if (kind === 'link') {
        add('[', 'mh-hl-mark');
        wrap('mh-hl-link', m[1]);
        add(m[0].slice(1 + m[1].length), 'mh-hl-mark');
      } else if (kind === 'url') {
        const t = m[0].replace(/[.,;:!?。、，．！？)\]}'"]+$/, '');
        len = t.length;
        add(t, 'mh-hl-link');
      } else {
        const d = kind === 'em' || kind === 'em_' ? 1 : 2;
        const cls = kind.startsWith('strong') ? 'mh-hl-strong' : kind.startsWith('em') ? 'mh-hl-em' : 'mh-hl-del';
        add(m[0].slice(0, d), 'mh-hl-mark');
        wrap(cls, m[1]);
        add(m[0].slice(-d), 'mh-hl-mark');
      }
      i += len;
    }
    flush();
  }

  // 戻り値: { frag, used }(used: 色を付けたところがあるか)
  function highlight(src) {
    const out = document.createDocumentFragment();
    const st = { used: false };
    const lines = src.split('\n');
    let fence = null; // コードブロックの中なら、閉じる行の正規表現
    const span = (cls, t) => {
      const s = document.createElement('span');
      s.className = cls;
      if (t != null) s.textContent = t;
      st.used = true;
      return s;
    };
    lines.forEach((line, n) => {
      if (n) out.append('\n');
      if (!line) return;
      let m;
      if (fence) {
        if (fence.test(line)) { out.append(span('mh-hl-mark', line)); fence = null; } else out.append(span('mh-hl-code', line));
        return;
      }
      if ((m = FENCE.exec(line))) {
        fence = fenceEnd(m[1]);
        out.append(span('mh-hl-mark', line));
        return;
      }
      if (HR.test(line) || TABLE_SEP.test(line)) { out.append(span('mh-hl-mark', line)); return; }
      if ((m = /^( {0,3}#{1,6}[ \t]+)(.*)$/.exec(line))) {
        out.append(span('mh-hl-mark', m[1]));
        const h = span('mh-hl-heading');
        inlineHL(m[2], h, st);
        out.append(h);
        return;
      }
      if ((m = /^((?: {0,3}>[ \t]?)+)(.*)$/.exec(line))) {
        out.append(span('mh-hl-list', m[1]));
        const q = span('mh-hl-quote');
        inlineHL(m[2], q, st);
        out.append(q);
        return;
      }
      if ((m = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]+)?(.*)$/.exec(line))) {
        out.append(m[1]);
        out.append(span('mh-hl-list', m[2]));
        out.append(m[3]);
        if (m[4]) out.append(span('mh-hl-list', m[4]));
        inlineHL(m[5], out, st);
        return;
      }
      inlineHL(line, out, st);
    });
    return { frag: out, used: st.used };
  }

  M.markdown = { BOX, HL, render, container, highlight };
})();
