// キーボードショートカット(isolated world)。Alt(Mac は Option)と組み合わせて使う。
// 一覧は common.js の SHORTCUTS。設定でオフにできる(museShortcuts = false)。
(() => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.SHORTCUTS_KEY;
  const HELP = 'muse-helper-keys-help';
  let enabled = true;
  let codes = M.shortcutCodes(null); // { id: code }

  // メッセージの列をスクロールしている要素
  const scroller = (from) => M.scrollerOf(from) || document.scrollingElement;

  function focusComposer() {
    const t = M.composerInput();
    if (!t) return;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  }

  function latest() {
    const list = M.messages();
    if (!list.length) return;
    const sc = scroller(list[0].el);
    sc.scrollTo({ top: sc.scrollHeight, behavior: 'auto' }); // なめらかにすると途中で止まることがあるので、すぐに移動する
  }

  // 前後のメッセージへ。続けて押したとき(スクロールの途中)は、前回の移動先から数える
  let last = { id: null, t: 0 };
  function step(dir) {
    const list = M.messages();
    if (!list.length) return;
    let i = Date.now() - last.t < 800 ? list.findIndex((m) => m.id === last.id) : -1;
    if (i >= 0) {
      i += dir;
    } else {
      const sc = scroller(list[0].el);
      const top = sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top;
      const edge = top + 72; // CSS の scroll-margin-top と同じ
      const tops = list.map((m) => m.el.getBoundingClientRect().top);
      if (dir < 0) { i = tops.length - 1; while (i >= 0 && tops[i] >= edge - 8) i--; } else i = tops.findIndex((y) => y > edge + 8);
    }
    const target = list[i];
    if (!target) return;
    last = { id: target.id, t: Date.now() };
    M.scrollToMessage(target.el, 'start');
  }

  // ---------- 一覧の表示 ----------
  // 機能ごとのオン/オフ(上級者モード)でオフにした機能のショートカットは、キーを奪わず、一覧にも出さない
  const available = (id) => !M.SHORTCUT_NEEDS[id] || !!M[M.SHORTCUT_NEEDS[id]];
  const PALETTE = 'muse-helper-palette';
  // Muse Helper のパネル(絞り込みの欄などに入力中でも、ショートカットで閉じたりほかのパネルを開いたりできるように)
  const OWN = ['muse-helper-search', 'muse-helper-snippets', 'muse-helper-bookmarks', 'muse-helper-draftlist', 'muse-helper-export'].map((id) => `#${id}`)
    .concat('[role="dialog"]:has(> * > .muse-helper-titlebar)').join(','); // 最後は Muse の設定画面

  let closeHelp = null; // 表示中の一覧を閉じる(閉じる操作の見張りもやめる)
  function help() {
    if (closeHelp) return closeHelp();
    const box = document.createElement('div');
    box.id = HELP;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'キーボードショートカット');
    const dark = document.documentElement.classList.contains('dark');
    // 低い(横長の)ウィンドウでは2列に並べる。それでも入りきらなければ、中をスクロールする
    const wide = innerHeight < 520 && innerWidth >= 720;
    box.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483001;box-sizing:border-box;' +
      'width:min(' + (wide ? 720 : 380) + 'px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow-y:auto;padding:14px 16px;border-radius:14px;font:13px/1.5 ' + M.FONT + ';pointer-events:auto;' +
      `box-shadow:0 8px 32px rgba(0,0,0,.25);background:${dark ? '#262624' : '#fff'};color:${dark ? '#f0efec' : '#1a1a19'};` +
      `border:1px solid ${dark ? 'rgba(255,255,255,.1)' : 'rgba(0,0,0,.1)'};`;
    const h = document.createElement('div');
    h.textContent = 'キーボードショートカット';
    h.style.cssText = 'font-weight:600;margin-bottom:8px;';
    box.appendChild(h);
    const rows = document.createElement('div');
    if (wide) rows.style.cssText = 'columns:2;column-gap:24px;';
    box.appendChild(rows);
    for (const s of M.SHORTCUTS.filter((x) => available(x.id))) {
      const r = document.createElement('div');
      r.style.cssText = 'display:flex;gap:12px;padding:3px 0;break-inside:avoid;';
      const k = document.createElement('kbd');
      k.textContent = M.ALT + M.keyLabel(codes[s.id]);
      k.style.cssText = 'flex:none;min-width:56px;font:12px/1.5 ui-monospace,monospace;opacity:.8;';
      const t = document.createElement('span');
      t.textContent = s.title;
      r.append(k, t);
      rows.appendChild(r);
    }
    const foot = document.createElement('div');
    foot.textContent = 'Esc かどこかを押すと閉じます。設定画面の「Muse Helper」でオフにできます。';
    foot.style.cssText = 'margin-top:8px;font-size:11px;opacity:.6;';
    box.appendChild(foot);
    document.body.appendChild(box);
    let watching = false;
    const remove = () => {
      box.remove();
      if (watching) {
        window.removeEventListener('keydown', onEvent, true);
        window.removeEventListener('pointerdown', onEvent, true);
      }
      watching = false;
      closeHelp = null;
    };
    const onEvent = (e) => {
      if (e.type === 'keydown' && e.altKey && e.code === codes.help) return; // もう一度押したときは下のショートカットの処理で閉じる
      remove();
      if (e.type === 'keydown' && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
    };
    closeHelp = remove;
    setTimeout(() => {
      if (closeHelp !== remove) return; // 見張りを始める前に閉じられた
      watching = true;
      window.addEventListener('keydown', onEvent, true);
      window.addEventListener('pointerdown', onEvent, true);
    });
  }

  const ACTIONS = {
    focus: focusComposer,
    latest,
    prev: () => step(-1),
    next: () => step(1),
    search: () => M.search && M.search.toggle(),
    snippet: () => M.snippets && M.snippets.open(),
    bookmarks: () => M.bookmarks && M.bookmarks.toggle(),
    drafts: () => M.draftList && M.draftList.toggle(),
    help,
    palette: () => M.palette && M.palette.toggle(),
    backChat: () => M.chatNav && M.chatNav.back(),
    prevChat: () => M.chatNav && M.chatNav.prev(),
    nextChat: () => M.chatNav && M.chatNav.next(),
  };

  // コマンドパレット(palette.js)から使う
  M.keys = { help, latest, focus: focusComposer, codes: () => codes, enabled: () => enabled };

  window.addEventListener('keydown', (e) => {
    if (!enabled || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    const id = Object.keys(codes).find((k) => codes[k] === e.code);
    const act = id && available(id) && ACTIONS[id];
    if (!act) return;
    if (M.capturingKey && M.capturingKey(e.target)) return; // 設定画面で、ショートカットのキーの割り当てを待っている
    // Muse のダイアログ(確認など)を開いている間は使わない。タイトルバーの付いたもの(設定画面と Muse Helper のパネル)は除く。
    // コマンドパレットを開いている間は、パレットを閉じるショートカットだけ使う(ほかのパネルと重ならないように)
    const t = e.target;
    const inPalette = !!(t && t.closest && t.closest(`#${PALETTE}`));
    if ([...document.querySelectorAll('[role="dialog"]')].some((d) => d.id !== HELP && !d.querySelector('.muse-helper-titlebar') && !(d.id === PALETTE && id === 'palette'))) return;
    const composer = M.composerInput();
    const editable = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (editable && t !== composer && !inPalette && !t.closest(OWN)) return;
    // 入力欄に文章があるときの Alt+↑↓ は、入力欄の中の移動(Mac の段落移動など)を優先する
    if (t === composer && t.value && /^Arrow/.test(e.code)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    act();
  }, true);

  try {
    chrome.storage.local.get([KEY, M.SHORTCUT_KEYS_KEY], (v) => {
      enabled = !(v && v[KEY] === false);
      codes = M.shortcutCodes(v && v[M.SHORTCUT_KEYS_KEY]);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[KEY]) enabled = changes[KEY].newValue !== false;
      if (area === 'local' && changes[M.SHORTCUT_KEYS_KEY]) codes = M.shortcutCodes(changes[M.SHORTCUT_KEYS_KEY].newValue);
    });
  } catch (e) {}
})();
