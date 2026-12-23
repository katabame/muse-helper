// 自分のメッセージを Markdown として表示する(isolated world)。
// - Muse は自分のメッセージを、送った文章のまま(書式なし・改行はそのまま)の <p> で出す。その文章を Markdown として読み、
//   見出し・箇条書き・番号付きリスト・引用・コード・表・太字・斜体・打ち消し線・リンクを付けた要素(.muse-helper-md。Muse の返信と
//   同じ形・クラスで組み、Muse の CSS で描かせる)を <p> の後ろに足し、
//   元の <p> は隠す(Muse の要素の文字は書き換えない。隠した <p> には aria-hidden を付け、検索などは表示している方を読む)
// - 書式が1つもない文章(URL だけのものを含む)は、何もしない(Muse の表示のまま)
// - 描き方(Markdown を要素にする部分と見た目)は markdown-render.js(入力欄のプレビューと共通)
// - 設定の「自分のメッセージを Markdown で表示」(museOwnMarkdown)でオフにでき、オフにすると元の表示に戻す
MuseHelper.feature('own-markdown', () => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.OWN_MARKDOWN_KEY;
  const OWN_BOX = 'muse-helper-md-own'; // 入力欄のプレビュー(composer-markdown.js)の .muse-helper-md と分ける
  const SRC = 'data-mh-md-src'; // 隠した元の <p> の目印
  let enabled = true;

  const style = document.createElement('style');
  style.textContent = `[${SRC}] { display: none !important; }`;
  document.documentElement.appendChild(style);
  const render = M.markdown.render; // 描き方は markdown-render.js

  // ---------- 自分のメッセージに当てる ----------
  function restore(p) {
    if (p.__mhMd) { p.__mhMd.remove(); p.__mhMd = null; }
    p.__mhMdSrc = undefined;
    if (p.hasAttribute(SRC)) { p.removeAttribute(SRC); p.removeAttribute('aria-hidden'); }
  }

  function run() {
    // 元の <p> がなくなった・入れ替わった表示を消す(メッセージの編集など)
    for (const box of document.querySelectorAll(`.${OWN_BOX}`)) {
      const p = box.__mhSrcP;
      if (!enabled || !p || !p.isConnected || p.nextElementSibling !== box || p.__mhMd !== box) {
        if (p && p.__mhMd === box) restore(p); else box.remove();
      }
    }
    if (!enabled) {
      document.querySelectorAll(`[${SRC}]`).forEach(restore);
      return;
    }
    for (const msg of document.querySelectorAll('[data-message-id]')) if (M.isUserMessage(msg)) apply(msg);
  }
  function apply(msg) {
    for (const p of msg.querySelectorAll('.hatch-chat-groupable-bubble > p')) {
      const src = p.textContent;
      if (p.__mhMdSrc === src && (p.__mhMd ? p.__mhMd.isConnected : true)) continue;
      restore(p);
      p.__mhMdSrc = src;
      let frag = null;
      try { frag = render(src); } catch (e) { frag = null; }
      if (!frag) continue; // 書式がない: Muse の表示のまま
      const box = M.markdown.container(frag, { own: true }); // Muse の返信と同じ形・クラス(markdown-render.js)
      box.classList.add(OWN_BOX);
      box.__mhSrcP = p;
      p.__mhMd = box;
      p.setAttribute(SRC, '');
      p.setAttribute('aria-hidden', 'true'); // 検索・本文の読み取り(M.messageText)は表示している方を読む
      p.after(box);
    }
  }

  // 画面から離れていて空の箱(M.BOX)になっていたメッセージの中身を、Muse が描き直したか
  const redrawn = (m) => m.removedNodes.length && m.target.parentElement && m.target.parentElement.hasAttribute('data-message-id')
    && [...m.removedNodes].some((n) => n.nodeType === 1 && n.matches('div:empty[style^="height"]'));
  const later = M.settled(() => { if (M.alive()) run(); }, 120, 600);
  new MutationObserver((list) => {
    // 描き直されたメッセージには、落ち着くのを待たずに描画の前に当てる(記号のままの文章が一瞬見えたり、高さが変わって位置がずれたりしないように)
    if (enabled && M.alive()) for (const m of list) if (redrawn(m) && M.isUserMessage(m.target.parentElement)) apply(m.target.parentElement);
    later();
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  try {
    chrome.storage.local.get(KEY, (v) => {
      enabled = !(v && v[KEY] === false);
      run();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[KEY]) {
        enabled = changes[KEY].newValue !== false;
        run();
      }
    });
  } catch (e) {
    run();
  }
});
