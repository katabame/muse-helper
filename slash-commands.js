// 入力欄に「/」を入れたときに出るスラッシュコマンドの一覧の説明を日本語で見せる(isolated world)。
// - Muse は入力欄の上に、コマンドごとに「/status」「Session」(分類)と英語の説明(「Show current session status」)を並べる。
//   「/usage 」まで入れると、サブコマンド(「/usage on」「/usage off」)を同じ形で並べる
// - 知っている英語の説明・分類だけを差し替える(知らないコマンドや、Muse が文を変えたときは英語のまま)
// - Muse の文字は書き換えず、隠して ::after で日本語を出す(M.showText)。マウスを乗せると元の英語を出す
// - コマンドの名前(/status など)と引数(on | off)は入力するものなので、そのまま
MuseHelper.feature('slash-commands', () => {
  'use strict';
  const M = MuseHelper;
  const DESC = {
    'Show current session status': '今のセッションの状態を表示',
    'Compact conversation context': '会話のコンテキストを要約して圧縮',
    'Start a fresh context on the next message': '次のメッセージから新しいコンテキストで始める',
    'Toggle usage display': '使用量の表示を切り替える',
    // 「/usage 」まで入れたときに出るサブコマンド(「/usage on」「/usage off」)
    'Enable usage display': '使用量の表示をオンにする',
    'Disable usage display': '使用量の表示をオフにする',
    'Stop the current response': '今の返信を止める',
    'Jump back to the latest transcript view': '会話の最新の表示に戻る',
    'Open the Activity panel': 'アクティビティのパネルを開く',
  };
  const CATEGORY = { Session: 'セッション', View: '表示' };
  const MARK = 'data-mh-slash'; // 差し替えた要素(説明は折り返せるようにする)

  const style = document.createElement('style');
  style.textContent = `[${MARK}="desc"]::after { white-space: normal !important; display: inline !important; }`;
  document.documentElement.appendChild(style);

  function put(el, ja, en, kind) {
    M.showText(el, ja);
    if (el.getAttribute(MARK) !== kind) el.setAttribute(MARK, kind);
    if (el.title !== en) el.title = en;
  }

  function run() {
    const root = document.querySelector('[data-hatch-composer-root]');
    if (!root) return;
    for (const s of root.querySelectorAll('span')) {
      if (s.children.length) continue;
      // 差し替えたあとも元の英語は要素の中に残っている
      const en = s.textContent.trim();
      const item = s.parentElement;
      if (DESC[en]) {
        // 項目: [div [span /名前] (span 引数) [span 分類]] [span 説明]
        const head = s.previousElementSibling;
        const name = head && head.firstElementChild;
        if (!name || !name.textContent.trim().startsWith('/')) continue;
        put(s, DESC[en], en, 'desc');
      } else if (CATEGORY[en] && item && item.lastElementChild === s) {
        const name = item.firstElementChild;
        if (!name || name === s || !name.textContent.trim().startsWith('/')) continue;
        put(s, CATEGORY[en], en, 'cat');
      }
    }
  }

  // 一覧が出たらすぐ差し替える(返信の表示中も変化が続くので、遅らせ続けず 30ms ごとにまとめる)
  let timer = 0;
  new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => { timer = 0; if (M.alive()) run(); }, 30);
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  run();
});
