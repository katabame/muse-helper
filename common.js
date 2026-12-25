// content script と service worker で共有する定数・関数(グローバル MuseHelper として公開)。
globalThis.MuseHelper = (() => {
  'use strict';
  const REPO = 'katabame/muse-helper';
  const ASSISTANT_KEY = 'museAssistantName'; // Muse のアシスタントの名前(content.js が画面から覚える)
  let assistant = '';
  let FIREFOX = false;
  try { FIREFOX = chrome.runtime.getURL('').startsWith('moz-extension:'); } catch (e) {}
  try {
    chrome.storage.local.get(ASSISTANT_KEY, (v) => { assistant = (v && v[ASSISTANT_KEY]) || ''; });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[ASSISTANT_KEY]) assistant = changes[ASSISTANT_KEY].newValue || '';
    });
  } catch (e) {}

  // "v0.4.0" / "0.4.0" を [0, 4, 0] に。数字以外の部分(-beta など)は無視する。
  function parse(v) {
    return String(v || '').replace(/^v/i, '').split(/[.+-]/).slice(0, 4).map((x) => parseInt(x, 10) || 0);
  }

  const HOUR = 3600000, DAY = 24 * HOUR, WEEK = 7 * DAY;
  const pad = (n) => String(n).padStart(2, '0');

  // 「11月24日」→ その日の 0:00(リセット時刻は画面に出ないため 0:00 と仮定)。年は base に近い方を採用。
  function resetDate(md, base) {
    const m = String(md || '').match(/(\d{1,2})月(\d{1,2})日/);
    if (!m) return null;
    const b = new Date(base);
    let d = new Date(b.getFullYear(), Number(m[1]) - 1, Number(m[2]));
    if (d - b < -180 * DAY) d = new Date(b.getFullYear() + 1, d.getMonth(), d.getDate());
    else if (d - b > 180 * DAY) d = new Date(b.getFullYear() - 1, d.getMonth(), d.getDate());
    return d;
  }

  // 使用率 used(%) の時点 at から、毎ミリ秒 rate(%) のペースが続いた場合の見込み
  function project(used, at, rate, resetAt) {
    rate = Math.max(0, rate);
    let hitAt = null;
    if (used >= 100) hitAt = at;
    else if (rate > 0 && at + (100 - used) / rate < resetAt) hitAt = at + (100 - used) / rate;
    return { perDay: rate * DAY, atReset: used + rate * (resetAt - at), hitAt };
  }

  const AVG_MIN = 6 * HOUR; // 平均ペースは週の始まりから6時間以上経ってから
  const RECENT_WINDOW = DAY; // 直近ペースは過去24時間の記録から
  const RECENT_MIN = 2 * HOUR; // 直近ペースには2時間以上離れた記録が必要

  // ---------- トークン数(1週間のトークン数から計算する) ----------
  // Muse は使用率(%)しか出さないので、プランの1週間のトークン数を掛けて数にする。
  // パワー 5億・マキシマム 30億は Muse の設定画面の「アップグレード」に書かれている値(official)。
  // 無料プランの 1億は Muse には書かれておらず、外部の報告による値
  const PLAN_TOKENS = [
    [/FREE|無料/i, 1e8, '無料プラン', false],
    [/POWER|パワー/i, 5e8, 'パワー', true],
    [/MAX|マキシマム/i, 3e9, 'マキシマム', true],
  ];
  // { total, plan, official } か null(プランが分からない)
  function weeklyTokens(state) {
    const t = state && state.tier;
    if (!t) return null;
    const s = `${t.code || ''} ${t.name || ''}`;
    for (const [re, total, plan, official] of PLAN_TOKENS) if (re.test(s)) return { total, plan, official };
    return null;
  }
  // 「7,200万」「1億」「2.5億」「8,000」
  function tokenText(n) {
    if (!Number.isFinite(n)) return '—';
    n = Math.max(0, n);
    if (n >= 1e8) return `${Number((n / 1e8).toFixed(n >= 1e9 ? 1 : 2))}億`;
    if (n >= 1e4) return `${Math.round(n / 1e4).toLocaleString()}万`;
    return Math.round(n).toLocaleString();
  }

  /**
   * 使用ペースの予測。state = { used, reset, at }, history = [{ used, at }, ...]
   * 戻り値:
   *   null(リセット日不明) / { resetPassed: true, ... } /
   *   { weekStart, resetAt, at, used, elapsed, target, diff, avg, recent }
   *   avg / recent は project() の結果に情報を足したもの、または { insufficient: '理由' }
   */
  function forecast(state, history, now) {
    if (!state || !(state.resetAt || state.reset) || !Number.isFinite(state.used)) return null;
    now = now || Date.now();
    const at = state.at || now, used = state.used;
    // 正確なリセット日時(Muse の内部データの resetsAt)があればそれを、なければ日付の 0:00 を使う
    let resetAt = state.resetAt;
    if (!resetAt) {
      const d = resetDate(state.reset, at);
      if (!d) return null;
      resetAt = d.getTime();
    }
    const weekStart = resetAt - WEEK;
    if (now >= resetAt || at >= resetAt) return { resetPassed: true, resetAt, weekStart };

    const elapsed = Math.min(1, Math.max(0, (at - weekStart) / WEEK));
    const r = { weekStart, resetAt, at, used, elapsed, exactReset: !!state.resetAt };

    // 1. 目安(週の経過割合ぶん使っている状態)との比較
    r.target = elapsed * 100;
    r.diff = used - r.target;

    // 2. 週の始まりからの平均ペース
    const sinceStart = at - weekStart;
    r.avg = sinceStart >= AVG_MIN
      ? project(used, at, used / sinceStart, resetAt)
      : { insufficient: '週の始まりから6時間経つと計算できます' };

    // 3. 直近24時間の記録からのペース(今週分・最後に値が下がった後の記録だけを使う)
    let samples = (history || [])
      .filter((s) => s && s.at >= weekStart && s.at <= at && Number.isFinite(s.used))
      .sort((a, b) => a.at - b.at);
    for (let i = samples.length - 1; i > 0; i--) {
      if (samples[i].used < samples[i - 1].used) { samples = samples.slice(i); break; }
    }
    const base = samples.find((s) => s.at >= at - RECENT_WINDOW);
    if (base && at - base.at >= RECENT_MIN) {
      r.recent = project(used, at, (used - base.used) / (at - base.at), resetAt);
      r.recent.span = at - base.at;
      r.recent.delta = used - base.used;
    } else {
      r.recent = { insufficient: '2時間以上離れた記録がたまると計算できます' };
    }
    return r;
  }

  // 予測の深刻度: 0 = 余裕, 1 = 注意(リセット時 90% 超), 2 = 上限到達の見込み
  function severity(p) {
    if (!p || p.insufficient) return -1;
    if (p.hitAt != null) return 2;
    return p.atReset > 90 ? 1 : 0;
  }

  // 日時を「11/22 14:40」または「11/22 2:40 pm」に(exact でなければ、予測なので分は10分単位に切り捨て)
  function when(t, fmt12, exact) {
    const d = new Date(t);
    const h = d.getHours(), m = pad(exact ? d.getMinutes() : Math.floor(d.getMinutes() / 10) * 10);
    const clock = fmt12 ? `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}` : `${pad(h)}:${m}`;
    return `${d.getMonth() + 1}/${d.getDate()} ${clock}`;
  }

  // 予測を短い文に: 「約85%」/「11/22 14:40ごろ上限」/「上限到達」
  function projText(p, fmt12) {
    if (!p || p.insufficient) return '—';
    if (p.hitAt != null) return p.hitAt <= p.at ? '上限到達' : `${when(p.hitAt, fmt12)}ごろ上限`;
    return `約${Math.round(Math.min(p.atReset, 999))}%`;
  }

  // ---------- 表示の共通部品 ----------
  // 日本語の字形を優先するフォント(MAIN world の timestamps.js は同じ指定を自前で持つ)
  const FONT = 'system-ui,-apple-system,"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Noto Sans CJK JP","Yu Gothic UI",Meiryo,sans-serif';
  // Muse Helper が足した要素(id・クラスが muse- で始まるもの)
  const OWN = '[id^="muse-"], [class^="muse-"], [class*=" muse-"]';
  // ノード(テキストノードも可)が Muse Helper の要素の中にあるか
  function isOwn(n) {
    const e = n && (n.nodeType === 1 ? n : n.parentElement);
    return !!(e && e.closest && e.closest(OWN));
  }
  // 要素を作る(クラスと文字は省略可)
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  // 線で描くアイコン(viewBox 24×24、色は currentColor)。size を null にすると大きさは CSS に任せる
  function icon(d, { size = 14, strokeWidth = 2 } = {}) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    if (size != null) {
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
    }
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', String(strokeWidth));
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(p);
    return svg;
  }
  const ICON_CROSS = 'M6 6l12 12M18 6L6 18';

  // ---------- チャットの入力欄(counter.js / drafts.js / sendkey.js / guard.js で共有) ----------
  // aria-label が「メッセージ」の textarea(なければ、ダイアログと Muse Helper のパネルの外の、表示中の textarea)
  function composerInput() {
    const list = [...document.querySelectorAll('textarea')].filter(
      (t) => !t.closest('[role="dialog"], [id^="muse-helper-"]') && t.getClientRects().length,
    );
    return list.find((t) => ['メッセージ', 'Message'].includes(t.getAttribute('aria-label'))) || list[0] || null;
  }
  // チャットの入力欄だけ。composerInput は見つからないときにほかの textarea を返すので、保存や記録にはこちらを使う
  function chatInput() {
    const t = composerInput();
    return t && (['メッセージ', 'Message'].includes(t.getAttribute('aria-label')) || t.closest('[data-hatch-shell-composer-layer]')) ? t : null;
  }
  // 入力欄のカード(role="button" の角丸の枠)と、独自の表示を重ねる基準(position が static でない祖先)。
  // Muse 側のカードの中には要素を入れず、基準要素の末尾に足して absolute で配置する。
  function composerLayout(t) {
    const card = t.closest('[role="button"]') || t.parentElement;
    let anchor = card.parentElement;
    const positioned = (e) => ['relative', 'absolute', 'fixed', 'sticky'].includes(getComputedStyle(e).position);
    while (anchor && anchor !== document.body && !positioned(anchor)) anchor = anchor.parentElement;
    return { card, anchor: anchor && anchor !== document.body ? anchor : null };
  }

  // 入力欄に「/」を入れたときに Muse が出す、コマンドの候補の一覧か(入力欄の外側の要素の子で、最初の文字が「/」で始まるもの)
  function isSlashMenu(c) {
    if (c.id.startsWith('muse-helper')) return false;
    const first = c.querySelector('span');
    return !!first && first.textContent.trim().startsWith('/');
  }
  // 入力欄 t で、コマンドの候補を選んでいるところか(このときの Enter は送信ではなく候補の決定なので、Muse に任せる)。
  // 一覧は消えるときの動きの間も残っているので、入力中の文字に合う候補があるかも確かめる
  const SLASH_ALIAS = { '/history': '/latest' }; // 別名で入れても、候補には元の名前だけが出るもの
  function pickingCommand(t) {
    const v = t.value.trim().toLowerCase();
    const { anchor } = v.startsWith('/') ? composerLayout(t) : {};
    const menu = anchor && [...anchor.children].find(isSlashMenu);
    if (!menu) return false;
    const names = [...menu.querySelectorAll('span')].map((s) => s.textContent.trim().toLowerCase());
    return names.some((n) => n.startsWith(v)) || Object.keys(SLASH_ALIAS).some((a) => a.startsWith(v) && names.includes(SLASH_ALIAS[a]));
  }

  // 入力欄のカードの中の、押せる送信ボタン(aria-label に「送信」「Send」を含むもの)
  function sendButton(t) {
    return [...composerLayout(t).card.querySelectorAll('button')].find(
      (b) => /送信|send/i.test(b.getAttribute('aria-label') || '') && !b.disabled && b.getAttribute('aria-disabled') !== 'true',
    ) || null;
  }
  // 送信する: 送信ボタンを押す。見つからなければ、修飾キーなしの Enter を入力欄に送って Muse 側の送信処理に任せる
  // (Muse Helper 自身のキー処理(sendkey.js / guard.js)が見分けられるよう __museHelperSynthetic を付ける)
  function send(t) {
    const btn = sendButton(t);
    if (btn) return btn.click();
    const ev = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
    ev.__museHelperSynthetic = true;
    t.dispatchEvent(ev);
  }

  // 文字数(絵文字や結合文字も1文字として数える)
  const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ja', { granularity: 'grapheme' }) : null;
  function charCount(s) {
    if (!s) return 0;
    if (!seg) return [...s].length;
    let n = 0;
    for (const _ of seg.segment(s)) n++;
    return n;
  }

  // ---------- チャットのメッセージ(会話の統計・ショートカット・ブックマークで共有) ----------
  // 時刻は timestamps.js(MAIN world)がメッセージに付けたラベルの data-iso から読む
  const OWN_IN_MESSAGE = '.muse-ts-label, .muse-date-sep, .muse-bm-btn';
  const PENDING_DRAFT = 'museHelperPendingDraft'; // 拡張機能の更新で読み込み直す前の入力欄の文章(このタブの sessionStorage)
  function isUserMessage(el) {
    const role = (el.getAttribute('data-message-role') || '').toLowerCase();
    const side = (el.getAttribute('data-message-side') || '').toLowerCase();
    return role === 'user' || side === 'right' || side === 'end';
  }
  // 表示中のメッセージ [{ el, id, user, at }](at は読めなければ null)
  function messages() {
    return [...document.querySelectorAll('[data-message-id]')].map((el) => {
      const label = el.querySelector(':scope > .muse-ts-label');
      const t = label ? Date.parse(label.dataset.iso) : NaN;
      return { el, id: el.getAttribute('data-message-id'), user: isUserMessage(el), at: Number.isFinite(t) ? t : null };
    });
  }
  // 画面から上下に 1000px より離れたメッセージの中身を、Muse は描かない。測っておいた高さの空の箱(BOX)と、読み上げや検索のための
  // 見えない文字「ユーザーメッセージ: 本文」(FAR。本文は Markdown のまま)に置き換え、近づくと元に戻す。
  // 画像やカードだけで文字のないメッセージでは、見えない文字は置かれず、箱だけになる
  const BOX = 'div > div:empty:only-child[style^="height"]'; // メッセージの要素のすぐ下から(`:scope > …`・`:has(> …)`)
  const FAR = '[data-message-search-surrogate]';
  const isBoxed = (el) => !!el.querySelector(`:scope > ${BOX}`);
  // その文字の、本文が始まる位置(「ユーザーメッセージ: 」の長さ)。ふつうの文字(テキストノード)なら 0
  const farStart = (s) => (/^[^:：]{1,40}[:：][ \u00a0]?/.exec(s) || [''])[0].length;
  const bodyStart = (n) => (n.parentElement && n.parentElement.matches(FAR) && n === n.parentElement.firstChild ? farStart(n.data) : 0);
  // 描かれていないメッセージの本文(Markdown のまま)。描かれているとき・文字のないメッセージなら null
  function farText(el) {
    const s = el.querySelector(FAR);
    return s ? s.textContent.slice(farStart(s.textContent)) : null;
  }
  // メッセージの本文の文字(テキストノード)を順にたどる。Muse のボタンの文字・隠した要素・読み上げ用の見えない文字(「自分:」など)・
  // Muse Helper の表示は除く。描かれていないメッセージでは FAR の文字を返す(本文は bodyStart から)。
  // 見るのはメッセージの中だけ(ダイアログを開いている間は、Muse が会話のまわりに aria-hidden を付けることがあるため)
  function messageWalker(el) {
    return document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        const skip = n.parentElement && n.parentElement.closest(`${OWN_IN_MESSAGE}, button, [aria-hidden="true"], .sr-only:not(${FAR})`);
        return skip && skip !== el && el.contains(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      },
    });
  }
  // Markdown の記号を外す。Muse の部品を埋め込む印 [[hatch_widget:…]]・見出し・引用・区切り線・コードの囲みの記号は消し、
  // **太字** などは中の文字、[文字](URL) は文字にする。marks: true なら、箇条書きは「・」、表の区切りは「/」で残す(1行にまとめて見せるとき)
  function plainText(md, marks = false) {
    return md
      .replace(/\[\[hatch_[\w-]+:[^\]]*\]\]/g, '') // Muse の部品(スペースのカードなど)を埋め込む印
      .replace(/^[ \t]*(```|~~~).*$/gm, '')
      .replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/gm, '') // 表の区切りの行
      .replace(/^[ \t]{0,3}([-*_])([ \t]*\1){2,}[ \t]*$/gm, '')
      .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/gm, '$1')
      .replace(/^[ \t]*(>[ \t]?)+/gm, '')
      .replace(/^[ \t]*[-*+][ \t]+(\[[ xX]\][ \t]+)?/gm, marks ? '・' : '')
      .replace(/!?\[([^\]]*)\]\((?:[^()\s]|\([^()\s]*\))+\)/g, '$1')
      .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
      .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, '$1$2')
      .replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w])/g, '$1$2')
      .replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (m, f, c) => c.trim())
      .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (m, c) => c.split('|').map((x) => x.trim()).join(marks ? ' / ' : ' '))
      .replace(/\s+/g, ' ')
      .trim();
  }
  // メッセージの本文(Muse のボタンの文字や Muse Helper の表示は除く。段落の間は空白1つ)。描かれていなければ、記号を外した元の文章。
  // lines: true なら、段落の間と本文の中の改行を改行のまま返す(空白の連続だけまとめる。描かれていなければ Markdown のまま)
  const BLOCK = 'p, li, pre, blockquote, h1, h2, h3, h4, h5, h6, td, th, div';
  function messageText(el, lines = false) {
    const far = farText(el);
    if (far != null && !lines) return plainText(far);
    const w = messageWalker(el);
    let out = far || '', block = null;
    for (let n = far == null && w.nextNode(); n; n = w.nextNode()) {
      const b = n.parentElement.closest(BLOCK);
      if (block && b !== block) out += lines ? '\n' : ' ';
      block = b;
      out += n.textContent;
    }
    if (lines) return out.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').trim();
    return out.replace(/\s+/g, ' ').trim();
  }
  // ID からメッセージの要素を探す
  function findMessage(id) {
    if (!id) return null;
    try { return document.querySelector(`[data-message-id="${CSS.escape(id)}"]`); } catch (e) { return null; }
  }
  // 要素を含む、縦にスクロールしている祖先(なければ null)
  function scrollerOf(e) {
    for (let p = e && e.parentElement; p && p !== document.body; p = p.parentElement) {
      const oy = getComputedStyle(p).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
    }
    return null;
  }
  // サイドバーの会話の行([data-testid="hatch-thread-row"])の名前。行には名前のほかに時刻(「13分」「水曜日」)も入っているので、名前の部分だけ
  function threadRowName(r) {
    const n = r && r.querySelector('p span.truncate');
    return ((n || r) ? (n || r).textContent : '').replace(/\s+/g, ' ').trim();
  }
  // 会話のページのパスか(/thread/<ID>)。トップ(/)はメインの会話で、フィード(/feed)などは会話ではない
  const isThreadPath = (p) => /^\/thread\/[^/]+$/.test(String(p || ''));
  // v0.9.5 までは時刻ごと覚えていた(「お部屋づくりWed」「メインチャット34分」)ので、表示するときは後ろの時刻を外す
  const THREAD_TIME = /\s*(\d+\s*(秒|分|時間|日|週間?|か月|ヶ月|年)|[月火水木金土日]曜日|\d{1,2}月\d{1,2}日|(Mon|Tue|Wed|Thu|Fri|Sat|Sun)|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}|\d+\s*[smhdwy]|now|たった今|昨日)$/;
  const threadDisplayName = (name) => String(name || '').replace(THREAD_TIME, '').trim() || String(name || '');
  const MAIN_CHAT = 'メインチャット'; // トップ(/)の会話。サイドバーでもこの名前
  // v1.2.5 までのブックマークは、保存したときのタブのタイトルを会話の名前にしていた。その中から使えるものだけ
  // (「Muse」や、どの会話でも同じ「チャット — ロチェ」なら空)
  function titleName(title) {
    const t = String(title || '').replace(/\s*[|\-–—]\s*Muse\s*$/i, '').trim();
    return /^(muse|(chat|チャット)(\s*[—–-].*)?)$/i.test(t) ? '' : t.slice(0, 80);
  }
  // 開いている会話の名前(分からなければ空)。タブのタイトルは、どの会話でも「チャット — ロチェ」なので使わない
  function chatName() {
    const path = location.pathname;
    if (path === '/' || path === '') return MAIN_CHAT;
    if (!isThreadPath(path)) return '';
    // 上のバーの会話名のボタン(サイドバーを閉じているとき)か、サイドバーの開いている行から
    const top = document.querySelector('[data-testid="hatch-chat-switcher-trigger"]');
    // 読み上げ用の見えない文字(「チャットとサイドチャットを開く」)は除き、見えている名前の部分だけ
    const label = top && [...top.querySelectorAll('span')].find((x) => !x.children.length && !x.closest('.sr-only') && x.textContent.trim());
    const name = label ? label.textContent.replace(/\s+/g, ' ').trim() : '';
    if (name && name !== 'チャット') return name;
    return threadRowName(document.querySelector('[data-testid="hatch-thread-row"][aria-current="page"]'));
  }
  // メッセージまでスクロールして、少しの間枠で示す。
  // なめらかなスクロールは、Muse の会話の列(下から積む)では途中で止まったりずれたりするので、既定ではすぐに移動する
  // 移動した先のまわりのメッセージの中身を Muse が描くと、高さが変わって位置がずれることがある(まだ高さを測っていないとき・
  // ウィンドウの幅を変えたあとなど)。1秒のあいだ、利用者が操作しなければ合わせ直す
  const TOUCH = ['wheel', 'touchstart', 'keydown', 'mousedown'];
  let stopAlign = null;
  function scrollToMessage(el, block = 'start', behavior = 'auto') {
    if (stopAlign) stopAlign();
    el.scrollIntoView({ block, behavior });
    if (behavior === 'auto') {
      const until = Date.now() + 1000;
      const timer = setInterval(() => { if (Date.now() < until && el.isConnected) el.scrollIntoView({ block }); else stopAlign(); }, 100);
      stopAlign = () => {
        clearInterval(timer);
        TOUCH.forEach((t) => window.removeEventListener(t, stopAlign, true));
        stopAlign = null;
      };
      TOUCH.forEach((t) => window.addEventListener(t, stopAlign, { capture: true, passive: true }));
    }
    el.classList.add('muse-helper-flash');
    clearTimeout(el.__museFlash);
    el.__museFlash = setTimeout(() => el.classList.remove('muse-helper-flash'), 1600);
  }
  // 右上に出すパネル(ブックマーク・下書きの一覧)が使用率バッジと重なるときは、バッジの下にずらす(バッジは一番上に出るため)
  function avoidBadge(panel) {
    const b = document.getElementById('muse-usage-badge');
    if (!panel || !b || !b.getClientRects().length) return;
    const br = b.getBoundingClientRect(), pr = panel.getBoundingClientRect();
    if (!(br.left < pr.right && br.right > pr.left && br.bottom > pr.top && br.top < pr.top + 40)) return;
    const top = Math.round(br.bottom + 8);
    panel.style.top = `${top}px`;
    panel.style.maxHeight = `min(70vh, 640px, calc(100vh - ${top + 16}px))`;
  }
  // 文字をクリップボードへ(使えなければ execCommand で)。コピーできたら true
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.className = 'muse-copy-md-buffer';
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    return ok;
  }
  // 画面にあるメッセージの元の文章(Markdown)を markdown-main.js(MAIN world)から受け取る。読めなければ null
  function requestMarkdown(id) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => { window.removeEventListener('message', onMsg); resolve(null); }, 2000);
      function onMsg(e) {
        const m = e.data;
        if (e.source !== window || !m || m.source !== 'muse-helper' || m.type !== 'md-response' || m.id !== id) return;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve(typeof m.text === 'string' ? m.text : null);
      }
      window.addEventListener('message', onMsg);
      window.postMessage({ source: 'muse-helper', type: 'md-request', id }, location.origin);
    });
  }
  // 入力欄の上に4秒だけ出すお知らせ
  function toast(text) {
    const t = composerInput();
    const r = t ? t.getBoundingClientRect() : { left: 16, top: innerHeight - 16 }; // 入力欄がない画面では左下
    const n = document.createElement('div');
    n.className = 'muse-helper-toast';
    n.textContent = text;
    n.style.cssText = `position:fixed;left:${Math.max(16, r.left)}px;bottom:${innerHeight - r.top + 8}px;z-index:2147483000;padding:6px 10px;` +
      'border-radius:8px;font:12px/1.4 ' + FONT + ';pointer-events:none;';
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 4000);
  }

  // ---------- Markdown の書き出し(会話の書き出しと、ブックマークのダイジェストで共有) ----------
  // 「2026/11/24 14:02」
  function mdStamp(t) {
    const d = new Date(t), h = d.getHours(), m = pad(d.getMinutes());
    const fmt12 = document.documentElement.getAttribute('data-muse-ts-format') === '12';
    const clock = fmt12 ? `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}` : `${pad(h)}:${m}`;
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${clock}`;
  }
  // 1つの発言(行の配列)。発言の区切りは見出しにしない(返信の中の見出しとぶつかるので)。区切り線と、太字の「名前 — 日時」の行にする。
  // Muse の部品を埋め込む印([[hatch_widget:…]])は短い注記にする
  function mdMessage(who, at, text) {
    const body = String(text || '').replace(/\[\[hatch_([\w-]+):[^\]]*\]\]/g, (_, kind) => `*(${/widget/.test(kind) ? 'スペースなどのカード' : 'Muse の部品'})*`).trim();
    return ['', '---', '', `**${who}**${at != null ? ` — ${mdStamp(at)}` : ''}`, '', body || '*(本文なし)*'];
  }
  // 行の配列を1つの文書にする
  const mdDocument = (lines) => lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  // Markdown のファイルとして保存する
  function saveMarkdown(file, md) {
    const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  // 時間の長さ: 「12秒」「3分20秒」「1時間5分」「2日と3時間」
  function duration(ms) {
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s}秒`;
    const m = Math.floor(s / 60);
    if (m < 60) return s % 60 ? `${m}分${s % 60}秒` : `${m}分`;
    const h = Math.floor(m / 60);
    if (h < 24) return m % 60 ? `${h}時間${m % 60}分` : `${h}時間`;
    return h % 24 ? `${Math.floor(h / 24)}日と${h % 24}時間` : `${Math.floor(h / 24)}日`;
  }
  // ---------- Muse の英語の日時を日本語で見せる(ライブラリのファイルの一覧・カード) ----------
  // Muse の英語の短い表示と同じ区切り: 1時間未満は「◯分前」、1日未満は「◯時間前」、1週間未満は曜日、それより前は日付(今年でなければ年も)
  const WEEKDAY = ['日', '月', '火', '水', '木', '金', '土'];
  function shortDate(t, now = Date.now()) {
    const d = new Date(t), diff = now - t;
    if (diff < 60 * 1000) return 'たった今';
    if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)}分前`;
    if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)}時間前`;
    if (diff < 7 * 24 * 60 * 60 * 1000) return `${WEEKDAY[d.getDay()]}曜日`;
    const md = `${d.getMonth() + 1}月${d.getDate()}日`;
    return d.getFullYear() === new Date(now).getFullYear() ? md : `${d.getFullYear()}年${md}`;
  }
  // 「2026/12/6 15:30」(fmt12 なら「2026/12/6 3:30 pm」)
  const fullDate = (t, fmt12 = false) => {
    const d = new Date(t), h = d.getHours();
    const clock = fmt12 ? `${h % 12 || 12}:${pad(d.getMinutes())} ${h < 12 ? 'am' : 'pm'}` : `${h}:${pad(d.getMinutes())}`;
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${clock}`;
  };
  // Muse(React)が管理する要素の文字は書き換えず、隠して ::after で label を出す(同じなら何もしない)
  function showText(cell, label) {
    if (cell.dataset.mhText === label) return;
    if (!cell.hasAttribute('data-mh-text')) { // 隠す前の文字の大きさと行の高さ
      const cs = getComputedStyle(cell);
      cell.style.setProperty('--mh-fs', cs.fontSize);
      cell.style.setProperty('--mh-lh', cs.lineHeight);
    }
    cell.dataset.mhText = label;
  }

  try {
    const st = document.createElement('style');
    st.textContent = `
      [data-message-id] { scroll-margin-top: 72px; scroll-margin-bottom: 24px; }
      /* 描かれていないメッセージの箱は、時刻のラベルも入れて測った高さなので、ラベルも出すと二重になる(timestamps.js の onBoxed)。
         折りたたんだ高さに切った箱(layout.js の "box")には、ラベルの分が入っていないので出す */
      [data-message-id]:not([data-muse-collapse="box"]):has(> ${BOX}) > .muse-ts-label[data-in-box] { display: none !important; }
      [data-mh-text] { font-size: 0 !important; line-height: 0 !important; }
      [data-mh-text]::after { content: attr(data-mh-text); display: inline-block; white-space: nowrap; font-size: var(--mh-fs, 12px); line-height: var(--mh-lh, normal); }
      .muse-helper-flash { outline: 2px solid #2a78d6 !important; outline-offset: 4px; border-radius: 12px; }
      html.dark .muse-helper-flash { outline-color: #3987e5 !important; }
      /* 短いお知らせ(toast)と、小さなパネル(ショートカットの一覧・送信前の確認)の色。Muse の明るい表示・暗い表示に合わせる */
      .muse-helper-toast { color: #1a1a19; background: rgba(255,255,255,.98); border: 1px solid rgba(0,0,0,.12); box-shadow: 0 4px 16px rgba(0,0,0,.16); }
      html.dark .muse-helper-toast { color: #fff; background: rgba(30,30,30,.92); border-color: rgba(255,255,255,.12); box-shadow: 0 4px 16px rgba(0,0,0,.35); }
      .muse-helper-surface { color: #1a1a19; background: #fff; border-color: rgba(0,0,0,.1); }
      html.dark .muse-helper-surface { color: #f0efec; background: #262624; border-color: rgba(255,255,255,.1); }`;
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}

  // キーボードショートカット(keys.js と設定画面で共有)。Mac では Option キー
  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const ALT = IS_MAC ? '⌥' : 'Alt+';
  // id: 設定に保存するときの名前、code: 既定のキー(KeyboardEvent.code)。キーは設定画面で変えられる(museShortcutKeys)
  const SHORTCUTS = [
    { id: 'palette', code: 'KeyK', title: 'コマンドパレットを開く/閉じる', sub: '会話・ブックマーク・定型文・下書きをまとめて探します' },
    { id: 'backChat', code: 'Comma', title: '直前の会話に戻る', sub: 'もう一度押すと元の会話に戻ります' },
    { id: 'prevChat', code: 'KeyP', title: 'サイドバーの1つ上の会話へ' },
    { id: 'nextChat', code: 'KeyN', title: 'サイドバーの1つ下の会話へ' },
    { id: 'focus', code: 'KeyI', title: '入力欄にフォーカス' },
    { id: 'latest', code: 'KeyJ', title: '最新のメッセージへ' },
    { id: 'prev', code: 'ArrowUp', title: '前のメッセージへ', sub: '入力欄に文章があるときは、入力欄の中の移動になります' },
    { id: 'next', code: 'ArrowDown', title: '次のメッセージへ', sub: '入力欄に文章があるときは、入力欄の中の移動になります' },
    { id: 'search', code: 'KeyS', title: '会話内を検索' },
    { id: 'snippet', code: 'KeyT', title: '定型文を挿入' },
    { id: 'bookmarks', code: 'KeyB', title: 'ブックマークの一覧を開く/閉じる' },
    { id: 'drafts', code: 'KeyR', title: '下書きの一覧を開く/閉じる' },
    { id: 'toc', code: 'KeyO', title: '自分の質問の目次を開く/閉じる', sub: '開いている会話の、自分が送ったメッセージの冒頭を並べます' },
    { id: 'help', code: 'Slash', title: 'ショートカットの一覧を表示' },
  ];
  // ショートカットのうち、機能ごとのオン/オフ(上級者モード)の対象の機能を使うもの: { ショートカットの id: MuseHelper の入口の名前 }。
  // その機能をオフにしているとき(入口がないとき)は、キーを奪わず、一覧や設定画面にも出さない
  const SHORTCUT_NEEDS = { backChat: 'chatNav', prevChat: 'chatNav', nextChat: 'chatNav', palette: 'palette', search: 'search', snippet: 'snippets', bookmarks: 'bookmarks', drafts: 'draftList', toc: 'toc' };
  // KeyboardEvent.code を表示用の文字に(KeyS → S、Digit1 → 1、ArrowUp → ↑)
  function keyLabel(code) {
    const named = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Slash: '/', Period: '.', Comma: ',',
      Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`',
      Enter: 'Enter', Space: 'Space', IntlRo: 'ろ', IntlYen: '¥' };
    if (named[code]) return named[code];
    let m = /^Key([A-Z])$/.exec(code) || /^Digit(\d)$/.exec(code) || /^(F\d{1,2})$/.exec(code);
    return m ? m[1] : code;
  }
  // 今のキー割り当て { id: code }(保存された割り当てで上書き)
  const shortcutCodes = (saved) => Object.fromEntries(SHORTCUTS.map((s) => [s.id, (saved && saved[s.id]) || s.code]));

  // 入力欄のカーソル位置に文字を入れる(execCommand なら元に戻す(⌘Z)が効き、input イベントで Muse 側にも伝わる)
  function insertText(t, text) {
    t.focus();
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (e) {}
    if (!ok) {
      const { selectionStart: s, selectionEnd: e, value } = t;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(t, value.slice(0, s) + text + value.slice(e));
      t.setSelectionRange(s + text.length, s + text.length);
      t.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  // 週ごとの使用率の記録に1つ足した新しい記録を返す(変わらなければ同じもの)。
  // start / end: その週の始まりとリセットの日時、used: 使用率、at: 読んだ時刻
  const WEEKS_KEEP = 26, WEEK_PTS_MAX = 400;
  function addWeekSample(weeks, start, end, used, at) {
    if (!Number.isFinite(used) || !(at >= start && at < end)) return weeks;
    const key = String(Math.round(start / 60000) * 60000);
    const w = weeks[key] || { end, used: 0, pts: [] };
    const h = Math.round(((at - start) / HOUR) * 10) / 10;
    const last = w.pts[w.pts.length - 1];
    if (last && last[1] === used) return weeks; // 同じ値は足さない(週の中の変化だけを残す)
    if (last && used < last[1]) return weeks; // 週の途中で下がる値(リセットの前後のずれ)は使わない
    const next = { end, used: Math.max(w.used, used), pts: [...w.pts, [h, used]].slice(-WEEK_PTS_MAX) };
    const all = { ...weeks, [key]: next };
    const keys = Object.keys(all).sort((a, b) => Number(a) - Number(b));
    for (const k of keys.slice(0, Math.max(0, keys.length - WEEKS_KEEP))) delete all[k];
    return all;
  }

  // 短い2音のチャイム(返信が書き終わったときの音。Web Audio で作るので音のファイルは使わない)。
  // ページを一度も操作していないと Chrome が音を止めるので、鳴らせなかったら false
  let audio = null;
  async function chime() {
    try {
      audio = audio || new AudioContext();
      if (audio.state === 'suspended') await audio.resume();
      if (audio.state !== 'running') return false;
      const t0 = audio.currentTime + 0.02;
      [[880, 0], [1318.5, 0.16]].forEach(([f, d]) => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = 'sine';
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + d);
        g.gain.exponentialRampToValueAtTime(0.18, t0 + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.45);
        o.connect(g).connect(audio.destination);
        o.start(t0 + d);
        o.stop(t0 + d + 0.5);
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  // 入力欄の見張りなど、0.4秒ごとの処理をまとめて1つのタイマーで動かす
  const tickers = [];
  function everyTick(fn) {
    tickers.push(fn);
    if (tickers.length === 1) {
      setInterval(() => {
        for (const f of tickers) { try { f(); } catch (e) {} }
      }, 400);
    }
  }

  // 画面の変化(MutationObserver)のたびに呼ぶと、変化が quiet ミリ秒止まったところで fn を1回動かす関数を作る。
  // 返信が書き込まれている間のように変化が続くときも、max ミリ秒ごとには動かす
  function settled(fn, quiet, max = 1000) {
    let timer = 0, since = 0;
    return () => {
      const now = Date.now();
      if (timer) clearTimeout(timer); else since = now;
      timer = setTimeout(() => { timer = 0; fn(); }, Math.max(0, Math.min(quiet, since + max - now)));
    };
  }

  // 日付のキー「2026-11-24」(端末の時刻で)
  const dayKey = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  // 拡張機能を再読み込み・更新すると、開いていたタブの content script は切り離され、
  // chrome.runtime の呼び出しが "Extension context invalidated" で失敗する。
  // そのため、バージョンと「拡張機能が動いているか」を確かめるための URL は、読み込み時に一度だけ取得しておく。
  let VERSION = '';
  try { VERSION = chrome.runtime.getManifest().version; } catch (e) {}
  // ページから読める拡張機能のファイル(manifest の web_accessible_resources)。
  // 拡張機能が有効な間だけ読み込める(無効化・削除すると読めない)
  let PROBE_URL = '';
  try { PROBE_URL = chrome.runtime.getURL('icons/icon16.png'); } catch (e) {}
  // 拡張機能が(切り離されたこのスクリプトとは別に)今動いているか。PROBE_URL を読めるかで確かめる
  function extensionRunning() {
    return new Promise((resolve) => {
      if (!PROBE_URL || typeof Image === 'undefined') return resolve(false);
      const img = new Image();
      const done = (ok) => { img.onload = img.onerror = null; resolve(ok); };
      img.onload = () => done(true);
      img.onerror = () => done(false);
      img.src = `${PROBE_URL}?t=${Date.now()}`;
    });
  }

  // ---------- 上級者モード: 更新・確認の間隔 ----------
  // 設定画面の「上級者向け」で変えられる間隔。上級者モードがオフのとき(と、保存された値が選択肢にないとき)は既定値。
  // always: true の項目は、上級者モードをオフにしても選んだ値のまま(既定値に戻すと、保存したデータが消えるため)。
  // dev: true の項目は「開発者向け」に出し、上級者モードのオン/オフに関係なく効く(デベロッパーモードでだけ使うため)。
  // choices: [値, 表示]。0 は「自動では確認しない」
  const ADVANCED_OPTIONS = [
    { key: 'usageMin', unit: 60000, def: 5, title: '使用率の自動取得',
      sub: 'Muse から使用率を取り直す間隔です。短くするとバッジや予測が新しくなりますが、Muse への通信が増えます(複数のタブで開いていても取得するのは1つのタブだけです)',
      choices: [[1, '1分ごと'], [2, '2分ごと'], [3, '3分ごと'], [5, '5分ごと'], [10, '10分ごと'], [15, '15分ごと'], [30, '30分ごと']] },
    { key: 'releaseMin', unit: 60000, def: 60, title: '新しい版の確認(GitHub)',
      sub: 'GitHub に新しいリリースがあるかを確認する間隔です。「確認しない」にしても、アップデートの「今すぐ確認」で確認できます',
      choices: [[15, '15分ごと'], [30, '30分ごと'], [60, '1時間ごと'], [180, '3時間ごと'], [360, '6時間ごと'], [720, '12時間ごと'], [1440, '24時間ごと'], [0, '確認しない']] },
    { key: 'channel', def: 'release', title: 'リリースチャンネル',
      sub: '「開発版」にすると、まだリリースしていない開発中のコード(GitHub の main)にも更新できます。不具合が残っていることがあります。「リリース版」に戻すと、次に新しいリリースが出たときに更新します',
      choices: [['release', 'リリース版'], ['main', '開発版(main)']] },
    { key: 'diskSec', unit: 1000, def: 1.5, title: 'インストールしたフォルダの確認',
      sub: 'フォルダを上書きしたあと「再読み込みして更新」が出るまでの間隔です(muse.ai を表示している間。通信はしません)',
      choices: [[1.5, '1.5秒ごと'], [5, '5秒ごと'], [15, '15秒ごと'], [60, '1分ごと'], [300, '5分ごと'], [0, 'ページを開いたときだけ']] },
    { key: 'promptMax', def: 200, always: true, title: '送信履歴の件数',
      sub: '送信したプロンプトを残す数です。減らすと、次に送信したときに古いものから消えます',
      choices: [[50, '50件'], [100, '100件'], [200, '200件'], [500, '500件'], [1000, '1000件']] },
    { key: 'devSec', unit: 1000, def: 1.5, dev: true, title: 'ファイルの確認の間隔',
      sub: 'ファイルの書き換えを検出して自動で再読み込みするまでの間隔です(muse.ai のタブを表示している間)',
      choices: [[0.5, '0.5秒ごと'], [1, '1秒ごと'], [1.5, '1.5秒ごと'], [3, '3秒ごと'], [5, '5秒ごと']] },
  ];
  // 機能ごとのオン/オフ(上級者モード)。[id, 名前, 説明]。id は各スクリプトが MuseHelper.feature(id, ...) で使う。
  // 保存は museAdvanced.features = { [id]: false }(オフにしたものだけ)。上級者モードがオフのときはすべてオン。
  // 使用率・時刻・設定画面など、ほかの機能の土台になっているものは含めない
  const FEATURES = [
    ['counter', '文字数カウンター', '入力欄の右上の文字数'],
    ['draftlist', '下書きの一覧', 'すべての会話の下書きの一覧(下書きの自動保存は「下書き」でオン/オフできます)'],
    ['bookmarks', 'ブックマーク', 'メッセージとフィードの記事の☆ボタン・一覧・サイドバーの件数'],
    ['snippets', '定型文の挿入', '定型文の一覧(登録した定型文は残ります)'],
    ['prompts', '送信履歴', '送信したプロンプトの記録と、入力欄が空のときの ↑ での呼び出し(残した履歴は消えません)'],
    ['search', '会話内の検索', '検索バー'],
    ['activity', '利用の記録と返信の通知', '送ったメッセージ・届いた返信を数え、相手が返信を書き終わったら通知します'],
    ['guard', '送信前の確認', '残りが少ないときに送信の前に確認します'],
    ['layout', '表示の調整', '本文の幅・文字の大きさ・折りたたみ・ボタンを隠す・アシスタントの位置・時刻の表記の変換と日本語化'],
    ['sidebar-pin', 'サイドバーの固定', '会話の一覧のピンのボタン'],
    ['minimap', 'ミニマップ', '会話の右端の、メッセージの位置を示す帯'],
    ['copy-markdown', 'Markdownとしてコピー', 'メッセージのメニューの項目'],
    ['composer-markdown', '入力中の Markdown', '入力欄の上のプレビューと、入力欄の中の色付け'],
    ['own-markdown', '自分のメッセージの Markdown 表示', '自分のメッセージの見出し・箇条書き・太字・コードなどを、書式を付けて表示します'],
    ['reactions', 'リアクションの説明', 'リアクションの絵文字の日本語の名前'],
    ['whatsnew', '更新後の変更点の表示', '新しい版にしたあと、最初に開いたときに変更点を表示します'],
    ['guide', '使い方ガイド', '初めて使うときに、画面の部品を指しながら主な機能を紹介します'],
    ['chatnav', '会話の切り替え', '直前の会話に戻る(Alt+,)・サイドバーの上 / 下の会話へ(Alt+P / Alt+N)'],
    ['export', '会話の書き出し', '開いている会話を Markdown のファイルにします'],
    ['summary', '週次サマリー', '1週間の使用率と利用の記録を画像にします'],
    ['palette', 'コマンドパレット', '会話・ブックマーク・定型文・下書きをまとめて探す入力欄(Alt+K)'],
    ['library-dates', 'ライブラリの日時', 'スペース・ドキュメント・画像などのカードの日時を日本語で表示します'],
    ['files-sort', 'ファイルの一覧', 'ライブラリのファイルの一覧の見出しを押して並べ替えます。最終変更日とタイプを日本語で表示します'],
    ['slash-commands', 'スラッシュコマンドの説明', '入力欄に「/」を入れたときに出るコマンドの一覧にある説明を日本語で表示します'],
    ['search-dates', 'Muse の検索の日付', 'Muse の検索(Ctrl+K)の結果の「Nov 25」のような日付を日本語で表示します'],
    ['ja-labels', 'そのほかの英語の表示', '「/status」の結果の表・設定の「Passwords」・フィードの日時を日本語で表示します'],
    ['quote', '引用して返信', 'メッセージの一部を選ぶと「引用」ボタンを出し、押すと入力欄に引用の形で入れます'],
    ['toc', '自分の質問の目次', '開いている会話の、自分が送ったメッセージの冒頭を並べたパネル(Alt+O)'],
    ['more-bottom', '「その他」ボタンの位置', 'メッセージの「その他」ボタンを、吹き出しの下の端にそろえる'],
    ['muse-dialogs', 'Muse のダイアログの移動', '「キーボードショートカット」「アプリをダウンロード」「問題を報告」を、動かしたり折りたたんだりできるようにする'],
    ['dock-buttons', '左のアイコンの列のボタン', 'ライブラリの下の、コマンドパレット・ブックマーク・下書き・目次を開くボタン'],
  ];
  // 保存された設定 { on, usageMin, ..., features } から、実際に使う値 { usageMin, ..., features } を返す
  function advanced(v) {
    const r = {};
    for (const o of ADVANCED_OPTIONS) {
      const x = v && (v.on || o.dev || o.always) ? v[o.key] : undefined;
      r[o.key] = o.choices.some(([c]) => c === x) ? x : o.def;
    }
    r.features = {};
    const f = v && v.on && v.features && typeof v.features === 'object' ? v.features : {};
    for (const [id] of FEATURES) if (f[id] === false) r.features[id] = false;
    return r;
  }
  // 機能 id がオンなら fn を動かす(設定を読んでから。オフの機能は、ページを読み込み直すまで動かない)
  function feature(id, fn) {
    let ran = false;
    const run = () => { if (!ran) { ran = true; fn(); } };
    try {
      chrome.storage.local.get('museAdvanced', (v) => {
        if (chrome.runtime.lastError) return run();
        if (advanced(v && v.museAdvanced).features[id] === false) return;
        run();
      });
    } catch (e) {
      run();
    }
  }
  // 値の表示(「5分ごと」など)
  const advancedLabel = (key, v) => {
    const o = ADVANCED_OPTIONS.find((x) => x.key === key);
    const c = o && o.choices.find(([x]) => x === v);
    return c ? c[1] : '';
  };

  // 更新先の指定(ref)は、リリースのタグ(v1.0.6)か、main のコミット ID(40桁)
  const isCommit = (ref) => /^[0-9a-f]{40}$/.test(ref || '');
  const refLabel = (ref) => (isCommit(ref) ? `開発版 ${ref.slice(0, 7)}` : ref);

  return {
    REPO, isCommit, refLabel,
    // { channel, latest, url, etag, main, checkedAt, error, disk, unpacked, build, rebuilt }
    // disk: フォルダのファイルのバージョン / build: フォルダのファイルのコミット ID(分からなければ空)/
    // rebuilt: バージョンは同じでも、フォルダのファイルが動いているものと別のコミットになった /
    // main: { sha, etag, base, ahead } 開発版の最新のコミットと、入っているもの(base)より何コミット新しいか
    UPDATE_KEY: 'museUpdate',
    USAGE_KEY: 'museUsageBadge', // { label, used, reset, extra, at }
    PACE_BADGE_KEY: 'museShowPaceInBadge', // false ならオーバーレイに使用ペースの行を出さない(既定は表示)
    DRAFTS_KEY: 'museDrafts', // { [チャットのパス]: { text, at } }
    DRAFTS_ENABLED_KEY: 'museDraftsEnabled', // false なら下書きを自動保存しない(既定は保存)
    DRAFT_KEEP: 30 * DAY,
    SEND_KEY_KEY: 'museSendKey', // 'enter'(Enter で送信・既定)| 'mod-enter'(Ctrl/⌘+Enter で送信)
    DATE_SEP_KEY: 'museDateSep', // false なら日付の区切り線を出さない(既定は表示)
    RESP_TIME_KEY: 'museRespTime', // false なら応答時間を出さない(既定は表示)
    BADGE_COMPACT_KEY: 'museBadgeCompact', // true ならバッジを縮小表示
    BADGE_POS_MODE_KEY: 'museBadgePosMode', // 'abs'(左上からのピクセル・既定)| 'rel'(ウィンドウの大きさに対する割合) バッジの位置の保存方法
    NOTIFY_KEY: 'museNotify', // false なら使用率の通知を出さない(既定は通知)
    NOTIFIED_KEY: 'museNotified', // 通知済みの ID(同じ週に同じ通知を繰り返さない)
    NOTIFY_LOW: 20, // 残りがこの % 以下になったら通知
    DEV_MODE_KEY: 'museDevMode', // true なら設定画面に開発者向けツールを出し、Console に museHelper を公開
    ADVANCED_KEY: 'museAdvanced', // { on, usageMin, releaseMin, channel, diskSec, promptMax, devSec, features } 上級者モード(on のときだけ間隔・チャンネルの変更と機能のオフが効く。devSec は常に)
    DEV_RELOAD_KEY: 'museDevReload', // { at, by: 'auto' | 'manual' } 最後に拡張機能を再読み込みした時刻(設定画面の「開発者向け」に出す)
    ADVANCED_OPTIONS, advanced, advancedLabel, FEATURES, feature,
    WHATS_NEW_KEY: 'museWhatsNew', // { from, to } 新しい版にしたあと、まだ見ていない変更点(background.js が更新時に設定し、whatsnew.js が閉じたら消す)
    USAGE_INTERVAL_ATTR: 'data-muse-helper-usage-interval', // 使用率の自動取得の間隔(ミリ秒)を usage-main.js(MAIN world)へ伝える属性
    HISTORY_KEY: 'museUsageHistory', // [{ used, at }, ...] 使用率の記録(直近ペースの計算用)
    RETIRED_KEYS: ['museTokenMeasure'], // 消した機能のデータ(トークン数の実測)。バックアップに入れず、background.js が起動のたびに消す
    WEEKS_KEY: 'museUsageWeeks', // { [週の始まり(ms)]: { end, used, pts: [[週の始まりからの時間(h), 使用率]] } } 週ごとの使用率(最大26週。content.js が記録)
    BOOKMARKS_KEY: 'museBookmarks', // { [メッセージID]: { path, title, text, at, user, savedAt } }。フィードの記事は { [feed:記事の ID]: { kind: 'feed', unit, path: '/feed', headline, text, at, savedAt } }
    FEED_IMG_PREFIX: 'museFeedImg:', // + 記事の ID: { icon, images: [data URL] } ブックマークしたフィードの記事の画像(縮小したもの)
    SHORTCUTS_KEY: 'museShortcuts', // false ならキーボードショートカットを使わない(既定は使う)
    RESET_NOTIFY_KEY: 'museNotifyReset', // false ならリセットの通知を出さない(既定は通知)
    SUMMARY_PROMPT_KEY: 'museSummaryPrompt', // false なら、リセットのあとに先週の週次サマリーを勧めない(既定は勧める)
    SUMMARY_PROMPTED_KEY: 'museSummaryPrompted', // 先週のサマリーを勧めて閉じた週の区切り(リセット日時。同じ週に繰り返さない)
    REPLY_NOTIFY_KEY: 'museNotifyReply', // false なら返信の通知を出さない(既定は通知)
    MUTED_CHATS_KEY: 'museMutedChats', // [会話のパス] 返信の通知を出さない会話
    REPLY_PREVIEW_KEY: 'museNotifyReplyPreview', // true なら返信の通知に本文の冒頭を出す(既定は出さない)
    REPLY_SOUND_KEY: 'museReplySound', // true なら相手の返信が書き終わったときに音を鳴らす(既定は鳴らさない。activity.js)
    SNIPPETS_KEY: 'museSnippets', // [{ id, title, text }] 定型文
    PROMPTS_KEY: 'musePromptHistory', // [{ text, at, chatPath }] 送信したプロンプト(新しい順。バックアップには入れない)
    PROMPTS_ENABLED_KEY: 'musePromptHistoryOn', // false なら送信したプロンプトを記録しない(既定は記録)
    SHORTCUT_KEYS_KEY: 'museShortcutKeys', // { [ショートカットの id]: KeyboardEvent.code } 変更したキー
    DRAFT_HISTORY_KEY: 'museDraftHistory', // { [チャットのパス]: [{ text, at }] } 以前の下書き(新しい順、最大5件)
    LOW_CONFIRM_KEY: 'museLowConfirm', // 残りがこの % 以下なら送信前に確認する(0 でオフ。既定 10)
    CHAT_WIDTH_KEY: 'museChatWidth', // 'narrow' | 'default' | 'wide' | 'full' 本文の幅
    FONT_SCALE_KEY: 'museFontScale', // 80 | 90 | 100 | 110 | 125 本文の文字の大きさ(%)
    COLLAPSE_KEY: 'museCollapse', // true なら長いメッセージを折りたたむ(既定はオフ)
    HIDE_INVITE_KEY: 'museHideInvite', // true なら右上の「招待」ボタンを隠す(既定は表示)
    ASSISTANT_LEFT_KEY: 'museAssistantLeft', // true なら画面上部の中央のアシスタント(アイコンと名前)を左上の「チャット」ボタンの下に出す(既定は中央)
    MINIMAP_KEY: 'museMinimap', // false なら会話の右端にミニマップを出さない(既定は出す)
    COMPOSER_MD_KEY: 'museComposerMarkdown', // 入力中の Markdown の見え方 'preview'(既定)| 'highlight' | 'both' | 'off'(composer-markdown.js)
    BADGE_TOKENS_KEY: 'museBadgeTokens', // false ならバッジの1行目に残りのトークン数を出さない(既定は出す)
    OWN_MARKDOWN_KEY: 'museOwnMarkdown', // false なら自分のメッセージを Markdown として表示しない(既定は表示する。own-markdown.js)
    MORE_BOTTOM_KEY: 'museMoreBottom', // false ならメッセージの「その他」ボタンを Muse のまま上下の中央に出す(既定は下にそろえる。more-button.js)
    HIDE_APP_DOWNLOAD_KEY: 'museHideAppDownload', // true なら左下の「Museアプリをダウンロード」ボタンを隠す(既定は表示)
    BOOKMARK_SORT_KEY: 'museBookmarkSort', // 'chat'(会話ごと)| 'added'(追加した順)
    // 左のアイコンの列の Muse Helper のボタンを出すか(false で隠す。既定は出す。dock.js)
    DOCK_PALETTE_KEY: 'museDockPalette',
    DOCK_BOOKMARKS_KEY: 'museDockBookmarks',
    DOCK_DRAFTS_KEY: 'museDockDrafts',
    DOCK_TOC_KEY: 'museDockToc',
    SIDEBAR_PIN_KEY: 'museSidebarPin', // true ならチャットのサイドバー(会話の一覧)を開いたままにする(sidebar-pin.js)
    SIDEBAR_BADGE_KEY: 'museSidebarBadge', // false ならサイドバーの会話にブックマーク数を出さない(既定は出す)
    BOOKMARK_AUTOLOAD_KEY: 'museBookmarkAutoLoad', // false なら読み込まれていないブックマークへ移動するとき過去のメッセージを自動で読み込まない(既定は読み込む)
    GUIDE_SEEN_KEY: 'museGuideSeen', // { at, version } 使い方ガイドを見終わった(スキップした)
    PALETTE_RECENT_KEY: 'musePaletteRecent', // { [候補の種類:ID]: 選んだ時刻 } コマンドパレットで最近選んだもの(新しい30件)
    THREAD_NAMES_KEY: 'museThreadNames', // { [会話のパス]: サイドバーでの名前 } 開いたときに覚える(★の表示用)
    ACTIVITY_KEY: 'museActivity', // { days: { 'YYYY-MM-DD': { sent, recv, sentChars, recvChars } }, ids: [...] } 利用の記録
    API_LATEST: `https://api.github.com/repos/${REPO}/releases/latest`,
    API_REPO: `https://api.github.com/repos/${REPO}`,
    API_RELEASES: `https://api.github.com/repos/${REPO}/releases?per_page=30`,
    // その版の zip(Releases の「Source code (zip)」と同じもの)。変更点は更新後に whatsnew.js が表示するので、リリースページを経由しない
    // 自動更新(updater.html)が取りに行く zip(codeload は CORS がないので、拡張機能のページから host_permissions で読む)
    codeloadUrl: (ref) => `https://codeload.github.com/${REPO}/zip/${isCommit(ref) ? ref : `refs/tags/${encodeURIComponent(ref)}`}`,
    FILES_SORT_KEY: 'museFilesSort', // { key: 'name' | 'type' | 'mtime' | 'size', dir: 'asc' | 'desc' } ライブラリのファイルの一覧の並べ方(null なら Muse の並び)
    UPDATER_KEY: 'museUpdater', // { folder: フォルダ名, at } 自動更新で展開するフォルダを選んであるか(フォルダそのものは updater.html の IndexedDB)
    zipUrl: (ref) => `https://github.com/${REPO}/archive/${isCommit(ref) ? ref : `refs/tags/${encodeURIComponent(ref)}`}.zip`,

    version: () => VERSION,

    // 拡張機能との接続が生きているか(false なら chrome.* API は使えない)
    alive() {
      try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; }
    },

    FIREFOX,
    // フォルダを選んで自動更新できるか(フォルダから読み込んだ拡張機能のとき。Firefox にはフォルダを選ぶ showDirectoryPicker がない)
    canPickFolder: (u) => !!(u && u.unpacked && !FIREFOX),
    // フォルダのファイルが今動いているものより新しいか(再読み込みすれば反映できる)
    diskNewer(u) {
      return !!(u && u.unpacked && u.disk && (u.rebuilt || this.isNewer(u.disk, this.version())));
    },
    // フォルダのファイルの表示(「v1.0.6」。バージョンが同じなら「v1.0.5(abc1234)」)
    diskLabel: (u) => `v${u.disk}` + (u.disk === VERSION && u.build ? `(${u.build.slice(0, 7)})` : ''),
    // 選んでいるリリースチャンネルの新しい版 { ref, label, note }。なければ null
    pending(u) {
      if (!u) return null;
      if (u.channel === 'main') {
        const m = u.main;
        return m && m.ahead > 0 && m.sha !== u.build ? { ref: m.sha, label: refLabel(m.sha), note: `${m.ahead}件の新しいコミット` } : null;
      }
      return u.latest && this.isNewer(u.latest, VERSION) ? { ref: u.latest, label: u.latest, note: '変更点は更新後に表示します' } : null;
    },
    // 別の会話へ再読み込みせずに移動する(nav-main.js(MAIN world)に Next.js の画面の切り替えを頼む)。
    // 1秒以内に返事がなければ失敗(false)
    navigate(path) {
      return new Promise((resolve) => {
        const reqId = Math.random().toString(36).slice(2);
        const done = (ok) => { window.removeEventListener('message', onMsg); clearTimeout(timer); resolve(ok); };
        const onMsg = (e) => {
          const m = e.data;
          if (e.source === window && m && m.source === 'muse-helper' && m.type === 'navigate-result' && m.id === reqId) done(!!m.ok);
        };
        const timer = setTimeout(() => done(false), 1000);
        window.addEventListener('message', onMsg);
        window.postMessage({ source: 'muse-helper', type: 'navigate', id: reqId, path }, location.origin);
      });
    },

    // 読み込み直す前に、入力欄の文章をこのタブの sessionStorage に預ける(読み込み直したあと drafts.js が戻す)。
    // 預けられなかったら false
    stashComposer() {
      try {
        const t = composerInput();
        if (t && t.value && t.value.trim()) {
          sessionStorage.setItem(PENDING_DRAFT, JSON.stringify({ path: location.pathname, text: t.value, at: Date.now() }));
        }
        return true;
      } catch (e) {
        return false;
      }
    },
    // 再読み込みして更新する。
    // 拡張機能が再読み込みされると、このタブも含めて開いている muse.ai のタブは content.js の orphanCheck が
    // 入力中の文章を預けて読み込み直す(新しい版が動き始めてから)
    reloadToUpdate() {
      try { chrome.runtime.sendMessage({ type: 'museReloadSelf' }); } catch (e) {}
    },
    extensionRunning,

    // tag が current より新しいか
    isNewer(tag, current) {
      const a = parse(tag), b = parse(current);
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const d = (a[i] || 0) - (b[i] || 0);
        if (d) return d > 0;
      }
      return false;
    },

    HOUR, DAY, WEEK,
    resetDate, forecast, severity, when, projText,
    composerInput, chatInput, composerLayout, isSlashMenu, pickingCommand, charCount,
    PENDING_DRAFT, BOX, FAR, isBoxed, bodyStart, farText, plainText, isUserMessage, messages, messageWalker, messageText, scrollToMessage, copyText, avoidBadge, requestMarkdown, mdStamp, mdMessage, mdDocument, saveMarkdown, toast, duration, ALT, SHORTCUTS, SHORTCUT_NEEDS, keyLabel, shortcutCodes, insertText, dayKey, OWN_IN_MESSAGE,
    shortDate, fullDate, showText, weeklyTokens, tokenText, chime, addWeekSample,
    FONT, OWN, isOwn, el, icon, ICON_CROSS, sendButton, send, findMessage, scrollerOf, MAIN_CHAT, titleName, chatName, threadRowName, threadDisplayName, isThreadPath, everyTick, settled,
    SEVERITY_COLOR: ['#16a34a', '#d97706', '#dc2626'], // 設定画面(明暗どちらでも読める濃さ)
    fmt12: () => document.documentElement.getAttribute('data-muse-ts-format') === '12',
    signed(n, digits = 0) {
      const v = Number(n.toFixed(digits));
      return (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(digits);
    },

    // リセットまでの残り時間: 「あと3日」「あと14時間」「あと25分」
    until(ms) {
      if (ms <= 0) return '済';
      const m = Math.floor(ms / 60000);
      if (m < 60) return `あと${m}分`;
      const h = Math.floor(m / 60);
      return h < 24 ? `あと${h}時間` : `あと${Math.floor(h / 24)}日`;
    },

    ASSISTANT_KEY,
    // アシスタントの名前(まだ分からなければ空)
    assistantName: () => assistant,
    // 表示用: アシスタントの名前、分からなければ「相手」
    otherName: () => assistant || '相手',

    ago(ms) {
      const m = Math.floor(ms / 60000);
      if (m < 1) return 'たった今';
      if (m < 60) return `${m}分前`;
      const h = Math.floor(m / 60);
      return h < 24 ? `${h}時間前` : `${Math.floor(h / 24)}日前`;
    },
  };
})();

// ---------- 更新の前後のバックアップ ----------
// 更新の直前に、設定とデータ(バックアップの対象のキー)を museUpdateBackup に写しておき、
// 更新のあと(background.js の onInstalled)に今の中身と比べる。
// - 更新でなくなったキーは、自動でバックアップから戻す
// - 中身が変わったキーは museUpdateRestore に残し、restore.js が「更新前に戻す」かを聞く
//   (使用率の記録や下書きのように、更新の間にも正しく変わりうるキーは、変わっても聞かない)
// 自動更新(updater.html)では、インストールしたフォルダにも muse-helper-backup.json を書く。
// 拡張機能を削除して入れ直すと chrome.storage は消えるが、同じフォルダのファイルは残るので、入れ直したあとに戻せる
(() => {
  const M = globalThis.MuseHelper;
  const UPDATE_BACKUP_KEY = 'museUpdateBackup'; // { from: 更新前の版, at, data, file?: true(フォルダのファイルから読んだ), reload?: true(下の snapshotForUpdate) }
  const UPDATE_RESTORE_KEY = 'museUpdateRestore'; // { from, to, at, restored: [キー], changed: [キー], install?: true }
  const BACKUP_FILE = 'muse-helper-backup.json';
  // バックアップ(ファイルへの書き出し・更新前の写し)に入れないキー(その環境だけの状態や、一時的な記録)
  const BACKUP_SKIP = [M.UPDATE_KEY, M.NOTIFIED_KEY, M.SUMMARY_PROMPTED_KEY, M.DEV_RELOAD_KEY, M.WHATS_NEW_KEY, M.UPDATER_KEY,
    M.PROMPTS_KEY, // 送った文章がそのまま入るので、ファイルに出さない
    UPDATE_BACKUP_KEY, UPDATE_RESTORE_KEY, ...M.RETIRED_KEYS];
  const backupKey = (k) => /^muse/.test(k) && !BACKUP_SKIP.includes(k);
  // 更新の間にも正しく変わりうるキー(中身が変わっても「更新前に戻す」かを聞かない。なくなったときは戻す)
  const VOLATILE = [M.USAGE_KEY, M.HISTORY_KEY, M.WEEKS_KEY, M.ACTIVITY_KEY, M.DRAFTS_KEY, M.DRAFT_HISTORY_KEY, M.PALETTE_RECENT_KEY,
    M.THREAD_NAMES_KEY, M.GUIDE_SEEN_KEY];
  // 利用者に見せる名前(ないキーは「そのほかの設定」にまとめる)
  const LABELS = {
    [M.DRAFTS_KEY]: '下書き', [M.DRAFT_HISTORY_KEY]: '以前の下書き', [M.BOOKMARKS_KEY]: 'ブックマーク', [M.SNIPPETS_KEY]: '定型文',
    [M.ACTIVITY_KEY]: '利用の記録', [M.HISTORY_KEY]: '使用率の記録', [M.WEEKS_KEY]: '週ごとの使用率', [M.USAGE_KEY]: '使用率', [M.SHORTCUT_KEYS_KEY]: 'ショートカットのキー',
    [M.MUTED_CHATS_KEY]: '通知をミュートした会話', [M.ADVANCED_KEY]: '上級者モードの設定', [M.THREAD_NAMES_KEY]: '会話の名前', [M.PALETTE_RECENT_KEY]: 'コマンドパレットの履歴',
  };
  // 「ブックマーク・定型文・そのほかの設定 3項目」のように
  function describeKeys(keys) {
    const names = [];
    let other = 0, feedImg = false;
    for (const k of keys) { if (LABELS[k]) names.push(LABELS[k]); else if (k.startsWith(M.FEED_IMG_PREFIX)) feedImg = true; else other++; }
    if (feedImg) names.push('フィードのブックマークの画像');
    if (other) names.push(`そのほかの設定 ${other}項目`);
    return names.join('・');
  }
  const pick = (all) => {
    const data = {};
    for (const k of Object.keys(all || {})) if (backupKey(k)) data[k] = all[k];
    return data;
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // 更新の直前に呼ぶ。from は今動いている版。
  // reload: 更新のための再読み込みの直前。開発版のようにバージョンが同じ更新でも、再読み込みのあとに比べる
  async function snapshotForUpdate(reload) {
    const all = await chrome.storage.local.get(null);
    const data = pick(all);
    await chrome.storage.local.set({ [UPDATE_BACKUP_KEY]: { from: M.version(), at: Date.now(), data, ...(reload ? { reload: true } : {}) } });
    return data;
  }

  // バックアップ(data)と今の中身(all)を比べる。{ missing: なくなったキー, changed: 中身が変わったキー(変わりうるキーを除く) }
  function compareBackup(data, all) {
    const missing = [], changed = [];
    for (const k of Object.keys(data || {})) {
      if (!backupKey(k)) continue;
      if (!(k in (all || {}))) missing.push(k);
      else if (!VOLATILE.includes(k) && !same(data[k], all[k])) changed.push(k);
    }
    return { missing, changed };
  }

  // 更新のあと(onInstalled の reason が 'update')に呼ぶ。prev は更新前の版、cur は今の版
  async function checkAfterUpdate(prev, cur) {
    const snap = (await chrome.storage.local.get(UPDATE_BACKUP_KEY))[UPDATE_BACKUP_KEY];
    if (!prev || !snap || snap.from !== prev || !snap.data) return null; // 更新の前に写せていない
    if (!M.isNewer(cur, prev) && !(cur === prev && snap.reload)) return null; // 更新ではない再読み込み(デベロッパーモード)では比べない
    if (snap.reload) { // 比べるのは一度だけ
      const { reload, ...rest } = snap;
      await chrome.storage.local.set({ [UPDATE_BACKUP_KEY]: rest });
    }
    const all = await chrome.storage.local.get(null);
    const { missing, changed } = compareBackup(snap.data, all);
    if (missing.length) {
      const back = {};
      for (const k of missing) back[k] = snap.data[k];
      await chrome.storage.local.set(back);
    }
    const result = { from: prev, to: cur, at: Date.now(), restored: missing, changed };
    if (missing.length || changed.length) await chrome.storage.local.set({ [UPDATE_RESTORE_KEY]: result });
    return result;
  }

  // 新しくインストールしたとき(onInstalled の reason が 'install')に呼ぶ。
  // フォルダに muse-helper-backup.json があり、まだ設定やデータがほとんどなければ、戻すかを聞けるようにする
  async function checkAfterInstall() {
    let j = null;
    try {
      const r = await fetch(chrome.runtime.getURL(BACKUP_FILE), { cache: 'no-store' });
      if (r.ok) j = await r.json();
    } catch (e) { return null; }
    if (!j || j.app !== 'muse-helper' || !j.data || typeof j.data !== 'object') return null;
    const data = pick(j.data);
    if (!Object.keys(data).length) return null;
    const at = Date.parse(j.exportedAt) || Date.now();
    await chrome.storage.local.set({
      [UPDATE_BACKUP_KEY]: { from: j.version || '', at, data, file: true },
      [UPDATE_RESTORE_KEY]: { from: j.version || '', to: M.version(), at, restored: [], changed: Object.keys(data), install: true },
    });
    return data;
  }

  // ファイルに書き出す形(設定画面の「ファイルに書き出す」と同じ)
  const backupJson = (data) => JSON.stringify({ app: 'muse-helper', version: M.version(), exportedAt: new Date().toISOString(), data }, null, 2);

  Object.assign(M, {
    UPDATE_BACKUP_KEY, UPDATE_RESTORE_KEY, BACKUP_FILE, backupKey, describeKeys,
    snapshotForUpdate, compareBackup, checkAfterUpdate, checkAfterInstall, backupJson, pickBackup: pick,
  });
})();
