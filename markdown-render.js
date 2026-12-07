// Markdown を要素にする共通の部品(isolated world)。自分のメッセージの表示(own-markdown.js)と、
// 入力欄のプレビュー・色付け(composer-markdown.js)で使う。MuseHelper.markdown = { BOX, render, highlight }
// - render(src): 書式を付けた要素の DocumentFragment(書式を1つも使っていなければ null。URL を自動でリンクにしたものは数えない)。
//   要素は DOM で組み立て、文字は文字として入れる(HTML としては読まない)。リンクは http(s) と mailto だけ
// - highlight(src): 入力欄の色付け用。src の文字を1文字も変えずに、記号や書式の部分を span で包んだ DocumentFragment
//   (textContent は src と同じ。入力欄の文字と重ねるので、文字の幅が変わる太字・等幅・斜体は使わず、色と下線だけで表す)
// - 見た目は .muse-helper-md の中に置いたときのもの(このファイルの CSS)
(() => {
  'use strict';
  const M = MuseHelper;
  if (M.markdown) return;
  const BOX = 'muse-helper-md';

  const style = document.createElement('style');
  style.textContent = `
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
        fence = new RegExp(`^ {0,3}${m[1][0] === '`' ? '`' : '~'}{${m[1].length},}\\s*$`);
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

  M.markdown = { BOX, HL, render, highlight };
})();
