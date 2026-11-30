// 会話の Markdown 書き出し(isolated world)。開いている会話のメッセージを、Muse が持っている元の文章(Markdown)のまま1つの文書にする。
// - 開き方: コマンドパレットの「この会話を Markdown で書き出す」/ 設定画面の「書き出し」
// - 範囲: 会話の最初まで読み込む(既定)か、今画面に読み込まれている分だけか。最初まで読み込むときは、会話の一覧を一番上まで
//   スクロールして Muse に過去のメッセージを読み込ませ、6秒続けて増えなくなったら終わりとみなす(ブックマークの移動と同じやり方)。
//   読み込み終わったら、スクロールの位置を元に戻す
// - 本文: copy-markdown と同じく markdown-main.js(MAIN world)から元の文章を受け取る。受け取れなければ画面の文字を使う。
//   Muse の部品を埋め込む印([[hatch_widget:…]])は短い注記にする。
//   発言の区切りは見出しではなく、区切り線と「**自分** — 2026/11/24 14:02」の行(返信の中の見出しとぶつからないように)
// - 書き出し: 「ファイルに保存」(会話名-日付.md)と「コピー」
MuseHelper.feature('export', () => {
  'use strict';
  const M = MuseHelper;
  const ID = 'muse-helper-export';
  const STILL_STEPS = 12; // 0.5秒ごとに確かめ、この回数続けて増えなければ最初まで読み込んだとみなす
  const LIMIT = 3 * 60 * 1000;

  const style = document.createElement('style');
  style.textContent = `
    #${ID} { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); z-index: 2147483001;
      width: min(640px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow-y: auto; display: flex; flex-direction: column; box-sizing: border-box;
      padding: 14px 16px 16px; font: 13px/1.5 ${M.FONT}; color: #1a1a19; background: #fff; border: 1px solid rgba(0,0,0,.1);
      border-radius: 14px; box-shadow: 0 12px 40px rgba(0,0,0,.25); pointer-events: auto; }
    html.dark #${ID} { color: #f0efec; background: #262624; border-color: rgba(255,255,255,.1); }
    #${ID} button { all: unset; box-sizing: border-box; cursor: pointer; }
    #${ID} button:focus-visible, #${ID} input:focus-visible { outline: 2px solid #2a78d6; outline-offset: 2px; }
    #${ID} .ex-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; font-size: 15px; font-weight: 600; }
    #${ID} .ex-head span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #${ID} .ex-close { width: 28px; height: 28px; display: grid; place-items: center; border-radius: 6px; opacity: .6; }
    #${ID} .ex-close:hover { opacity: 1; background: rgba(128,128,128,.15); }
    #${ID} .ex-choice { display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; margin: 4px 0; border-radius: 10px;
      border: 1px solid rgba(128,128,128,.25); cursor: pointer; }
    #${ID} .ex-choice:has(input:checked) { border-color: #2a78d6; background: rgba(42,120,214,.08); }
    #${ID} .ex-choice input { margin-top: 3px; accent-color: #2a78d6; }
    #${ID} .ex-choice small { display: block; font-size: 12px; opacity: .65; }
    #${ID} .ex-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; }
    #${ID} .ex-btn { padding: 6px 14px; border-radius: 8px; font-weight: 600; background: rgba(128,128,128,.16); }
    #${ID} .ex-btn:hover { background: rgba(128,128,128,.26); }
    #${ID} .ex-btn.primary { color: #fff; background: #2a78d6; }
    #${ID} .ex-btn.primary:hover { background: #1f66bd; }
    #${ID} .ex-status { flex: 1; min-width: 12em; font-size: 12px; opacity: .75; }
    #${ID} textarea { box-sizing: border-box; width: 100%; flex: 1;
      /* 低い(横長の)ウィンドウでも下のボタンが隠れないように、高さに合わせて縮める */
      min-height: min(220px, max(80px, calc(100vh - 210px))); resize: vertical; margin-top: 4px; padding: 10px;
      font: 12px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; color: inherit; background: rgba(128,128,128,.08);
      border: 1px solid rgba(128,128,128,.25); border-radius: 10px; }`;
  document.documentElement.appendChild(style);

  const el = M.el;
  const panel = () => document.getElementById(ID);
  const pad = (n) => String(n).padStart(2, '0');
  function stamp(t) {
    const d = new Date(t), h = d.getHours(), m = pad(d.getMinutes());
    const clock = M.fmt12() ? `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}` : `${pad(h)}:${m}`;
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${clock}`;
  }

  // 開いている会話の名前(メインの会話は「メインチャット」。分からなければタブの名前)
  function chatName() {
    if (location.pathname === '/' || location.pathname === '') return 'メインチャット';
    // 上のバーの会話名のボタン(サイドバーを閉じていても出ている)→ サイドバーの開いている行 → タブの名前
    const top = document.querySelector('[data-testid="hatch-chat-switcher-trigger"]');
    // 読み上げ用の見えない文字(「チャットとサイドチャットを開く」)は除き、見えている名前の部分だけ
    const label = top && [...top.querySelectorAll('span')].find((x) => !x.children.length && !x.closest('.sr-only') && x.textContent.trim());
    const name = label && label.textContent.replace(/\s+/g, ' ').trim();
    if (name && name !== 'チャット') return name;
    const cur = document.querySelector('[data-testid="hatch-thread-row"][aria-current="page"]');
    return (cur && M.threadRowName(cur)) || M.chatTitle() || '会話';
  }
  // 書き出せる画面か(チャットの画面で、メッセージがある)
  const available = () => !!document.querySelector('[data-hatch-shell-composer-layer]') && M.messages().length > 0;

  // ---------- 過去のメッセージの読み込み ----------
  let loading = null; // { cancel }
  function loadAll(onProgress) {
    return new Promise((resolve) => {
      const first = document.querySelector('[data-message-id]');
      const s = first && M.scrollerOf(first);
      if (!s) return resolve(true);
      const keep = s.scrollTop; // 下から積む並びなので、上に足されても同じ値で同じ位置に戻る
      let count = document.querySelectorAll('[data-message-id]').length, still = 0;
      const until = Date.now() + LIMIT;
      let timer = 0;
      const finish = (done) => {
        clearTimeout(timer);
        loading = null;
        s.scrollTop = keep;
        resolve(done);
      };
      loading = { cancel: () => finish(false) };
      const step = () => {
        if (!loading) return;
        const n = document.querySelectorAll('[data-message-id]').length;
        if (n > count) { count = n; still = 0; } else still++;
        onProgress(n);
        if (still >= STILL_STEPS || Date.now() > until) return finish(true);
        // 一番上へ(すでに一番上なら少し戻して、次の回にもう一度上へ動かす)
        const before = s.scrollTop;
        s.scrollTop = -s.scrollHeight;
        if (s.scrollTop === before) s.scrollTop = before + 80;
        timer = setTimeout(step, 500);
      };
      timer = setTimeout(step, 100);
    });
  }

  // ---------- Markdown にする ----------
  const WIDGET = /\[\[hatch_([\w-]+):[^\]]*\]\]/g;
  async function build() {
    const list = M.messages();
    const texts = await Promise.all(list.map(async (m) => {
      let t = await M.requestMarkdown(m.id);
      if (t == null || !t.trim()) t = M.messageText(m.el, true).replace(/^\S{0,20}メッセージ[:：]\s*/, '');
      return t.replace(WIDGET, (_, kind) => `*(${/widget/.test(kind) ? 'スペースなどのカード' : 'Muse の部品'})*`).trim();
    }));
    const other = M.otherName();
    const times = list.map((m) => m.at).filter((t) => t != null);
    const out = [`# ${chatName()}`, ''];
    out.push(`- 書き出し日時: ${stamp(Date.now())}`);
    if (other && other !== '相手') out.push(`- 相手: ${other}`);
    out.push(`- メッセージ: ${list.length}件${times.length ? `(${stamp(Math.min(...times))} 〜 ${stamp(Math.max(...times))})` : ''}`);
    // 発言の区切りは見出しにしない(返信の中の見出しとぶつかるので)。区切り線と、太字の「名前 — 日時」の行にする
    list.forEach((m, i) => {
      const who = m.user ? '自分' : other;
      out.push('', '---', '', `**${who}**${m.at != null ? ` — ${stamp(m.at)}` : ''}`, '', texts[i] || '*(本文なし)*');
    });
    return { md: out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n', count: list.length };
  }

  // ---------- パネル ----------
  function close() {
    if (loading) loading.cancel();
    const p = panel();
    if (p) p.remove();
    document.removeEventListener('keydown', onKey, true);
  }
  function onKey(e) {
    if (e.key === 'Escape' && panel()) { e.preventDefault(); e.stopPropagation(); close(); }
  }

  function open() {
    if (!M.alive()) return;
    close();
    const p = el('div');
    p.id = ID;
    p.lang = 'ja';
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', '会話を Markdown で書き出す');
    const head = el('div', 'ex-head');
    head.appendChild(el('span', '', `「${chatName()}」を Markdown で書き出す`));
    const x = el('button', 'ex-close');
    x.type = 'button';
    x.setAttribute('aria-label', '閉じる');
    x.appendChild(M.icon(M.ICON_CROSS));
    x.addEventListener('click', close);
    head.appendChild(x);
    p.appendChild(head);
    p.addEventListener('pointerdown', (e) => e.stopPropagation()); // 設定画面(Radix)の上で開いても閉じないように
    document.body.appendChild(p);
    document.addEventListener('keydown', onKey, true);

    if (!available()) {
      p.appendChild(el('div', 'ex-status', 'チャットの画面で、メッセージがあるときに書き出せます。'));
      return;
    }
    // 範囲を選ぶ
    const choice = (value, title, sub, checked) => {
      const l = el('label', 'ex-choice');
      const r = el('input');
      r.type = 'radio';
      r.name = `${ID}-range`;
      r.value = value;
      r.checked = checked;
      const t = el('div');
      t.append(el('div', '', title), el('small', '', sub));
      l.append(r, t);
      return l;
    };
    const n = M.messages().length;
    const all = choice('all', '会話の最初から全部', '過去のメッセージを自動で読み込んでから書き出します(長い会話では少し時間がかかります)', true);
    const now = choice('loaded', `今読み込まれている分だけ(${n}件)`, '画面に読み込まれているメッセージだけをすぐに書き出します', false);
    const bar = el('div', 'ex-bar');
    const start = el('button', 'ex-btn primary', '書き出す');
    start.type = 'button';
    const status = el('div', 'ex-status');
    status.setAttribute('role', 'status');
    bar.append(start, status);
    p.append(all, now, bar);
    start.focus({ preventScroll: true });

    start.addEventListener('click', async () => {
      const full = all.querySelector('input').checked;
      all.remove();
      now.remove();
      start.remove();
      if (full) {
        const cancel = el('button', 'ex-btn', '中止して、ここまでで書き出す');
        cancel.type = 'button';
        cancel.addEventListener('click', () => { if (loading) loading.cancel(); });
        bar.insertBefore(cancel, status);
        status.textContent = '過去のメッセージを読み込んでいます…';
        const done = await loadAll((k) => { status.textContent = `過去のメッセージを読み込んでいます…(${k}件)`; });
        cancel.remove();
        if (!panel()) return;
        status.textContent = done ? '' : '読み込みを中止しました。';
      }
      status.textContent += '書き出しています…';
      const { md, count } = await build();
      if (!panel() || panel() !== p) return;
      showResult(p, bar, status, md, count);
    });
  }

  function showResult(p, bar, status, md, count) {
    const area = el('textarea');
    area.readOnly = true;
    area.value = md;
    area.setAttribute('aria-label', '書き出した Markdown');
    p.insertBefore(area, bar);
    const save = el('button', 'ex-btn primary', 'ファイルに保存(.md)');
    save.type = 'button';
    const copy = el('button', 'ex-btn', 'コピー');
    copy.type = 'button';
    bar.insertBefore(copy, status);
    bar.insertBefore(save, copy);
    status.textContent = `${count}件のメッセージを書き出しました(${md.length.toLocaleString()}文字)`;
    const file = `${chatName().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 60).trim() || '会話'}-${M.dayKey(Date.now())}.md`;
    save.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = file;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      status.textContent = `${file} を保存しました`;
    });
    copy.addEventListener('click', async () => {
      status.textContent = (await M.copyText(md)) ? 'コピーしました' : 'コピーできませんでした';
    });
    save.focus({ preventScroll: true });
  }

  M.exporter = { open, close, available };
});
