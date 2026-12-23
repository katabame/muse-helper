// 左のアイコンの列(Muse のドック)の「ライブラリ」の下・スペースの上に、Muse Helper のパネルを開くボタンを並べる(isolated world)。
// - ボタン: コマンドパレット(Alt+K)・ブックマーク(Alt+B)・下書きの一覧(Alt+R)・自分の質問の目次(Alt+O)
// - 押すと開き、開いているときにもう一度押すと閉じる(各機能の toggle)。開いているパネルのボタンには印を付ける
// - 設定の「表示」→「左のアイコンの列のボタン」で、ボタンごとに表示 / 非表示を切り替えられる(museDock*。既定はすべて表示)。
//   その機能を機能ごとのオン/オフで止めているときは出さない
// - Muse のドックの列([data-testid="hatch-spaces-dock-rail"])の、ライブラリとスペースの間に自分の要素を1つ入れる
//   (ライブラリは、区切り線の上にあることも下にあることもある)。Muse が列を描き直して外れたり位置がずれたりしたら、入れ直す
MuseHelper.feature('dock-buttons', () => {
  'use strict';
  const M = MuseHelper;
  const GROUP = 'muse-helper-dock';
  const LIB = '[data-hatch-dock-rail-row^="system:library"]'; // 区切り線の上にあるときは system:library、下にあるときは system:library-below
  const DIVIDER = '[data-testid="hatch-spaces-dock-divider"]';
  // [id, 名前, 表示の設定のキー, 開いているパネルの要素の ID, 入口の名前, ショートカットの id, アイコン(部品ごとの path)]
  // 部品は、マウスを乗せたときのアニメーション(下の ANIMS)で別々に動かすために分けている
  const BUTTONS = [
    ['palette', 'コマンドパレット', M.DOCK_PALETTE_KEY, 'muse-helper-palette', 'palette', 'palette', ['M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V9z']],
    ['bookmarks', 'ブックマーク', M.DOCK_BOOKMARKS_KEY, 'muse-helper-bookmarks', 'bookmarks', 'bookmarks', ['M12 3.6l2.55 5.17 5.7.83-4.12 4.02.97 5.68L12 16.62l-5.1 2.68.97-5.68L3.75 9.6l5.7-.83z']],
    ['drafts', '下書きの一覧', M.DOCK_DRAFTS_KEY, 'muse-helper-draftlist', 'draftList', 'drafts', ['M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4', 'M4 21.6h7']],
    ['toc', '自分の質問の目次', M.DOCK_TOC_KEY, 'muse-helper-toc', 'toc', 'toc',
      ['M4.5 6h.01', 'M4.5 12h.01', 'M4.5 18h.01', 'M9 6h11', 'M9 12h11', 'M9 18h11']],
  ];

  // ---------- マウスを乗せたときのアニメーション ----------
  // Muse のドックのアイコン(Lottie)と同じく、乗せるたびに1回(約0.8秒)動いて元の形に戻る。
  // 動かしている途中に乗せ直しても、始めからはやり直さない。「視差効果を減らす」の設定のときは動かさない
  const SPRING = 'cubic-bezier(.34,1.4,.64,1)';
  const draw = (from, to) => [{ strokeDashoffset: from }, { strokeDashoffset: to }];
  const ANIMS = {
    // ⌘ の形: 少し縮んでから、はずみをつけて 90° 回る(回ったあとも同じ形)
    palette: ([p]) => [[p, [
      { transform: 'rotate(0) scale(1)' },
      { transform: 'rotate(-14deg) scale(.84)', offset: .2, easing: SPRING },
      { transform: 'rotate(98deg) scale(1.06)', offset: .7 },
      { transform: 'rotate(90deg) scale(1)' },
    ], { duration: 800, easing: 'ease-out' }]],
    // 星: つぶれてから跳ね、1/5 回って(回ったあとも同じ形)着地する
    bookmarks: ([p]) => [[p, [
      { transform: 'translateY(0) rotate(0) scale(1, 1)' },
      { transform: 'translateY(1.5px) rotate(0) scale(1.16, .8)', offset: .16 },
      { transform: 'translateY(-4px) rotate(40deg) scale(.94, 1.08)', offset: .45 },
      { transform: 'translateY(.8px) rotate(72deg) scale(1.12, .88)', offset: .7 },
      { transform: 'translateY(-.4px) rotate(72deg) scale(.98, 1.02)', offset: .85 },
      { transform: 'translateY(0) rotate(72deg) scale(1, 1)' },
    ], { duration: 850, easing: 'ease-in-out' }]],
    // 鉛筆: 揺れながら右へ動いて線を書き、戻る。書いた線は消える
    drafts: ([pen, line]) => [
      [pen, [
        { transform: 'translateX(0) rotate(0)' },
        { transform: 'translateX(1.5px) rotate(-10deg)', offset: .2 },
        { transform: 'translateX(3.5px) rotate(6deg)', offset: .4 },
        { transform: 'translateX(6px) rotate(-6deg)', offset: .6 },
        { transform: 'translateX(0) rotate(0)', easing: SPRING },
      ], { duration: 850, easing: 'ease-in-out' }],
      [line, [
        { strokeDashoffset: 1, opacity: 1 },
        { strokeDashoffset: 0, opacity: 1, offset: .6 },
        { strokeDashoffset: 0, opacity: 1, offset: .75 },
        { strokeDashoffset: 0, opacity: 0 },
      ], { duration: 850, easing: 'ease-out' }],
    ],
    // 目次: 点が順に弾み、行の線が順に描き直される
    toc: (parts) => parts.map((p, i) => i < 3
      ? [p, [{ transform: 'scale(0)' }, { transform: 'scale(1.6)', offset: .6 }, { transform: 'scale(1)' }],
        { duration: 380, delay: i * 90, easing: 'ease-out', fill: 'backwards' }]
      : [p, draw(1, 0), { duration: 420, delay: 60 + (i - 3) * 90, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'backwards' }]),
  };
  // 回したり縮めたりする中心(viewBox の座標)
  const ORIGINS = { palette: ['12px 12px'], bookmarks: ['12px 12.4px'], drafts: ['4px 20px', '0 0'],
    toc: ['4.5px 6px', '4.5px 12px', '4.5px 18px'] };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function play(b) {
    if (reduced.matches || b.dataset.playing) return;
    const parts = [...b.querySelectorAll('path')];
    const list = ANIMS[b.dataset.id](parts).map(([el, kf, opt]) => el.animate(kf, opt));
    b.dataset.playing = '1';
    Promise.all(list.map((a) => a.finished)).catch(() => {}).then(() => { delete b.dataset.playing; });
  }
  function iconOf(id, ds) {
    const svg = M.icon(ds[0], { size: null, strokeWidth: 1.7 });
    const first = svg.querySelector('path');
    for (const d of ds.slice(1)) {
      const p = first.cloneNode();
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    const origins = ORIGINS[id] || [];
    svg.querySelectorAll('path').forEach((p, i) => {
      p.style.transformBox = 'view-box';
      p.style.transformOrigin = origins[i] || '12px 12px';
    });
    // 描き直す線(長さを 1 として、破線のずらしで描く)
    if (id === 'toc') svg.querySelectorAll('path:nth-child(n+4)').forEach((p) => p.setAttribute('pathLength', '1'));
    if (id === 'drafts') {
      const line = svg.querySelector('path:nth-child(2)');
      line.setAttribute('pathLength', '1');
      line.style.opacity = '0';
    }
    svg.querySelectorAll('[pathLength]').forEach((p) => { p.style.strokeDasharray = '1'; });
    return svg;
  }
  const shown = Object.fromEntries(BUTTONS.map(([id]) => [id, true]));

  const style = document.createElement('style');
  style.textContent = `
    #${GROUP} { display: flex; flex-direction: column; align-items: stretch; }
    #${GROUP} .mhd-div { height: 16px; display: flex; align-items: center; justify-content: center; }
    #${GROUP} .mhd-div::before { content: ""; width: 28px; height: 1px; background: currentColor; opacity: .12; }
    /* すぐ下が Muse の区切り線でないとき(スペースが続くとき)は、下にも区切り線を出す */
    #${GROUP}:not(:has(+ ${DIVIDER}))::after { content: ""; flex: none; width: 28px; height: 1px; margin: 7px auto 8px; background: currentColor; opacity: .12; }
    #${GROUP} .mhd-btn { all: unset; box-sizing: border-box; display: flex; align-items: center; justify-content: center;
      width: 100%; padding-block: var(--mhd-pad, 5px); cursor: pointer; color: inherit; }
    #${GROUP} .mhd-btn[hidden] { display: none; }
    #${GROUP} .mhd-circle { width: var(--mhd-size, 34px); height: var(--mhd-size, 34px); display: flex; align-items: center; justify-content: center;
      border-radius: 999px; transition: background-color .15s; }
    #${GROUP} .mhd-btn:hover .mhd-circle, #${GROUP} .mhd-btn:focus-visible .mhd-circle { background: rgba(128,128,128,.16); }
    #${GROUP} .mhd-btn:focus-visible .mhd-circle { outline: 2px solid #2a78d6; outline-offset: 1px; }
    #${GROUP} .mhd-btn[aria-pressed="true"] .mhd-circle { background: rgba(128,128,128,.22); }
    #${GROUP} .mhd-btn[aria-pressed="true"] svg { color: #2a78d6; }
    html.dark #${GROUP} .mhd-btn[aria-pressed="true"] svg { color: #3987e5; }
    #${GROUP} svg { width: calc(var(--mhd-size, 34px) * 21 / 34); height: calc(var(--mhd-size, 34px) * 21 / 34); display: block; overflow: visible; }
    .muse-helper-dock-tip { position: fixed; z-index: 2147483000; padding: 4px 8px; border-radius: 6px; pointer-events: none;
      font: 12px/1.4 ${M.FONT}; white-space: nowrap; }
  `;
  document.documentElement.appendChild(style);

  // ボタンにマウスを乗せたときの説明(Muse のドックと同じく右側に)
  let tip = null, tipFor = null;
  function showTip(btn, text) {
    tipFor = btn;
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'muse-helper-dock-tip muse-helper-toast';
      document.body.appendChild(tip);
    }
    tip.textContent = text;
    const r = btn.getBoundingClientRect();
    tip.style.display = 'block';
    tip.style.left = `${r.right + 6}px`;
    tip.style.top = `${r.top + r.height / 2 - tip.offsetHeight / 2}px`;
  }
  const hideTip = () => { tipFor = null; if (tip) tip.style.display = 'none'; };

  const available = (entry) => !!M[entry];
  const keyText = (sc) => {
    const codes = M.keys && M.keys.enabled() ? M.keys.codes() : null;
    return codes && codes[sc] ? `(${M.ALT}${M.keyLabel(codes[sc])})` : '';
  };

  let group = null;
  function build() {
    group = document.createElement('div');
    group.id = GROUP;
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Muse Helper');
    group.appendChild(Object.assign(document.createElement('div'), { className: 'mhd-div' }));
    for (const [id, name, , , entry, sc, d] of BUTTONS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mhd-btn';
      b.dataset.id = id;
      b.setAttribute('aria-label', name);
      const circle = document.createElement('span');
      circle.className = 'mhd-circle';
      circle.appendChild(iconOf(id, d));
      b.appendChild(circle);
      b.addEventListener('click', () => {
        hideTip();
        const api = M[entry];
        if (api && api.toggle) api.toggle();
        setTimeout(sync, 0);
      });
      b.addEventListener('mouseenter', () => { showTip(b, `${name}${keyText(sc)}`); play(b); });
      b.addEventListener('mouseleave', hideTip);
      b.addEventListener('blur', hideTip);
      group.appendChild(b);
    }
  }

  // ドックの列の、ライブラリの下・スペースの上に置く。区切り線がライブラリより下ならその手前、
  // そうでなければ(区切り線がライブラリの上にある・ない)ライブラリのすぐ下
  function place() {
    const rail = document.querySelector('[data-testid="hatch-spaces-dock-rail"]');
    const any = BUTTONS.some(([id, , , , entry]) => shown[id] && available(entry));
    if (!rail || !any) { if (group) group.remove(); return; }
    if (!group) build();
    const rows = [...rail.children].filter((c) => c !== group);
    const divider = rows.findIndex((c) => c.matches(DIVIDER));
    const lib = rows.findIndex((c) => c.matches(LIB) || c.querySelector(LIB));
    if (divider < 0 && lib < 0) { group.remove(); return; }
    const before = rows[divider > lib ? divider : lib + 1] || null;
    if (group.parentElement !== rail || group.nextElementSibling !== before) rail.insertBefore(group, before);
  }

  // Muse は、ウィンドウの高さと項目の数に合わせて、項目の大きさ(要素に直接指定した min-height)と間隔(padding-block)を変えるので、
  // それに合わせる(読めなければ 34px と 5px)
  function fit() {
    const row = group.parentElement && group.parentElement.querySelector('[data-hatch-dock-rail-row^="system:"] [role="button"]');
    for (const [name, prop, min, max] of [['--mhd-size', 'minHeight', 24, 64], ['--mhd-pad', 'paddingBlock', 0, 16]]) {
      const n = row ? parseFloat(row.style[prop]) : NaN;
      const v = n >= min && n <= max ? `${n}px` : '';
      if (group.style.getPropertyValue(name) !== v) group.style.setProperty(name, v);
    }
  }

  function sync() {
    // Muse がドックを描き直すと、マウスが外れた合図が届かないので、乗せていたボタンがなくなった・動いたときは説明を消す
    if (tipFor && !(tipFor.isConnected && tipFor.matches(':hover'))) hideTip();
    if (!group) return;
    fit();
    for (const b of group.querySelectorAll('.mhd-btn')) {
      const [id, , , panelId, entry] = BUTTONS.find(([x]) => x === b.dataset.id);
      b.hidden = !(shown[id] && available(entry));
      const open = !!document.getElementById(panelId);
      if (b.getAttribute('aria-pressed') !== String(open)) b.setAttribute('aria-pressed', String(open));
    }
  }

  function update() {
    if (!M.alive()) return;
    place();
    sync();
  }

  // Muse がドックを描き直したら入れ直す。パネルの開け閉めの印は定期的に合わせる
  let timer = 0;
  new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => { timer = 0; update(); }, 100);
  }).observe(document.documentElement, { childList: true, subtree: true });
  M.everyTick(sync);

  const keys = BUTTONS.map(([, , k]) => k);
  try {
    chrome.storage.local.get(keys, (v) => {
      for (const [id, , k] of BUTTONS) shown[id] = !(v && v[k] === false);
      update();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !keys.some((k) => changes[k])) return;
      for (const [id, , k] of BUTTONS) if (changes[k]) shown[id] = changes[k].newValue !== false;
      update();
    });
  } catch (e) {
    update();
  }
});
