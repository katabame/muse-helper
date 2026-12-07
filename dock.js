// 左のアイコンの列(Muse のドック)の「ライブラリ」の下・スペースの上に、Muse Helper のパネルを開くボタンを並べる(isolated world)。
// - ボタン: コマンドパレット(Alt+K)・ブックマーク(Alt+B)・下書きの一覧(Alt+R)・自分の質問の目次(Alt+O)
// - 押すと開き、開いているときにもう一度押すと閉じる(各機能の toggle)。開いているパネルのボタンには印を付ける
// - 設定の「表示」→「左のアイコンの列のボタン」で、ボタンごとに表示 / 非表示を切り替えられる(museDock*。既定はすべて表示)。
//   その機能を機能ごとのオン/オフで止めているときは出さない
// - Muse のドックの列([data-testid="hatch-spaces-dock-rail"])の、スペースの前の区切り線の前に自分の要素を1つ入れる。
//   Muse が列を描き直して外れたり位置がずれたりしたら、入れ直す
MuseHelper.feature('dock-buttons', () => {
  'use strict';
  const M = MuseHelper;
  const GROUP = 'muse-helper-dock';
  // [id, 名前, 表示の設定のキー, 開いているパネルの要素の ID, 入口の名前, ショートカットの id, アイコン]
  const BUTTONS = [
    ['palette', 'コマンドパレット', M.DOCK_PALETTE_KEY, 'muse-helper-palette', 'palette', 'palette', 'M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V9z'],
    ['bookmarks', 'ブックマーク', M.DOCK_BOOKMARKS_KEY, 'muse-helper-bookmarks', 'bookmarks', 'bookmarks', 'M12 3.6l2.55 5.17 5.7.83-4.12 4.02.97 5.68L12 16.62l-5.1 2.68.97-5.68L3.75 9.6l5.7-.83z'],
    ['drafts', '下書きの一覧', M.DOCK_DRAFTS_KEY, 'muse-helper-draftlist', 'draftList', 'drafts', 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4'],
    ['toc', '自分の質問の目次', M.DOCK_TOC_KEY, 'muse-helper-toc', 'toc', 'toc', 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01'],
  ];
  const shown = Object.fromEntries(BUTTONS.map(([id]) => [id, true]));

  const style = document.createElement('style');
  style.textContent = `
    #${GROUP} { display: flex; flex-direction: column; align-items: stretch; }
    #${GROUP} .mhd-div { height: 16px; display: flex; align-items: center; justify-content: center; }
    #${GROUP} .mhd-div::before { content: ""; width: 28px; height: 1px; background: currentColor; opacity: .12; }
    #${GROUP} .mhd-btn { all: unset; box-sizing: border-box; display: flex; align-items: center; justify-content: center;
      width: 100%; min-height: 44px; padding-block: 5px; cursor: pointer; color: inherit; }
    #${GROUP} .mhd-btn[hidden] { display: none; }
    #${GROUP} .mhd-circle { width: 34px; height: 34px; display: flex; align-items: center; justify-content: center;
      border-radius: 999px; transition: background-color .15s; }
    #${GROUP} .mhd-btn:hover .mhd-circle, #${GROUP} .mhd-btn:focus-visible .mhd-circle { background: rgba(128,128,128,.16); }
    #${GROUP} .mhd-btn:focus-visible .mhd-circle { outline: 2px solid #2a78d6; outline-offset: 1px; }
    #${GROUP} .mhd-btn[aria-pressed="true"] .mhd-circle { background: rgba(128,128,128,.22); }
    #${GROUP} .mhd-btn[aria-pressed="true"] svg { color: #2a78d6; }
    html.dark #${GROUP} .mhd-btn[aria-pressed="true"] svg { color: #3987e5; }
    #${GROUP} svg { width: 21px; height: 21px; display: block; }
    .muse-helper-dock-tip { position: fixed; z-index: 2147483000; padding: 4px 8px; border-radius: 6px; pointer-events: none;
      font: 12px/1.4 ${M.FONT}; white-space: nowrap; }
  `;
  document.documentElement.appendChild(style);

  // ボタンにマウスを乗せたときの説明(Muse のドックと同じく右側に)
  let tip = null;
  function showTip(btn, text) {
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
  const hideTip = () => { if (tip) tip.style.display = 'none'; };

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
      circle.appendChild(M.icon(d, { size: null, strokeWidth: 1.7 }));
      b.appendChild(circle);
      b.addEventListener('click', () => {
        hideTip();
        const api = M[entry];
        if (api && api.toggle) api.toggle();
        setTimeout(sync, 0);
      });
      b.addEventListener('mouseenter', () => showTip(b, `${name}${keyText(sc)}`));
      b.addEventListener('mouseleave', hideTip);
      b.addEventListener('blur', hideTip);
      group.appendChild(b);
    }
  }

  // ドックの列の、スペースの前の区切り線の前(なければライブラリの行の後ろ)に置く
  function place() {
    const rail = document.querySelector('[data-testid="hatch-spaces-dock-rail"]');
    const any = BUTTONS.some(([id, , , , entry]) => shown[id] && available(entry));
    if (!rail || !any) { if (group) group.remove(); return; }
    if (!group) build();
    const divider = rail.querySelector(':scope > [data-testid="hatch-spaces-dock-divider"]');
    const lib = rail.querySelector('[data-hatch-dock-rail-row="system:library"]');
    const libRow = lib && [...rail.children].find((c) => c.contains(lib));
    const before = divider || (libRow ? libRow.nextSibling : null);
    if (!divider && !libRow) { group.remove(); return; }
    if (group.parentElement !== rail || group.nextSibling !== before) rail.insertBefore(group, before);
  }

  function sync() {
    if (!group) return;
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
