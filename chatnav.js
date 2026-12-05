// 会話の切り替え(isolated world)。
// - 直前の会話に戻る(Alt+,): このタブで開いた会話の「今」と「1つ前」を覚えておき(sessionStorage)、1つ前の会話へ移動する。
//   もう一度押すと元の会話に戻る(Alt+Tab のように行き来できる)
// - サイドバーの上 / 下の会話へ(Alt+P / Alt+N): サイドバーの会話の行の並びで、開いている会話の1つ上 / 下の会話を開く(端では反対の端へ)。
//   サイドバーを閉じていて行が画面にないときは、上のバーの会話名のボタンで一覧を開いてから行を押す(行を押すと Muse が一覧を閉じる)。
//   移動しなかったときは、開いた一覧を閉じる
// - 移動は Muse(Next.js)の画面の切り替えで行う(使えなければ読み込み直して移動する)
MuseHelper.feature('chatnav', () => {
  'use strict';
  const M = MuseHelper;
  const KEY = 'museHelperChatHistory'; // sessionStorage: { cur, prev }(タブごと)
  const ROW = '[data-testid="hatch-thread-row"]';
  const TRIGGER = '[data-testid="hatch-chat-switcher-trigger"]';

  const isChat = (p) => p === '/' || M.isThreadPath(p);
  function read() {
    try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }
  function write(v) {
    try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {}
  }

  // 開いている会話が変わったら、前の会話を「1つ前」にする
  function track() {
    if (!M.alive()) return;
    const p = location.pathname;
    if (!isChat(p)) return;
    const h = read();
    if (h.cur === p) return;
    write({ cur: p, prev: h.cur || h.prev || null });
  }
  track();
  M.everyTick(track);

  function go(path) {
    M.navigate(path).then((ok) => { if (!ok) location.assign(path); });
  }

  // 直前の会話に戻る
  const backPath = () => {
    const h = read();
    return h.prev && h.prev !== location.pathname ? h.prev : null;
  };
  function back() {
    const p = backPath();
    if (p) go(p); else toast('戻れる会話がまだありません(このタブで別の会話を開くと使えます)');
  }

  // サイドバーの上(dir = -1)/ 下(dir = 1)の会話へ
  let stepping = false;
  async function step(dir) {
    if (stepping) return;
    stepping = true;
    let opened = false;
    try {
      let rows = [...document.querySelectorAll(ROW)];
      if (!rows.length) {
        const t = document.querySelector(TRIGGER);
        if (!t) return toast('会話の一覧を開けませんでした');
        t.click();
        opened = true;
        for (let i = 0; i < 20 && !rows.length; i++) {
          await new Promise((r) => setTimeout(r, 75));
          rows = [...document.querySelectorAll(ROW)];
        }
        if (!rows.length) return toast('会話の一覧を開けませんでした');
      }
      const cur = rows.findIndex((r) => r.getAttribute('aria-current') === 'page');
      const to = cur < 0 ? (dir > 0 ? 0 : rows.length - 1) : (cur + dir + rows.length) % rows.length;
      if (to === cur || !rows[to]) return;
      rows[to].click();
      opened = false; // 行を押すと Muse が一覧を閉じる
    } finally {
      // 移動しなかったときは、開いた一覧を閉じる
      if (opened) { const t = document.querySelector(TRIGGER); if (t && document.querySelector(ROW)) t.click(); }
      stepping = false;
    }
  }

  // 短いお知らせ(画面の下の中央)
  function toast(text) {
    const n = document.createElement('div');
    n.className = 'muse-helper-toast'; // 色は common.js(明るい表示・暗い表示)
    n.textContent = text;
    n.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:2147483000;padding:6px 12px;' +
      `border-radius:8px;font:13px/1.4 ${M.FONT};pointer-events:none;`;
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 2500);
  }

  M.chatNav = { back, canBack: () => !!backPath(), prev: () => step(-1), next: () => step(1) };
});
