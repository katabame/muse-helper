// muse.ai の設定ダイアログに「Muse Helper」の項目を追加する(isolated world)。
// サイドバーに項目を足し、選ばれている間だけ右側の本来のページを隠して独自ページを表示する。
// Muse 側(React)が管理する要素の属性は書き換えず、CSS とダイアログに付けたクラスだけで切り替える。
// 独自ページには項目の一覧だけを出し、押した項目を別のウィンドウ(Muse Helper のパネル。下の「項目ごとのウィンドウ」)で開く。
(() => {
  'use strict';
  const TS_FMT_KEY = 'museTsFormat'; // '12' | '24'(content.js / timestamps.js が参照)
  const TS_MODE_KEY = 'museTsMode'; // 'abs' | 'rel' | 'both'(時刻のみ / 相対時刻のみ / 両方)
  const NAV = 'muse-helper-nav';
  const PANE = 'muse-helper-pane';
  const OPEN = 'muse-helper-open'; // 独自ページ表示中にダイアログへ付けるクラス
  const RIGHT = 'data-muse-helper-right'; // 右ペインの目印
  const TITLES = ['設定', 'Settings'];

  let tsFormat = '24';
  let tsMode = 'abs';
  const normMode = (v) => (v === 'rel' || v === 'both' ? v : 'abs');
  let update = null; // background.js が保存する GitHub Releases の確認結果
  let updater = null; // 自動更新のフォルダの設定 { folder, at }(updater.js が保存)
  let checking = false;
  let usage = null; // content.js が保存する使用率 { used, reset, at, tier, ... }
  let history = []; // 使用率の記録 [{ used, at }]
  let weeks = {}; // 週ごとの使用率 { [週の始まり]: { end, used, pts } }
  let autoStatus = null; // usage-main.js からの自動更新の状態 { auto, lastFetchAt, lastError, intervalMs }
  let showPace = true; // オーバーレイに使用ペースを表示するか
  let draftsEnabled = true; // 下書きの自動保存
  let drafts = {}; // 保存中の下書き { [path]: { text, at } }
  let confirmClearUntil = 0; // 「すべて削除」の確認待ちの期限
  let devMode = false; // デベロッパーモード
  let devReload = null; // 最後に拡張機能を再読み込みした時刻 { at, by }
  let adv = {}; // 上級者モード { on, usageMin, releaseMin, diskSec, devSec, features }(保存された値のまま)
  let bootFeatures = null; // ページを開いたときに効いていた機能のオン/オフ(JSON。変えたら再読み込みを促す)
  let sendKey = 'enter'; // 'enter' | 'mod-enter'
  // オン/オフだけの設定(既定値)。スイッチは data-pref で対応付ける
  const prefs = {
    [MuseHelper.DATE_SEP_KEY]: true,
    [MuseHelper.RESP_TIME_KEY]: true,
    [MuseHelper.NOTIFY_KEY]: true,
    [MuseHelper.SHORTCUTS_KEY]: true,
    [MuseHelper.RESET_NOTIFY_KEY]: true,
    [MuseHelper.SUMMARY_PROMPT_KEY]: true,
    [MuseHelper.REPLY_NOTIFY_KEY]: true,
    [MuseHelper.REPLY_PREVIEW_KEY]: false,
    [MuseHelper.REPLY_SOUND_KEY]: false,
    [MuseHelper.COLLAPSE_KEY]: false,
    [MuseHelper.HIDE_INVITE_KEY]: false,
    [MuseHelper.HIDE_APP_DOWNLOAD_KEY]: false,
    [MuseHelper.MORE_BOTTOM_KEY]: true,
    [MuseHelper.MINIMAP_KEY]: true,
    [MuseHelper.OWN_MARKDOWN_KEY]: true,
    [MuseHelper.BADGE_TOKENS_KEY]: true,
    [MuseHelper.ASSISTANT_LEFT_KEY]: false,
    [MuseHelper.SIDEBAR_BADGE_KEY]: true,
    [MuseHelper.BOOKMARK_AUTOLOAD_KEY]: true,
    [MuseHelper.PROMPTS_ENABLED_KEY]: true,
    [MuseHelper.DOCK_PALETTE_KEY]: true,
    [MuseHelper.DOCK_BOOKMARKS_KEY]: true,
    [MuseHelper.DOCK_DRAFTS_KEY]: true,
    [MuseHelper.DOCK_TOC_KEY]: true,
  };
  let chatWidth = 'default'; // 本文の幅
  let fontScale = 100; // 文字の大きさ(%)
  let lowConfirm = 10; // 残りがこの % 以下なら送信前に確認(0 でオフ)
  let composerMd = 'preview'; // 入力中の Markdown の見え方('off' | 'preview' | 'highlight' | 'both')
  let badgePosMode = 'abs'; // オーバーレイの位置の保存方法 'abs' | 'rel'
  let shortcutKeys = {}; // 変更したショートカットのキー { id: code }
  let capturing = null; // キーの変更を待っているショートカットの id
  let shortcutMsg = '';
  let draftHistory = {}; // 以前の下書き { [path]: [{ text, at }] }
  const PREF_DEFAULTS = { ...prefs };
  const prefValue = (k, v) => (typeof v === 'boolean' ? v : PREF_DEFAULTS[k]);
  let snippets = []; // 定型文 [{ id, title, text }]
  let snippetEditing = null; // 編集中の定型文の ID('new' は追加)
  let snippetDraft = { title: '', text: '' }; // 編集のフォームに書いている内容(保存かキャンセルをするまで、ウィンドウを閉じても残す)
  let snippetRev = 0; // 編集を始めるたびに増やす番号(同じ番号の間は、フォームを作り直さない)
  let snippetConfirm = { id: null, until: 0 }; // 削除の確認待ち
  let activity = null; // 利用の記録 { days: { 'YYYY-MM-DD': { sent, recv, sentChars, recvChars } } }
  let pendingImport = null; // 読み込み待ちのバックアップ { name, data, exportedAt }
  let backupStatus = '';
  let bookmarkCount = 0;
  let mutedChats = []; // 返信の通知をミュートした会話のパス
  let threadNames = {}; // { [会話のパス]: サイドバーでの名前 }
  let promptCount = 0; // 送信履歴の件数
  let confirmPromptsUntil = 0; // 送信履歴の消去の確認待ち

  // ---------- スタイル ----------
  const style = document.createElement('style');
  style.textContent = `
    /* 閉じるボタンはタイトルバーに置くので、Muse のものは隠す */
    .muse-helper-titlebar ~ * [${RIGHT}] > button:is([aria-label="閉じる"], [aria-label="Close"]),
    .muse-helper-titlebar ~ * [${RIGHT}] > span > :is([aria-label="閉じる"], [aria-label="Close"]) { display: none; }
    .${OPEN} [${RIGHT}] > :not(.${PANE}):not(span.contents):not(.pointer-events-none) { display: none !important; }
    [${RIGHT}] > .${PANE} { display: none; }
    .${OPEN} [${RIGHT}] > .${PANE} { display: flex; }
    /* 独自ページ表示中は、本来の選択中項目のハイライトを消す */
    .${OPEN} button[data-active="true"]:not(.${NAV}):not(:hover) { background-color: transparent !important; }
    /* 項目ごとのウィンドウ(見出しはタイトルバーに出すので、中の最初の見出しは隠す) */
    .muse-helper-setwin { position: fixed; top: max(24px, 8vh); left: calc(50% - min(300px, 50vw - 16px)); width: min(600px, calc(100vw - 32px));
      max-height: min(80vh, 820px); display: flex; flex-direction: column; box-sizing: border-box; overflow: hidden;
      border: 1px solid rgba(0,0,0,.1); border-radius: 14px; box-shadow: 0 8px 32px rgba(0,0,0,.18); pointer-events: auto; }
    html.dark .muse-helper-setwin { border-color: rgba(255,255,255,.1); }
    .muse-helper-setwin:focus { outline: none; }
    .muse-helper-setwin-body > * > h2:first-child { display: none; }
    .${PANE} [role="radio"] { cursor: pointer; }
    .${PANE} [role="radio"] .muse-helper-check { visibility: hidden; }
    .${PANE} [role="radio"][aria-checked="true"] .muse-helper-check { visibility: visible; }
    /* 使用率グラフの系列色(既定パレットの1番目。Muse のダークモードは <html class="dark">) */
    /* 先週の線は2番目(オレンジ)。どちらのモードも検証スクリプトで確認済み */
    .${PANE} .muse-helper-chart { --muse-helper-series: #2a78d6; --muse-helper-prev: #eb6834; --muse-helper-surface: #fcfcfb; --muse-helper-critical: #dc2626; }
    html.dark .${PANE} .muse-helper-chart { --muse-helper-series: #3987e5; --muse-helper-prev: #d95926; --muse-helper-surface: #1a1a19; --muse-helper-critical: #f87171; }
    .${PANE} .muse-helper-act-chart { --muse-helper-series: #2a78d6; --muse-helper-surface: #fcfcfb;
      --seq-0: rgba(128,128,128,.12); --seq-1: #d4e4f7; --seq-2: #a3c6ee; --seq-3: #6aa0e2; --seq-4: #2a78d6; --seq-5: #1b4f90; }
    html.dark .${PANE} .muse-helper-act-chart { --muse-helper-series: #3987e5; --muse-helper-surface: #1a1a19;
      --seq-0: rgba(128,128,128,.14); --seq-1: #1e3048; --seq-2: #23497a; --seq-3: #2b66ad; --seq-4: #3987e5; --seq-5: #86b6f0; }
    /* 入力欄とボタン(定型文・バックアップ) */
    .${PANE} .muse-helper-field { box-sizing: border-box; width: 100%; padding: 6px 10px; font: inherit; color: inherit; background: transparent;
      border: 1px solid rgba(128,128,128,.4); border-radius: 8px; outline: none; }
    .${PANE} .muse-helper-field:focus { border-color: #2a78d6; }
    /* 上級者向けの間隔の選択 */
    .${PANE} .muse-helper-select { flex: none; padding: 4px 8px; font: inherit; color: inherit; background: transparent;
      border: 1px solid rgba(128,128,128,.4); border-radius: 8px; cursor: pointer; }
    .${PANE} .muse-helper-select:focus { outline: none; border-color: #2a78d6; }
    html.dark .${PANE} .muse-helper-select { color-scheme: dark; }
    .${PANE} textarea.muse-helper-field { resize: vertical; min-height: 84px; line-height: 1.5; }
    .${PANE} .muse-helper-btn { box-sizing: border-box; padding: 4px 12px; border-radius: 8px; font: inherit; cursor: pointer;
      color: inherit; background: rgba(128,128,128,.14); border: none; }
    .${PANE} .muse-helper-btn:hover { background: rgba(128,128,128,.24); }
    .${PANE} .muse-helper-btn.primary { color: #fff; background: #2a78d6; }
    .${PANE} .muse-helper-btn.primary:hover { background: #2368bd; }
    .${PANE} .muse-helper-btn.danger { color: #dc2626; }
    .${PANE} .muse-helper-btn:focus-visible, .${PANE} .muse-helper-field:focus-visible { outline: 2px solid #2a78d6; outline-offset: 1px; }
    /* オン/オフのスイッチ */
    .${PANE} [role="switch"] { cursor: pointer; }
    .muse-helper-switch { position: relative; width: 40px; height: 24px; border-radius: 12px; flex: none;
      background: rgba(120,120,128,.32); transition: background-color .15s; }
    .muse-helper-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 20px; height: 20px;
      border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.3); transition: transform .15s; }
    [role="switch"][aria-checked="true"] .muse-helper-switch { background: #34c759; }
    [role="switch"][aria-checked="true"] .muse-helper-switch::after { transform: translateX(16px); }
  `;
  (document.head || document.documentElement).appendChild(style);

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svg(size, d, strokeWidth) {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('width', size);
    s.setAttribute('height', size);
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', strokeWidth);
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    s.appendChild(p);
    return s;
  }
  // 設定画面のサイドバーの Muse Helper のアイコン。拡張機能のアイコン(icons/icon.svg)の「手書きの m」と ✦ を、
  // Muse のほかの項目のアイコンに合わせて単色(currentColor)の線で描く
  function logoIcon(size) {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('width', size);
    s.setAttribute('height', size);
    s.setAttribute('viewBox', '8 16 108 108');
    s.setAttribute('aria-hidden', 'true');
    const m = document.createElementNS(SVG_NS, 'path');
    m.setAttribute('d', 'M16 50 L31 28 L25 90 L55 32 L50 90 L79 44 L77 78');
    m.setAttribute('fill', 'none');
    m.setAttribute('stroke', 'currentColor');
    m.setAttribute('stroke-width', '9');
    m.setAttribute('stroke-linecap', 'round');
    m.setAttribute('stroke-linejoin', 'round');
    const star = document.createElementNS(SVG_NS, 'path');
    star.setAttribute('d', 'M101 86 Q102.8 98.2 115 100 Q102.8 101.8 101 114 Q99.2 101.8 87 100 Q99.2 98.2 101 86 Z');
    star.setAttribute('fill', 'currentColor');
    s.append(m, star);
    return s;
  }
  const ICON_CHECK = 'M5 12.5l4.5 4.5L19 7.5';

  const el = MuseHelper.el;
  // 開いているすべての Muse Helper のページに fn(pane) を行う(表示の更新)
  const syncAll = (fn) => document.querySelectorAll('.' + PANE).forEach(fn);

  // ---------- 設定ダイアログの検出 ----------
  function findSettings() {
    for (const dialog of document.querySelectorAll('[role="dialog"]')) {
      const h2 = [...dialog.querySelectorAll('h2')].find((h) => TITLES.includes(h.textContent.trim()));
      if (!h2) continue;
      // h2 から親をたどり、「次の兄弟(右ペイン)の中にページ見出し h2 がある」要素を左カラムとみなす
      let left = h2;
      while (left && left !== dialog && !(left.nextElementSibling && left.nextElementSibling.querySelector('h2'))) {
        left = left.parentElement;
      }
      if (!left || left === dialog) continue;
      const first = left.querySelector('button');
      if (!first) continue;
      return { dialog, left, right: left.nextElementSibling, navList: first.parentElement, sample: first };
    }
    return null;
  }

  // ---------- サイドバー項目 ----------
  function buildNav(sample) {
    const b = sample.cloneNode(true); // 見た目だけ複製(React のハンドラは付かない)
    b.classList.add(NAV);
    b.removeAttribute('id');
    b.setAttribute('data-active', 'false');
    b.removeAttribute('aria-current');
    const label = b.querySelector('span.block') || b.querySelector('div span') || b;
    label.textContent = 'Muse Helper';
    const icon = b.querySelector(':scope > span');
    if (icon) {
      const ref = sample.querySelector(':scope > span svg');
      const size = (ref && ref.getAttribute('width')) || '20';
      icon.replaceChildren(logoIcon(size));
    }
    return b;
  }

  function buildTimeSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', 'メッセージの時刻'));
    const group = el('div', 'flex flex-col gap-2');
    group.appendChild(radioCard('mode', '時刻の表示内容', [
      { value: 'abs', title: '時刻のみ', example: '例: 15:05' },
      { value: 'rel', title: '相対時刻のみ', example: '例: 5分前(7日以上前は日付と時刻)' },
      { value: 'both', title: '時刻と相対時刻', example: '例: 15:05・5分前' },
    ], setMode));
    group.appendChild(radioCard('format', '時刻の表記', [
      { value: '24', title: '24時間表記', example: '例: 15:05' },
      { value: '12', title: '12時間表記', example: '例: 3:05 pm' },
    ], setFormat));
    const extras = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    extras.appendChild(prefSwitch(MuseHelper.DATE_SEP_KEY, '日付の区切り線', '日付が変わるところに「── 11月23日(月) ──」の線を入れます'));
    extras.appendChild(divider());
    extras.appendChild(prefSwitch(MuseHelper.RESP_TIME_KEY, '応答時間', `${MuseHelper.otherName()}の返信の時刻に「・12秒で応答」のように添えます`));
    group.appendChild(extras);
    wrap.appendChild(group);
    return wrap;
  }

  function buildViewSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', '表示'));
    const view = el('div', 'flex flex-col gap-2');
    view.appendChild(radioCard('width', '本文の幅', [
      { value: 'narrow', title: '狭い', example: '標準の約0.8倍' },
      { value: 'default', title: '標準', example: 'Muse の標準の幅' },
      { value: 'wide', title: '広い', example: '標準の約1.3倍' },
      { value: 'full', title: '画面いっぱい', example: 'ウィンドウの幅に合わせます' },
    ], (v) => setLayout(MuseHelper.CHAT_WIDTH_KEY, v)));
    view.appendChild(radioCard('scale', '文字の大きさ', [
      { value: '80', title: '特小(80%)', example: 'メッセージを小さく表示します' },
      { value: '90', title: '小さめ(90%)', example: 'メッセージを少し小さく表示します' },
      { value: '100', title: '標準', example: 'Muse の標準の大きさ' },
      { value: '110', title: '大きめ(110%)', example: 'メッセージを少し大きく表示します' },
      { value: '125', title: '特大(125%)', example: 'メッセージを大きく表示します' },
    ], (v) => setLayout(MuseHelper.FONT_SCALE_KEY, Number(v))));
    const viewExtras = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    viewExtras.appendChild(prefSwitch(MuseHelper.COLLAPSE_KEY, '長いメッセージを折りたたむ',
      'とても長いメッセージを途中まで表示し、時刻の横の「全文を表示」で開きます。表示が崩れる場合はオフにしてください'));
    viewExtras.appendChild(divider());
    viewExtras.appendChild(prefSwitch(MuseHelper.ASSISTANT_LEFT_KEY, `${MuseHelper.otherName()}を左上に表示`,
      `画面上部の中央に出る${MuseHelper.otherName()}のアイコンと名前を、左上の「チャット」ボタンの下に移します(左に余白があるときだけ。狭いときは中央のまま)`));
    viewExtras.appendChild(divider());
    viewExtras.appendChild(prefSwitch(MuseHelper.MINIMAP_KEY, 'ミニマップ',
      '会話の右端に、メッセージの位置(自分・相手・ブックマーク)と見えている範囲を示す帯を出します。印を押すとそのメッセージへ、帯を押すかドラッグするとその位置へ移動します'));
    viewExtras.appendChild(divider());
    viewExtras.appendChild(prefSwitch(MuseHelper.OWN_MARKDOWN_KEY, '自分のメッセージを Markdown で表示',
      '自分が送ったメッセージの見出し(#)・箇条書き(-)・太字(**)・コード(`)・表などを、書式を付けて表示します(送った文章は変わりません)'));
    viewExtras.appendChild(divider());
    viewExtras.appendChild(prefSwitch(MuseHelper.HIDE_INVITE_KEY, '「招待」ボタンを隠す', '画面右上の「招待」ボタンを表示しません'));
    viewExtras.appendChild(divider());
    viewExtras.appendChild(prefSwitch(MuseHelper.HIDE_APP_DOWNLOAD_KEY, '「Museアプリをダウンロード」ボタンを隠す', '画面左下のアイコンの列にある、アプリのダウンロードのボタンを表示しません'));
    viewExtras.appendChild(divider());
    viewExtras.appendChild(prefSwitch(MuseHelper.MORE_BOTTOM_KEY, 'メッセージの「その他」ボタンを下にそろえる', 'メッセージの横の「…」ボタンを、上下の中央ではなく吹き出しの下の端(最後の行の横)に出します'));
    view.appendChild(viewExtras);
    // 左のアイコンの列のボタン(dock.js)
    view.appendChild(el('h3', 'text-subheadline-emphasized text-text-secondary mt-3 mb-1.5', '左のアイコンの列のボタン'));
    const dock = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    [[MuseHelper.DOCK_PALETTE_KEY, 'コマンドパレット', '会話・ブックマーク・定型文・下書きをまとめて探す入力欄を開きます'],
      [MuseHelper.DOCK_BOOKMARKS_KEY, 'ブックマーク', 'ブックマークの一覧を開きます'],
      [MuseHelper.DOCK_DRAFTS_KEY, '下書きの一覧', 'すべての会話の下書きの一覧を開きます'],
      [MuseHelper.DOCK_TOC_KEY, '自分の質問の目次', '開いている会話の、自分のメッセージの冒頭を並べたパネルを開きます'],
    ].forEach(([key, title, sub], i) => {
      if (i) dock.appendChild(divider());
      dock.appendChild(prefSwitch(key, title, sub));
    });
    view.appendChild(dock);
    view.appendChild(el('div', 'px-3 pt-1.5 text-caption-1 text-text-secondary',
      '画面の左のアイコンの列の「ライブラリ」の下に、Muse Helper のパネルを開くボタンを並べます。オフにしたボタンは表示しません。'));
    wrap.appendChild(view);
    return wrap;
  }

  function buildInputSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', '入力'));
    const input = el('div', 'flex flex-col gap-2');
    wrap.appendChild(input);
    input.appendChild(radioCard('sendkey', '送信キー', [
      { value: 'enter', title: 'Enter で送信', example: 'Muse の標準の動き(Shift+Enter で改行)' },
      { value: 'mod-enter', title: 'Ctrl/⌘+Enter で送信', example: 'Enter で改行します。長い文章を書くときの誤送信を防げます' },
    ], setSendKey));
    input.appendChild(radioCard('lowconfirm', '残りが少ないときの送信前の確認', [
      { value: '0', title: '確認しない', example: '' },
      { value: '5', title: '残り 5% 以下で確認', example: '' },
      { value: '10', title: '残り 10% 以下で確認', example: '送信の前に「残り 8% です。送信しますか？」と確認します(送ったあと30分は聞きません)' },
      { value: '20', title: '残り 20% 以下で確認', example: '' },
    ], (v) => setLayout(MuseHelper.LOW_CONFIRM_KEY, Number(v))));
    input.appendChild(radioCard('mdinput', '入力中の Markdown', [
      { value: 'preview', title: '入力欄の上にプレビュー', example: '書式(# 見出し・- 箇条書き・**太字**・`コード` など)を使ったときだけ、入力欄の上に送ったあとの見た目を出します' },
      { value: 'highlight', title: '入力欄の中で色付け', example: '記号は残したまま、記号を薄くして、見出し・太字・リンク・コードなどに色を付けます(日本語の変換中は色を付けません)' },
      { value: 'both', title: '両方', example: '入力欄の中で色付けし、上にプレビューも出します' },
      { value: 'off', title: '表示しない', example: 'Muse の入力欄のまま' },
    ], (v) => setLayout(MuseHelper.COMPOSER_MD_KEY, v)));
    return wrap;
  }

  // ---------- 右側のページ ----------
  function buildPane() {
    const pane = el('div', `${PANE} flex flex-col min-h-0 flex-1 overflow-y-auto`);

    const header = el('div', 'z-10 hidden md:block');
    const headerRow = el('div', 'relative z-10 flex shrink-0 items-center h-15 pe-6 ps-6');
    headerRow.appendChild(el('h2', 'text-title-3-emphasized text-text-primary', 'Muse Helper'));
    header.appendChild(headerRow);

    const body = el('div', 'space-y-6 pb-4 px-6');
    GROUPS.forEach(([name, ids], gi) => {
      const wrap = el('div', 'space-y-1.5');
      wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', name));
      const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
      ids.forEach((id, i) => {
        const sec = SECTIONS[id];
        if (i) card.appendChild(divider());
        card.appendChild(actionRow('muse-helper-sec-open', 'button', sec.title, sec.sub, () => openSection(id),
          MuseHelper.icon(ICON_WINDOW, { size: 16 })));
      });
      wrap.appendChild(card);
      if (!gi) wrap.appendChild(el('div', 'px-3 pt-1.5 text-caption-1 text-text-secondary',
        '項目ごとに別のウィンドウで開きます。ウィンドウはいくつでも開いたままにでき、設定画面を閉じても残ります。'));
      body.appendChild(wrap);
    });
    body.appendChild(buildLinksSection());

    pane.append(header, body);
    syncPane(pane);
    return pane;
  }

  // ---------- 項目ごとのウィンドウ ----------
  // 設定画面の「Muse Helper」のページには項目の一覧だけを出し、押した項目を別のウィンドウ(Muse Helper のパネル)で開く。
  // ウィンドウの中身も PANE なので、syncAll で表示が更新される。同じ項目のウィンドウは1つだけ
  const WIN = 'muse-helper-set-'; // + 項目の id
  const ICON_WINDOW = 'M14 4h6v6M20 4l-8 8M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4';
  const SECTIONS = {
    time: { title: 'メッセージの時刻', sub: '時刻の表示内容と表記・日付の区切り線・応答時間', build: buildTimeSection },
    view: { title: '表示', sub: '本文の幅・文字の大きさ・ミニマップ・Markdown・左のアイコンの列のボタンなど', build: buildViewSection },
    input: { title: '入力', sub: '送信キー・残りが少ないときの送信前の確認・入力中の Markdown', build: buildInputSection },
    snippets: { title: '定型文', sub: '定型文の登録と編集', build: buildSnippetsSection },
    shortcuts: { title: 'キーボードショートカット', sub: 'キーの割り当ての変更', build: buildShortcutsSection },
    pace: { title: '使用ペース', sub: '使用ペースの予測・推移のグラフ・週ごとの比較・トークン数の目安', build: buildPaceSection },
    activity: { title: '利用の記録', sub: '日ごとのメッセージ数・週次サマリーの画像・会話の書き出し', build: buildActivitySection },
    stats: { title: 'この会話', sub: '開いている会話のメッセージ数など', build: buildStatsSection },
    bookmarks: { title: 'ブックマーク', sub: '一覧・サイドバーの件数・過去のメッセージの読み込み', build: buildBookmarksSection },
    notify: { title: '通知', sub: '使用率・リセット・返信の通知と音・ミュートした会話', build: buildNotifySection },
    drafts: { title: '下書き', sub: '自動保存・一覧・削除', build: buildDraftsSection },
    prompts: { title: '送信履歴', sub: '送信したプロンプトの記録と消去', build: buildPromptsSection },
    backup: { title: 'バックアップ', sub: 'ファイルへの書き出しと読み込み・更新前のバックアップ', build: buildBackupSection },
    update: { title: 'アップデート', sub: `バージョンの確認と更新・${MuseHelper.FIREFOX ? '' : '自動更新のフォルダ・'}この版の変更点`, build: buildUpdateSection },
    advanced: { title: '上級者向け', sub: '確認の間隔・リリースチャンネル・機能ごとのオン/オフ', build: buildAdvancedSection },
    dev: { title: '開発者向け', sub: 'デベロッパーモード・調査用のツール', build: buildDevSection },
  };
  const GROUPS = [
    ['表示と入力', ['time', 'view', 'input', 'snippets', 'shortcuts']],
    ['使用状況と通知', ['pace', 'activity', 'stats', 'bookmarks', 'notify']],
    ['データと管理', ['drafts', 'prompts', 'backup', 'update', 'advanced', 'dev']],
  ];

  // 項目のウィンドウを開く(開いていれば前に出す)。開いたウィンドウを返す。
  // Tab で中の部品に移れ、Esc で閉じられるように、フォーカスをウィンドウに移す。閉じたら元の場所に戻す
  function openSection(id) {
    const sec = SECTIONS[id];
    if (!sec) return null;
    let w = document.getElementById(WIN + id);
    if (w) {
      MuseHelper.unfold(w);
      MuseHelper.raise(w);
      if (!w.contains(document.activeElement)) w.focus({ preventScroll: true });
      return w;
    }
    const opener = document.activeElement;
    w = el('div', 'muse-helper-setwin bg-bg-primary dark:bg-fill-primary');
    w.id = WIN + id;
    w.lang = 'ja';
    w.tabIndex = -1;
    w.setAttribute('role', 'region');
    w.setAttribute('aria-label', `Muse Helper の設定: ${sec.title}`);
    const pane = el('div', `${PANE} muse-helper-setwin-body min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-4`);
    pane.appendChild(sec.build());
    const close = () => {
      if (pane.querySelector('.muse-helper-shortcuts')) stopCapturing();
      const inside = w.contains(document.activeElement);
      w.remove();
      if (inside && opener && opener !== document.body && opener.isConnected) opener.focus({ preventScroll: true });
    };
    w.append(MuseHelper.titleBar(`Muse Helper — ${sec.title}`, close), pane);
    document.body.appendChild(w);
    w.focus({ preventScroll: true });
    syncPane(pane);
    return w;
  }
  MuseHelper.openSettingsSection = openSection;

  // 開いたままにしている間に変わる表示を新しくする(everyTick から)
  // - 「この会話」: 会話を移った・メッセージが増えた・書き込み中の返信が伸びたとき(3秒ごとに確かめる)
  // - 「最終取得: 5分前」のような、今からの時間(30秒ごと)
  let statsAt = 0, statsMark = '', agoAt = 0;
  function refreshPanes() {
    if (document.hidden || !document.querySelector('.' + PANE)) return;
    const now = Date.now();
    if (now - statsAt >= 3000 && document.querySelector('.muse-helper-stats')) {
      statsAt = now;
      const list = document.querySelectorAll('[data-message-id]'), last = list[list.length - 1];
      const mark = [location.pathname, list.length, document.querySelectorAll('.muse-ts-label').length,
        ...(last ? [list[0].dataset.messageId, last.dataset.messageId, last.textContent.length] : [])].join('|');
      if (mark !== statsMark) { statsMark = mark; syncAll(syncStats); }
    }
    if (now - agoAt >= 30000) {
      agoAt = now;
      for (const fn of [syncPace, syncUpdate, syncDev]) syncAll(fn);
    }
  }

  // 選択肢のカード(行をクリックで選択、選ばれた行にチェック)
  function radioCard(groupName, label, options, onChoose) {
    const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    card.setAttribute('role', 'radiogroup');
    card.setAttribute('aria-label', label);
    options.forEach((o, i) => {
      if (i > 0) card.appendChild(el('div', 'h-px bg-black/[0.04] dark:bg-white/[0.06] mx-3'));
      const row = el('div', 'box-border flex min-w-0 items-center self-stretch min-h-[44px] rounded-12 px-3 hover:bg-fill-secondary-elevated');
      row.setAttribute('role', 'radio');
      row.setAttribute('tabindex', '0');
      row.dataset.group = groupName;
      row.dataset.value = o.value;
      const texts = el('div', 'min-w-0 flex-1 self-center');
      const col = el('div', 'min-h-0 min-w-0 flex flex-col gap-x-0.5 gap-y-0.5');
      col.append(
        el('span', 'mx-0 break-words text-subheadline text-text-primary', o.title),
        el('span', 'mx-0 break-words text-caption-1 text-text-secondary', o.example),
      );
      texts.appendChild(col);
      const check = el('div', 'muse-helper-check flex items-center self-center ps-2 text-text-primary');
      check.appendChild(svg('20', ICON_CHECK, 2.2));
      row.append(texts, check);
      const choose = () => onChoose(o.value);
      row.addEventListener('click', choose);
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); }
      });
      card.appendChild(row);
    });
    return card;
  }

  // ---------- 使用ペース ----------
  const PACE_ROWS = [
    ['week', '週の経過'],
    ['target', '目安との比較'],
    ['avg', '平均ペースでの予測'],
    ['recent', '直近ペースでの予測'],
  ];

  function buildPaceSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', '使用ペース'));
    const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    card.appendChild(el('div', 'muse-helper-chart px-3 pt-2 pb-1'));
    PACE_ROWS.forEach(([key, title]) => {
      card.appendChild(divider());
      const r = row('muse-helper-pace-' + key);
      r.appendChild(texts(title, ''));
      const value = el('div', 'muse-helper-pace-value flex items-center self-center ps-2 text-subheadline text-text-primary text-end');
      r.appendChild(value);
      card.appendChild(r);
    });
    wrap.appendChild(card);
    wrap.appendChild(el('div', 'muse-helper-pace-note px-3 pt-1.5 text-caption-1 text-text-secondary'));

    // トークン数(使用率 × 1週間のトークン数の目安)
    const tok = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5 mt-3');
    TOKEN_ROWS.forEach(([key, title], i) => {
      if (i) tok.appendChild(divider());
      const r = row('muse-helper-tok-' + key);
      r.appendChild(texts(title, ''));
      r.appendChild(el('div', 'muse-helper-pace-value flex items-center self-center ps-2 text-subheadline text-text-primary text-end'));
      tok.appendChild(r);
    });
    // 週ごとの比較
    wrap.appendChild(el('h3', 'text-subheadline-emphasized text-text-secondary mt-3 mb-1.5', '週ごとの比較'));
    const wk = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    wk.appendChild(el('div', 'muse-helper-chart muse-helper-weeks px-3 pt-2 pb-2'));
    wrap.appendChild(wk);
    wrap.appendChild(el('div', 'px-3 pt-1.5 text-caption-1 text-text-secondary',
      'この版を入れてから、使用率を読み取るたびに週ごとにまとめて記録します(最大26週)。それより前は、残っている使用率の記録(14日分)から作ります。'));
    wrap.appendChild(el('h3', 'text-subheadline-emphasized text-text-secondary mt-3 mb-1.5', 'トークン数(目安)'));
    wrap.appendChild(tok);
    wrap.appendChild(el('div', 'px-3 pt-1.5 text-caption-1 text-text-secondary',
      'Muse は使用率(%)だけを出すので、プランの1週間のトークン数を掛けて計算しています。パワー(5億)とマキシマム(30億)は Muse の「アップグレード」に書かれている値、無料プラン(1億)は Muse には書かれておらず、外部の報告による目安です。使用率は 1% 単位なので、トークン数にも 1% ぶんの幅があります。'));

    // オーバーレイに表示する/しない
    const optCard = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5 mt-3');
    optCard.appendChild(switchRow('muse-helper-pace-toggle', 'オーバーレイに表示', '使用率のオーバーレイに予測の行を表示します', () => {
      showPace = !showPace;
      syncAll(syncPace);
      try { chrome.storage.local.set({ [MuseHelper.PACE_BADGE_KEY]: showPace }); } catch (e) {}
    }));
    optCard.appendChild(divider());
    optCard.appendChild(prefSwitch(MuseHelper.BADGE_TOKENS_KEY, 'オーバーレイにトークン数を表示',
      '使用率のオーバーレイの1行目に「・約7,200万トークン」を添えます(マウスを乗せたときの説明には、オフでも出します)'));
    wrap.appendChild(optCard);

    // オーバーレイ(使用率のバッジ)の位置の保存方法
    const posCard = radioCard('badgepos', 'オーバーレイの位置の保存方法', [
      { value: 'abs', title: '絶対位置で保存', example: '画面の左上からの距離で保存します。ウィンドウの大きさを変えても、同じ距離の場所に出ます' },
      { value: 'rel', title: '相対位置で保存', example: 'ウィンドウの大きさに対する割合で保存します。右端や下端に置けば、大きさを変えても右端・下端に出ます' },
    ], (v) => setLayout(MuseHelper.BADGE_POS_MODE_KEY, v));
    posCard.classList.add('mt-3');
    wrap.appendChild(posCard);
    wrap.appendChild(el('div', 'px-3 pt-1.5 text-caption-1 text-text-secondary',
      'オーバーレイはドラッグで動かせます(位置はどちらの方法でも保存されるので、切り替えても動かし直す必要はありません)。'));
    return wrap;
  }

  const TOKEN_ROWS = [
    ['week', '1週間のトークン数'],
    ['left', '残り'],
    ['used', '使った量'],
    ['avg', '平均ペース'],
    ['budget', 'リセットまでに使える量'],
    ['extra', '追加のトークン'],
  ];
  function syncTokens(pane, f) {
    const M = MuseHelper;
    const get = (key) => pane.querySelector('.muse-helper-tok-' + key);
    const set = (key, value, sub, show = true) => {
      const r = get(key);
      if (!r) return;
      r.style.display = show ? '' : 'none';
      r.querySelector('.muse-helper-pace-value').textContent = value;
      r.querySelector('.text-caption-1').textContent = sub;
    };
    const wk = M.weeklyTokens(usage);
    set('extra', usage && usage.extra ? `残り${usage.extra}` : '—', 'Muse の設定画面の「追加のトークン」の表示のままです', !!(usage && usage.extra));
    if (!wk || !usage || !Number.isFinite(usage.used)) {
      set('week', '—', usage ? 'プランが分からないため、計算できません' : '使用率がまだ取得されていません');
      ['left', 'used', 'avg', 'budget'].forEach((k) => set(k, '—', ''));
      return;
    }
    const T = wk.total, used = usage.used, remain = Math.max(0, 100 - used);
    set('week', M.tokenText(T), wk.official ? `${wk.plan}(Muse の「アップグレード」に書かれている値)` : `${wk.plan}の目安(公式の値ではありません)`);
    set('left', `約${M.tokenText(T * remain / 100)}`, `残り ${remain}%`);
    set('used', `約${M.tokenText(T * used / 100)}`, `${used}% 使用済み`);
    if (!f || f.resetPassed) { set('avg', '—', ''); set('budget', '—', ''); return; }
    if (f.avg.insufficient) set('avg', '—', f.avg.insufficient);
    else set('avg', `1日あたり 約${M.tokenText(T * f.avg.perDay / 100)}`, '週の始まりからの平均');
    const left = f.resetAt - Date.now();
    const days = left / M.DAY;
    // 1日を切ったら、1日あたりに直すと残りより多くなって紛らわしいので、残りの時間で使える量をそのまま出す
    if (days <= 0) set('budget', '—', '');
    else if (days < 1) set('budget', `約${M.tokenText(T * remain / 100)}`, `リセットまで(あと ${M.duration(left)})に使える量`);
    else set('budget', `1日あたり 約${M.tokenText(T * remain / 100 / days)}`, `リセットまで(あと ${M.duration(left)})均等に使うと`);
  }

  function syncPace(pane) {
    const wkBox = pane.querySelector('.muse-helper-weeks');
    if (wkBox) {
      const f = MuseHelper.forecast(usage, history);
      try { MuseHelper.settingsCharts.renderWeeks(wkBox, weeks, f && !f.resetPassed ? f.weekStart : null); } catch (e) { wkBox.textContent = ''; }
    }
    const chart = pane.querySelector('.muse-helper-chart:not(.muse-helper-weeks)');
    if (chart) {
      try { MuseHelper.settingsCharts.renderChart(chart, usage, history, tsFormat === '12'); } catch (e) { chart.textContent = ''; }
    }
    const get = (key) => {
      const r = pane.querySelector('.muse-helper-pace-' + key);
      return r && { value: r.querySelector('.muse-helper-pace-value'), sub: r.querySelector('.text-caption-1') };
    };
    const note = pane.querySelector('.muse-helper-pace-note');
    if (!note) return;
    const sw = pane.querySelector('.muse-helper-pace-toggle');
    if (sw) sw.setAttribute('aria-checked', String(showPace));
    const set = (key, value, sub, sev) => {
      const r = get(key);
      r.value.textContent = value;
      r.value.style.color = sev >= 0 ? MuseHelper.SEVERITY_COLOR[sev] : '';
      r.sub.textContent = sub;
    };
    const M = MuseHelper, fmt12 = tsFormat === '12';
    const f = M.forecast(usage, history);
    syncTokens(pane, f);

    if (!f || f.resetPassed) {
      const msg = !usage ? '使用率がまだ取得されていません' :
        !f ? 'リセット日が取得できていません' : 'リセット日を過ぎています';
      set('week', '—', msg + '(「一般」の利用状況を開くと取得されます)', -1);
      ['target', 'avg', 'recent'].forEach((k) => set(k, '—', '', -1));
      note.textContent = '';
      return;
    }

    const span = `${M.when(f.weekStart, fmt12, f.exactReset)} 〜 ${M.when(f.resetAt, fmt12, f.exactReset)}`;
    set('week', `${Math.round(f.elapsed * 100)}%`, f.exactReset ? span : `${span}(リセットは 0:00 と仮定)`, -1);

    const diffSev = f.diff > 10 ? 2 : f.diff > 0 ? 1 : 0;
    set('target', `${M.signed(f.diff)}%`,
      `目安 ${Math.round(f.target)}% に対して ${f.used}% 使用` +
      (f.diff > 0 ? '(使いすぎ)' : '(余裕あり)'), diffSev);

    const proj = (key, p, desc) => {
      if (p.insufficient) return set(key, '—', p.insufficient, -1);
      set(key, M.projText(p, fmt12), `${desc}1日あたり ${p.perDay.toFixed(1)}%`, M.severity(p));
    };
    proj('avg', f.avg, '週の始まりから ');
    proj('recent', f.recent, f.recent.insufficient ? '' :
      `直近 ${Math.round(f.recent.span / M.HOUR)}時間で ${M.signed(f.recent.delta)}% ・ `);

    const auto = autoStatus && autoStatus.auto;
    note.textContent =
      `最終取得: ${M.ago(Date.now() - f.at)}。` +
      (!auto ? '自動更新は停止中です(設定画面の「一般」を一度開くと始まり、次からはページを開くだけで自動更新します)。'
        : autoStatus.lastError ? `自動更新(${Math.round(autoStatus.intervalMs / 60000)}分ごと)の前回の取得に失敗しました: ${autoStatus.lastError}`
        : `自動更新: 有効(${Math.round(autoStatus.intervalMs / 60000)}分ごと。タブが裏にあっても更新し、複数のタブで開いているときは1つのタブだけが取得します)。`);
  }

  // オン/オフのスイッチ行(状態は aria-checked で表す)
  function switchRow(cls, title, sub, onToggle) {
    return actionRow(cls, 'switch', title, sub, onToggle, el('div', 'muse-helper-switch'));
  }
  // クリック・Enter・スペースで動く行
  function actionRow(cls, role, title, sub, onClick, trailing) {
    const r = row(cls + ' hover:bg-fill-secondary-elevated');
    r.setAttribute('role', role);
    r.setAttribute('tabindex', '0');
    r.style.cursor = 'pointer';
    r.appendChild(texts(title, sub));
    if (trailing) {
      const w = el('div', 'flex items-center self-center ps-2');
      w.appendChild(trailing);
      r.appendChild(w);
    }
    r.addEventListener('click', onClick);
    r.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); }
    });
    return r;
  }

  // オン/オフの設定のスイッチ
  function prefSwitch(key, title, sub) {
    const r = switchRow('muse-helper-pref', title, sub, () => {
      prefs[key] = !prefs[key];
      syncAll(syncPrefs);
      try { chrome.storage.local.set({ [key]: prefs[key] }); } catch (e) {}
    });
    r.dataset.pref = key;
    return r;
  }
  function syncPrefs(pane) {
    pane.querySelectorAll('[data-pref]').forEach((r) => r.setAttribute('aria-checked', String(!!prefs[r.dataset.pref])));
  }

  function setSendKey(v) {
    sendKey = v === 'mod-enter' ? 'mod-enter' : 'enter';
    syncAll(syncPane);
    try { chrome.storage.local.set({ [MuseHelper.SEND_KEY_KEY]: sendKey }); } catch (e) {}
  }

  // ---------- この会話(統計) ----------
  // 表示中のメッセージから数える(Muse が読み込んでいない古いメッセージは含まれない)
  function conversationStats() {
    const list = MuseHelper.messages();
    if (!list.length) return null;
    const side = { user: { n: 0, chars: 0 }, other: { n: 0, chars: 0 } };
    const resp = [];
    let prev = null;
    for (const m of list) {
      const s = m.user ? side.user : side.other;
      s.n++;
      s.chars += MuseHelper.charCount(MuseHelper.messageText(m.el).replace(/\s+/g, ''));
      // 応答時間: 自分のメッセージの直後の相手のメッセージまで(1日以上は除く。timestamps.js と同じ)
      if (!m.user && prev && prev.user && m.at != null && prev.at != null) {
        const d = m.at - prev.at;
        if (d >= 0 && d < MuseHelper.DAY) resp.push(d);
      }
      prev = m;
    }
    const times = list.map((m) => m.at).filter((t) => t != null);
    resp.sort((a, b) => a - b);
    return {
      total: list.length, user: side.user, other: side.other, resp,
      first: times.length ? Math.min(...times) : null, last: times.length ? Math.max(...times) : null,
    };
  }

  function buildStatsSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', 'この会話'));
    const card = el('div', 'muse-helper-stats bg-fill-secondary-elevated rounded-16 p-1.5');
    wrap.appendChild(card);
    return wrap;
  }

  function syncStats(pane) {
    const card = pane.querySelector('.muse-helper-stats');
    if (!card) return;
    const M = MuseHelper, fmt12 = tsFormat === '12';
    const st = conversationStats();
    const rows = [];
    if (!st) {
      rows.push(['会話を開いているときに表示されます', '会話の画面に移ると、メッセージ数や文字数などを確認できます']);
    } else {
      const n = (v) => v.toLocaleString();
      const avg = (s) => (s.n ? `平均 ${n(Math.round(s.chars / s.n))}字` : '');
      const other = M.otherName();
      rows.push([`メッセージ ${n(st.total)}件`, `自分 ${n(st.user.n)}件 ・ ${other} ${n(st.other.n)}件`]);
      rows.push([`文字数 ${n(st.user.chars + st.other.chars)}字(空白を除く)`,
        `自分 ${n(st.user.chars)}字(${avg(st.user)}) ・ ${other} ${n(st.other.chars)}字(${avg(st.other)})`]);
      if (st.resp.length) {
        const r = st.resp, mid = r.length % 2 ? r[(r.length - 1) / 2] : (r[r.length / 2 - 1] + r[r.length / 2]) / 2;
        const mean = r.reduce((a, b) => a + b, 0) / r.length;
        rows.push([`応答時間 中央値 ${M.duration(mid)}`,
          `平均 ${M.duration(mean)} ・ 最短 ${M.duration(r[0])} ・ 最長 ${M.duration(r[r.length - 1])}(${r.length}回)`]);
      }
      if (st.first != null) {
        const [da, ...ta] = M.when(st.first, fmt12, true).split(' '), [db, ...tb] = M.when(st.last, fmt12, true).split(' ');
        rows.push([da === db ? `${da} ${ta.join(' ')} 〜 ${tb.join(' ')}` : `${da} ${ta.join(' ')} 〜 ${db} ${tb.join(' ')}`,
          st.last > st.first ? `期間 ${M.duration(st.last - st.first)}` : '']);
      }
      rows.push(['', '表示中のメッセージから数えています。読み込まれていない古いメッセージは含まれません']);
    }
    // 中身が同じなら作り直さない
    const sig = JSON.stringify(rows);
    if (card.dataset.sig === sig) return;
    card.dataset.sig = sig;
    card.textContent = '';
    rows.forEach(([title, sub], i) => {
      if (i) card.appendChild(divider());
      const r = row();
      r.appendChild(title ? texts(title, sub || null) : texts('', sub));
      if (!title) r.querySelector('.text-subheadline').remove();
      card.appendChild(r);
    });
  }

  // ---------- ショートカット ----------
  const codes = () => MuseHelper.shortcutCodes(shortcutKeys);
  const altName = () => (MuseHelper.ALT === '⌥' ? 'Option' : 'Alt');
  const keyText = (id) => MuseHelper.ALT + MuseHelper.keyLabel(codes()[id]);

  function buildShortcutsSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', 'キーボードショートカット'));
    const card = el('div', 'muse-helper-shortcuts bg-fill-secondary-elevated rounded-16 p-1.5');
    card.appendChild(prefSwitch(MuseHelper.SHORTCUTS_KEY, 'ショートカットを使う', ''));
    card.firstChild.querySelector('.text-caption-1').classList.add('muse-helper-sc-sub');
    for (const sc of MuseHelper.SHORTCUTS) {
      card.appendChild(divider());
      const r = row();
      r.dataset.shortcut = sc.id;
      r.appendChild(texts(sc.title, sc.sub || null));
      const k = el('kbd', 'muse-helper-sc-key text-subheadline text-text-secondary ps-2 self-center');
      k.style.fontFamily = 'ui-monospace, monospace';
      const change = el('button', 'muse-helper-btn ms-2 self-center', '変更');
      change.type = 'button';
      change.addEventListener('click', () => {
        capturing = capturing === sc.id ? null : sc.id;
        shortcutMsg = capturing ? `${altName()} キーを押しながら、割り当てたいキーを押してください(Esc でやめる)` : '';
        syncAll(syncShortcuts);
      });
      r.append(k, change);
      card.appendChild(r);
    }
    card.appendChild(divider());
    const foot = row('muse-helper-sc-foot');
    foot.appendChild(texts('', ''));
    foot.querySelector('.text-subheadline').remove();
    const reset = el('button', 'muse-helper-btn ms-2 self-center', '既定に戻す');
    reset.type = 'button';
    reset.addEventListener('click', () => saveShortcutKeys({}, '既定のキーに戻しました'));
    foot.appendChild(reset);
    card.appendChild(foot);
    wrap.appendChild(card);
    return wrap;
  }

  function saveShortcutKeys(next, msg) {
    shortcutKeys = next;
    capturing = null;
    shortcutMsg = msg || '';
    try { chrome.storage.local.set({ [MuseHelper.SHORTCUT_KEYS_KEY]: shortcutKeys }); } catch (e) {}
    syncAll(syncPane);
  }

  function syncShortcuts(pane) {
    const card = pane.querySelector('.muse-helper-shortcuts');
    if (!card) return;
    card.querySelector('.muse-helper-sc-sub').textContent =
      `${altName()} キーと組み合わせて使います。会話の画面で ${keyText('help')} を押すと一覧が出ます`;
    card.querySelectorAll('[data-shortcut]').forEach((r) => {
      const id = r.dataset.shortcut;
      r.querySelector('.muse-helper-sc-key').textContent = capturing === id ? 'キーを押してください…' : keyText(id);
      r.querySelector('.muse-helper-btn').textContent = capturing === id ? 'やめる' : '変更';
    });
    const changed = Object.keys(shortcutKeys).length > 0;
    card.querySelector('.muse-helper-sc-foot .text-caption-1').textContent =
      shortcutMsg || (changed ? '一部のキーを変更しています' : '「変更」を押すと、キーを割り当て直せます');
  }

  // キーの割り当てを待つのをやめる
  function stopCapturing() {
    if (!capturing) return;
    capturing = null;
    shortcutMsg = '';
    syncAll(syncShortcuts);
  }

  // target で押したキーを、割り当てとして受け付けるか(keys.js は、その間ショートカットを使わない)。
  // ウィンドウは開いたままチャットに移れるので、「キーボードショートカット」のウィンドウの外で押したキーは受け付けない
  MuseHelper.capturingKey = (target) => {
    const w = capturing && document.getElementById(WIN + 'shortcuts');
    return !!w && (target === document.body || w.contains(target));
  };

  // キーの割り当ての受け付け(変更を押したあとの次のキー)。
  // 「キーボードショートカット」のウィンドウの中で押したキーだけを受け付ける(ほかの場所で押したら待つのをやめる。
  // そうしないと、ページのどこでもキーが効かなくなる)
  document.addEventListener('keydown', (e) => {
    if (!capturing) return;
    if (!MuseHelper.capturingKey(e.target)) { stopCapturing(); return; }
    if (['Alt', 'Shift', 'Control', 'Meta'].includes(e.key) || e.isComposing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') return stopCapturing();
    if (!e.altKey || e.ctrlKey || e.metaKey) {
      shortcutMsg = `${altName()} キーを押しながら押してください(Ctrl・⌘ は使えません)`;
      syncAll(syncShortcuts);
      return;
    }
    const cur = codes();
    const other = MuseHelper.SHORTCUTS.find((sc) => sc.id !== capturing && cur[sc.id] === e.code);
    if (other) {
      shortcutMsg = `${MuseHelper.ALT}${MuseHelper.keyLabel(e.code)} は「${other.title}」で使っています`;
      syncAll(syncShortcuts);
      return;
    }
    const def = MuseHelper.SHORTCUTS.find((sc) => sc.id === capturing);
    const next = { ...shortcutKeys };
    if (def && def.code === e.code) delete next[capturing]; else next[capturing] = e.code;
    saveShortcutKeys(next, `「${def ? def.title : ''}」を ${MuseHelper.ALT}${MuseHelper.keyLabel(e.code)} にしました`);
  }, true);

  // ---------- ブックマーク ----------
  // 設定ダイアログを閉じる(Muse の「閉じる」ボタン。なければ Esc)
  function closeSettings() {
    const s = findSettings();
    if (!s) return;
    const btn = s.dialog.querySelector(':is(button[aria-label="閉じる"], button[aria-label="Close"]):not(.muse-helper-titlebar *)');
    if (btn) btn.click();
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  }

  function buildBookmarksSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', 'ブックマーク'));
    const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    const countRow = row();
    countRow.appendChild(texts('保存中のブックマーク', 'メッセージは時刻の横の ☆、フィードの記事は「ディスカッション」の横の ☆ で追加できます'));
    countRow.appendChild(el('div', 'muse-helper-bm-num flex items-center self-center ps-2 text-subheadline text-text-primary'));
    card.appendChild(countRow);
    card.appendChild(divider('muse-helper-bm-open-divider'));
    card.appendChild(actionRow('muse-helper-bm-open', 'button', '一覧を開く', `一覧を表示します(${keyText('bookmarks')} でも開けます)`, () => {
      if (MuseHelper.bookmarks) MuseHelper.bookmarks.open();
    }));
    card.appendChild(divider());
    card.appendChild(prefSwitch(MuseHelper.SIDEBAR_BADGE_KEY, 'サイドバーにブックマーク数を表示',
      'ブックマークがある会話の名前の横に「★2」のように件数を出します'));
    card.appendChild(divider());
    card.appendChild(prefSwitch(MuseHelper.BOOKMARK_AUTOLOAD_KEY, '過去のメッセージを自動で読み込んで移動',
      'まだ読み込まれていないメッセージへ移動するとき、見つかるまで会話を上へ読み込みます。オフのときや見つからなかったときは、保存した全文を表示します'));
    wrap.appendChild(card);
    return wrap;
  }

  function syncBookmarks(pane) {
    const num = pane.querySelector('.muse-helper-bm-num');
    if (num) num.textContent = `${bookmarkCount}件`;
  }

  // ---------- 利用の記録(日ごとのメッセージ数) ----------
  function buildActivitySection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', '利用の記録'));
    const card = el('div', 'muse-helper-activity bg-fill-secondary-elevated rounded-16 p-1.5');
    wrap.appendChild(card);
    // 週次サマリーの画像(summary.js)
    const sum = el('div', 'muse-helper-summary-open bg-fill-secondary-elevated rounded-16 p-1.5 mt-2');
    sum.appendChild(actionRow('muse-helper-summary-row', 'button', '週次サマリーを画像で作る',
      '今週の使用率と利用の記録を1枚の画像にします。保存したり、コピーして X などに貼ったりできます',
      () => { if (MuseHelper.summary) MuseHelper.summary.open(); }));
    sum.appendChild(divider());
    sum.appendChild(actionRow('muse-helper-summary-prev-row', 'button', '先週のサマリーを画像で作る',
      '直前のリセットまでの1週間を画像にします',
      () => { if (MuseHelper.summary) MuseHelper.summary.open({ prev: true }); }));
    sum.appendChild(divider());
    sum.appendChild(prefSwitch(MuseHelper.SUMMARY_PROMPT_KEY, 'リセットのあとに先週のサマリーを勧める',
      '週の使用率がリセットされたあと muse.ai を開くと、右下に「先週のサマリーを画像にしませんか?」と表示します(週に1回)'));
    wrap.appendChild(sum);
    // 会話の書き出し(export.js)。設定画面の裏で開いている会話が対象
    const ex = el('div', 'muse-helper-export-open bg-fill-secondary-elevated rounded-16 p-1.5 mt-2');
    ex.appendChild(actionRow('muse-helper-export-row', 'button', '開いている会話を Markdown で書き出す',
      'メッセージを Muse の元の文章(Markdown)のまま1つのファイルにします。保存したりコピーしたりできます',
      () => { if (MuseHelper.exporter) MuseHelper.exporter.open(); }));
    wrap.appendChild(ex);
    return wrap;
  }

  function syncActivity(pane) {
    const card = pane.querySelector('.muse-helper-activity');
    if (!card) return;
    const M = MuseHelper, fmt12 = tsFormat === '12';
    const days = (activity && activity.days) || {};
    const sig = JSON.stringify([days, fmt12, M.dayKey(Date.now())]);
    if (card.dataset.sig === sig) return;
    card.dataset.sig = sig;
    const table = card.querySelector('.muse-helper-act-chart details'); // 日ごとの表(時間帯の表は heatOpen で覚える)
    const wasOpen = !!(table && table.open);
    card.textContent = '';
    const keys = Object.keys(days).sort();
    if (!keys.length) {
      const r = row();
      r.appendChild(texts('まだ記録がありません', 'muse.ai を開いている間に送ったメッセージと届いた返信を、日ごとに数えます'));
      card.appendChild(r);
      return;
    }
    // 直近28日(今日を含む)
    const today = new Date();
    const list = [];
    for (let i = 27; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const k = M.dayKey(d.getTime());
      list.push({ d, k, ...(days[k] || { sent: 0, recv: 0, sentChars: 0, recvChars: 0 }) });
    }
    const sum = (arr, f) => arr.reduce((a, b) => a + b[f], 0);
    const n = (v) => v.toLocaleString();
    const last7 = list.slice(-7), prev7 = list.slice(-14, -7);
    const t = list[list.length - 1];
    const rows = [
      [`今日 送信 ${n(t.sent)}件 ・ 返信 ${n(t.recv)}件`, `送信した文字数 ${n(t.sentChars)}字`],
      [`直近7日 送信 ${n(sum(last7, 'sent'))}件`, `その前の7日 ${n(sum(prev7, 'sent'))}件(${M.signed(sum(last7, 'sent') - sum(prev7, 'sent'))}件) ・ 返信 ${n(sum(last7, 'recv'))}件`],
      [`直近28日 送信 ${n(sum(list, 'sent'))}件`, `1日平均 ${(sum(list, 'sent') / 28).toFixed(1)}件 ・ 送信した文字数 ${n(sum(list, 'sentChars'))}字`],
    ];
    rows.forEach(([a, b], i) => {
      if (i) card.appendChild(divider());
      const r = row();
      r.appendChild(texts(a, b));
      card.appendChild(r);
    });
    card.appendChild(divider());
    const box = el('div', 'muse-helper-act-chart px-3 pt-2 pb-1');
    card.appendChild(box);
    MuseHelper.settingsCharts.renderActivityChart(box, list, fmt12, wasOpen);
    if (list.some((p) => p.hours)) {
      card.appendChild(divider());
      const hb = el('div', 'muse-helper-act-chart px-3 pt-2 pb-1');
      card.appendChild(hb);
      MuseHelper.settingsCharts.renderHeatmap(hb, list, !!card.dataset.heatOpen);
      hb.querySelector('details').addEventListener('toggle', (e) => { card.dataset.heatOpen = e.target.open ? '1' : ''; });
    }
    const first = keys[0].split('-');
    const foot = row();
    foot.appendChild(texts('', `${Number(first[1])}/${Number(first[2])} から記録しています。muse.ai を開いているタブで、新しく送った・届いたメッセージを数えます`));
    foot.querySelector('.text-subheadline').remove();
    card.appendChild(foot);
  }

  // ---------- 定型文 ----------
  function buildSnippetsSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', '定型文'));
    wrap.appendChild(el('div', 'muse-helper-snippets bg-fill-secondary-elevated rounded-16 p-1.5'));
    return wrap;
  }

  function saveSnippets(next) {
    snippets = next;
    try { chrome.storage.local.set({ [MuseHelper.SNIPPETS_KEY]: snippets }); } catch (e) {}
    syncAll(syncSnippets);
  }

  // 編集を始める(id が 'new' なら追加)。init: フォームに最初に入れておく内容
  function editSnippet(id, init) {
    snippetEditing = id;
    snippetDraft = { title: (init && init.title) || '', text: (init && init.text) || '' };
    snippetRev++;
    syncAll(syncSnippets);
  }
  // 編集を終える(保存・キャンセル)。next: 保存する定型文。フォームが消えてもキー操作を続けられるように、その行にフォーカスを移す
  function endSnippet(next) {
    const id = snippetEditing;
    snippetEditing = null;
    if (next) saveSnippets(next); else syncAll(syncSnippets);
    const card = document.querySelector('.muse-helper-snippets');
    const btn = card && (card.querySelector(`[data-snippet="${CSS.escape(id)}"] [data-act="edit"]`) || card.querySelector('.muse-helper-snippet-add'));
    if (btn) btn.focus({ preventScroll: true });
  }

  function snippetForm() {
    const f = el('div', 'muse-helper-snippet-form flex flex-col gap-2 px-3 py-2');
    f.dataset.rev = String(snippetRev);
    const title = el('input', 'muse-helper-field');
    title.type = 'text';
    title.maxLength = 60;
    title.placeholder = '名前(例: 要約のお願い)';
    title.setAttribute('aria-label', '定型文の名前');
    title.setAttribute('data-1p-ignore', ''); // 1Password が氏名の欄と間違えて、アイコンを重ねるため
    title.value = snippetDraft.title;
    title.addEventListener('input', () => { snippetDraft.title = title.value; });
    const text = el('textarea', 'muse-helper-field');
    text.placeholder = '挿入する文章(例: 次の文章を要約してください。\n\n{選択中の文字}{カーソル})';
    text.setAttribute('aria-label', '挿入する文章');
    text.value = snippetDraft.text;
    text.addEventListener('input', () => { snippetDraft.text = text.value; });
    const btns = el('div', 'flex gap-2 justify-end');
    const cursor = el('button', 'muse-helper-btn', '{カーソル} を入れる');
    cursor.type = 'button';
    cursor.title = '文章のカーソル位置に {カーソル} を入れます';
    cursor.addEventListener('click', () => MuseHelper.insertText(text, '{カーソル}'));
    const cancel = el('button', 'muse-helper-btn', 'キャンセル');
    const ok = el('button', 'muse-helper-btn primary', '保存');
    cancel.type = ok.type = 'button';
    cancel.addEventListener('click', () => endSnippet());
    ok.addEventListener('click', () => {
      const v = { title: title.value.trim(), text: text.value };
      if (!v.text.trim()) return text.focus();
      endSnippet(snippetEditing === 'new'
        ? [...snippets, { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...v }]
        : snippets.map((x) => (x.id === snippetEditing ? { ...x, ...v } : x)));
    });
    btns.append(cursor, cancel, ok);
    const hint = el('div', 'text-caption-1 text-text-secondary',
      '{日付} {時刻} {曜日} {選択中の文字} {クリップボード} は挿入するときに中身に置き換わります。{カーソル} の位置にカーソルを置きます');
    f.append(title, text, hint, btns);
    setTimeout(() => (snippetEditing === 'new' ? title : text).focus());
    return f;
  }
  // 一覧の1行(confirming: 「削除」をもう一度押すのを待っている)
  function snippetRow(sn, confirming) {
    const r = row();
    r.dataset.snippet = sn.id;
    r.appendChild(texts(sn.title || '(名前なし)', sn.text.replace(/\s+/g, ' ').slice(0, 80)));
    const btns = el('div', 'flex gap-1 self-center ps-2');
    const edit = el('button', 'muse-helper-btn', '編集');
    const del = el('button', 'muse-helper-btn danger', confirming ? 'もう一度押すと削除' : '削除');
    edit.type = del.type = 'button';
    edit.dataset.act = 'edit';
    del.dataset.act = 'delete';
    edit.addEventListener('click', () => editSnippet(sn.id, sn));
    del.addEventListener('click', () => {
      if (!confirming) {
        snippetConfirm = { id: sn.id, until: Date.now() + 3000 };
        syncAll(syncSnippets);
        setTimeout(() => syncAll(syncSnippets), 3100);
        return;
      }
      snippetConfirm = { id: null, until: 0 };
      saveSnippets(snippets.filter((x) => x.id !== sn.id));
    });
    btns.append(edit, del);
    r.appendChild(btns);
    return r;
  }

  function syncSnippets(pane) {
    const card = pane.querySelector('.muse-helper-snippets');
    if (!card) return;
    // 編集している定型文がほかのタブなどで消されたら、書いている内容を残して「追加」にする
    if (snippetEditing && snippetEditing !== 'new' && !snippets.some((x) => x.id === snippetEditing)) snippetEditing = 'new';
    const confirming = snippetConfirm.until > Date.now() ? snippetConfirm.id : null;
    // (storage から戻ってくる定型文は項目の順が変わるので、値を並べて比べる)
    const sig = JSON.stringify([snippets.map((x) => [x.id, x.title, x.text]), snippetEditing, snippetRev, confirming, keyText('snippet')]);
    if (card.dataset.sig === sig) return;
    card.dataset.sig = sig;
    // 行や行のボタンにフォーカスがあれば、作り直したあとの同じ場所に戻す
    const focused = card.contains(document.activeElement) ? document.activeElement : null;
    const back = !focused ? '' : focused.dataset.act
      ? `[data-snippet="${CSS.escape(focused.closest('[data-snippet]').dataset.snippet)}"] [data-act="${focused.dataset.act}"]`
      : focused.matches('.muse-helper-snippet-add') ? '.muse-helper-snippet-add' : '';
    // 同じ編集の間は、フォームは動かさずに残し(書きかけの文章・カーソル・日本語の変換が消えないように)、ほかの行だけを作り直す
    const old = card.querySelector(':scope > .muse-helper-snippet-form');
    const keep = snippetEditing && old && old.dataset.rev === String(snippetRev) ? old : null;
    for (const c of [...card.children]) if (c !== keep) c.remove();
    const form = keep || (snippetEditing ? snippetForm() : null);
    const list = snippets.map((sn) => (form && sn.id === snippetEditing ? form : snippetRow(sn, confirming === sn.id)));
    list.push(snippetEditing === 'new' ? form : actionRow('muse-helper-snippet-add', 'button', '定型文を追加',
      `会話の画面で ${keyText('snippet')} を押すと一覧が出て、選ぶと入力欄に挿入します`, () => editSnippet('new')));
    const nodes = list.flatMap((n, i) => (i ? [divider(), n] : [n]));
    if (keep) {
      const i = nodes.indexOf(keep);
      keep.before(...nodes.slice(0, i));
      keep.after(...nodes.slice(i + 1));
    } else card.append(...nodes);
    const btn = back && (card.querySelector(back) || card.querySelector('.muse-helper-snippet-add'));
    if (btn) btn.focus({ preventScroll: true });
  }

  // ブックマーク(bookmarks.js)から: 「定型文」のウィンドウを開き、内容を入れた追加のフォームを出す。同じ文章の定型文があれば、その編集を開く
  MuseHelper.newSnippet = (preset) => {
    const same = snippets.find((x) => x.text.trim() === preset.text.trim());
    if (!same) editSnippet('new', preset);
    else if (snippetEditing !== same.id) editSnippet(same.id, same);
    const w = openSection('snippets');
    const form = w.querySelector('.muse-helper-snippets textarea');
    if (form) setTimeout(() => form.scrollIntoView({ block: 'center' }), 50);
  };

  // ---------- バックアップ ----------
  // muse で始まるキーをまとめて JSON に。アップデート確認の結果と通知済みの記録などは含めない(common.js の backupKey)
  const backupKey = MuseHelper.backupKey;

  function buildBackupSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', 'バックアップ'));
    const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    card.appendChild(actionRow('muse-helper-backup-export', 'button', 'ファイルに書き出す',
      '設定・使用率の記録・下書き・ブックマーク・定型文・利用の記録を JSON ファイルに保存します', exportBackup));
    card.appendChild(divider());
    const file = el('input', '');
    file.type = 'file';
    file.accept = 'application/json,.json';
    file.style.display = 'none';
    file.addEventListener('change', () => {
      const f = file.files && file.files[0];
      file.value = '';
      if (f) readBackup(f);
    });
    card.appendChild(file);
    card.appendChild(actionRow('muse-helper-backup-import', 'button', 'ファイルから読み込む',
      '書き出したファイルを選ぶと、内容を確認してから読み込みます', () => file.click()));
    card.appendChild(divider());
    // 更新の直前に自動で写したもの(common.js の「更新の前後のバックアップ」)
    card.appendChild(actionRow('muse-helper-backup-update', 'button', '更新前のバックアップから戻す',
      '新しい版に更新する直前に、設定とデータを自動で保存しています。内容を確認してから読み込みます', readUpdateBackup));
    // 読み込みの確認
    const confirm = el('div', 'muse-helper-backup-confirm');
    const cr = row();
    cr.appendChild(texts('', '今の設定とデータは、ファイルの内容で上書きされます'));
    cr.firstChild.querySelector('.text-subheadline').classList.add('muse-helper-backup-what');
    const btns = el('div', 'flex gap-1 self-center ps-2');
    const no = el('button', 'muse-helper-btn', 'やめる');
    const yes = el('button', 'muse-helper-btn primary', '読み込む');
    no.type = yes.type = 'button';
    no.addEventListener('click', () => { pendingImport = null; backupStatus = ''; syncAll(syncBackup); });
    yes.addEventListener('click', applyBackup);
    btns.append(no, yes);
    cr.appendChild(btns);
    confirm.append(divider(), cr);
    card.appendChild(confirm);
    const status = row('muse-helper-backup-status');
    status.appendChild(texts('', ''));
    status.querySelector('.text-subheadline').remove();
    card.appendChild(status);
    wrap.appendChild(card);
    return wrap;
  }

  function syncBackup(pane) {
    const confirm = pane.querySelector('.muse-helper-backup-confirm');
    if (!confirm) return;
    confirm.style.display = pendingImport ? '' : 'none';
    if (pendingImport) {
      const d = pendingImport.exportedAt ? new Date(pendingImport.exportedAt) : null;
      pane.querySelector('.muse-helper-backup-what').textContent = `「${pendingImport.name}」を読み込みますか？(${Object.keys(pendingImport.data).length}項目` +
        (d && !isNaN(d) ? `、${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} に書き出し` : '') + ')';
    }
    const status = pane.querySelector('.muse-helper-backup-status');
    status.style.display = backupStatus ? '' : 'none';
    status.querySelector('.text-caption-1').textContent = backupStatus;
  }

  function exportBackup() {
    try {
      chrome.storage.local.get(null, (all) => {
        const data = {};
        for (const k of Object.keys(all || {})) if (backupKey(k)) data[k] = all[k];
        const json = JSON.stringify({ app: 'muse-helper', version: MuseHelper.version(), exportedAt: new Date().toISOString(), data }, null, 2);
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const a = el('a', '');
        a.href = url;
        a.download = `muse-helper-backup-${MuseHelper.dayKey(Date.now())}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        backupStatus = `書き出しました(${Object.keys(data).length}項目)`;
        syncAll(syncBackup);
      });
    } catch (e) {
      backupStatus = `書き出せませんでした: ${(e && e.message) || e}`;
      syncAll(syncBackup);
    }
  }

  async function readBackup(f) {
    pendingImport = null;
    try {
      const j = JSON.parse(await f.text());
      if (!j || j.app !== 'muse-helper' || !j.data || typeof j.data !== 'object') throw new Error('Muse Helper のバックアップファイルではありません');
      const data = {};
      for (const k of Object.keys(j.data)) if (backupKey(k)) data[k] = j.data[k];
      if (!Object.keys(data).length) throw new Error('読み込める項目がありません');
      pendingImport = { name: f.name, data, exportedAt: j.exportedAt };
      backupStatus = '';
    } catch (e) {
      backupStatus = `読み込めませんでした: ${(e && e.message) || e}`;
    }
    syncAll(syncBackup);
  }

  function readUpdateBackup() {
    pendingImport = null;
    try {
      chrome.storage.local.get(MuseHelper.UPDATE_BACKUP_KEY, (v) => {
        const b = v && v[MuseHelper.UPDATE_BACKUP_KEY];
        const data = {};
        if (b && b.data) for (const k of Object.keys(b.data)) if (backupKey(k)) data[k] = b.data[k];
        if (!Object.keys(data).length) backupStatus = 'まだ更新前のバックアップはありません(新しい版に更新するときに自動で保存します)';
        else {
          pendingImport = { name: `更新前のバックアップ${b.from ? `(v${b.from})` : ''}`, data, exportedAt: b.at };
          backupStatus = '';
        }
        syncAll(syncBackup);
      });
    } catch (e) {
      backupStatus = `読み込めませんでした: ${(e && e.message) || e}`;
      syncAll(syncBackup);
    }
  }

  function applyBackup() {
    if (!pendingImport) return;
    const n = Object.keys(pendingImport.data).length;
    try {
      chrome.storage.local.set(pendingImport.data, () => {
        backupStatus = chrome.runtime.lastError ? `読み込めませんでした: ${chrome.runtime.lastError.message}`
          : `読み込みました(${n}項目)。ほかの muse.ai のタブは再読み込みすると反映されます`;
        syncAll(syncBackup);
      });
    } catch (e) {
      backupStatus = `読み込めませんでした: ${(e && e.message) || e}`;
    }
    pendingImport = null;
    syncAll(syncBackup);
  }

  // ---------- 通知 ----------
  function buildNotifySection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', '通知'));
    const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    card.appendChild(prefSwitch(MuseHelper.NOTIFY_KEY, '使用率の通知',
      `残りが${MuseHelper.NOTIFY_LOW}%以下になったときと、リセット前に上限に達しそうなときに通知します(週に1回ずつ)`));
    card.appendChild(divider());
    card.appendChild(prefSwitch(MuseHelper.RESET_NOTIFY_KEY, 'リセットの通知',
      '週の使用率がリセットされたら通知します(muse.ai を閉じていても届きます。正確なリセット日時が分かっているときだけ)'));
    card.appendChild(divider());
    card.appendChild(prefSwitch(MuseHelper.REPLY_NOTIFY_KEY, '返信の通知',
      `別のタブやアプリを見ている間に${MuseHelper.otherName()}の返信が届いたら通知します。通知を押すとそのタブを開きます`));
    card.appendChild(divider());
    card.appendChild(prefSwitch(MuseHelper.REPLY_PREVIEW_KEY, '返信の通知に本文の冒頭を表示',
      'オフのときは「返信が届きました」とだけ表示します(通知は画面の端や通知センターに残ります)'));
    card.appendChild(divider());
    card.appendChild(prefSwitch(MuseHelper.REPLY_SOUND_KEY, '返信が書き終わったら音を鳴らす',
      `${MuseHelper.otherName()}の返信が書き終わったら、短い音を鳴らします。muse.ai のタブを開いたまま別のことをしているとき向けです(ミュートした会話では鳴らしません)`));
    card.appendChild(divider());
    const sound = actionRow('muse-helper-sound-test', 'button', '音を試す', '返信が書き終わったときの音を鳴らします', async () => {
      const ok = await MuseHelper.chime();
      sound.querySelector('.text-caption-1').textContent = ok ? '鳴らしました。聞こえないときは、パソコンやタブの音量を確かめてください'
        : '鳴らせませんでした。ページのどこかを一度押してから、もう一度試してください';
    });
    card.appendChild(sound);
    card.appendChild(divider());
    const test = actionRow('muse-helper-notify-test', 'button', 'テスト通知を送る', '通知が表示されるか確かめます', () => {
      const sub = test.querySelector('.text-caption-1');
      try {
        chrome.runtime.sendMessage({ type: 'museNotify', id: 'test', force: true, title: 'Muse Helper のテスト通知',
          message: '使用率の通知はこのように表示されます。' }, (res) => {
          void chrome.runtime.lastError;
          sub.textContent = res && res.shown ? `送りました。表示されない場合は OS の通知設定で ${MuseHelper.FIREFOX ? 'Firefox' : 'Chrome'} を許可してください`
            : `送れませんでした${res && res.reason ? `: ${res.reason}` : ''}`;
        });
      } catch (e) {
        sub.textContent = `送れませんでした: ${(e && e.message) || e}`;
      }
    });
    card.appendChild(test);
    wrap.appendChild(card);
    wrap.appendChild(el('div', 'muse-helper-muted bg-fill-secondary-elevated rounded-16 p-1.5 mt-3'));
    return wrap;
  }

  // 返信の通知をミュートした会話の一覧
  function syncMuted(pane) {
    const card = pane.querySelector('.muse-helper-muted');
    if (!card) return;
    card.textContent = '';
    const head = row();
    head.appendChild(texts('返信の通知をミュートした会話', mutedChats.length ? `${mutedChats.length}件` :
      `ありません。会話を開いてコマンドパレット(${keyText('palette')})の「この会話の通知をミュートする」で追加できます`));
    card.appendChild(head);
    for (const path of mutedChats) {
      const name = path === '/' ? MuseHelper.MAIN_CHAT : threadNames[path] ? MuseHelper.threadDisplayName(threadNames[path]) : `会話 ${path.split('/').pop().slice(0, 8)}…`;
      const r = row();
      r.appendChild(texts(name));
      const b = el('button', 'muse-helper-btn', '解除');
      b.type = 'button';
      b.setAttribute('aria-label', `「${name}」のミュートを解除`);
      b.addEventListener('click', () => {
        mutedChats = mutedChats.filter((p) => p !== path);
        try { chrome.storage.local.set({ [MuseHelper.MUTED_CHATS_KEY]: mutedChats }); } catch (e) {}
        syncAll(syncMuted);
      });
      r.appendChild(b);
      card.append(divider(), r);
    }
  }

  // ---------- 下書き ----------
  function buildDraftsSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', '下書き'));
    const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    card.appendChild(switchRow('muse-helper-drafts-toggle', '自動保存',
      '入力中の文章をチャットごとに保存し、入力欄の上のボタンで復元できます', () => {
        draftsEnabled = !draftsEnabled;
        syncAll(syncDrafts);
        try { chrome.storage.local.set({ [MuseHelper.DRAFTS_ENABLED_KEY]: draftsEnabled }); } catch (e) {}
      }));
    card.appendChild(divider('muse-helper-drafts-open-divider'));
    card.appendChild(actionRow('muse-helper-drafts-open', 'button', '一覧を開く', `すべての会話の下書きを表示します(${keyText('drafts')} でも開けます)`, () => {
      if (MuseHelper.draftList) MuseHelper.draftList.open();
    }));
    card.appendChild(divider());
    const countRow = row('muse-helper-drafts-count');
    countRow.appendChild(texts('保存中の下書き', '30日たった下書きは自動で削除されます'));
    countRow.appendChild(el('div', 'muse-helper-drafts-num flex items-center self-center ps-2 text-subheadline text-text-primary'));
    card.appendChild(countRow);
    card.appendChild(divider());
    card.appendChild(actionRow('muse-helper-drafts-clear', 'button', 'すべての下書きを削除', '', () => {
      const n = Object.keys(drafts).length + historyCount();
      if (!n) return;
      if (Date.now() > confirmClearUntil) {
        // 誤操作防止: 1回目は確認表示だけ(3秒以内にもう一度押すと削除)
        confirmClearUntil = Date.now() + 3000;
        syncAll(syncDrafts);
        setTimeout(() => syncAll(syncDrafts), 3100);
        return;
      }
      confirmClearUntil = 0;
      drafts = {};
      draftHistory = {};
      try { chrome.storage.local.set({ [MuseHelper.DRAFTS_KEY]: {}, [MuseHelper.DRAFT_HISTORY_KEY]: {} }); } catch (e) {}
      syncAll(syncDrafts);
    }));
    wrap.appendChild(card);
    return wrap;
  }

  const historyCount = () => Object.values(draftHistory).reduce((a, l) => a + (Array.isArray(l) ? l.length : 0), 0);

  function syncDrafts(pane) {
    const sw = pane.querySelector('.muse-helper-drafts-toggle');
    if (!sw) return;
    sw.setAttribute('aria-checked', String(draftsEnabled));
    const d = Object.keys(drafts).length;
    const h = historyCount();
    const n = d + h;
    pane.querySelector('.muse-helper-drafts-num').textContent = h ? `${d}件(以前の下書き ${h}件)` : `${d}件`;
    const clear = pane.querySelector('.muse-helper-drafts-clear');
    const title = clear.querySelector('.text-subheadline');
    const sub = clear.querySelector('.text-caption-1');
    const confirming = Date.now() <= confirmClearUntil;
    title.textContent = confirming ? 'もう一度押すと削除します' : 'すべての下書きを削除';
    title.style.color = n ? MuseHelper.SEVERITY_COLOR[2] : '';
    sub.textContent = n ? (confirming ? '3秒以内に押してください' : `${n}件の下書きを削除します${h ? '(以前の下書きを含む)' : ''}`) : '削除する下書きはありません';
    clear.style.opacity = n ? '' : '.5';
    clear.style.cursor = n ? 'pointer' : 'default';
  }

  // ---------- 送信履歴 ----------
  function buildPromptsSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', '送信履歴'));
    const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    card.appendChild(prefSwitch(MuseHelper.PROMPTS_ENABLED_KEY, '送信したプロンプトを記録',
      `入力欄が空のときに ↑ を押すか、コマンドパレット(${keyText('palette')})で呼び出せます。この端末の中だけに保存し、バックアップには入れません`));
    card.appendChild(divider());
    card.appendChild(actionRow('muse-helper-prompts-clear', 'button', '送信履歴をすべて消去', '', () => {
      if (!promptCount) return;
      if (Date.now() > confirmPromptsUntil) { // 誤操作防止(下書きの削除と同じ)
        confirmPromptsUntil = Date.now() + 3000;
        syncAll(syncPrompts);
        setTimeout(() => syncAll(syncPrompts), 3100);
        return;
      }
      confirmPromptsUntil = 0;
      promptCount = 0;
      try { chrome.storage.local.remove(MuseHelper.PROMPTS_KEY); } catch (e) {}
      syncAll(syncPrompts);
    }));
    wrap.appendChild(card);
    return wrap;
  }

  function syncPrompts(pane) {
    const clear = pane.querySelector('.muse-helper-prompts-clear');
    if (!clear) return;
    const n = promptCount, confirming = Date.now() <= confirmPromptsUntil;
    const title = clear.querySelector('.text-subheadline');
    title.textContent = confirming ? 'もう一度押すと消去します' : '送信履歴をすべて消去';
    title.style.color = n ? MuseHelper.SEVERITY_COLOR[2] : '';
    clear.querySelector('.text-caption-1').textContent = !n ? '送信履歴はありません' : confirming ? '3秒以内に押してください' : `${n}件の履歴を消去します`;
    clear.style.opacity = n ? '' : '.5';
    clear.style.cursor = n ? 'pointer' : 'default';
  }

  // ---------- 開発者向け ----------
  // devtools-main.js(MAIN world)のコマンドを呼ぶ
  let devSeq = 0;
  function devCall(cmd, ...args) {
    return new Promise((resolve, reject) => {
      const id = `${Date.now()}-${++devSeq}`;
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        reject(new Error('応答がありません(devtools-main.js が読み込まれていない可能性があります)'));
      }, 10000);
      function onMsg(e) {
        const m = e.data;
        if (e.source !== window || !m || m.source !== 'muse-helper' || m.type !== 'dev-response' || m.id !== id) return;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        if (m.ok) resolve(m.result);
        else reject(new Error(m.error));
      }
      window.addEventListener('message', onMsg);
      window.postMessage({ source: 'muse-helper', type: 'dev-request', id, cmd, args }, location.origin);
    });
  }

  const maskIds = (s) => String(s)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\d{10,}/g, '<id>');

  // chrome.storage.local の中身の概要。Issue などに貼れるように、文章・名前・ID の入るものは件数や文字数だけにする
  // (そのようなキーを足したら、ここにも足す)。ほかの値は、ID らしき部分だけを伏せてそのまま出す
  const countOf = (v) => (Array.isArray(v) ? v.length : Object.keys(v).length);
  const SUMMARIES = {
    [MuseHelper.DRAFTS_KEY]: (v) => Object.values(v).map((d) => ({ chars: d.text.length, at: new Date(d.at).toLocaleString() })),
    [MuseHelper.HISTORY_KEY]: (v) => ({ count: v.length, first: v[0], last: v[v.length - 1] }),
    [MuseHelper.ACTIVITY_KEY]: (v) => ({ ...v, ids: countOf(v.ids || []) }),
    [MuseHelper.ASSISTANT_KEY]: (v) => ({ chars: v.length }),
    [MuseHelper.UPDATER_KEY]: (v) => ({ ...v, folder: !!v.folder }),
    [MuseHelper.UPDATE_BACKUP_KEY]: ({ data, ...rest }) => ({ ...rest, count: countOf(data || {}) }),
  };
  for (const k of [MuseHelper.DRAFT_HISTORY_KEY, MuseHelper.BOOKMARKS_KEY, MuseHelper.SNIPPETS_KEY, MuseHelper.PROMPTS_KEY, MuseHelper.THREAD_NAMES_KEY,
    MuseHelper.MUTED_CHATS_KEY, MuseHelper.PALETTE_RECENT_KEY, MuseHelper.NOTIFIED_KEY]) SUMMARIES[k] = (v) => ({ count: countOf(v) });
  const FEED_IMG = MuseHelper.FEED_IMG_PREFIX;
  function maskValue(v) {
    if (typeof v === 'string') return v.startsWith(FEED_IMG) ? `${FEED_IMG}<id>` : v.length > 300 ? `(${v.length}文字)` : maskIds(v);
    if (Array.isArray(v)) return v.map(maskValue);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [maskIds(k), maskValue(x)]));
    return v;
  }
  async function storageSummary() {
    const out = {};
    let images = 0; // フィードのブックマークの画像(キーに記事の ID が入る)
    for (const [k, v] of Object.entries(await chrome.storage.local.get(null))) {
      if (k.startsWith(FEED_IMG)) { images++; continue; }
      try { out[k] = v != null && SUMMARIES[k] ? SUMMARIES[k](v) : maskValue(v); } catch (e) { out[k] = '(形が違うため省略)'; }
    }
    if (images) out[`${FEED_IMG}*`] = { count: images };
    return out;
  }

  const DEV_ACTIONS = [
    ['diagnose', '診断情報をコピー', 'バージョン・保存データの概要・ページ側の状態をまとめてコピーします', async () => {
      const page = await devCall('diagnose');
      const storage = await storageSummary();
      return JSON.stringify({ version: MuseHelper.version(), time: new Date().toString(), page, storage }, null, 2);
    }],
    ['refresh', '使用率を今すぐ取得', '自動更新を待たずに取り直します(コピーはしません)', async () => {
      const r = await devCall('refreshUsage');
      return { message: r.ok ? `取得しました(${r.lastFetchAt})` : `取得できませんでした: ${r.reason || r.lastError}` };
    }],
    ['storage', '保存データをコピー', '拡張機能が保存しているデータの概要をコピーします(下書き・ブックマーク・定型文などの中身や会話の名前は含めず、件数や文字数だけにします)', async () => JSON.stringify(await storageSummary(), null, 2)],
  ];
  // 「画面の構造をコピー」の対象(devtools-main.js の dom() の target。queries はクエリ一覧、selector は入力した CSS セレクター)
  const DOM_TARGETS = [
    ['settings', '設定画面'],
    ['composer', '入力欄まわり'],
    ['message', '最後のメッセージ'],
    ['sidebar', '左のドック(会話の一覧)'],
    ['header', '会話の上部(見出し・招待など)'],
    ['queries', 'Muse のクエリ一覧'],
    ['selector', 'CSS セレクターを指定'],
  ];

  // 結果をコピーし(message があればそれを出すだけ)、行の説明に結果を6秒出す
  async function runDevAction(r, sub, run) {
    const caption = r.querySelector('.text-caption-1');
    caption.textContent = '実行中…';
    try {
      const result = await run();
      if (result && typeof result === 'object' && result.message) {
        caption.textContent = result.message;
      } else {
        const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
        const ok = await MuseHelper.copyText(text);
        caption.textContent = ok ? `コピーしました(${text.split('\n').length} 行)` : 'コピーできませんでした';
      }
    } catch (e) {
      caption.textContent = `エラー: ${(e && e.message) || e}`;
    }
    clearTimeout(r._museTimer);
    r._museTimer = setTimeout(() => { caption.textContent = typeof sub === 'function' ? sub() : sub; }, 6000);
  }

  // 間隔の選択(上級者向け・開発者向けで共通)
  function intervalRow(o) {
    const r = row();
    r.appendChild(texts(o.title, o.sub));
    const sel = el('select', 'muse-helper-select ms-3 text-subheadline');
    sel.dataset.adv = o.key;
    sel.setAttribute('aria-label', o.title);
    for (const [v, label] of o.choices) {
      const op = el('option', '', v === o.def ? `${label}(既定)` : label);
      op.value = String(v);
      sel.appendChild(op);
    }
    sel.addEventListener('change', () => saveAdvanced({ ...adv, [o.key]: o.choices.find(([v]) => String(v) === sel.value)[0] }));
    r.appendChild(sel);
    return r;
  }

  const reloadText = () => {
    if (!devReload || !devReload.at) return 'Muse Helper を再読み込みし、muse.ai のタブを読み込み直します';
    const by = devReload.by === 'auto' ? 'ファイルの変更を検出' : devReload.by === 'update' ? '自動更新' : 'ボタン';
    return `最後の再読み込み: ${MuseHelper.ago(Date.now() - devReload.at)}(${by})`;
  };

  function buildDevSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', '開発者向け'));
    const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    card.appendChild(switchRow('muse-helper-dev-toggle', 'デベロッパーモード',
      '拡張機能のファイルを書き換えると、自動で再読み込みします。調査用のツールを表示し、DevTools の Console で museHelper を使えるようにします', () => {
        devMode = !devMode;
        applyDevAttr();
        syncAll(syncDev);
        try { chrome.storage.local.set({ [MuseHelper.DEV_MODE_KEY]: devMode }); } catch (e) {}
      }));
    wrap.appendChild(card);

    // 再読み込み(手動・最後に再読み込みした時刻)と、ファイルの確認の間隔
    const reload = el('div', 'muse-helper-dev-reload bg-fill-secondary-elevated rounded-16 p-1.5 mt-3');
    const now = actionRow('muse-helper-dev-reload-now', 'button', '今すぐ再読み込み', reloadText(), () => {
      now.querySelector('.text-caption-1').textContent = '再読み込みしています…';
      MuseHelper.reloadToUpdate();
    });
    reload.appendChild(now);
    for (const o of MuseHelper.ADVANCED_OPTIONS.filter((x) => x.dev)) {
      reload.appendChild(divider());
      reload.appendChild(intervalRow(o));
    }
    wrap.appendChild(reload);

    const tools = el('div', 'muse-helper-dev-tools bg-fill-secondary-elevated rounded-16 p-1.5 mt-3');
    // 画面の構造をコピー(対象を選ぶ)
    const domSub = '選んだ部分の構造をコピーします(文字は先頭20文字まで。クエリ一覧はキーと状態だけで、★は使用率関連)';
    const domRow = row('muse-helper-dev-dom');
    domRow.appendChild(texts('画面の構造をコピー', domSub));
    // 対象の選択とコピーのボタンは説明の下の行に(横に並べると説明が細くなるため)
    const controls = el('div', 'flex items-center gap-2 px-3 pb-2');
    const target = el('select', 'muse-helper-select text-subheadline');
    target.style.flex = '1';
    target.style.minWidth = '0';
    target.setAttribute('aria-label', 'コピーする部分');
    for (const [v, label] of DOM_TARGETS) {
      const op = el('option', '', label);
      op.value = v;
      target.appendChild(op);
    }
    const copyBtn = el('button', 'muse-helper-select text-subheadline', 'コピー');
    copyBtn.type = 'button';
    controls.append(target, copyBtn);
    const selWrap = el('div', 'px-3 pb-2');
    const selInput = el('input', 'muse-helper-field text-subheadline');
    selInput.type = 'text';
    selInput.placeholder = '例: [data-testid="hatch-invite-friends-button"]';
    selInput.setAttribute('aria-label', 'CSS セレクター');
    selWrap.appendChild(selInput);
    selWrap.style.display = 'none';
    target.addEventListener('change', () => {
      selWrap.style.display = target.value === 'selector' ? '' : 'none';
      if (target.value === 'selector') selInput.focus();
    });
    const runDom = () => runDevAction(domRow, domSub, async () => {
      if (target.value === 'queries') return devCall('queries');
      const custom = target.value === 'selector', q = custom ? selInput.value.trim() : target.value;
      if (!q) throw new Error('CSS セレクターを入力してください');
      const r = await devCall('dom', q);
      if (!String(r).startsWith('(見つかりませんでした')) return r;
      // その部分が画面にないときは、クリップボードを上書きせずに知らせる
      return { message: target.value === 'settings' ? '見つかりませんでした。Muse の設定画面を開いてから、もう一度押してください' : '今の画面には見つかりませんでした' };
    });
    copyBtn.addEventListener('click', runDom);
    selInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); runDom(); }
    });
    tools.append(domRow, controls, selWrap);

    DEV_ACTIONS.forEach(([key, title, sub, run]) => {
      tools.appendChild(divider());
      const r = actionRow('muse-helper-dev-' + key, 'button', title, sub, () => runDevAction(r, sub, run));
      tools.appendChild(r);
    });
    wrap.appendChild(tools);
    wrap.appendChild(el('div', 'muse-helper-dev-note px-3 pt-1.5 text-caption-1 text-text-secondary',
      'Console では museHelper.help() で使い方を表示できます(museHelper.dom("sidebar") など。Claude などが Chrome からページを調べるときも同じものを使えます)。' +
      'コピーした内容は ID らしき部分を伏せていますが、画面の文字が少し含まれるため、Issue などで公開する前に確認してください。'));
    return wrap;
  }

  // ---------- 上級者向け(更新・確認の間隔) ----------
  function saveAdvanced(next) {
    adv = next;
    syncAll(syncAdvanced);
    syncAll(syncUpdate);
    try { chrome.storage.local.set({ [MuseHelper.ADVANCED_KEY]: adv }); } catch (e) {}
  }

  function buildAdvancedSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', '上級者向け'));
    const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    card.appendChild(switchRow('muse-helper-adv-toggle', '上級者モード',
      '使用率の自動取得や更新の確認の間隔・リリースチャンネル・送信履歴の件数の変更と、機能ごとのオン/オフができるようにします。オフにすると、選んだ値は残したまま既定(間隔は既定値・リリース版・機能はすべてオン)に戻ります(送信履歴の件数は選んだ値のまま)',
      () => saveAdvanced({ ...adv, on: !adv.on })));
    // 機能のオン/オフを変えたら、ページの再読み込みで反映する(上級者モードのオン/オフで変わったときも)
    const reloadRow = actionRow('muse-helper-feat-reload', 'button', 'ページを再読み込みして反映', '機能のオン/オフは、muse.ai のページを読み込み直すと反映されます(入力中の文章は残ります)', () => {
      MuseHelper.stashComposer();
      location.reload();
    });
    reloadRow.querySelector('.text-subheadline').style.color = '#2a78d6';
    const reloadDivider = divider();
    reloadDivider.classList.add('muse-helper-feat-reload-divider');
    card.append(reloadDivider, reloadRow);
    wrap.appendChild(card);

    const opts = el('div', 'muse-helper-adv-opts bg-fill-secondary-elevated rounded-16 p-1.5 mt-3');
    // デベロッパーモードでだけ使う間隔(dev)は「開発者向け」に出す
    MuseHelper.ADVANCED_OPTIONS.filter((o) => !o.dev).forEach((o, i) => {
      if (i > 0) opts.appendChild(divider());
      opts.appendChild(intervalRow(o));
    });
    // 機能ごとのオン/オフ
    const feats = el('div', 'muse-helper-adv-features');
    feats.appendChild(divider());
    feats.appendChild(el('div', 'px-3 pt-3 pb-1 text-caption-1 text-text-secondary',
      '機能ごとのオン/オフ(使わない機能や、不具合の切り分けに。オフにした機能は動かなくなりますが、保存したデータは残ります)'));
    for (const [id, title, sub] of MuseHelper.FEATURES) {
      const r = switchRow('muse-helper-feature', title, sub, () => {
        const f = { ...(adv.features || {}) };
        if (f[id] === false) delete f[id]; else f[id] = false;
        saveAdvanced({ ...adv, features: f });
      });
      r.dataset.feature = id;
      feats.appendChild(r);
    }
    opts.appendChild(feats);
    opts.appendChild(divider());
    // 「開発者向け」の間隔はそのまま残す
    const keepDev = () => Object.fromEntries(MuseHelper.ADVANCED_OPTIONS.filter((o) => o.dev && adv[o.key] !== undefined).map((o) => [o.key, adv[o.key]]));
    opts.appendChild(actionRow('muse-helper-adv-reset', 'button', 'すべて既定に戻す', '', () => saveAdvanced({ on: !!adv.on, ...keepDev() })));
    wrap.appendChild(opts);
    return wrap;
  }

  function syncAdvanced(pane) {
    const sw = pane.querySelector('.muse-helper-adv-toggle');
    if (!sw) return;
    sw.setAttribute('aria-checked', String(!!adv.on));
    pane.querySelector('.muse-helper-adv-opts').style.display = adv.on ? '' : 'none';
    const cur = MuseHelper.advanced(adv);
    pane.querySelectorAll('select[data-adv]').forEach((sel) => {
      const v = String(cur[sel.dataset.adv]);
      if (sel.value !== v) sel.value = v;
    });
    const def = MuseHelper.advanced(null);
    const sub = pane.querySelector('.muse-helper-adv-reset .text-caption-1');
    const changed = MuseHelper.ADVANCED_OPTIONS.filter((o) => !o.dev && cur[o.key] !== def[o.key]).length;
    const off = Object.keys(cur.features).length;
    if (sub) sub.textContent = [changed ? `${changed} 項目を既定から変更` : '', off ? `${off} 個の機能をオフ` : ''].filter(Boolean).join('・') ||
      'すべて既定です(既定の間隔・リリース版・すべての機能がオン)';
    pane.querySelectorAll('.muse-helper-feature').forEach((r) => {
      r.setAttribute('aria-checked', String(cur.features[r.dataset.feature] !== false));
    });
    const dirty = bootFeatures != null && JSON.stringify(cur.features) !== bootFeatures;
    for (const c of ['.muse-helper-feat-reload', '.muse-helper-feat-reload-divider']) {
      const n = pane.querySelector(c);
      if (n) n.style.display = dirty ? '' : 'none';
    }
  }

  function applyDevAttr() {
    if (devMode) document.documentElement.setAttribute('data-muse-helper-dev', '1');
    else document.documentElement.removeAttribute('data-muse-helper-dev');
  }

  function syncDev(pane) {
    const sw = pane.querySelector('.muse-helper-dev-toggle');
    if (!sw) return;
    sw.setAttribute('aria-checked', String(devMode));
    for (const c of ['.muse-helper-dev-reload', '.muse-helper-dev-tools', '.muse-helper-dev-note']) pane.querySelector(c).style.display = devMode ? '' : 'none';
    // 最後の再読み込み(ボタンを押した直後の「再読み込みしています…」は残す)
    const cap = pane.querySelector('.muse-helper-dev-reload-now .text-caption-1');
    if (cap && !/しています/.test(cap.textContent)) cap.textContent = reloadText();
  }

  // ---------- 行の部品 ----------
  function row(cls) {
    return el('div', 'box-border flex min-w-0 items-center self-stretch min-h-[44px] rounded-12 px-3 ' + (cls || ''));
  }
  function texts(title, sub, subCls) {
    const t = el('div', 'min-w-0 flex-1 self-center');
    const col = el('div', 'min-h-0 min-w-0 flex flex-col gap-x-0.5 gap-y-0.5');
    col.appendChild(el('span', 'mx-0 break-words text-subheadline text-text-primary', title));
    if (sub != null) col.appendChild(el('span', 'mx-0 break-words text-caption-1 text-text-secondary ' + (subCls || ''), sub));
    t.appendChild(col);
    return t;
  }
  const divider = (cls) => el('div', 'h-px bg-black/[0.04] dark:bg-white/[0.06] mx-3' + (cls ? ' ' + cls : ''));

  // 上級者モードでオフにした機能の「一覧を開く」は出さない(押しても開けないため)。
  // オフにした機能はページを読み込み直すまで動き続けるので、今動いているか(MuseHelper.bookmarks などがあるか)で決める
  const FEATURE_ROWS = [['muse-helper-bm-open', 'bookmarks'], ['muse-helper-drafts-open', 'draftList'], ['muse-helper-summary-open', 'summary'], ['muse-helper-export-open', 'exporter'], ['muse-helper-guide-open', 'guide']];
  function syncFeatureRows(pane) {
    for (const [cls, api] of FEATURE_ROWS) {
      const show = !!MuseHelper[api];
      for (const n of pane.querySelectorAll(`.${cls}, .${cls}-divider`)) n.style.display = show ? '' : 'none';
    }
    // オフにした機能のショートカットの行(とその上の区切り線)も隠す
    for (const r of pane.querySelectorAll('[data-shortcut]')) {
      const api = MuseHelper.SHORTCUT_NEEDS[r.dataset.shortcut];
      const show = !api || !!MuseHelper[api];
      r.style.display = show ? '' : 'none';
      if (r.previousElementSibling) r.previousElementSibling.style.display = show ? '' : 'none';
    }
  }

  // ---------- リンク(GitHub のリポジトリと作者の X) ----------
  const LINKS = [
    [`https://github.com/${MuseHelper.REPO}`, 'GitHub リポジトリ', `${MuseHelper.REPO} — ソースコード・リリース・不具合の報告(Issues)`],
    ['https://x.com/katabame', '作者の X (Twitter)', '@katabame'],
  ];
  function buildLinksSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', 'リンク'));
    const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');
    LINKS.forEach(([href, title, sub], i) => {
      if (i > 0) card.appendChild(divider());
      const a = el('a', 'box-border flex min-w-0 items-center self-stretch min-h-[44px] rounded-12 px-3 hover:bg-fill-secondary-elevated');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.appendChild(texts(title, sub));
      a.appendChild(el('span', 'ps-2 text-text-secondary', '↗'));
      card.appendChild(a);
    });
    // 使い方ガイド(guide.js)。設定画面の裏の部品を指すので、設定画面を閉じてから開く
    card.appendChild(divider('muse-helper-guide-open-divider'));
    card.appendChild(actionRow('muse-helper-guide-open', 'button', '使い方ガイドを見る', '画面の部品を指しながら、主な機能を紹介します', () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      setTimeout(() => { if (MuseHelper.guide) MuseHelper.guide.open(); }, 300);
    }));
    wrap.appendChild(card);
    return wrap;
  }

  // ---------- アップデート ----------

  function buildUpdateSection() {
    const wrap = el('div', 'space-y-1.5');
    wrap.appendChild(el('h2', 'text-subheadline-emphasized text-text-secondary mb-1.5', 'アップデート'));
    const card = el('div', 'bg-fill-secondary-elevated rounded-16 p-1.5');

    const status = row();
    status.append(texts('バージョン', '', 'muse-helper-upd-checked'));
    status.firstChild.querySelector('.text-subheadline').classList.add('muse-helper-upd-status');

    const link = el('a', 'muse-helper-upd-link box-border flex min-w-0 items-center self-stretch min-h-[44px] rounded-12 px-3 hover:bg-fill-secondary-elevated');
    // 新しい版の zip をダウンロードする(同じタブで開いてもページは移動しない)
    link.appendChild(texts('ダウンロード', ''));
    const linkDivider = divider();
    linkDivider.classList.add('muse-helper-upd-link-divider');

    const btn = row('muse-helper-upd-btn hover:bg-fill-secondary-elevated');
    btn.setAttribute('role', 'button');
    btn.setAttribute('tabindex', '0');
    btn.style.cursor = 'pointer';
    btn.appendChild(texts('今すぐ確認', ''));
    const run = () => {
      if (checking) return;
      checking = true;
      syncAll(syncUpdate);
      try {
        chrome.runtime.sendMessage({ type: 'museCheckUpdate' }, (res) => {
          void chrome.runtime.lastError;
          checking = false;
          if (res) update = res;
          syncAll(syncUpdate);
        });
      } catch (e) {
        checking = false;
        syncAll(syncUpdate);
      }
    };
    btn.addEventListener('click', run);
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); run(); }
    });

    // フォルダのファイルが新しくなっていれば、再読み込みで反映する
    const reload = row('muse-helper-upd-reload hover:bg-fill-secondary-elevated');
    reload.setAttribute('role', 'button');
    reload.setAttribute('tabindex', '0');
    reload.style.cursor = 'pointer';
    reload.appendChild(texts('再読み込みして更新', 'Muse Helper を再読み込みし、muse.ai のタブを読み込み直します'));
    const doReload = () => {
      reload.querySelector('.text-subheadline').textContent = '再読み込みしています…';
      MuseHelper.reloadToUpdate();
    };
    reload.addEventListener('click', doReload);
    reload.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); doReload(); }
    });
    const reloadDivider = divider();
    reloadDivider.classList.add('muse-helper-upd-reload-divider');

    // 自動更新: 新しい版をダウンロードしてフォルダに展開し、再読み込みする(updater.html)
    const openUpdater = (t) => { try { chrome.runtime.sendMessage({ type: 'museOpenUpdater', tag: t || '' }); } catch (e) {} };
    const auto = actionRow('muse-helper-upd-auto', 'button', '更新', '', () => { const n = MuseHelper.pending(update); if (n) openUpdater(n.ref); });
    auto.querySelector('.text-subheadline').style.color = '#2a78d6';
    const autoDivider = divider();
    autoDivider.classList.add('muse-helper-upd-auto-divider');
    const folder = actionRow('muse-helper-upd-folder', 'button', '自動更新のフォルダ', '', () => openUpdater(''));
    const folderDivider = divider();
    folderDivider.classList.add('muse-helper-upd-folder-divider');

    // この版の変更点(whatsnew.js)
    const notes = actionRow('muse-helper-upd-notes', 'button', 'この版の変更点', 'GitHub のリリースノートを表示します', () => {
      if (MuseHelper.whatsNew) MuseHelper.whatsNew.show();
    });

    card.append(status, reloadDivider, reload, autoDivider, auto, linkDivider, link, divider(), btn, folderDivider, folder, divider(), notes);
    wrap.appendChild(card);
    return wrap;
  }

  function syncUpdate(pane) {
    const status = pane.querySelector('.muse-helper-upd-status');
    const checked = pane.querySelector('.muse-helper-upd-checked');
    const link = pane.querySelector('.muse-helper-upd-link');
    const linkDivider = pane.querySelector('.muse-helper-upd-link-divider');
    const btnTitle = pane.querySelector('.muse-helper-upd-btn .text-subheadline');
    if (!status) return;
    const cur = MuseHelper.version();
    const u = update;
    const has = MuseHelper.pending(u);
    const main = !!(u && u.channel === 'main');

    if (has) status.textContent = `${has.label} があります(現在 v${cur}${main ? `・${has.note}` : ''})`;
    else if (main) status.textContent = `v${cur}${u.build ? `(${u.build.slice(0, 7)})` : ''}` + (u.main ? '(開発版の最新です)' : '(確認できませんでした)');
    else if (u && u.error && !u.latest) status.textContent = `v${cur}(確認できませんでした)`;
    else if (u && u.checkedAt && !u.latest) status.textContent = `v${cur}(リリースはまだありません)`;
    else if (u && u.latest) status.textContent = `v${cur}(最新です)`;
    else status.textContent = `v${cur}(未確認)`;

    const parts = [];
    if (u && u.checkedAt) parts.push(`最終確認: ${MuseHelper.ago(Date.now() - u.checkedAt)}`);
    if (u && u.error) parts.push(`エラー: ${u.error}`);
    checked.textContent = parts.join(' ・ ') || 'まだ確認していません';

    const disk = MuseHelper.diskNewer(u);
    if (disk) status.textContent = `${MuseHelper.diskLabel(u)} に更新できます(現在 v${cur})`;
    const reload = pane.querySelector('.muse-helper-upd-reload');
    if (reload) {
      reload.style.display = disk ? '' : 'none';
      pane.querySelector('.muse-helper-upd-reload-divider').style.display = disk ? '' : 'none';
      if (disk) reload.querySelector('.text-subheadline').textContent = `再読み込みして ${MuseHelper.diskLabel(u)} に更新`;
    }
    if (has) {
      link.href = MuseHelper.zipUrl(has.ref);
      link.querySelector('.text-subheadline').textContent = `${has.label} をダウンロード(zip)`;
    }
    // フォルダから読み込んだ拡張機能なら「更新」(自動更新のフォルダが未設定なら、更新の画面で選んでもらう)。
    // zip のダウンロードは、フォルダが未設定のときも別の方法として残す(git で管理しているフォルダなど)
    const auto = !!(updater && updater.folder && MuseHelper.canPickFolder(u));
    const canAuto = MuseHelper.canPickFolder(u);
    link.style.display = has && !disk && !auto ? '' : 'none';
    linkDivider.style.display = has && !disk && !auto ? '' : 'none';
    const autoRow = pane.querySelector('.muse-helper-upd-auto');
    if (autoRow) {
      autoRow.style.display = has && !disk && canAuto ? '' : 'none';
      pane.querySelector('.muse-helper-upd-auto-divider').style.display = has && !disk && canAuto ? '' : 'none';
      if (has && canAuto) {
        autoRow.querySelector('.text-subheadline').textContent = `${has.label} に更新`;
        autoRow.querySelector('.text-caption-1').textContent = auto
          ? `ダウンロードして「${updater.folder}」に展開し、自動で再読み込みします。${has.note}`
          : '最初に Muse Helper をインストールしたフォルダを選ぶと、ダウンロード・展開・再読み込みまで自動で行います。次からはボタンを押すだけで更新できます';
      }
    }
    // 自動更新のフォルダ(フォルダから読み込んだ拡張機能のときだけ)
    const folderRow = pane.querySelector('.muse-helper-upd-folder');
    if (folderRow) {
      const show = MuseHelper.canPickFolder(u);
      folderRow.style.display = show ? '' : 'none';
      pane.querySelector('.muse-helper-upd-folder-divider').style.display = show ? '' : 'none';
      const set = !!(updater && updater.folder);
      // 未設定のときは目立たせて、設定を促す
      const folderTitle = folderRow.querySelector('.text-subheadline');
      folderTitle.textContent = set ? '自動更新のフォルダ' : '自動更新のフォルダを設定する';
      folderTitle.style.color = set ? '' : '#2a78d6';
      folderRow.querySelector('.text-caption-1').textContent = set
        ? `「${updater.folder}」に展開します(押して変更・解除)`
        : '未設定 — Muse Helper をインストールしたフォルダを一度選んでおくと、新しい版が出たときにボタン1つで更新できます(git で管理しているフォルダは除く)';
    }
    const linkSub = link.querySelector('.text-caption-1');
    if (linkSub) linkSub.textContent = (u && u.unpacked
      ? '展開して、インストールしたフォルダに上書きすると(git pull でも可)、数秒でここに「再読み込みして更新」が出ます'
      : '展開して読み込み直すと更新できます') + (has ? `。${has.note}` : '');
    btnTitle.textContent = checking ? '確認中…' : '今すぐ確認';
    // 確認の間隔(上級者モードで変えていればその値)
    const a = MuseHelper.advanced(adv), L = MuseHelper.advancedLabel;
    const btnSub = pane.querySelector('.muse-helper-upd-btn .text-caption-1');
    if (btnSub) btnSub.textContent =
      (a.releaseMin ? `新しい版は${L('releaseMin', a.releaseMin)}` : '新しい版は自動では確認せず') + '、インストールしたフォルダは' +
      (a.diskSec ? ` muse.ai を表示している間${L('diskSec', a.diskSec)}に自動で確認しています` : ' muse.ai のページを開いたときに確認しています');
  }

  function syncPane(pane) {
    syncFeatureRows(pane);
    syncDev(pane);
    syncAdvanced(pane);
    syncUpdate(pane);
    syncPace(pane);
    syncDrafts(pane);
    syncPrompts(pane);
    syncMuted(pane);
    syncPrefs(pane);
    syncBookmarks(pane);
    syncStats(pane);
    syncSnippets(pane);
    syncActivity(pane);
    syncShortcuts(pane);
    syncBackup(pane);
    pane.querySelectorAll('[role="radio"]').forEach((r) => {
      const cur = { mode: tsMode, format: tsFormat, sendkey: sendKey, width: chatWidth, scale: String(fontScale), lowconfirm: String(lowConfirm), badgepos: badgePosMode, mdinput: composerMd }[r.dataset.group];
      r.setAttribute('aria-checked', String(r.dataset.value === cur));
    });
  }

  // 表示・入力の値の設定(ラジオボタン)
  function setLayout(key, v) {
    if (key === MuseHelper.CHAT_WIDTH_KEY) chatWidth = v;
    if (key === MuseHelper.FONT_SCALE_KEY) fontScale = v;
    if (key === MuseHelper.LOW_CONFIRM_KEY) lowConfirm = v;
    if (key === MuseHelper.COMPOSER_MD_KEY) composerMd = v;
    if (key === MuseHelper.BADGE_POS_MODE_KEY) badgePosMode = v;
    syncAll(syncPane);
    try { chrome.storage.local.set({ [key]: v }); } catch (e) {}
  }

  function setFormat(v) {
    tsFormat = v === '12' ? '12' : '24';
    syncAll(syncPane);
    try { chrome.storage.local.set({ [TS_FMT_KEY]: tsFormat }); } catch (e) {}
  }

  function setMode(v) {
    tsMode = normMode(v);
    syncAll(syncPane);
    try { chrome.storage.local.set({ [TS_MODE_KEY]: tsMode }); } catch (e) {}
  }

  // ---------- 開閉 ----------
  function setOpen(s, open) {
    s.dialog.classList.toggle(OPEN, open);
    const nav = s.navList.querySelector('.' + NAV);
    if (nav) nav.setAttribute('data-active', String(open));
  }

  function inject() {
    if (!MuseHelper.alive()) return; // 切り離された古いスクリプトでは何もしない
    const s = findSettings();
    if (!s) return;
    if (!s.right.hasAttribute(RIGHT)) s.right.setAttribute(RIGHT, '');
    // タイトルバー(titlebar.js)。Muse の画面は、縦に並べる1つの枠の中に入っているので、その先頭に足す
    const frame = s.dialog.firstElementChild;
    if (frame && frame.contains(s.left) && !frame.querySelector(':scope > .muse-helper-titlebar') && getComputedStyle(frame).flexDirection === 'column') {
      frame.prepend(MuseHelper.titleBar('Muse の設定', closeSettings));
      MuseHelper.freeSettings(s.dialog);
    }
    if (!s.right.querySelector(':scope > .' + PANE)) s.right.appendChild(buildPane());

    if (!s.navList.querySelector(':scope > .' + NAV)) {
      const nav = buildNav(s.sample);
      nav.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const cur = findSettings();
        if (cur) setOpen(cur, true);
        syncAll(syncStats);
      });
      s.navList.appendChild(nav);
    }
    if (!s.navList.dataset.museHelperBound) {
      s.navList.dataset.museHelperBound = '1';
      // Muse 本来の項目が押されたら独自ページを閉じる
      s.navList.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (b && !b.classList.contains(NAV)) {
          const cur = findSettings();
          if (cur) setOpen(cur, false);
        }
      }, true);
    }
  }

  // Muse の設定画面を開いて「Muse Helper」のページを出す(コマンドパレットの「Muse Helper の設定を開く」)。
  // Muse の設定画面のショートカット(Ctrl+, / ⌘,)を送って開き、独自の項目が足されるのを待って押す
  MuseHelper.openSettings = () => new Promise((resolve) => {
    const show = () => {
      const s = findSettings();
      const nav = s && s.navList.querySelector(':scope > .' + NAV);
      if (!nav) return false;
      MuseHelper.unfold(s.dialog);
      MuseHelper.raise(s.dialog);
      nav.click();
      return true;
    };
    if (show()) return resolve(true);
    const mac = MuseHelper.ALT === '⌥';
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true }));
    const until = Date.now() + 4000;
    (function wait() {
      inject();
      if (show()) return resolve(true);
      if (Date.now() > until) return resolve(false);
      setTimeout(wait, 100);
    })();
  });

  // 自動更新の状態(usage-main.js から window.postMessage で届く)
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'muse-helper' || e.data.type !== 'usage-status') return;
    autoStatus = e.data;
    syncAll(syncPace);
  });
  try { window.postMessage({ source: 'muse-helper', type: 'usage-status-request' }, location.origin); } catch (e) {}

  // 表示・入力・ショートカット・以前の下書きの値を読み込む(partial: 変わったキーだけ)
  function applyLayoutValues(v, partial) {
    const has = (k) => !partial || k in v;
    if (has(MuseHelper.CHAT_WIDTH_KEY)) chatWidth = ['narrow', 'wide', 'full'].includes(v[MuseHelper.CHAT_WIDTH_KEY]) ? v[MuseHelper.CHAT_WIDTH_KEY] : 'default';
    if (has(MuseHelper.FONT_SCALE_KEY)) fontScale = [80, 90, 110, 125].includes(v[MuseHelper.FONT_SCALE_KEY]) ? v[MuseHelper.FONT_SCALE_KEY] : 100;
    if (has(MuseHelper.BADGE_POS_MODE_KEY)) badgePosMode = v[MuseHelper.BADGE_POS_MODE_KEY] === 'rel' ? 'rel' : 'abs';
    if (has(MuseHelper.LOW_CONFIRM_KEY)) lowConfirm = [0, 5, 20].includes(v[MuseHelper.LOW_CONFIRM_KEY]) ? v[MuseHelper.LOW_CONFIRM_KEY] : 10;
    if (has(MuseHelper.COMPOSER_MD_KEY)) composerMd = ['off', 'highlight', 'both'].includes(v[MuseHelper.COMPOSER_MD_KEY]) ? v[MuseHelper.COMPOSER_MD_KEY] : 'preview';
    if (has(MuseHelper.SHORTCUT_KEYS_KEY)) shortcutKeys = v[MuseHelper.SHORTCUT_KEYS_KEY] || {};
    if (has(MuseHelper.DRAFT_HISTORY_KEY)) draftHistory = v[MuseHelper.DRAFT_HISTORY_KEY] || {};
  }

  // ---------- 起動 ----------
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      try { inject(); } catch (e) {}
    });
  }).observe(document.documentElement, { childList: true, subtree: true });

  try {
    chrome.storage.local.get([TS_FMT_KEY, TS_MODE_KEY, MuseHelper.UPDATE_KEY, MuseHelper.USAGE_KEY, MuseHelper.HISTORY_KEY, MuseHelper.WEEKS_KEY, MuseHelper.PACE_BADGE_KEY,
      MuseHelper.DRAFTS_KEY, MuseHelper.DRAFTS_ENABLED_KEY, MuseHelper.DEV_MODE_KEY, MuseHelper.ADVANCED_KEY, MuseHelper.DEV_RELOAD_KEY, MuseHelper.SEND_KEY_KEY, MuseHelper.BOOKMARKS_KEY, MuseHelper.SNIPPETS_KEY, MuseHelper.ACTIVITY_KEY, MuseHelper.CHAT_WIDTH_KEY, MuseHelper.FONT_SCALE_KEY,
      MuseHelper.LOW_CONFIRM_KEY, MuseHelper.BADGE_POS_MODE_KEY, MuseHelper.COMPOSER_MD_KEY, MuseHelper.SHORTCUT_KEYS_KEY, MuseHelper.DRAFT_HISTORY_KEY, MuseHelper.UPDATER_KEY, MuseHelper.PROMPTS_KEY, MuseHelper.MUTED_CHATS_KEY, MuseHelper.THREAD_NAMES_KEY, ...Object.keys(prefs)], (v) => {
      mutedChats = (v && v[MuseHelper.MUTED_CHATS_KEY]) || [];
      threadNames = (v && v[MuseHelper.THREAD_NAMES_KEY]) || {};
      promptCount = ((v && v[MuseHelper.PROMPTS_KEY]) || []).length;
      applyLayoutValues(v || {});
      bookmarkCount = Object.keys((v && v[MuseHelper.BOOKMARKS_KEY]) || {}).length;
      for (const k of Object.keys(prefs)) prefs[k] = prefValue(k, v && v[k]);
      snippets = (v && Array.isArray(v[MuseHelper.SNIPPETS_KEY]) && v[MuseHelper.SNIPPETS_KEY]) || [];
      activity = (v && v[MuseHelper.ACTIVITY_KEY]) || null;
      sendKey = v && v[MuseHelper.SEND_KEY_KEY] === 'mod-enter' ? 'mod-enter' : 'enter';
      showPace = !(v && v[MuseHelper.PACE_BADGE_KEY] === false);
      draftsEnabled = !(v && v[MuseHelper.DRAFTS_ENABLED_KEY] === false);
      devMode = !!(v && v[MuseHelper.DEV_MODE_KEY]);
      applyDevAttr();
      adv = (v && v[MuseHelper.ADVANCED_KEY]) || {};
      if (bootFeatures == null) bootFeatures = JSON.stringify(MuseHelper.advanced(adv).features);
      devReload = (v && v[MuseHelper.DEV_RELOAD_KEY]) || null;
      drafts = (v && v[MuseHelper.DRAFTS_KEY]) || {};
      tsFormat = v && v[TS_FMT_KEY] === '12' ? '12' : '24';
      tsMode = normMode(v && v[TS_MODE_KEY]);
      usage = (v && v[MuseHelper.USAGE_KEY]) || null;
      history = (v && Array.isArray(v[MuseHelper.HISTORY_KEY]) && v[MuseHelper.HISTORY_KEY]) || [];
      weeks = (v && v[MuseHelper.WEEKS_KEY]) || {};
      update = (v && v[MuseHelper.UPDATE_KEY]) || null;
      updater = (v && v[MuseHelper.UPDATER_KEY]) || null;
      syncAll(syncPane);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes[TS_FMT_KEY] || changes[TS_MODE_KEY])) {
        if (changes[TS_FMT_KEY]) tsFormat = changes[TS_FMT_KEY].newValue === '12' ? '12' : '24';
        if (changes[TS_MODE_KEY]) tsMode = normMode(changes[TS_MODE_KEY].newValue);
        syncAll(syncPane);
      }
      const lk = [MuseHelper.CHAT_WIDTH_KEY, MuseHelper.FONT_SCALE_KEY, MuseHelper.LOW_CONFIRM_KEY, MuseHelper.BADGE_POS_MODE_KEY, MuseHelper.COMPOSER_MD_KEY, MuseHelper.SHORTCUT_KEYS_KEY, MuseHelper.DRAFT_HISTORY_KEY];
      if (area === 'local' && lk.some((k) => changes[k])) {
        const v = {};
        for (const k of lk) if (changes[k]) v[k] = changes[k].newValue;
        applyLayoutValues(v, true);
        syncAll(syncPane);
      }
      if (area === 'local' && (changes[MuseHelper.MUTED_CHATS_KEY] || changes[MuseHelper.THREAD_NAMES_KEY])) {
        if (changes[MuseHelper.MUTED_CHATS_KEY]) mutedChats = changes[MuseHelper.MUTED_CHATS_KEY].newValue || [];
        if (changes[MuseHelper.THREAD_NAMES_KEY]) threadNames = changes[MuseHelper.THREAD_NAMES_KEY].newValue || {};
        syncAll(syncMuted);
      }
      if (area === 'local' && changes[MuseHelper.PROMPTS_KEY]) {
        promptCount = (changes[MuseHelper.PROMPTS_KEY].newValue || []).length;
        syncAll(syncPrompts);
      }
      if (area === 'local' && changes[MuseHelper.SNIPPETS_KEY]) {
        snippets = changes[MuseHelper.SNIPPETS_KEY].newValue || [];
        syncAll(syncSnippets);
      }
      if (area === 'local' && changes[MuseHelper.ACTIVITY_KEY]) {
        activity = changes[MuseHelper.ACTIVITY_KEY].newValue || null;
        syncAll(syncActivity);
      }
      if (area === 'local' && changes[MuseHelper.BOOKMARKS_KEY]) {
        bookmarkCount = Object.keys(changes[MuseHelper.BOOKMARKS_KEY].newValue || {}).length;
        syncAll(syncBookmarks);
      }
      if (area === 'local' && (changes[MuseHelper.UPDATE_KEY] || changes[MuseHelper.UPDATER_KEY])) {
        if (changes[MuseHelper.UPDATE_KEY]) update = changes[MuseHelper.UPDATE_KEY].newValue || null;
        if (changes[MuseHelper.UPDATER_KEY]) updater = changes[MuseHelper.UPDATER_KEY].newValue || null;
        syncAll(syncUpdate);
      }
      if (area === 'local' && (changes[MuseHelper.DRAFTS_KEY] || changes[MuseHelper.DRAFTS_ENABLED_KEY])) {
        if (changes[MuseHelper.DRAFTS_KEY]) drafts = changes[MuseHelper.DRAFTS_KEY].newValue || {};
        if (changes[MuseHelper.DRAFTS_ENABLED_KEY]) draftsEnabled = changes[MuseHelper.DRAFTS_ENABLED_KEY].newValue !== false;
        syncAll(syncDrafts);
      }
      if (area === 'local' && Object.keys(prefs).some((k) => changes[k])) {
        for (const k of Object.keys(prefs)) if (changes[k]) prefs[k] = prefValue(k, changes[k].newValue);
        syncAll(syncPrefs);
      }
      if (area === 'local' && changes[MuseHelper.SEND_KEY_KEY]) {
        sendKey = changes[MuseHelper.SEND_KEY_KEY].newValue === 'mod-enter' ? 'mod-enter' : 'enter';
        syncAll(syncPane);
      }
      if (area === 'local' && changes[MuseHelper.DEV_MODE_KEY]) {
        devMode = !!changes[MuseHelper.DEV_MODE_KEY].newValue;
        applyDevAttr();
        syncAll(syncDev);
      }
      if (area === 'local' && changes[MuseHelper.DEV_RELOAD_KEY]) {
        devReload = changes[MuseHelper.DEV_RELOAD_KEY].newValue || null;
        syncAll(syncDev);
      }
      if (area === 'local' && changes[MuseHelper.ADVANCED_KEY]) {
        adv = changes[MuseHelper.ADVANCED_KEY].newValue || {};
        syncAll(syncAdvanced);
        syncAll(syncUpdate);
      }
      if (area === 'local' && changes[MuseHelper.PACE_BADGE_KEY]) {
        showPace = changes[MuseHelper.PACE_BADGE_KEY].newValue !== false;
        syncAll(syncPace);
      }
      if (area === 'local' && (changes[MuseHelper.USAGE_KEY] || changes[MuseHelper.HISTORY_KEY] || changes[MuseHelper.WEEKS_KEY])) {
        if (changes[MuseHelper.USAGE_KEY]) usage = changes[MuseHelper.USAGE_KEY].newValue || null;
        if (changes[MuseHelper.HISTORY_KEY]) history = changes[MuseHelper.HISTORY_KEY].newValue || [];
        if (changes[MuseHelper.WEEKS_KEY]) weeks = changes[MuseHelper.WEEKS_KEY].newValue || {};
        syncAll(syncPace);
      }
    });
  } catch (e) {}
  MuseHelper.everyTick(refreshPanes);
  inject();
})();
