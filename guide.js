// 使い方ガイド(isolated world)。画面の実際の部品(使用率バッジ・メッセージ・ミニマップ・入力欄・設定のボタン)を順に枠で示し、
// 横に説明を出す(コーチマーク)。指す部品が画面にないページは、画面の中央に説明だけを出す。
// - 一度も見ていない人(museGuideSeen がない。新しく入れた人も、前から使っている人も)に、チャットの画面を開いたときに1回だけ出す。
//   更新後の変更点のパネルが出ているときは、閉じるのを待ってから出す
// - 「完了」「スキップ」「Esc」で閉じたら見たことにする(ほかのタブのガイドも閉じる)
// - あとから: コマンドパレットの「使い方ガイドを見る」/ 設定画面の「リンク」の「使い方ガイド」
MuseHelper.feature('guide', () => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.GUIDE_SEEN_KEY;
  const ID = 'muse-helper-guide';
  const PAD = 6; // 枠と部品のすき間

  const style = document.createElement('style');
  style.textContent = `
    #${ID}-ring { position: fixed; z-index: 2147483002; box-sizing: border-box; border: 2px solid #2a78d6; border-radius: 12px;
      box-shadow: 0 0 0 9999px rgba(0,0,0,.5); pointer-events: none; transition: top .2s, left .2s, width .2s, height .2s; }
    /* 使用率バッジは一番上に重ねているので、ガイドの間だけ幕の下にする(指すときは幕の穴から見える) */
    html[data-muse-guide] #muse-usage-badge { z-index: 2147483000 !important; }
    #${ID}-ring.center { border: 0; width: 0 !important; height: 0 !important; top: 50% !important; left: 50% !important; }
    #${ID} { position: fixed; z-index: 2147483003; box-sizing: border-box; width: min(360px, calc(100vw - 32px)); padding: 16px 18px 14px;
      font: 13px/1.6 ${M.FONT}; color: #1a1a19; background: #fff; border-radius: 14px; box-shadow: 0 12px 40px rgba(0,0,0,.3); pointer-events: auto; }
    html.dark #${ID} { color: #f0efec; background: #2b2b29; }
    #${ID} button { all: unset; box-sizing: border-box; cursor: pointer; }
    #${ID} button:focus-visible { outline: 2px solid #2a78d6; outline-offset: 2px; }
    #${ID} .gd-step { font-size: 11px; opacity: .6; }
    #${ID} .gd-title { margin: 2px 0 6px; font-size: 16px; font-weight: 700; }
    #${ID} .gd-body p { margin: 0 0 6px; }
    #${ID} kbd { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; padding: 0 5px; border-radius: 5px;
      border: 1px solid rgba(128,128,128,.4); background: rgba(128,128,128,.1); }
    #${ID} .gd-bar { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
    #${ID} .gd-skip { font-size: 12px; opacity: .65; margin-right: auto; }
    #${ID} .gd-skip:hover { opacity: 1; text-decoration: underline; }
    #${ID} .gd-btn { padding: 5px 14px; border-radius: 8px; font-weight: 600; background: rgba(128,128,128,.16); }
    #${ID} .gd-btn:hover { background: rgba(128,128,128,.26); }
    #${ID} .gd-btn.primary { color: #fff; background: #2a78d6; }
    #${ID} .gd-btn.primary:hover { background: #1f66bd; }
    #${ID} .gd-dots { display: flex; gap: 4px; margin-top: 10px; justify-content: center; }
    #${ID} .gd-dots span { width: 6px; height: 6px; border-radius: 50%; background: rgba(128,128,128,.35); }
    #${ID} .gd-dots span.on { background: #2a78d6; }`;
  document.documentElement.appendChild(style);

  // ---------- ステップ ----------
  const key = (id, fallback) => {
    const c = M.keys && M.keys.codes ? M.keys.codes()[id] : null;
    return M.ALT + M.keyLabel(c || fallback);
  };
  const visible = (e) => {
    if (!e || !e.isConnected) return null;
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth ? e : null;
  };
  // 画面に見えている一番下のメッセージ
  function lastMessage() {
    const list = M.messages().filter((m) => visible(m.el));
    return list.length ? list[list.length - 1].el : null;
  }
  function composerCard() {
    const t = M.composerInput();
    return t ? M.composerLayout(t).card : null;
  }

  // target: 指す部品を返す関数(なければ中央)。show: 出すかどうか(機能をオフにしているときなど)
  const STEPS = [
    {
      title: 'Muse Helper へようこそ',
      body: () => ['muse.ai に、使用率の表示やブックマーク、ショートカットなどを足す拡張機能です。', '主なところを順に紹介します(1分ほど)。'],
    },
    {
      title: '使用率バッジ',
      target: () => document.getElementById('muse-usage-badge'),
      body: () => ['今週の残りの使用率とリセット日、使うペースの目安を表示します。',
        'Muse の設定画面の「一般」(利用状況)を<b>一度開くと</b>、そのあとは自動で更新されます。ドラッグで動かせて、押すと小さく表示します。'],
    },
    {
      title: 'メッセージ',
      target: lastMessage,
      body: () => ['各メッセージの下に送信時刻を、返信には応答にかかった時間を表示します。',
        `マウスを乗せると出る <b>☆</b> でブックマーク(一覧は <kbd>${key('bookmarks', 'KeyB')}</kbd>)。メッセージのメニューの「Markdownとしてコピー」で、元の文章を記号ごとコピーできます。`],
    },
    {
      title: 'ミニマップ',
      show: () => !!visible(document.getElementById('muse-helper-minimap')),
      target: () => document.getElementById('muse-helper-minimap'),
      body: () => ['会話の右端の帯で、メッセージの位置(自分・相手・ブックマーク)と、今見ている範囲を示します。押すかドラッグすると、その場所へ移動します。'],
    },
    {
      title: '入力欄',
      target: composerCard,
      body: () => ['右上に入力中の文字数を表示し、書きかけの文章は会話ごとに自動で保存します(設定でオン/オフ)。',
        `登録した定型文を <kbd>${key('snippet', 'KeyT')}</kbd> で挿入できます。入力欄が空のときに <kbd>↑</kbd> を押すと、前に送った文章を呼び出せます。`],
    },
    {
      title: 'コマンドパレット',
      show: () => !!M.palette,
      body: () => [`<kbd>${key('palette', 'KeyK')}</kbd> で、会話・ブックマーク・定型文・下書き・送信履歴・コマンドをまとめて探せます。迷ったらまずこれを押してください。`,
        `<kbd>${key('backChat', 'Comma')}</kbd> で直前の会話に戻り、<kbd>${key('help', 'Slash')}</kbd> でショートカットの一覧を表示します。`],
    },
    {
      title: '設定',
      target: () => document.querySelector('[data-testid="hatch-dock-more"]'),
      body: () => ['ここから開く Muse の設定画面に「Muse Helper」の項目があります。表示の調整、機能のオン/オフ、更新(自動更新のフォルダ)、バックアップができます。',
        'このガイドは、コマンドパレットの「使い方ガイドを見る」からいつでも開けます。'],
    },
  ];

  // ---------- 表示 ----------
  let steps = [], idx = 0, raf = 0, auto = false;
  const card = () => document.getElementById(ID);
  const ring = () => document.getElementById(`${ID}-ring`);

  function open(fromAuto) {
    if (!M.alive() || card()) return;
    auto = !!fromAuto;
    steps = STEPS.filter((s) => { try { return !s.show || s.show(); } catch (e) { return false; } });
    idx = 0;
    const r = M.el('div');
    r.id = `${ID}-ring`;
    const c = M.el('div');
    c.id = ID;
    c.lang = 'ja';
    c.setAttribute('role', 'dialog');
    c.setAttribute('aria-modal', 'false');
    c.setAttribute('aria-label', 'Muse Helper の使い方ガイド');
    c.addEventListener('pointerdown', (e) => e.stopPropagation());
    c.addEventListener('keydown', (e) => e.stopPropagation());
    document.body.append(r, c);
    document.documentElement.setAttribute('data-muse-guide', '');
    document.addEventListener('keydown', onKey, true);
    addEventListener('resize', place);
    render();
    loop();
  }

  function close(done) {
    cancelAnimationFrame(raf);
    raf = 0;
    const c = card(), r = ring();
    if (c) c.remove();
    if (r) r.remove();
    document.documentElement.removeAttribute('data-muse-guide');
    document.removeEventListener('keydown', onKey, true);
    removeEventListener('resize', place);
    if (done) {
      try { chrome.storage.local.set({ [KEY]: { at: Date.now(), version: M.version() } }); } catch (e) {}
    }
  }

  function go(i) {
    idx = Math.max(0, Math.min(steps.length - 1, i));
    render();
  }

  function render() {
    const c = card();
    if (!c) return;
    const s = steps[idx];
    c.textContent = '';
    c.appendChild(M.el('div', 'gd-step', `${idx + 1} / ${steps.length}`));
    const title = M.el('div', 'gd-title', s.title);
    title.id = `${ID}-title`;
    c.setAttribute('aria-labelledby', title.id);
    c.appendChild(title);
    const body = M.el('div', 'gd-body');
    // 説明は固定の文(と設定したキーの名前)だけなので、太字とキーの表示のために HTML で組む
    for (const t of s.body()) {
      const p = document.createElement('p');
      p.innerHTML = t;
      body.appendChild(p);
    }
    c.appendChild(body);
    const bar = M.el('div', 'gd-bar');
    const last = idx === steps.length - 1;
    if (!last) {
      const skip = M.el('button', 'gd-skip', 'スキップ');
      skip.type = 'button';
      skip.addEventListener('click', () => close(true));
      bar.appendChild(skip);
    } else bar.appendChild(M.el('span', 'gd-skip'));
    if (idx > 0) {
      const prev = M.el('button', 'gd-btn', '戻る');
      prev.type = 'button';
      prev.addEventListener('click', () => go(idx - 1));
      bar.appendChild(prev);
    }
    const next = M.el('button', 'gd-btn primary', last ? '完了' : idx === 0 ? 'はじめる' : '次へ');
    next.type = 'button';
    next.addEventListener('click', () => (last ? close(true) : go(idx + 1)));
    bar.appendChild(next);
    c.appendChild(bar);
    const dots = M.el('div', 'gd-dots');
    dots.setAttribute('aria-hidden', 'true');
    steps.forEach((_, i) => dots.appendChild(M.el('span', i === idx ? 'on' : '')));
    c.appendChild(dots);
    place();
    next.focus({ preventScroll: true });
  }

  // 枠と説明の位置(部品が動いても付いていくよう、開いている間は毎フレーム合わせる)
  function place() {
    const c = card(), r = ring();
    if (!c || !r) return;
    const s = steps[idx];
    let t = null;
    try { t = s.target ? visible(s.target()) : null; } catch (e) {}
    const cw = c.offsetWidth, ch = c.offsetHeight, m = 16;
    if (!t) {
      r.classList.add('center');
      c.style.left = `${Math.round((innerWidth - cw) / 2)}px`;
      c.style.top = `${Math.round((innerHeight - ch) / 2)}px`;
      return;
    }
    r.classList.remove('center');
    const b = t.getBoundingClientRect();
    const box = { left: b.left - PAD, top: b.top - PAD, width: b.width + PAD * 2, height: b.height + PAD * 2 };
    Object.assign(r.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    // 説明は、部品の下 → 上 → 左 → 右 の順に入るところへ
    const right = box.left + box.width, bottom = box.top + box.height;
    let x, y;
    if (bottom + 12 + ch <= innerHeight - m) { y = bottom + 12; x = box.left; }
    else if (box.top - 12 - ch >= m) { y = box.top - 12 - ch; x = box.left; }
    else if (box.left - 12 - cw >= m) { x = box.left - 12 - cw; y = box.top; }
    else { x = right + 12; y = box.top; }
    x = Math.max(m, Math.min(x, innerWidth - cw - m));
    y = Math.max(m, Math.min(y, innerHeight - ch - m));
    c.style.left = `${Math.round(x)}px`;
    c.style.top = `${Math.round(y)}px`;
  }
  function loop() {
    place();
    raf = requestAnimationFrame(loop);
  }

  function onKey(e) {
    if (!card() || e.isComposing || e.keyCode === 229) return; // 日本語の変換中のキーは変換に使う
    const t = e.target;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    // ← → で前後のページへ(文章を書いているときは、カーソルの移動のまま)
    else if (/^Arrow(Left|Right)$/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
      !(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) {
      e.preventDefault();
      e.stopPropagation();
      const to = idx + (e.key === 'ArrowRight' ? 1 : -1);
      if (to >= 0 && to < steps.length) go(to);
    }
  }

  M.guide = { open: () => open(false), close: () => close(false) };

  // ---------- 一度も見ていなければ、チャットの画面で1回だけ出す ----------
  let seen = true;
  function maybeAuto() {
    if (seen || card() || !M.alive()) return;
    if (!document.querySelector('[data-hatch-shell-composer-layer]') || !M.composerInput()) return; // チャットの画面
    if (document.getElementById('muse-helper-whatsnew')) return; // 変更点のパネルを閉じてから
    if (document.querySelector('[role="dialog"], #muse-helper-summary-prompt')) return; // Muse のダイアログ・ほかのパネルを開いている間は出さない
    if (!M.messages().length && Date.now() - startedAt < 8000) return; // 会話の読み込みを少し待つ
    seen = true; // このタブでは1回だけ
    open(true);
  }
  const startedAt = Date.now();
  try {
    chrome.storage.local.get(KEY, (v) => {
      seen = !!(v && v[KEY]);
      if (!seen) M.everyTick(maybeAuto);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      // ほかのタブで見終わったら、こちらで自動で開いたガイドも閉じる
      if (area === 'local' && changes[KEY] && changes[KEY].newValue) {
        seen = true;
        if (card() && auto) close(false);
      }
    });
  } catch (e) {}
});
