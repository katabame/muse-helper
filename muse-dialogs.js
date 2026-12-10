// Muse のいくつかのダイアログにも、Muse の設定画面と同じタイトルバーを付ける(isolated world)。
// - 対象: 「キーボードショートカット」(Ctrl+/)・「アプリをダウンロード」・「問題を報告」(左下の「その他」のメニューから開くもの)
// - タイトルバー(titlebar.js)で、ドラッグで動かす・折りたたむ・閉じるができる。外を押しても閉じず、開いたまま後ろのチャットを使える
// - Muse の見出しの行(名前と × ボタン)はタイトルバーと重なるので隠す。タイトルバーの × は、隠した Muse の × を押す
// - ダイアログは、Muse の data-pel-impression(表示の記録用の名前)で見分ける
MuseHelper.feature('muse-dialogs', () => {
  'use strict';
  const M = MuseHelper;
  const BAR = 'muse-helper-titlebar';
  const HEAD = 'data-mh-dialog-head'; // 隠した Muse の見出しの行
  const KINDS = ['keyboard_shortcuts_dialog_impression', 'mobile_app_upsell_dialog_impression', 'bug_report_dialog_impression'];
  const TARGET = KINDS.map((k) => `[data-pel-impression="${k}"], :has([data-pel-impression="${k}"])`).join(', ');

  const style = document.createElement('style');
  // 見出しの行を隠すと本文がタイトルバーにくっつくので、ほかのウィンドウと同じように間をあける
  style.textContent = `[${HEAD}] { display: none !important; } [${HEAD}] + * { padding-top: 16px !important; }`;
  document.documentElement.appendChild(style);

  function attach(dialog) {
    const surface = dialog.querySelector(':scope > [data-slot="dialog-surface"]');
    if (!surface || surface.querySelector(`:scope > .${BAR}`) || getComputedStyle(surface).flexDirection !== 'column') return;
    const head = surface.querySelector(':scope > :has([data-slot="dialog-header"])');
    if (!head) return;
    // 名前は見出しだけ(見出しの行には、画面読み上げ用の説明も入っている)
    const label = document.getElementById(dialog.getAttribute('aria-labelledby') || '');
    const title = (label || head.querySelector('[data-slot="dialog-header"]')).textContent.trim();
    const close = () => {
      const x = head.querySelector('button');
      if (x) x.click();
    };
    head.setAttribute(HEAD, '');
    surface.prepend(M.titleBar(title, close, false)); // Esc は Muse が扱う
    M.freeDialog(dialog);
  }

  function scan() {
    for (const d of document.querySelectorAll('body > [role="dialog"][data-state="open"]')) {
      if (d.matches(TARGET)) attach(d);
    }
  }
  let timer = 0;
  new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => { timer = 0; if (M.alive()) scan(); }, 50);
  }).observe(document.body, { childList: true, subtree: true });
  scan();
});
