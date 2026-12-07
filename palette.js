// コマンドパレット(isolated world)。1つの入力欄から、会話・ブックマーク・定型文・下書き・コマンドをまとめて探し、その場で移動・挿入・実行する。
// - 開き方: Alt+K(設定で変更可。keys.js が MuseHelper.palette.toggle を呼ぶ)
// - データは持たず、各機能の入口(MuseHelper.bookmarks / snippets / drafts / prompts)と、ブックマーク機能が覚えた会話の名前(museThreadNames)を読む。
//   機能ごとのオン/オフ(上級者モード)でオフにした機能は、その種類ごと出さない
// - 会話は、開いたことがあって名前を覚えた会話と、サイドバーに出ている会話(サイドバーを開いているとき。並びは Muse の並び)
// - 下書きは、今の下書きと「以前の下書き」(送信以外で消えたもの)の両方
// - コマンド: 設定を開く・この版の変更点・使用率バッジの縮小表示の切り替え・各一覧を開く など(使える機能のものだけ)
// - 入力が空のときは、最近選んだもの(最大5件)のあとに種類ごとの新しい順。
//   入力があるときは種類を混ぜて一致の度合いの順(タイトルの完全一致 > 前方一致 > 部分一致 > 読み・別名の一致 > 本文の一致 > 種類の名前 > 飛び飛びの一致)。
//   同じ度合いなら最近選んだものを上に寄せる(選んだものを musePaletteRecent に新しい30件まで覚える)
// - 比べるときは、全角/半角・大文字/小文字・カタカナ/ひらがなの違いを無視する(「ぶくま」で「ブックマーク」、「かいわ」で会話が出る)。
//   漢字の読みは辞書を持たないので、コマンドと種類の名前に読みを持たせている分だけ
// - 日本語の変換中(IME)は Enter・Esc・↑↓ を扱わない(変換の確定で実行しないように)
MuseHelper.feature('palette', () => {
  'use strict';
  const M = MuseHelper;
  const ID = 'muse-helper-palette';
  const PER_KIND = 8; // 種類ごとに出す数
  const ROW = '[data-testid="hatch-thread-row"]';
  const RECENT_MAX = 30; // 覚える数
  const RECENT_SHOW = 5; // 入力が空のときに「最近使ったもの」に出す数
  // section: 見出し、kw: 種類の名前で探すための読み・別名
  const KINDS = {
    chat: { label: '会話', section: '会話', order: 0, kw: '会話 かいわ ちゃっと chat thread' },
    bookmark: { label: '★', section: 'ブックマーク', order: 1, kw: 'ブックマーク ぶっくまーく ほし bookmark' },
    snippet: { label: '定型文', section: '定型文', order: 2, kw: '定型文 ていけいぶん てんぷれーと snippet template' },
    draft: { label: '下書き', section: '下書き', order: 3, kw: '下書き したがき draft' },
    prompt: { label: '履歴', section: '送信履歴', order: 4, kw: '送信履歴 そうしんりれき ぷろんぷと history prompt' },
    cmd: { label: 'コマンド', section: 'コマンド', order: 5, kw: 'コマンド こまんど command' },
  };

  let names = {}; // { [会話のパス]: サイドバーでの名前 }
  let recent = {}; // { [候補の key]: 選んだ時刻 }
  let sel = 0;
  let items = []; // 今出している候補(選べるもの)
  let back = null; // 開く前にフォーカスがあった要素(閉じたら戻す)

  const style = document.createElement('style');
  style.textContent = `
    #${ID} { position: fixed; top: 64px; left: 50%; transform: translateX(-50%); z-index: 2147483001;
      width: min(560px, calc(100vw - 32px)); max-height: min(70vh, 640px); display: flex; flex-direction: column; box-sizing: border-box;
      font: 13px/1.45 ${M.FONT}; color: #1a1a19; background: #fff; border: 1px solid rgba(0,0,0,.1);
      border-radius: 14px; box-shadow: 0 12px 40px rgba(0,0,0,.22); pointer-events: auto; }
    html.dark #${ID} { color: #f0efec; background: #262624; border-color: rgba(255,255,255,.1); }
    #${ID} .pl-q { all: unset; box-sizing: border-box; width: 100%; padding: 12px 14px; font-size: 14px; border-bottom: 1px solid rgba(128,128,128,.2); }
    #${ID} .pl-list { overflow-y: auto; padding: 4px 6px 6px; }
    #${ID} .pl-sec { margin: 8px 8px 2px; font-size: 11px; opacity: .6; }
    #${ID} .pl-item { display: flex; align-items: flex-start; gap: 8px; padding: 6px 8px; border-radius: 8px; cursor: pointer; }
    #${ID} .pl-item[aria-selected="true"] { background: rgba(42,120,214,.14); }
    html.dark #${ID} .pl-item[aria-selected="true"] { background: rgba(57,135,229,.24); }
    #${ID} .pl-kind { flex: none; min-width: 3.2em; margin-top: 1px; padding: 0 6px; border-radius: 6px; font-size: 11px; line-height: 18px;
      text-align: center; background: rgba(128,128,128,.16); }
    #${ID} .pl-kind.k-bookmark { color: #c98500; }
    #${ID} .pl-kind.k-cmd { color: #2a78d6; }
    html.dark #${ID} .pl-kind.k-cmd { color: #6ea8ef; }
    #${ID} .pl-main { flex: 1; min-width: 0; }
    #${ID} .pl-title, #${ID} .pl-sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #${ID} .pl-sub { font-size: 12px; opacity: .6; }
    #${ID} .pl-more { margin: 2px 8px 4px; font-size: 11px; opacity: .55; }
    #${ID} .pl-empty { padding: 10px; font-size: 12px; opacity: .65; }
    #${ID} .pl-foot { padding: 6px 14px; font-size: 11px; opacity: .55; border-top: 1px solid rgba(128,128,128,.2); }`;
  document.documentElement.appendChild(style);

  const el = M.el;
  const panel = () => document.getElementById(ID);
  const oneLine = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const MAIN = 'メインチャット'; // トップ(/)の会話。サイドバーでもこの名前
  const mainChat = () => MAIN;
  function chatName(path) {
    if (path === '/' || path === '') return mainChat();
    return names[path] ? M.threadDisplayName(names[path]) : `会話 ${path.split('/').pop().slice(0, 8)}…`;
  }
  const here = (path) => (path || '/') === (location.pathname || '/');

  // ---------- 候補を集める ----------
  // 会話: サイドバーに出ている行(Muse の並び)を先に、ほかは名前を覚えた会話(新しく覚えた順)
  function chats() {
    const out = [], seen = new Set();
    const pathsOf = (name) => {
      const ps = Object.keys(names).filter((p) => M.isThreadPath(p) && (names[p] === name || M.threadDisplayName(names[p]) === name));
      return ps.length || name !== MAIN ? ps : ['/']; // 名前を覚えた会話にない「メインチャット」はトップの会話
    };
    for (const r of document.querySelectorAll(ROW)) {
      const name = M.threadRowName(r);
      if (!name) continue;
      const cur = r.getAttribute('aria-current') === 'page' && (M.isThreadPath(location.pathname) || location.pathname === '/');
      const ps = cur ? [location.pathname] : pathsOf(name);
      const path = ps.length === 1 ? ps[0] : null; // 同じ名前の会話が複数あるときは、行を押して開く
      if (path) seen.add(path);
      // 行に出ている時刻(「13分」「水曜日」)を添える(同じ名前の会話を見分けられるように)
      const time = oneLine((r.querySelector('span.text-caption-1') || {}).textContent);
      out.push({ kind: 'chat', key: `chat:${path || 'row:' + name}`, title: name, sub: path && here(path) ? '開いている会話' : time, path, row: r });
    }
    if (!seen.has('/')) out.push({ kind: 'chat', key: 'chat:/', title: mainChat(), sub: here('/') ? '開いている会話' : '', path: '/' });
    seen.add('/');
    for (const p of Object.keys(names).reverse()) {
      if (seen.has(p) || !M.isThreadPath(p)) continue;
      seen.add(p);
      out.push({ kind: 'chat', key: `chat:${p}`, title: chatName(p), sub: here(p) ? '開いている会話' : '', path: p });
    }
    // 同じ名前の会話がいくつもあるとき(Muse の既定の名前のままなど)は、行の時刻がなければ会話の ID の末尾で見分ける
    const count = {};
    for (const it of out) count[it.title] = (count[it.title] || 0) + 1;
    for (const it of out) if (count[it.title] > 1 && !it.sub && it.path) it.sub = `ID …${it.path.split('/').pop().slice(-6)}`;
    for (const it of out) if (it.path && M.activity && M.activity.isMuted(it.path)) it.sub += `${it.sub ? ' ・ ' : ''}通知をミュート中`;
    return out;
  }
  function bookmarks() {
    if (!M.bookmarks || !M.bookmarks.list) return [];
    return M.bookmarks.list().map((b) => ({
      kind: 'bookmark', key: `bm:${b.id}`, title: oneLine(b.memo) || oneLine(b.text) || '(本文なし)',
      sub: `${b.path === '/' && !here('/') ? MAIN : b.chat}${b.memo ? ' ・ ' + oneLine(b.text) : ''}`, body: `${b.text}\n${b.memo}\n${b.chat}`, id: b.id,
    }));
  }
  function snippets() {
    if (!M.snippets || !M.snippets.list) return [];
    return M.snippets.list().map((s) => ({
      kind: 'snippet', key: `sn:${s.id || s.title || s.text.slice(0, 40)}`, title: oneLine(s.title) || oneLine(s.text).slice(0, 40), sub: oneLine(s.text), body: s.text, snippet: s,
    }));
  }
  // 下書き: 今の下書きと、以前の下書き(送信以外で消えたもの)を、まとめて新しい順に
  function drafts() {
    if (!M.drafts || !M.draftList) return []; // 下書きの一覧をオフにしているときは出さない
    const { drafts: cur, history } = M.drafts.all();
    const list = [];
    for (const [path, d] of Object.entries(cur || {})) if (d && d.text) list.push({ path, text: d.text, at: d.at || 0, old: false });
    for (const [path, hs] of Object.entries(history || {})) for (const h of hs || []) if (h && h.text) list.push({ path, text: h.text, at: h.at || 0, old: true });
    return list.sort((a, b) => b.at - a.at).map((d) => ({
      kind: 'draft', key: `dr:${d.old ? 'old:' : ''}${d.path}:${d.old ? d.at : ''}`, title: oneLine(d.text),
      sub: `${d.old ? '以前の下書き ・ ' : ''}${here(d.path) ? 'この会話' : chatName(d.path)} ・ ${M.ago(Date.now() - (d.at || Date.now()))}`,
      body: `${d.text}\n${chatName(d.path)}`, kw: d.old ? '以前の下書き いぜんのしたがき' : '', path: d.path, text: d.text, old: d.old,
    }));
  }

  // 送信したプロンプト(新しい順)。会話の名前か「この会話」でも絞り込める
  function prompts() {
    if (!M.prompts) return [];
    return M.prompts.list().map((p) => ({
      kind: 'prompt', key: `ph:${p.at}`, title: oneLine(p.text), sub: `${here(p.chatPath) ? 'この会話' : chatName(p.chatPath)} ・ ${M.ago(Date.now() - p.at)}`,
      body: `${p.text}\n${chatName(p.chatPath)}`, kw: here(p.chatPath) ? 'この会話 このかいわ' : '', text: p.text,
    }));
  }

  // コマンド: 使える機能のものだけ。kw は読み・別名、key はショートカットの id(あれば補足にキーを出す)
  const keyText = (id) => {
    if (!id || !M.keys || !M.keys.enabled()) return '';
    const c = M.keys.codes()[id];
    return c ? M.ALT + M.keyLabel(c) : '';
  };
  function commands() {
    const list = [
      { id: 'settings', title: 'Muse Helper の設定を開く', kw: 'せってい みゅーずへるぱー settings 設定画面', ok: () => !!M.openSettings, run: () => M.openSettings() },
      { id: 'whatsnew', title: 'この版の変更点を見る', kw: 'へんこうてん りりーすのーと あっぷでーと whatsnew release', ok: () => !!M.whatsNew, run: () => M.whatsNew.show() },
      { id: 'guide', title: '使い方ガイドを見る', kw: 'つかいかた がいど へるぷ せつめい guide help tutorial', ok: () => !!M.guide, run: () => M.guide.open() },
      { id: 'backChat', sc: 'backChat', title: '直前の会話に戻る', kw: 'ちょくぜん もどる まえ かいわ', ok: () => !!M.chatNav && M.chatNav.canBack(), run: () => M.chatNav.back() },
      { id: 'prevChat', sc: 'prevChat', title: 'サイドバーの1つ上の会話へ', kw: 'うえ まえ かいわ きりかえ', ok: () => !!M.chatNav, run: () => M.chatNav.prev() },
      { id: 'nextChat', sc: 'nextChat', title: 'サイドバーの1つ下の会話へ', kw: 'した つぎ かいわ きりかえ', ok: () => !!M.chatNav, run: () => M.chatNav.next() },
      { id: 'mute', title: M.activity && M.activity.isMuted(location.pathname) ? 'この会話の通知のミュートを解除する' : 'この会話の通知をミュートする',
        kw: 'つうち みゅーと かいじょ しずかに mute unmute notification', ok: () => !!M.activity && (M.isThreadPath(location.pathname) || location.pathname === '/'), run: () => M.activity.toggleMute() },
      { id: 'export', title: 'この会話を Markdown で書き出す', kw: 'かきだし えくすぽーと ほぞん まーくだうん export markdown', ok: () => !!M.exporter && M.exporter.available(), run: () => M.exporter.open() },
      { id: 'summary', title: '週次サマリーを画像で作る', kw: 'しゅうじ さまりー がぞう まとめ いっしゅうかん summary', ok: () => !!M.summary, run: () => M.summary.open() },
      { id: 'summary-prev', title: '先週のサマリーを画像で作る', kw: 'せんしゅう しゅうじ さまりー がぞう まとめ りせっと summary last week', ok: () => !!M.summary, run: () => M.summary.open({ prev: true }) },
      { id: 'badge', title: '使用率バッジの縮小表示を切り替える', kw: 'しようりつ ばっじ しゅくしょう ちいさく usage badge', ok: () => true, run: toggleBadge },
      { id: 'bookmarks', sc: 'bookmarks', title: 'ブックマークの一覧を開く', kw: 'ぶっくまーく いちらん', ok: () => !!M.bookmarks, run: () => M.bookmarks.open() },
      { id: 'drafts', sc: 'drafts', title: '下書きの一覧を開く', kw: 'したがき いちらん', ok: () => !!M.draftList, run: () => M.draftList.open() },
      { id: 'snippet', sc: 'snippet', title: '定型文を挿入する', kw: 'ていけいぶん そうにゅう てんぷれーと', ok: () => !!M.snippets && !!M.composerInput(), run: () => M.snippets.open() },
      { id: 'toc', sc: 'toc', title: '自分の質問の目次を開く', kw: 'もくじ じぶん しつもん いちらん めっせーじ toc', ok: () => !!M.toc, run: () => M.toc.open() },
      { id: 'search', sc: 'search', title: '会話内を検索する', kw: 'かいわない けんさく さがす search', ok: () => !!M.search, run: () => M.search.open() },
      { id: 'latest', sc: 'latest', title: '最新のメッセージへ移動する', kw: 'さいしん めっせーじ いちばんした', ok: () => !!M.keys && M.messages().length > 0, run: () => M.keys.latest() },
      { id: 'focus', sc: 'focus', title: '入力欄にフォーカスする', kw: 'にゅうりょくらん ふぉーかす', ok: () => !!M.keys && !!M.composerInput(), run: () => M.keys.focus() },
      { id: 'help', sc: 'help', title: 'ショートカットの一覧を表示する', kw: 'しょーとかっと きー いちらん shortcut', ok: () => !!M.keys, run: () => M.keys.help() },
    ];
    return list.filter((c) => { try { return c.ok(); } catch (e) { return false; } }).map((c) => ({
      kind: 'cmd', key: `cmd:${c.id}`, title: c.title, sub: keyText(c.sc), kw: c.kw, cmd: c,
    }));
  }
  function toggleBadge() {
    try {
      chrome.storage.local.get(M.BADGE_COMPACT_KEY, (v) => {
        chrome.storage.local.set({ [M.BADGE_COMPACT_KEY]: !(v && v[M.BADGE_COMPACT_KEY]) });
      });
    } catch (e) {}
  }

  // 比べるための形: 全角英数→半角(NFKC)・小文字・カタカナ→ひらがな・空白をまとめる
  const norm = (t) => String(t || '').normalize('NFKC').toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s+/g, ' ').trim();
  // q の文字が、この順に(飛び飛びでも)入っているか(「ぶくま」→「ぶっくまーく」)
  function subseq(t, q) {
    let i = 0;
    for (const c of t) if (c === q[i] && ++i === q.length) return true;
    return false;
  }
  // 一致の度合い(0 は一致しない)
  function score(it, q) {
    const n = it._n || (it._n = { t: norm(it.title), kw: norm(it.kw), b: norm(it.body), k: norm(KINDS[it.kind].kw) });
    if (n.t === q) return 8;
    if (n.t.startsWith(q)) return 7;
    if (n.t.includes(q)) return 6;
    if (n.kw && n.kw.includes(q)) return 5;
    if (n.b && n.b.includes(q)) return 4;
    if (n.k.includes(q)) return 3; // 種類の名前(「かいわ」で会話の一覧)
    // 飛び飛びの一致は、短いタイトル(会話の名前・コマンドなど)と読みだけ(長い本文では、たまたま一致してしまうので)
    if (q.length >= 2 && ((n.t.length <= 30 && subseq(n.t, q)) || (n.kw && n.kw.split(' ').some((w) => subseq(w, q))))) return 2;
    if (q.length >= 2 && n.k.split(' ').some((w) => subseq(w, q))) return 1;
    return 0;
  }
  const recentAt = (it) => recent[it.key] || 0;
  // 同じ度合いのときの並び: 最近選んだもの → タイトルの前のほうで一致したもの → タイトルが短いもの
  // (長い本文の途中にたまたま含まれるものより、名前に含まれるもののほうが探しているものであることが多い)
  function tie(a, b, q) {
    const pa = a.it._n.t.indexOf(q), pb = b.it._n.t.indexOf(q);
    return recentAt(b.it) - recentAt(a.it) ||
      (pa < 0 ? 1e9 : pa) - (pb < 0 ? 1e9 : pb) ||
      a.it._n.t.length - b.it._n.t.length;
  }

  // 表示する内容: [{ section?: 見出し } | { item } | { more: 文字 }]
  function build(q) {
    const groups = [chats(), bookmarks(), snippets(), drafts(), prompts(), commands()];
    const rows = [];
    if (!q) {
      // 最近選んだもの(今も候補にあるもの)を先に。ほかの見出しには重ねて出さない
      const all = groups.flat();
      const picked = all.filter((it) => recentAt(it)).sort((a, b) => recentAt(b) - recentAt(a)).slice(0, RECENT_SHOW);
      const shown = new Set(picked);
      if (picked.length) {
        rows.push({ section: '最近使ったもの' });
        picked.forEach((it) => rows.push({ item: it }));
      }
      for (const g0 of groups) {
        const g = g0.filter((it) => !shown.has(it));
        if (!g.length) continue;
        const max = g[0].kind === 'cmd' ? g.length : PER_KIND; // コマンドは全部出す
        rows.push({ section: KINDS[g[0].kind].section });
        g.slice(0, max).forEach((it) => rows.push({ item: it }));
        if (g.length > max) rows.push({ more: `ほかに ${g.length - max} 件(入力して絞り込めます)` });
      }
      return rows;
    }
    q = norm(q);
    const hits = [], rest = [];
    for (const g of groups) {
      const m = g.map((it, i) => ({ it, s: score(it, q), i })).filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s || tie(a, b, q) || a.i - b.i);
      hits.push(...m.slice(0, PER_KIND));
      if (m.length > PER_KIND) rest.push(`${KINDS[g[0].kind].section} ${m.length - PER_KIND}件`);
    }
    hits.sort((a, b) => b.s - a.s || tie(a, b, q) || KINDS[a.it.kind].order - KINDS[b.it.kind].order || a.i - b.i);
    hits.forEach((x) => rows.push({ item: x.it }));
    if (rest.length) rows.push({ more: `ほかに ${rest.join('・')}(もう少し入力して絞り込めます)` });
    return rows;
  }

  // ---------- 表示 ----------
  function render() {
    const p = panel();
    if (!p) return;
    const input = p.querySelector('.pl-q');
    const list = p.querySelector('.pl-list');
    const rows = build(input.value.trim());
    items = rows.filter((r) => r.item).map((r) => r.item);
    sel = Math.max(0, Math.min(sel, items.length - 1));
    list.textContent = '';
    if (!items.length) {
      list.appendChild(el('div', 'pl-empty', input.value.trim() ? '見つかりませんでした' :
        '候補がありません'));
      input.removeAttribute('aria-activedescendant');
      return;
    }
    let i = 0;
    for (const r of rows) {
      if (r.section) { list.appendChild(el('div', 'pl-sec', r.section)); continue; }
      if (r.more) { list.appendChild(el('div', 'pl-more', r.more)); continue; }
      const it = r.item, n = i++;
      const row = el('div', 'pl-item');
      row.id = `${ID}-${n}`;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(n === sel));
      const main = el('div', 'pl-main');
      main.appendChild(el('div', 'pl-title', it.title));
      if (it.sub) main.appendChild(el('div', 'pl-sub', it.sub));
      row.append(el('span', `pl-kind k-${it.kind}`, KINDS[it.kind].label), main);
      row.addEventListener('mousedown', (e) => e.preventDefault()); // 入力欄のフォーカスを保つ
      // マウスを動かしたときだけ選び直す(キーで選んでスクロールしたとき、マウスの下の行に選択が移らないように)
      row.addEventListener('mousemove', () => { if (sel !== n) { sel = n; mark(); } });
      row.addEventListener('click', () => run(it));
      list.appendChild(row);
    }
    mark();
  }
  // 選択の表示だけ更新する
  function mark() {
    const p = panel();
    if (!p) return;
    p.querySelectorAll('.pl-item').forEach((r, i) => r.setAttribute('aria-selected', String(i === sel)));
    const cur = p.querySelector(`#${CSS.escape(`${ID}-${sel}`)}`);
    if (cur) {
      p.querySelector('.pl-q').setAttribute('aria-activedescendant', cur.id);
      cur.scrollIntoView({ block: 'nearest' });
    }
  }

  // ---------- 開く・閉じる ----------
  function open() {
    if (!M.alive() || panel()) return;
    back = document.activeElement;
    const p = el('div');
    p.id = ID;
    p.lang = 'ja';
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', 'コマンドパレット');
    const input = el('input', 'pl-q');
    input.type = 'text';
    input.placeholder = '会話・ブックマーク・定型文・下書き・送信履歴・コマンドを検索';
    input.setAttribute('aria-label', '会話・ブックマーク・定型文・下書き・送信履歴・コマンドを検索');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', `${ID}-list`);
    input.autocomplete = 'off';
    input.spellcheck = false;
    const list = el('div', 'pl-list');
    list.id = `${ID}-list`;
    list.setAttribute('role', 'listbox');
    const foot = el('div', 'pl-foot', '↑↓ で選択 ・ Enter で開く/挿入/実行 ・ Esc で閉じる');
    p.append(input, list, foot);
    input.addEventListener('input', () => { sel = 0; render(); });
    input.addEventListener('keydown', onKey);
    // Muse のショートカットや、ほかのパネルの Esc に渡さない(パレットの中のキーはパレットで扱う)
    p.addEventListener('keydown', (e) => { if (!e.altKey) e.stopPropagation(); });
    document.body.appendChild(p);
    sel = 0;
    render();
    input.focus();
    setTimeout(() => document.addEventListener('pointerdown', outside, true));
  }
  function outside(e) {
    if (panel() && !panel().contains(e.target)) close(false);
  }
  // restore: 開く前にフォーカスがあった要素(入力欄など)へ戻す
  function close(restore) {
    const p = panel();
    if (p) p.remove();
    document.removeEventListener('pointerdown', outside, true);
    if (restore && back && back.isConnected && back.focus) back.focus({ preventScroll: true });
    back = null;
  }
  const toggle = () => (panel() ? close(true) : open());

  function onKey(e) {
    if (e.isComposing || e.keyCode === 229) return; // 変換中
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length) sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      mark();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (items[sel]) run(items[sel]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    }
  }

  // ---------- 実行 ----------
  function remember(it) {
    if (!it.key) return;
    recent = Object.fromEntries(Object.entries({ ...recent, [it.key]: Date.now() }).sort((a, b) => b[1] - a[1]).slice(0, RECENT_MAX));
    try { chrome.storage.local.set({ [M.PALETTE_RECENT_KEY]: recent }); } catch (e) {}
  }

  function run(it) {
    close(false);
    remember(it);
    if (it.kind === 'cmd') {
      try { it.cmd.run(); } catch (e) {}
    } else if (it.kind === 'chat') {
      if (it.path != null && here(it.path)) { const t = M.composerInput(); if (t) t.focus(); return; }
      if (it.path == null && it.row && it.row.isConnected) { it.row.click(); return; }
      // 画面の切り替えで移動する(使えなければ読み込み直して移動する)
      M.navigate(it.path).then((ok) => { if (!ok) location.assign(it.path); });
    } else if (it.kind === 'bookmark') {
      if (M.bookmarks && M.bookmarks.jump) M.bookmarks.jump(it.id);
    } else if (it.kind === 'snippet') {
      if (M.snippets && M.snippets.insert) M.snippets.insert(it.snippet);
    } else if (it.kind === 'prompt') {
      if (M.prompts) M.prompts.insert(it.text);
    } else if (it.kind === 'draft') {
      if (M.drafts) M.drafts.open(it.path, it.text, it.old); // 以前の下書きから戻したものは、以前の下書きからは消える
    }
  }

  M.palette = { open, close: () => close(true), toggle };

  try {
    chrome.storage.local.get([M.THREAD_NAMES_KEY, M.PALETTE_RECENT_KEY], (v) => {
      names = (v && v[M.THREAD_NAMES_KEY]) || {};
      recent = (v && v[M.PALETTE_RECENT_KEY] && typeof v[M.PALETTE_RECENT_KEY] === 'object' && v[M.PALETTE_RECENT_KEY]) || {};
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[M.THREAD_NAMES_KEY]) names = changes[M.THREAD_NAMES_KEY].newValue || {};
      if (changes[M.PALETTE_RECENT_KEY]) recent = changes[M.PALETTE_RECENT_KEY].newValue || {};
      if (panel() && (changes[M.THREAD_NAMES_KEY] || changes[M.BOOKMARKS_KEY] || changes[M.SNIPPETS_KEY] || changes[M.DRAFTS_KEY] || changes[M.DRAFT_HISTORY_KEY] || changes[M.PROMPTS_KEY])) setTimeout(render, 0);
    });
  } catch (e) {}
});
