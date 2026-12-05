// ページ側(MAIN world)で動作: ライブラリのファイルの一覧(/library/files)の各行に、並べ替えに使う値を印として付ける。
// 画面には「2h」「Nov 1」「1.0 KB」のような短い表示しかないので、React が行に渡している元のデータ(node.entry)から、
// 名前・種類・更新日時(ミリ秒)・バイト数を data-mh-* 属性に書く。並べ替えは isolated world の files-sort.js が行う
(() => {
  'use strict';
  if (window.__museFilesInstalled) return;
  window.__museFilesInstalled = true;
  const PANEL = '[data-testid="hatch-library-allfiles-panel"]';

  // 行のボタンから、React が渡している { name, path, type, size, modifiedAt } を探す(見つからなければ null)
  function entryOf(btn) {
    const k = Object.keys(btn).find((x) => x.startsWith('__reactFiber'));
    let f = k && btn[k];
    for (let i = 0; f && i < 5; i++, f = f.return) {
      const n = f.memoizedProps && f.memoizedProps.node;
      if (n && n.entry && typeof n.entry === 'object') return n.entry;
    }
    return null;
  }
  const put = (el, name, v) => { const s = String(v); if (el.getAttribute(name) !== s) el.setAttribute(name, s); };

  function mark() {
    const p = document.querySelector(PANEL);
    if (!p) return;
    for (const b of p.querySelectorAll('[role="button"]')) {
      let e = null;
      try { e = entryOf(b); } catch (err) {}
      if (!e) continue;
      const t = Date.parse(e.modifiedAt);
      put(b, 'data-mh-name', e.name == null ? '' : e.name);
      put(b, 'data-mh-kind', e.type === 'directory' ? 'dir' : 'file');
      put(b, 'data-mh-mtime', Number.isFinite(t) ? t : '');
      put(b, 'data-mh-size', Number.isFinite(e.size) ? e.size : '');
    }
  }

  let timer = 0;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(mark, 120);
  }).observe(document.documentElement, { childList: true, subtree: true });
  mark();
})();
