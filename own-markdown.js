// 自分のメッセージを Markdown として表示する(isolated world)。
// - Muse は自分のメッセージを、送った文章のまま(書式なし・改行はそのまま)の <p> で出す。その文章を Markdown として読み、
//   見出し・箇条書き・番号付きリスト・引用・コード・表・太字・斜体・打ち消し線・リンクを付けた要素(.muse-helper-md)を <p> の後ろに足し、
//   元の <p> は隠す(Muse の要素の文字は書き換えない。隠した <p> には aria-hidden を付け、検索などは表示している方を読む)
// - 書式が1つもない文章(URL だけのものを含む)は、何もしない(Muse の表示のまま)
// - 要素は DOM で組み立て、文字は textContent で入れる(HTML としては読まない)。リンクは http(s) と mailto だけ
// - 設定の「自分のメッセージを Markdown で表示」(museOwnMarkdown)でオフにでき、オフにすると元の表示に戻す
MuseHelper.feature('own-markdown', () => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.OWN_MARKDOWN_KEY;
  const BOX = 'muse-helper-md';
  const SRC = 'data-mh-md-src'; // 隠した元の <p> の目印
  let enabled = true;

  const style = document.createElement('style');
  style.textContent = `
    [${SRC}] { display: none !important; }
    .${BOX} { white-space: normal; overflow-wrap: anywhere; min-width: 0; }
    .${BOX} > :first-child { margin-top: 0 !important; }
    .${BOX} > :last-child { margin-bottom: 0 !important; }
    .${BOX} p { margin: .5em 0; white-space: pre-wrap; }
    .${BOX} h1, .${BOX} h2, .${BOX} h3, .${BOX} h4, .${BOX} h5, .${BOX} h6 { font-weight: 700; line-height: 1.35; margin: .7em 0 .3em; white-space: pre-wrap; }
    .${BOX} h1 { font-size: 1.3em; } .${BOX} h2 { font-size: 1.2em; } .${BOX} h3 { font-size: 1.1em; }
    .${BOX} h4, .${BOX} h5, .${BOX} h6 { font-size: 1em; }
    .${BOX} ul, .${BOX} ol { margin: .4em 0; padding-inline-start: 1.5em; }
    .${BOX} ul { list-style: disc; } .${BOX} ul ul { list-style: circle; } .${BOX} ul ul ul { list-style: square; }
    .${BOX} ol { list-style: decimal; }
    .${BOX} li { margin: .15em 0; white-space: pre-wrap; }
    .${BOX} li > ul, .${BOX} li > ol { margin: .15em 0; white-space: normal; }
    .${BOX} li.muse-helper-md-task { list-style: none; margin-inline-start: -1.25em; }
    .${BOX} strong { font-weight: 700; }
    .${BOX} em { font-style: italic; }
    .${BOX} del { text-decoration: line-through; }
    .${BOX} a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
    .${BOX} code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: .9em;
      background: rgba(127,127,127,.18); padding: .1em .35em; border-radius: 6px; }
    .${BOX} pre { margin: .5em 0; padding: .6em .8em; border-radius: 10px; background: rgba(127,127,127,.15);
      overflow-x: auto; white-space: pre; text-align: start; }
    .${BOX} pre code { background: none; padding: 0; font-size: .88em; border-radius: 0; }
    .${BOX} blockquote { margin: .5em 0; padding-inline-start: .8em; border-inline-start: 3px solid rgba(127,127,127,.5); opacity: .85; }
    .${BOX} hr { border: 0; border-top: 1px solid rgba(127,127,127,.45); margin: .8em 0; }
    .${BOX} table { border-collapse: collapse; margin: .5em 0; display: block; overflow-x: auto; max-width: 100%; }
    .${BOX} th, .${BOX} td { border: 1px solid rgba(127,127,127,.45); padding: .25em .6em; white-space: pre-wrap; }
    .${BOX} th { font-weight: 700; }`;
  document.documentElement.appendChild(style);

  // ---------- Markdown を要素にする ----------
  const h = (tag, ...kids) => {
    const e = document.createElement(tag);
    for (const k of kids) if (k != null) e.append(k);
    return e;
  };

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
        const a = h('a', kind === 'link' ? inline(m[1], marked) : href);
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer nofollow';
        out.append(a);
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
  const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
  const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  const QUOTE = /^ {0,3}> ?/;
  const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
  const TABLE_SEP = /^ *\|? *:?-+:? *(\| *:?-+:? *)+\|? *$|^ *\| *:?-+:? *\| *$/;
  const indentOf = (s) => s.replace(/\t/g, '    ').match(/^ */)[0].length;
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
        const close = new RegExp(`^ {0,3}${m[1][0] === '`' ? '`' : '~'}{${m[1].length},}\\s*$`);
        const body = [];
        for (i++; i < lines.length && !close.test(lines[i]); i++) body.push(lines[i]);
        i++;
        const code = h('code', body.join('\n'));
        if (m[2]) code.dataset.lang = m[2];
        out.append(h('pre', code));
        marked.used = true;
        continue;
      }
      if ((m = HEADING.exec(line))) {
        out.append(h(`h${m[1].length}`, inline(m[2], marked)));
        marked.used = true;
        i++;
        continue;
      }
      if (HR.test(line)) { out.append(h('hr')); marked.used = true; i++; continue; }
      if (QUOTE.test(line)) {
        const body = [];
        for (; i < lines.length && QUOTE.test(lines[i]); i++) body.push(lines[i].replace(QUOTE, ''));
        out.append(h('blockquote', blocks(body, marked)));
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
          const td = h(tag, inline(vals[k] || '', marked));
          if (aligns[k]) td.style.textAlign = aligns[k];
          return td;
        }));
        const tbody = h('tbody');
        for (i += 2; i < lines.length && lines[i].includes('|') && !blank(lines[i]); i++) tbody.append(row(cells(lines[i]), 'td'));
        out.append(h('table', h('thead', row(head, 'th')), tbody));
        marked.used = true;
        continue;
      }
      // 段落: 空の行かほかのブロックが始まるまで。改行はそのまま(white-space: pre-wrap)
      const body = [line];
      for (i++; i < lines.length && !blank(lines[i]) && !startsBlock(lines[i]) &&
        !(lines[i].includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])); i++) body.push(lines[i]);
      out.append(h('p', inline(body.join('\n'), marked)));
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
    const items = [];
    for (const s of lines) {
      const m = ITEM.exec(s);
      if (m) items.push({ indent: indentOf(s), ordered: /\d/.test(m[2]), num: parseInt(m[2], 10), text: [m[3]] });
      else if (items.length) items[items.length - 1].text.push(s.trim());
    }
    const root = document.createDocumentFragment();
    const stack = []; // 深さごとの { indent, el(ul/ol), ordered, li(最後の項目) }
    const open = (it, place) => {
      const l = h(it.ordered ? 'ol' : 'ul');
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
      const li = h('li');
      let text = it.text.join('\n').replace(/\n+$/, '');
      const task = /^\[([ xX])\][ \t]+/.exec(text);
      if (task) {
        li.className = 'muse-helper-md-task';
        li.append(task[1] === ' ' ? '☐ ' : '☑ ');
        text = text.slice(task[0].length);
      }
      li.append(inline(text, marked));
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

  // ---------- 自分のメッセージに当てる ----------
  const isUser = (el) => {
    const role = (el.getAttribute('data-message-role') || '').toLowerCase();
    const side = (el.getAttribute('data-message-side') || '').toLowerCase();
    return role === 'user' || side === 'right' || side === 'end';
  };

  function restore(p) {
    if (p.__mhMd) { p.__mhMd.remove(); p.__mhMd = null; }
    p.__mhMdSrc = undefined;
    if (p.hasAttribute(SRC)) { p.removeAttribute(SRC); p.removeAttribute('aria-hidden'); }
  }

  function run() {
    // 元の <p> がなくなった・入れ替わった表示を消す(メッセージの編集など)
    for (const box of document.querySelectorAll(`.${BOX}`)) {
      const p = box.__mhSrcP;
      if (!enabled || !p || !p.isConnected || p.nextElementSibling !== box || p.__mhMd !== box) {
        if (p && p.__mhMd === box) restore(p); else box.remove();
      }
    }
    if (!enabled) {
      document.querySelectorAll(`[${SRC}]`).forEach(restore);
      return;
    }
    for (const msg of document.querySelectorAll('[data-message-id]')) {
      if (!isUser(msg)) continue;
      for (const p of msg.querySelectorAll('.hatch-chat-groupable-bubble > p')) {
        const src = p.textContent;
        if (p.__mhMdSrc === src && (p.__mhMd ? p.__mhMd.isConnected : true)) continue;
        restore(p);
        p.__mhMdSrc = src;
        let frag = null;
        try { frag = render(src); } catch (e) { frag = null; }
        if (!frag) continue; // 書式がない: Muse の表示のまま
        const box = document.createElement('div');
        box.className = BOX;
        box.setAttribute('dir', 'auto');
        box.append(frag);
        box.__mhSrcP = p;
        p.__mhMd = box;
        p.setAttribute(SRC, '');
        p.setAttribute('aria-hidden', 'true'); // 検索・本文の読み取り(M.messageText)は表示している方を読む
        p.after(box);
      }
    }
  }

  let timer = 0;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (M.alive()) run(); }, 120);
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  try {
    chrome.storage.local.get(KEY, (v) => {
      enabled = !(v && v[KEY] === false);
      run();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[KEY]) {
        enabled = changes[KEY].newValue !== false;
        run();
      }
    });
  } catch (e) {
    run();
  }

  // テスト用(デベロッパーモードの調査や単体の確かめに使う)
  M.ownMarkdown = { render };
});
