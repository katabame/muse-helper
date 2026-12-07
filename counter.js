// チャットの入力欄(textarea)に文字数カウンターを付ける(isolated world)。
// カウンターは入力欄のカード(Muse 側の要素)の中には入れず、その外側の右上に重ねて表示する。
// 入力欄に「/」を入れたときの Muse のコマンドの候補(入力欄の真上に出る)は、カウンターが出ている間は
// カウンターの上に持ち上げる(Markdown のプレビュー(composer-markdown.js)と同じ間隔)。
MuseHelper.feature('counter', () => {
  'use strict';
  const ID = 'muse-helper-counter';

  const count = MuseHelper.charCount; // 絵文字や結合文字も1文字として数える

  let input = null, counter = null, lastValue = null, lastLayout = '';
  const LIFTED = 'data-mh-lifted'; // 持ち上げた候補の一覧の目印

  // Muse のコマンドの候補: 入力欄の外側(anchor)の子で、最初の文字が「/」で始まるもの
  const isSlashMenu = (c) => {
    if (c === counter || c.id.startsWith('muse-helper')) return false;
    const first = c.querySelector('span');
    return !!first && first.textContent.trim().startsWith('/');
  };
  function liftMenu(anchor) {
    const shown = counter && counter.parentElement === anchor && counter.style.display !== 'none';
    const gap = shown ? `${counter.offsetHeight + 12}px` : '';
    for (const c of anchor.children) {
      const want = shown && isSlashMenu(c) ? gap : '';
      if (want) {
        if (c.style.getPropertyValue('margin-bottom') !== want) c.style.setProperty('margin-bottom', want, 'important');
        c.setAttribute(LIFTED, '');
      } else if (c.hasAttribute(LIFTED)) {
        c.style.removeProperty('margin-bottom');
        c.removeAttribute(LIFTED);
      }
    }
  }
  // 候補は入力のすぐあとに出るので、外側の要素の子の変化を見て合わせる
  let watched = null;
  const mo = new MutationObserver(() => { if (watched && MuseHelper.alive()) liftMenu(watched); });
  function watch(anchor) {
    if (anchor === watched) return;
    mo.disconnect();
    watched = anchor;
    if (anchor) mo.observe(anchor, { childList: true });
  }

  function build() {
    counter = document.createElement('div');
    counter.id = ID;
    // 下のメッセージと重なっても読めるよう、入力欄と同じすりガラスの背景を付ける(Muse のクラスを流用)
    counter.className = 'text-text-secondary bg-fill-blur-thick backdrop-blur-elevation-01 rounded-full px-2 py-0.5';
    counter.style.cssText =
      'position:absolute;bottom:100%;margin-bottom:6px;z-index:1;pointer-events:none;' +
      'font:12px/1.2 ' + MuseHelper.FONT + ';font-variant-numeric:tabular-nums;white-space:nowrap;display:none;';
  }

  function update() {
    const t = MuseHelper.composerInput();
    if (!t) {
      if (counter) counter.style.display = 'none';
      input = null;
      return;
    }
    if (!counter) build();
    const { card, anchor } = MuseHelper.composerLayout(t);
    if (!anchor) return;
    if (counter.parentElement !== anchor) anchor.appendChild(counter);
    watch(anchor);

    // カードの右端に合わせる
    const ar = anchor.getBoundingClientRect(), cr = card.getBoundingClientRect();
    const layout = `${Math.round(ar.right - cr.right)}`;
    if (layout !== lastLayout) {
      counter.style.right = `${Math.max(0, ar.right - cr.right) + 16}px`;
      lastLayout = layout;
    }

    const v = t.value;
    if (t === input && v === lastValue) return liftMenu(anchor);
    input = t;
    lastValue = v;
    const n = count(v);
    counter.textContent = `${n.toLocaleString()}文字`;
    counter.title = `空白・改行を除くと ${count(v.replace(/\s/g, '')).toLocaleString()}文字`;
    counter.style.display = n ? 'block' : 'none';
    liftMenu(anchor);
  }

  // 入力時はすぐ、送信後のクリアなど入力イベントの出ない変化は定期的に反映する
  document.addEventListener('input', (e) => {
    if (e.target && e.target.tagName === 'TEXTAREA') update();
  }, true);
  MuseHelper.everyTick(update);
  update();
});
