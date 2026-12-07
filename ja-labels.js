// Muse の画面に英語のまま残っている表示を日本語で見せる(isolated world)。
// - チャットの「/status」の結果の表: 項目の名前(「Total input tokens」など)を日本語に、大きな数を「1,131,301,023」のように
//   桁区切りに、「Usage」の「on」「off」を「オン」「オフ」にする
// - Muse の設定の左の一覧と見出しの「Passwords」を「パスワード」にする
// - フィードなどの時刻(<time>)にマウスを乗せたときの「Dec 7, 2026, 10:02 PM」を「2026/12/7 22:02」にする
//   (datetime の値から作る。Muse Helper の時刻の表記が12時間なら「2026/12/7 10:02 pm」)
// - Muse の文字は書き換えず、隠して ::after で日本語を出す(M.showText)。マウスを乗せると元の英語を出す。
//   コピーや書き出しは元の文字のまま。知っている文字だけを差し替え、知らないものは英語のまま
MuseHelper.feature('ja-labels', () => {
  'use strict';
  const M = MuseHelper;
  const STATUS = {
    'Model': 'モデル',
    'Total input tokens': '入力トークン(累計)',
    'Total output tokens': '出力トークン(累計)',
    'Session input tokens': '入力トークン(このセッション)',
    'Session output tokens': '出力トークン(このセッション)',
    'Session subagent input tokens': 'サブエージェントの入力トークン(このセッション)',
    'Session subagent output tokens': 'サブエージェントの出力トークン(このセッション)',
    'Session aggregate input tokens': '入力トークン(このセッション・サブエージェント込み)',
    'Session aggregate output tokens': '出力トークン(このセッション・サブエージェント込み)',
    'Context used tokens': 'コンテキストの使用トークン',
    'Context window tokens': 'コンテキストの上限トークン',
    'Context usage': 'コンテキストの使用率',
    'Usage': '使用量の表示',
  };
  const ON_OFF = { on: 'オン', off: 'オフ' };
  const DIALOG = { Passwords: 'パスワード' };
  const EN_DATE = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4}, \d{1,2}:\d{2}\s?(AM|PM)$/;

  function put(el, ja, en) {
    M.showText(el, ja);
    if (el.title !== en) el.title = en;
  }

  // 「/status」の表: 項目の名前と値の2つの span が並んだ行が、いくつも続く
  function statusTable(root) {
    for (const s of root.querySelectorAll('span')) {
      if (s.children.length) continue;
      const en = s.textContent.trim();
      if (!STATUS[en] || !s.closest('[data-message-id]')) continue;
      const row = s.parentElement, value = s.nextElementSibling;
      if (!row || !value || row.children.length !== 2 || row.firstElementChild !== s) continue;
      put(s, STATUS[en], en);
      const v = value.textContent.trim();
      if (/^\d{4,}$/.test(v)) M.showText(value, Number(v).toLocaleString());
      else if (en === 'Usage' && ON_OFF[v]) M.showText(value, ON_OFF[v]);
    }
  }

  function dialogText(root) {
    for (const e of root.querySelectorAll('span, h1, h2, h3, p, div')) {
      if (e.children.length || M.isOwn(e)) continue;
      const en = e.textContent.trim();
      if (DIALOG[en] && e.closest('[role="dialog"]')) M.showText(e, DIALOG[en]);
    }
  }

  // Muse の英語の日時を、Muse Helper の時刻の表記(12時間 / 24時間)に合わせて出す。
  // 差し替えたものには data-mh-time を付け、表記を変えたら付け直す
  const TIME_MARK = 'data-mh-time';
  function time(t) {
    if (!t.hasAttribute(TIME_MARK) && !EN_DATE.test(t.title)) return;
    const at = Date.parse(t.getAttribute('datetime'));
    if (!Number.isFinite(at)) return;
    const label = M.fullDate(at, M.fmt12());
    if (t.title !== label) t.title = label;
    if (!t.hasAttribute(TIME_MARK)) t.setAttribute(TIME_MARK, '');
  }

  // root の中を合わせる(長い会話でも重くならないよう、変わったところだけを見る)
  function run(root) {
    const text = root.textContent || '';
    if (text.includes('Total input tokens')) statusTable(root);
    if (text.includes('Passwords')) dialogText(root);
    if (root.matches && root.matches('time[datetime][title]')) time(root);
    for (const t of root.querySelectorAll('time[datetime][title]')) time(t);
  }

  // 設定で時刻の表記を変えたとき(content.js が <html> の data-muse-ts-format を変える)
  new MutationObserver(() => {
    if (M.alive()) document.querySelectorAll(`time[${TIME_MARK}]`).forEach(time);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-muse-ts-format'] });

  new MutationObserver((records) => {
    if (!M.alive()) return;
    const roots = new Set();
    for (const r of records) {
      if (r.type === 'attributes') { if (r.target.tagName === 'TIME') time(r.target); continue; }
      const t = r.type === 'characterData' ? r.target.parentElement : r.target;
      if (t && t.nodeType === 1) roots.add(t);
    }
    for (const t of roots) if (t.isConnected) run(t);
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title'] });
  run(document.body);
});
