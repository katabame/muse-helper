// 入力欄で書いている Markdown の見え方(isolated world)。設定の「入力中の Markdown」(museComposerMarkdown)で選ぶ:
//   'preview'(既定): 書式を使っているときだけ、入力欄の上に仕上がり(送ったあとの自分のメッセージと同じ描き方)を出す
//   'highlight': 入力欄の中の記号を薄く、太字・見出し・リンク・コードなどに色を付ける(記号は残したまま)
//   'both': 両方 / 'off': どちらも出さない
// - 送る文章(入力欄の値)は変えない
// - 色付けは、入力欄(textarea)の文字を透明にして(-webkit-text-fill-color。カーソルは見えたまま)、同じ位置・同じ字形で
//   色付きの文字を重ねる(押したり選んだりは下の入力欄に届く)。文字の幅が変わると位置がずれるので、太字・等幅・斜体は使わない
//   (描き方は markdown-render.js の highlight)。日本語の変換中は重ねるのをやめ、入力欄の文字をそのまま見せる
// - どちらも、Muse の入力欄のカードの中には要素を入れず、カードの外側(composerLayout の基準要素)に absolute で置く
MuseHelper.feature('composer-markdown', () => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.COMPOSER_MD_KEY;
  const PREVIEW = 'muse-helper-md-preview';
  const MIRROR = 'muse-helper-md-mirror';
  const ON = 'data-mh-md-hl'; // 色付け中の入力欄の目印(文字を透明にする)
  let mode = 'preview';
  let composing = false;

  const style = document.createElement('style');
  style.textContent = `
    textarea[${ON}] { -webkit-text-fill-color: transparent !important; }
    #${MIRROR} { position: absolute; pointer-events: none; overflow: hidden; box-sizing: border-box; margin: 0; border: 0;
      white-space: pre-wrap; overflow-wrap: break-word; z-index: 2; background: none; }
    #${PREVIEW} { position: absolute; bottom: 100%; z-index: 3; box-sizing: border-box; overflow: auto; pointer-events: auto;
      max-height: min(40vh, 360px); padding: 8px 14px 12px; border-radius: 16px; font-size: 15px; line-height: 1.55;
      border: 1px solid rgba(0,0,0,.08); box-shadow: 0 4px 16px rgba(0,0,0,.1); }
    html.dark #${PREVIEW} { border-color: rgba(255,255,255,.1); box-shadow: 0 4px 16px rgba(0,0,0,.35); }
    #${PREVIEW} .muse-helper-md-preview-label { font-size: 11px; line-height: 1.6; opacity: .6; margin-bottom: 2px; user-select: none; }`;
  document.documentElement.appendChild(style);

  const wantPreview = () => mode === 'preview' || mode === 'both';
  const wantHighlight = () => mode === 'highlight' || mode === 'both';

  // ---------- プレビュー ----------
  let preview = null, previewSrc = null;
  function buildPreview() {
    preview = document.createElement('div');
    preview.id = PREVIEW;
    preview.className = 'text-text-primary bg-fill-blur-thick backdrop-blur-elevation-01';
    preview.setAttribute('aria-label', 'Markdown のプレビュー');
    preview.style.fontFamily = M.FONT;
    const label = document.createElement('div');
    label.className = 'muse-helper-md-preview-label';
    label.textContent = 'プレビュー';
    preview.append(label, document.createElement('div')); // 2つ目に、描いた Markdown(M.markdown.container)を入れる
  }
  function hidePreview() {
    if (preview) preview.style.display = 'none';
  }
  function updatePreview(t, card, anchor) {
    if (!wantPreview() || !t.value.trim()) return hidePreview();
    if (!preview) buildPreview();
    if (preview.parentElement !== anchor) anchor.appendChild(preview);
    const src = t.value;
    if (src !== previewSrc) {
      previewSrc = src;
      let frag = null;
      try { frag = M.markdown.render(src); } catch (e) { frag = null; }
      if (!frag) { preview.lastElementChild.replaceChildren(); return hidePreview(); }
      preview.lastElementChild.replaceWith(M.markdown.container(frag)); // Muse の返信と同じ形・クラス(markdown-render.js)
    } else if (!preview.lastElementChild.childNodes.length) return hidePreview();
    // カードの幅に合わせ、文字数カウンター(counter.js。カードの右上の外側)が出ていれば、その上に置く
    const ar = anchor.getBoundingClientRect(), cr = card.getBoundingClientRect();
    preview.style.left = `${cr.left - ar.left - anchor.clientLeft}px`;
    preview.style.width = `${cr.width}px`;
    const counter = document.getElementById('muse-helper-counter');
    const gap = counter && counter.parentElement === anchor && counter.style.display !== 'none' ? counter.offsetHeight + 12 : 8;
    preview.style.marginBottom = `${gap}px`;
    preview.style.display = 'block';
  }

  // ---------- 色付け ----------
  let mirror = null, mirrorSrc = null, mirrorFor = null;
  const COPY = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontFeatureSettings', 'fontVariant', 'fontKerning',
    'lineHeight', 'letterSpacing', 'wordSpacing', 'textTransform', 'textIndent', 'textAlign', 'tabSize', 'direction',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'wordBreak', 'overflowWrap', 'whiteSpace', 'color'];
  function stopHighlight() {
    if (mirror) mirror.style.display = 'none';
    if (mirrorFor) mirrorFor.removeAttribute(ON);
    document.querySelectorAll(`textarea[${ON}]`).forEach((t) => t.removeAttribute(ON));
    mirrorFor = null;
  }
  function updateHighlight(t, anchor) {
    if (!wantHighlight() || composing || !t.value) return stopHighlight();
    if (!mirror) {
      mirror = document.createElement('div');
      mirror.id = MIRROR;
      mirror.className = M.markdown.HL;
      mirror.setAttribute('aria-hidden', 'true');
    }
    if (mirror.parentElement !== anchor) anchor.appendChild(mirror);
    if (mirrorFor && mirrorFor !== t) mirrorFor.removeAttribute(ON);
    const src = t.value;
    if (src !== mirrorSrc || mirrorFor !== t) {
      mirrorSrc = src;
      let r = null;
      try { r = M.markdown.highlight(src); } catch (e) { r = null; }
      if (!r || !r.used || r.frag.textContent !== src) { mirror.replaceChildren(); return stopHighlight(); }
      mirror.replaceChildren(r.frag, ' '); // 最後の空の行も高さを持つように
    } else if (!mirror.childNodes.length) return stopHighlight();
    // 入力欄の文字の領域(枠の内側)にぴったり重ねる。字形と折り返しは入力欄の計算後の値を写す
    const cs = getComputedStyle(t);
    for (const k of COPY) if (mirror.style[k] !== cs[k]) mirror.style[k] = cs[k];
    const ar = anchor.getBoundingClientRect(), tr = t.getBoundingClientRect();
    mirror.style.left = `${tr.left - ar.left - anchor.clientLeft + t.clientLeft}px`;
    mirror.style.top = `${tr.top - ar.top - anchor.clientTop + t.clientTop}px`;
    mirror.style.width = `${t.clientWidth}px`;
    mirror.style.height = `${t.clientHeight}px`;
    mirror.style.display = 'block';
    mirror.scrollTop = t.scrollTop;
    mirror.scrollLeft = t.scrollLeft;
    mirrorFor = t;
    if (!t.hasAttribute(ON)) t.setAttribute(ON, '');
  }

  // ---------- まとめて合わせる ----------
  function update() {
    const t = M.chatInput();
    const layout = t && M.composerLayout(t);
    if (!t || !layout.anchor || mode === 'off') { hidePreview(); stopHighlight(); return; }
    updatePreview(t, layout.card, layout.anchor);
    updateHighlight(t, layout.anchor);
  }

  document.addEventListener('input', (e) => { if (e.target && e.target.tagName === 'TEXTAREA') update(); }, true);
  document.addEventListener('compositionstart', (e) => {
    if (e.target && e.target.tagName === 'TEXTAREA') { composing = true; stopHighlight(); }
  }, true);
  document.addEventListener('compositionend', (e) => {
    if (e.target && e.target.tagName === 'TEXTAREA') { composing = false; update(); }
  }, true);
  // 入力欄の中のスクロールに合わせる(scroll は伝わらないので capture で受ける)
  document.addEventListener('scroll', (e) => {
    if (mirror && e.target === mirrorFor) { mirror.scrollTop = mirrorFor.scrollTop; mirror.scrollLeft = mirrorFor.scrollLeft; }
  }, true);
  window.addEventListener('resize', update);
  const ro = new ResizeObserver(() => update());
  let observed = null;
  // 送信で空になったときなど、入力イベントの出ない変化と、入力欄の入れ替わりは定期的に反映する
  M.everyTick(() => {
    if (!M.alive()) return;
    const t = M.chatInput();
    if (t !== observed) {
      if (observed) ro.unobserve(observed);
      observed = t;
      if (t) ro.observe(t);
    }
    update();
  });

  const norm = (v) => (['off', 'preview', 'highlight', 'both'].includes(v) ? v : 'preview');
  try {
    chrome.storage.local.get(KEY, (v) => { mode = norm(v && v[KEY]); update(); });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[KEY]) { mode = norm(changes[KEY].newValue); previewSrc = mirrorSrc = null; update(); }
    });
  } catch (e) {}
});
