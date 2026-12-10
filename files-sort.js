// ライブラリのファイルの一覧(/library/files)の並べ替え(isolated world)。
// - 見出し(名前・タイプ・最終変更日・サイズ)を押すと、昇順 → 降順 → 元の順(Muse の並び)の順に切り替える。
//   最終変更日とサイズは、最初に押したときは新しい順・大きい順(降順)にする
// - フォルダーは、いつもファイルより上に置く(フォルダーには最終変更日とサイズが表示されないので、その2つで並べるときは名前の順)
// - 更新日時が 1980年1月1日 のもの(zip などで日時が記録されていないときの値)は、日時が分からないものとして扱う
//   (並べるときは後ろへ。表示は「不明」)
// - 開いたフォルダーの中も、同じ順に並べる
// - 行は動かさず(React が管理しているため)、CSS の order で表示の順だけを変える。
//   並べ替えに使う値(更新日時・バイト数)は、files-main.js(MAIN world)が行に data-mh-* 属性で付ける
// - 選んだ並べ方は保存して、次に開いたときも使う
// - 英語の表示を日本語で見せる: 最終変更日(「2h」「Sun」「Nov 1」→「2時間前」「日曜日」「11月1日」。マウスを乗せると日時)と、
//   タイプ(「Text」→「テキスト」など。「JSON」「ZIP」のような拡張子の大文字はそのまま)。
//   Muse の文字は書き換えず(React が管理しているため)、文字を隠して ::after で日本語を出す
MuseHelper.feature('files-sort', () => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.FILES_SORT_KEY;
  const PANEL = '[data-testid="hatch-library-allfiles-panel"]';
  const SORTED = 'data-mh-sorted'; // 並べ替えているときにパネルに付ける
  const LIST = 'data-mh-list'; // 一覧の一番外側(見出しと、一番上の階層の行が入っている)
  const FIRST = 'data-mh-first'; // 一番上の階層の先頭の行(上に区切り線を出さない)
  // 見出しの順。2つ目は最初に押したときの向き
  const COLS = [['name', 'asc', '名前'], ['type', 'asc', 'タイプ'], ['mtime', 'desc', '最終変更日'], ['size', 'desc', 'サイズ']];
  const BTN = '[role="button"]';
  const ROW = `div:has(> ${BTN})`; // 行(ボタンと、開いたフォルダーなら中の行が入っている)

  let sort = null; // { key, dir: 'asc' | 'desc' }。null なら Muse の並びのまま

  const style = document.createElement('style');
  style.textContent = `
    ${PANEL} [data-mh-col] { cursor: pointer; user-select: none; border-radius: 4px; }
    ${PANEL} [data-mh-col]:hover { opacity: .7; }
    ${PANEL} [data-mh-col]:focus-visible { outline: 2px solid #2a78d6; outline-offset: 2px; }
    ${PANEL} [data-mh-col][data-mh-dir="asc"]::after { content: " ↑"; }
    ${PANEL} [data-mh-col][data-mh-dir="desc"]::after { content: " ↓"; }
    /* 並べ替えているとき: 行を縦の flex にして order で並べる。Muse の区切り線は位置がずれるので隠し、行ごとに上に描く */
    ${PANEL}[${SORTED}] [${LIST}], ${PANEL}[${SORTED}] ${ROW} { display: flex; flex-direction: column; }
    ${PANEL}[${SORTED}] ${ROW} > [role="none"][data-orientation="horizontal"] { display: none; }
    ${PANEL}[${SORTED}] ${ROW} > ${BTN} { order: -1; }
    ${PANEL}[${SORTED}] ${ROW}::before { content: ""; order: -2; display: block; flex: none; height: 1px; margin: 0 8px;
      background: var(--mh-divider, rgba(128,128,128,.2)); }
    ${PANEL}[${SORTED}] [${LIST}] > ${ROW}::before { margin: 0 12px; }
    ${PANEL}[${SORTED}] [${LIST}] > [${FIRST}]::before { display: none; }
    ${PANEL}[${SORTED}] [${LIST}] > :not(${ROW}) { order: -1; }`;
  document.documentElement.appendChild(style);

  const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });
  const num = (v) => (v === '' || v == null ? NaN : Number(v));
  const NO_DATE = Date.UTC(1980, 0, 2); // これより前の更新日時は、記録されていないものとみなす
  const mtimeOf = (b) => { const t = num(b && b.dataset.mhMtime); return t < NO_DATE ? NaN : t; };

  // 行の並べ替えに使う値
  function info(row) {
    const b = row.querySelector(`:scope > ${BTN}`);
    const cells = b && b.firstElementChild ? [...b.firstElementChild.children] : [];
    return {
      row,
      dir: b && b.dataset.mhKind === 'dir',
      name: (b && b.dataset.mhName) || (cells[0] ? cells[0].textContent.trim() : ''),
      type: cells[1] ? cells[1].dataset.mhText || cells[1].textContent.trim() : '', // 日本語にした表示で並べる
      mtime: mtimeOf(b),
      size: num(b && b.dataset.mhSize),
    };
  }
  // 数の比べ方(値がないものは、向きによらず後ろへ)
  const byNum = (a, b, sign) => {
    if (Number.isNaN(a) || Number.isNaN(b)) return Number.isNaN(a) - Number.isNaN(b);
    return (a - b) * sign;
  };
  function compare(a, b) {
    if (a.dir !== b.dir) return a.dir ? -1 : 1; // フォルダーが先
    const sign = sort.dir === 'desc' ? -1 : 1;
    const byName = collator.compare(a.name, b.name);
    let r = 0;
    if (sort.key === 'name') r = byName * sign;
    else if (sort.key === 'type') r = collator.compare(a.type, b.type) * sign;
    else if (!a.dir) r = byNum(sort.key === 'mtime' ? a.mtime : a.size, sort.key === 'mtime' ? b.mtime : b.size, sign);
    return r || byName;
  }

  // ---------- 英語の表示を日本語で見せる ----------
  // 文字の差し替え(M.showText)と日時の書き方(M.shortDate・M.fullDate)は common.js
  const { showText, shortDate: dateLabel, fullDate } = M;
  // タイプ: Muse が英語の言葉で出すもの(拡張子を大文字にしたもの「JSON」などは、形式の名前なのでそのまま)
  const TYPES = {
    Text: 'テキスト', Image: '画像', Video: '動画', Audio: '音声', Document: 'ドキュメント', Spreadsheet: 'スプレッドシート',
    Presentation: 'プレゼンテーション', Code: 'コード', Archive: 'アーカイブ', Folder: 'フォルダ', File: 'ファイル', Unknown: '不明',
  };
  function localize(p) {
    const now = Date.now();
    for (const b of p.querySelectorAll(BTN)) {
      const cells = b.firstElementChild ? b.firstElementChild.children : [];
      if (cells.length < 4) continue;
      const type = TYPES[cells[1].textContent.trim()];
      if (type) showText(cells[1], type);
      // フォルダーの欄は日付ではない(開いたときに「アイテム30件」のような中の件数が出る)ので触らない。
      // 前に日付を出していたら(フォルダーかどうかが後から分かったときなど)、元の表示に戻す
      if (b.dataset.mhKind !== 'file' || !cells[2].textContent.trim()) {
        if (cells[2].hasAttribute('data-mh-text')) { delete cells[2].dataset.mhText; cells[2].removeAttribute('title'); }
        continue;
      }
      if (!b.dataset.mhMtime) continue;
      const t = mtimeOf(b);
      if (Number.isNaN(t)) { // 更新日時が記録されていない
        showText(cells[2], '不明');
        if (cells[2].title !== '更新日時が記録されていません') cells[2].title = '更新日時が記録されていません';
        continue;
      }
      showText(cells[2], dateLabel(t, now));
      const full = fullDate(t, M.fmt12()); // マウスを乗せたときの日時は、Muse Helper の時刻の表記(12 / 24時間)で
      if (cells[2].title !== full) cells[2].title = full;
    }
  }

  // 見出しを押せるようにする
  function setupHead(head) {
    const cells = [...head.children];
    if (cells.length !== COLS.length) return;
    cells.forEach((c, i) => {
      const [key, , label] = COLS[i];
      if (c.dataset.mhCol !== key) {
        c.dataset.mhCol = key;
        c.setAttribute('role', 'columnheader'); // button にすると、行(ボタンを直下に持つ div)と見分けられなくなる
        c.tabIndex = 0;
      }
      const sorted = !sort || sort.key !== key ? 'none' : sort.dir === 'asc' ? 'ascending' : 'descending';
      if (c.getAttribute('aria-sort') !== sorted) c.setAttribute('aria-sort', sorted);
      const on = sort && sort.key === key ? sort.dir : '';
      if ((c.dataset.mhDir || '') !== on) {
        if (on) c.dataset.mhDir = on; else delete c.dataset.mhDir;
      }
      const t = `${label}で並べ替え(${on === 'asc' ? '今は昇順。押すと降順' : on === 'desc' ? '今は降順。押すと元の順' : '押すと' + (COLS[i][1] === 'asc' ? '昇順' : '降順')})`;
      if (c.title !== t) { c.title = t; c.setAttribute('aria-label', t); }
    });
  }

  function apply() {
    const p = document.querySelector(PANEL);
    if (!p) return;
    const first = p.querySelector(BTN);
    const list = first && first.parentElement && first.parentElement.parentElement;
    if (!list) return;
    if (!list.hasAttribute(LIST)) list.setAttribute(LIST, '');
    const head = list.firstElementChild;
    if (head && !head.querySelector(BTN)) setupHead(head);
    localize(p);
    if (!sort) {
      if (p.hasAttribute(SORTED)) {
        p.removeAttribute(SORTED);
        for (const r of p.querySelectorAll('[data-mh-order]')) { r.style.order = ''; r.removeAttribute('data-mh-order'); }
        for (const r of p.querySelectorAll(`[${FIRST}]`)) r.removeAttribute(FIRST);
      }
      return;
    }
    // 区切り線の色は Muse のものに合わせる(明るい表示と暗い表示で違う)
    const line = p.querySelector('[role="none"][data-orientation="horizontal"]');
    if (line) {
      const c = getComputedStyle(line).backgroundColor;
      if (c && p.style.getPropertyValue('--mh-divider') !== c) p.style.setProperty('--mh-divider', c);
    }
    if (!p.hasAttribute(SORTED)) p.setAttribute(SORTED, '');
    // 並べる単位: 一番上の階層と、開いたフォルダーの中
    const groups = [list, ...[...list.querySelectorAll(ROW)].filter((r) => r.querySelector(`:scope > ${ROW}`))];
    for (const g of groups) {
      const rows = [...g.children].filter((c) => c.matches(ROW)).map(info).sort(compare);
      rows.forEach((x, i) => {
        const o = String(i);
        if (x.row.dataset.mhOrder !== o) { x.row.dataset.mhOrder = o; x.row.style.order = o; }
        if (g === list) x.row.toggleAttribute(FIRST, i === 0);
      });
    }
  }

  function choose(key) {
    const col = COLS.find(([k]) => k === key);
    if (!col) return;
    const firstDir = col[1];
    if (!sort || sort.key !== key) sort = { key, dir: firstDir };
    else if (sort.dir === firstDir) sort = { key, dir: firstDir === 'asc' ? 'desc' : 'asc' };
    else sort = null; // 元の順に戻す
    try { chrome.storage.local.set({ [KEY]: sort }); } catch (e) {}
    apply();
  }
  const colOf = (t) => t && t.closest && t.closest(`${PANEL} [data-mh-col]`);
  document.addEventListener('click', (e) => {
    const c = colOf(e.target);
    if (!c) return;
    e.preventDefault();
    choose(c.dataset.mhCol);
  }, true);
  document.addEventListener('keydown', (e) => {
    const c = colOf(e.target);
    if (!c || (e.key !== 'Enter' && e.key !== ' ') || e.isComposing) return;
    e.preventDefault();
    choose(c.dataset.mhCol);
  }, true);

  // 一覧が描き直されたり、フォルダーを開いたり、files-main.js が値を付けたりしたら並べ直す(自分で付けた印の変化は見ない)。
  // 時刻の表記を変えたとき(content.js が <html> の data-muse-ts-format を変える)も
  let timer = 0;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (M.alive()) apply(); }, 150);
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-mh-mtime', 'data-mh-kind', 'data-mh-name', 'data-muse-ts-format'] });

  setInterval(() => { if (M.alive()) apply(); }, 60 * 1000); // 「◯分前」を進める

  const valid = (v) => v && COLS.some(([k]) => k === v.key) && (v.dir === 'asc' || v.dir === 'desc') ? { key: v.key, dir: v.dir } : null;
  try {
    chrome.storage.local.get(KEY, (v) => { sort = valid(v && v[KEY]); apply(); });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[KEY]) return;
      sort = valid(changes[KEY].newValue);
      apply();
    });
  } catch (e) {}
});
