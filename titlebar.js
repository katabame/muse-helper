// ウィンドウのタイトルバー(isolated world)。Muse の設定画面と Muse Helper のパネル、Muse のいくつかのダイアログ(muse-dialogs.js)の一番上に付ける。
// - 左に名前、右に折りたたみと閉じるボタン。折りたたむとタイトルバーだけになる。ドラッグで動かせるのはタイトルバーだけ
// - 動かす量は CSS の translate に足す(パネルの top / left / transform や、Muse の開閉のアニメーションとぶつからないように)
// - Muse Helper のパネルは、いくつでも開いたままにできる。押したものが一番前に出て、Esc は1つだけ閉じる。
// - Muse の設定画面も、外を押しても閉じず、開いたままチャットを使える(下の「Muse の設定画面を開いたままにする」)
// - ダブルクリックで元の位置に戻す。位置は覚えない(開き直すと元の位置)
(() => {
  'use strict';
  const M = MuseHelper;
  const BAR = 'muse-helper-titlebar';
  const FOLD = 'data-muse-folded'; // 折りたたんだウィンドウの目印
  const KEEP = 80; // 画面の外へ出しても、つかめるように残す幅

  // :not(#_) は、各パネルの「#パネル button { all: unset }」より優先させるため
  const S = `.${BAR}:not(#_)`;
  const style = document.createElement('style');
  style.textContent = `
    ${S} { position: sticky; top: 0; z-index: 2; flex: none; display: flex; align-items: stretch; height: 34px; box-sizing: border-box; padding-left: 14px;
      font: 600 12px/1.4 ${M.FONT}; color: #1a1a19; background: #e7e5e0; border-bottom: 1px solid rgba(0,0,0,.12); border-radius: 13px 13px 0 0;
      cursor: move; user-select: none; pointer-events: auto; }
    html.dark ${S} { color: #f0efec; background: #45464a; border-color: rgba(255,255,255,.14); }
    ${S} > span { flex: 1; min-width: 0; align-self: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    ${S} > button { all: unset; box-sizing: border-box; flex: none; width: 46px; height: auto; display: grid; place-items: center; cursor: pointer; opacity: 1; border-radius: 0; }
    ${S} > button:last-child { border-radius: 0 13px 0 0; }
    ${S} > button:hover { background: rgba(128,128,128,.25); opacity: 1; }
    ${S} > button:last-child:hover { color: #fff; background: #c42b1c; }
    ${S} > button:focus-visible { outline: 2px solid #2a78d6; outline-offset: -3px; }
    /* Muse の設定画面の角の丸みを、Muse Helper のパネルと同じにする(タイトルバーの角は Muse の枠が切り取る) */
    [role="dialog"]:has(> * > ${S}), [role="dialog"] > :has(> ${S}) { border-radius: 14px !important; corner-shape: round !important; }
    [role="dialog"] > * > ${S}, [role="dialog"] > * > ${S} > button:last-child { border-radius: 0; }
    /* 折りたたみ(Muse の設定画面は、タイトルバーが1つ内側の枠にある) */
    [${FOLD}] > :not(.${BAR}):not(:has(> .${BAR})), [${FOLD}] > * > .${BAR} ~ * { display: none !important; }
    [${FOLD}]:not(#_), [${FOLD}]:not(#_) > :has(> .${BAR}) { height: auto !important; min-height: 0 !important; padding-bottom: 0 !important; }
    [${FOLD}] > ${S}:not(#_) { margin-bottom: 0; border-bottom-color: transparent; border-radius: 13px; }
    [${FOLD}] > ${S}:not(#_) > button:last-child { border-radius: 0 13px 13px 0; }`;
  document.documentElement.appendChild(style);

  // text: 名前、onClose: 閉じるボタンを押したとき、onEsc: Esc を押したとき(省くと onClose。false なら Esc では閉じない)
  M.titleBar = (text, onClose, onEsc = onClose) => {
    const bar = M.el('div', BAR);
    const x = M.el('button');
    x.type = 'button';
    x.setAttribute('aria-label', '閉じる');
    x.appendChild(M.icon(M.ICON_CROSS));
    x.addEventListener('click', onClose);
    const f = M.el('button');
    f.type = 'button';
    f.appendChild(M.icon('M6 15l6-6 6 6'));
    f.addEventListener('click', () => { const w = windowOf(bar); fold(w, !w.hasAttribute(FOLD)); });
    label(f, false);
    bar.append(M.el('span', '', text), f, x);
    // パネルが画面に足されてから、一番前に出し、ほかのパネルと重ならない場所に置く
    queueMicrotask(() => {
      const w = ownWindow(bar);
      if (!w || !w.isConnected) return;
      open.push({ w, onEsc });
      place(w);
      M.raise(w);
      fit.observe(w);
    });
    return bar;
  };

  // ---------- 折りたたみ ----------
  function label(b, folded) {
    b.setAttribute('aria-label', folded ? '展開する' : '折りたたむ');
    b.setAttribute('aria-expanded', String(!folded));
    b.firstChild.style.transform = folded ? 'rotate(180deg)' : '';
  }
  // タイトルバーの位置は変えない(中央に置くウィンドウは、高さが変わるとずれるため)。広げて下にはみ出すときは上へ動かす
  function fold(w, on) {
    if (!w || w.hasAttribute(FOLD) === on) return;
    const top = w.getBoundingClientRect().top;
    w.toggleAttribute(FOLD, on);
    label(w.querySelector(`.${BAR} > button`), on);
    const r = w.getBoundingClientRect();
    const m = moved.get(w) || { x: 0, y: 0 };
    const over = on ? 0 : Math.max(0, Math.min(top + r.height - innerHeight + 8, top - 8));
    const dy = top - r.top - over;
    if (Math.abs(dy) > 0.5) put(w, m.x, m.y + dy);
  }
  // 折りたたんだまま中身を使う操作をしたとき(ショートカットで開くなど)に広げる。折りたたんでいなければ false
  M.unfold = (w) => {
    if (!w || !w.hasAttribute(FOLD)) return false;
    fold(w, false);
    return true;
  };

  // ---------- 開いているパネル ----------
  let open = []; // 後ろから順に { w, onEsc }。Muse の設定画面も入れる(onEsc はなし。Esc は Muse が扱う)
  const Z = 1000; // Muse の画面(50 くらいまで)より上、Muse の通知より下
  // t を含む、タイトルバーの付いた Muse Helper のパネル(Muse の設定画面は含めない)
  function ownWindow(t) {
    for (let w = t && t.closest && t.closest('[id^="muse-helper-"]'); w; w = w.parentElement && w.parentElement.closest('[id^="muse-helper-"]')) {
      if (w.querySelector(`:scope > .${BAR}`)) return w;
    }
    return null;
  }
  // 一番前に出す
  M.raise = (w) => {
    open = open.filter((o) => o.w.isConnected);
    const i = open.findIndex((o) => o.w === w);
    if (i < 0) return;
    open.push(...open.splice(i, 1));
    open.forEach((o, n) => { o.w.style.zIndex = Z + n; });
  };
  // ほかのパネルと重なるときは、横か下の空いているところへ。なければ、タイトルバーが隠れないように少しずらす
  function place(w) {
    const others = open.filter((o) => o.w !== w && o.w.isConnected).map((o) => o.w.getBoundingClientRect());
    const r = w.getBoundingClientRect();
    const hits = (x, y) => others.some((o) => x < o.right && x + r.width > o.left && y < o.bottom && y + r.height > o.top);
    if (!hits(r.left, r.top)) return;
    const fits = ([x, y]) => x >= 8 && y >= 8 && x + r.width <= innerWidth - 8 && y + r.height <= innerHeight - 8 && !hits(x, y);
    const spot = others.flatMap((o) => [[o.left - r.width - 12, r.top], [o.right + 12, r.top], [r.left, o.bottom + 12]]).find(fits);
    if (spot) return put(w, spot[0] - r.left, spot[1] - r.top);
    let n = 0;
    while (n < 8 && others.some((o) => Math.abs(o.top - r.top - 40 * n) < 34)) n++;
    if (n) put(w, -24 * n, 40 * n);
  }
  // ずらして置いたあとに大きくなって(画像が出たなど)下にはみ出したら、上へ戻す(自分で動かしたものはそのまま)
  const fit = new ResizeObserver((list) => {
    for (const { target: w } of list) {
      const m = moved.get(w);
      if (!w.isConnected) { fit.unobserve(w); continue; }
      const r = w.getBoundingClientRect();
      const over = Math.min(r.bottom - innerHeight + 8, r.top - 8);
      if (m && !m.user && over > 0) put(w, m.x, m.y - over);
    }
  });
  window.addEventListener('pointerdown', (e) => {
    const d = barDialogs().find((x) => x.contains(e.target));
    const w = ownWindow(e.target) || d;
    if (w) M.raise(w);
  }, true);

  // Esc: フォーカスのあるパネル(どこにもなければ一番前のパネル)だけを閉じる。チャットの入力欄などで押したときは閉じない
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !e.isTrusted || e.isComposing || e.keyCode === 229) return;
    if (M.capturingKey && M.capturingKey(e.target)) return; // ショートカットのキーの割り当てを待っている(Esc はやめるのに使う)
    open = open.filter((o) => o.w.isConnected);
    const w = ownWindow(e.target);
    const o = w ? open.find((x) => x.w === w) : e.target === document.body ? open[open.length - 1] : null;
    if (!o) {
      // チャットで押した Esc で、Muse の設定画面が閉じないように(取り消された Esc では閉じない)
      const ds = freeOnly();
      if (ds && e.target !== document.body && !ds.some((d) => d.contains(e.target))) e.preventDefault();
      return;
    }
    if (!o.onEsc || o.onEsc(e) === false) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  // ---------- Muse の設定画面を開いたままにする ----------
  // Muse の設定画面(Radix のダイアログ)は、開いている間ほかを操作できないようにし、外を押すと閉じる。
  // - 後ろを覆う幕を消し、body の pointer-events を戻して、後ろを押せるようにする
  // - 外を押したときに Radix が出す合図(取り消せる)を取り消して、閉じないようにする
  // - フォーカスの引き戻しと、スクロールの取り消しは document で行われるので、その手前で止める
  // 設定画面の中のメニューや確認のダイアログが開いている間は、Muse の動きのままにする
  const THROUGH = 'data-muse-through';
  style.textContent += `
    body:has(> [role="dialog"] > * > .${BAR}) { pointer-events: auto !important; }
    [${THROUGH}] { display: none !important; }
    /* 設定画面などから開いたメニュー・選択肢・確認のダイアログが、後ろに隠れないように */
    body:has(> [role="dialog"] > * > .${BAR}) > :is([data-radix-popper-content-wrapper], div:has(> [data-slot="select-content"]), [data-slot$="dialog-overlay"], [data-slot$="dialog-content"]:not(:has(> * > .${BAR}))) { z-index: ${Z + 500} !important; }`;
  // タイトルバーを付けた Muse のダイアログ(設定画面と、muse-dialogs.js が付けたもの)
  const SETTINGS = 'data-mh-settings';
  const barDialogs = () => [...document.querySelectorAll(`body > [role="dialog"][data-state="open"]`)].filter((d) => d.querySelector(`:scope > * > .${BAR}`));
  // 開いているダイアログとメニュー(アイコンの説明と、閉じる途中のものは除く)
  const LAYERS = '[data-radix-popper-content-wrapper]:has(:is([role="menu"], [role="listbox"], [role="dialog"])[data-state="open"]), ' +
    'body > div:has(> [role="listbox"][data-state="open"]), ' + // 選んでいる項目の位置に出す選択肢(外枠が上と違う)
    'body > :is([role="dialog"], [role="alertdialog"])[data-state="open"]';
  // 開いている Muse のダイアログやメニューが、タイトルバーを付けたダイアログだけなら、それらの一覧
  function freeOnly() {
    const ds = barDialogs();
    return ds.length && [...document.querySelectorAll(LAYERS)].every((x) => ds.includes(x)) ? ds : null;
  }
  // 開いている Muse のダイアログやメニューが、タイトルバーを付けたダイアログだけで、設定画面が開いていれば、その設定画面
  function settingsOnly() {
    const ds = freeOnly();
    return (ds && ds.find((d) => d.hasAttribute(SETTINGS))) || null;
  }
  // 設定画面にタイトルバーを足したとき(settings.js): 一番前に出し、直前にある幕を消す
  M.freeSettings = (dialog) => {
    dialog.setAttribute(SETTINGS, '');
    M.freeDialog(dialog);
  };
  // Muse のダイアログにタイトルバーを足したとき: 一番前に出し、直前にある幕を消す(開いたまま後ろを使えるようにする)
  M.freeDialog = (dialog) => {
    open.push({ w: dialog });
    M.raise(dialog);
    for (let e = dialog.previousElementSibling, n = 0; e && n < 3; e = e.previousElementSibling, n++) {
      if (e.hasAttribute('data-state') && getComputedStyle(e).position === 'fixed') return e.setAttribute(THROUGH, '');
    }
  };
  // Muse の設定画面のショートカット(Ctrl+, / ⌘,)を、Muse Helper のパネルのショートカットと同じ動きにする:
  // 折りたたんでいれば広げ、広がっていれば閉じる(Muse は、開いている間このキーで何もしない)。
  // settings.js が設定画面を開くために送るキー(isTrusted でない)と、キーの割り当てを待っている間は除く
  window.addEventListener('keydown', (e) => {
    if (e.key !== ',' || !e.isTrusted || e.altKey || e.shiftKey || e.isComposing || !(M.ALT === '⌥' ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return;
    const d = settingsOnly();
    if (!d || (M.capturingKey && M.capturingKey(e.target))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return; // 押し続けたときに、開いてすぐ閉じないように
    if (M.unfold(d)) {
      M.raise(d);
      d.focus({ preventScroll: true });
    } else d.querySelector(`.${BAR} > button:last-child`).click();
  }, true);

  // 合図は押したあと(クリックのとき)に出る。押した瞬間に開くメニューも閉じるメニューもあるので、押す前と今のどちらかが設定画面だけなら取り消す
  let keep = false;
  window.addEventListener('pointerdown', () => { keep = !!freeOnly(); }, true);
  window.addEventListener('dismissableLayer.pointerDownOutside', (e) => { if (keep || freeOnly()) e.preventDefault(); }, true);

  // node が、Muse の設定画面に伝えたくない場所(Muse Helper のパネルの中か、設定画面の外)にあるか
  function outside(node) {
    if (ownWindow(node)) return true;
    const ds = node && freeOnly();
    return !!ds && !ds.some((d) => d.contains(node));
  }
  const root = document.documentElement;
  for (const t of ['focusin', 'wheel', 'touchmove']) {
    root.addEventListener(t, (e) => { if (outside(e.target)) e.stopPropagation(); }, { passive: true });
  }
  root.addEventListener('pointerdown', (e) => { if (ownWindow(e.target)) e.stopPropagation(); });
  root.addEventListener('focusout', (e) => { if (e.relatedTarget && outside(e.relatedTarget)) e.stopPropagation(); });

  // ---------- 移動 ----------
  const barAt = (e) => (e.target && e.target.closest && !e.target.closest('button') && e.target.closest(`.${BAR}`)) || null;
  const windowOf = (bar) => bar.closest('[id^="muse-helper-"], [role="dialog"]');

  const moved = new Map(); // 動かしたウィンドウ → { x, y, base }(base は元の translate)
  function put(w, x, y) {
    let m = moved.get(w);
    if (!m) {
      const b = getComputedStyle(w).translate;
      m = { x: 0, y: 0, base: b === 'none' ? ['0px', '0px'] : [b.split(' ')[0], b.split(' ')[1] || '0px'] };
      moved.set(w, m);
      w.style.transition = 'none'; // Muse の設定画面は動きに 0.15 秒かかるので、遅れないように
    }
    // タイトルバーが画面の中に残るようにする
    const r = w.getBoundingClientRect();
    const left = r.left - m.x, top = r.top - m.y; // 元の位置
    m.x = Math.min(Math.max(x, KEEP - r.width - left), innerWidth - KEEP - left);
    m.y = Math.max(Math.min(y, innerHeight - 40 - top), -top);
    w.style.translate = `calc(${m.base[0]} + ${m.x}px) calc(${m.base[1]} + ${m.y}px)`;
  }

  let drag = null; // { w, bar, id, sx, sy, x, y, on }
  window.addEventListener('pointerdown', (e) => {
    for (const w of moved.keys()) if (!w.isConnected) moved.delete(w);
    const bar = e.button === 0 && barAt(e);
    const w = bar && windowOf(bar);
    if (!w) return;
    const m = moved.get(w) || { x: 0, y: 0 };
    drag = { w, bar, id: e.pointerId, sx: e.clientX, sy: e.clientY, x: m.x, y: m.y, on: false };
  }, true);
  window.addEventListener('mousedown', (e) => { if (drag) e.preventDefault(); }, true); // 入力欄のフォーカスを保つ
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!e.buttons || !drag.w.isConnected) { drag = null; return; }
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.on) {
      if (Math.hypot(dx, dy) < 4) return; // 押しただけ
      drag.on = true;
      try { drag.bar.setPointerCapture(drag.id); } catch (err) {} // ブラウザーの外へ出ても続ける
    }
    put(drag.w, drag.x + dx, drag.y + dy);
    moved.get(drag.w).user = true;
  }, true);
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, () => { drag = null; }, true);
  window.addEventListener('dblclick', (e) => {
    const bar = barAt(e);
    const w = bar && windowOf(bar);
    if (w && moved.has(w)) put(w, 0, 0);
  }, true);
  // ブラウザーのウィンドウを小さくしたときに、画面の外へ出たままにしない
  window.addEventListener('resize', () => {
    for (const [w, m] of moved) if (w.isConnected) put(w, m.x, m.y);
  });
})();
