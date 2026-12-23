// 新しいメッセージの見張り(isolated world)。
// - 利用の記録: 自分が送ったメッセージ・届いた返信を日ごとに数える(museActivity。送信は時間帯ごとにも)
// - 返信の通知: タブを見ていない間に相手の返信が書き終わったら、Chrome の通知で知らせる
// - 返信の音: 設定でオンにすると、相手の返信が書き終わったときに短い音を鳴らす(タブを見ているときも。ミュートした会話では鳴らさない)
//   (会話ごとにミュートできる。コマンドパレットで切り替え、設定画面で一覧と解除)
//
// 「新しいメッセージ」は、このタブで初めて見えたメッセージのうち、送信時刻が直近(5分以内)のもの。
// 会話を切り替えたときや、過去のメッセージを読み込んだときに出てくる古いメッセージは数えない。
// 相手の返信は少しずつ書き足されるので、本文が数秒変わらなくなったら書き終わったとみなす。
MuseHelper.feature('activity', () => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.ACTIVITY_KEY;
  const RECENT = 5 * 60 * 1000;
  const SETTLE_USER = 1000; // 自分のメッセージ: 本文がこの時間変わらなければ確定
  const SETTLE_REPLY = 4000; // 相手の返信: 書き終わったとみなすまでの時間
  const GIVE_UP = 10 * 60 * 1000; // これより長く書き続けていても確定させる
  const MEDIA = ':is(img, video, audio, canvas, iframe):not(button *)'; // ボタンの中の小さなアイコンは除く
  const CARD = '[data-message-has-presentation="true"]';
  const KEEP_DAYS = 400;
  const KEEP_IDS = 300;

  const seen = new Set();
  const pending = new Map(); // id → { user, prevUser, text, mark(書き終わったかを見る文字), changedAt, since }
  let baselined = false;
  let settleTimer = 0;
  let replyNotify = true;
  let replyPreview = false;
  let replySound = false;
  let muted = []; // 返信の通知をミュートした会話のパス

  function scan() {
    if (!M.alive()) return;
    const list = M.messages();
    if (!baselined) {
      // 読み込み時にすでにあるメッセージは数えない
      list.forEach((m) => seen.add(m.id));
      baselined = true;
      return;
    }
    list.forEach((m, i) => {
      if (seen.has(m.id) || m.at == null) return; // 時刻のラベルが付くまで待つ
      seen.add(m.id);
      if (Date.now() - m.at > RECENT) return;
      pending.set(m.id, { user: m.user, prevUser: !!(list[i - 1] && list[i - 1].user), text: '', mark: '', changedAt: Date.now(), since: Date.now() });
    });
    if (!pending.size) return;
    // タブが5分以上裏にあると、Chrome は setInterval を1分に1回に間引く。通知が遅れないように、画面が変わるたびに、
    // 本文の変化を確かめて、書き終わりを見るタイマーを掛け直す
    tick();
    clearTimeout(settleTimer);
    settleTimer = setTimeout(tick, SETTLE_REPLY + 100);
  }

  function tick() {
    if (!pending.size || !M.alive()) return;
    const now = Date.now();
    for (const [id, p] of pending) {
      const el = M.findMessage(id);
      if (!el) { pending.delete(id); continue; } // 会話を切り替えたなど
      const text = M.messageText(el);
      // 本文のない返信(Muse のカードだけ・画像や動画だけ)でも、書き終わりを待ち続けないようにする。タブが裏にあると中身は描かれないので、
      // Muse がメッセージの要素に付ける印(CARD)も見る
      const mark = text || M.farText(el) || (el.matches(CARD) || el.querySelector(MEDIA) ? 'media' : '');
      if (mark !== p.mark) { p.mark = mark; p.text = text; p.changedAt = now; }
      const settle = p.user ? SETTLE_USER : SETTLE_REPLY;
      if ((p.mark && now - p.changedAt >= settle) || now - p.since >= GIVE_UP) {
        pending.delete(id);
        done(id, p);
      }
    }
  }

  function done(id, p) {
    record(id, p);
    if (!p.user && p.prevUser) {
      notifyReply(id, p);
      if (replySound && !muted.includes(location.pathname)) M.chime();
    }
  }

  // ---------- 利用の記録 ----------
  let queue = Promise.resolve(); // 書き込みを順番に
  function record(id, p) {
    queue = queue.then(() => new Promise((resolve) => {
      try {
        chrome.storage.local.get(KEY, (v) => {
          const a = (v && v[KEY]) || {};
          const days = a.days || {};
          const ids = a.ids || [];
          // 同じ会話を複数のタブで開いていても二重に数えない
          if (ids.includes(id)) return resolve();
          const k = M.dayKey(Date.now());
          const d = days[k] || { sent: 0, recv: 0, sentChars: 0, recvChars: 0 };
          const chars = M.charCount(p.text.replace(/\s+/g, ''));
          if (p.user) {
            d.sent++;
            d.sentChars += chars;
            // 時間帯ごとの送信数(曜日と時間帯の表のため)
            const h = String(new Date().getHours());
            d.hours = d.hours || {};
            d.hours[h] = (d.hours[h] || 0) + 1;
          } else { d.recv++; d.recvChars += chars; }
          days[k] = d;
          const keys = Object.keys(days).sort();
          for (const old of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete days[old];
          chrome.storage.local.set({ [KEY]: { days, ids: ids.concat(id).slice(-KEEP_IDS) } }, () => resolve());
        });
      } catch (e) { resolve(); }
    }));
  }

  // ---------- 返信の通知 ----------
  function notifyReply(id, p) {
    if (!replyNotify || muted.includes(location.pathname)) return;
    if (document.visibilityState === 'visible' && document.hasFocus()) return; // 見ているなら通知しない
    const chat = M.chatName();
    const head = p.text.length > 80 ? `${p.text.slice(0, 80)}…` : p.text;
    try {
      chrome.runtime.sendMessage({
        type: 'museNotify', id: `reply:${id}`, pref: M.REPLY_NOTIFY_KEY, focusTab: true,
        title: M.assistantName() ? `${M.assistantName()}から返信が届きました` : '返信が届きました',
        message: replyPreview && head ? head : `${chat ? `「${chat}」に` : ''}返信が届きました。クリックすると開きます。`,
      }, () => void chrome.runtime.lastError);
    } catch (e) {}
  }

  // 開いている会話の返信の通知をミュートする / 解除する
  async function toggleMute() {
    const path = location.pathname;
    const v = await chrome.storage.local.get(M.MUTED_CHATS_KEY);
    const list = v[M.MUTED_CHATS_KEY] || [];
    const on = !list.includes(path);
    await chrome.storage.local.set({ [M.MUTED_CHATS_KEY]: on ? [...list, path] : list.filter((p) => p !== path) });
    M.toast(on ? 'この会話の返信の通知をミュートしました' : 'この会話の返信の通知のミュートを解除しました');
  }

  // ---------- 起動 ----------
  new MutationObserver(M.settled(scan, 300))
    .observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributeFilter: ['data-message-has-presentation'] });
  setInterval(tick, 1000);
  // 時刻のラベル(timestamps.js)が付くのを待ってから、今あるメッセージを記録対象外にする
  setTimeout(scan, 1500);

  try {
    chrome.storage.local.get([M.REPLY_NOTIFY_KEY, M.REPLY_PREVIEW_KEY, M.REPLY_SOUND_KEY, M.MUTED_CHATS_KEY], (v) => {
      muted = (v && v[M.MUTED_CHATS_KEY]) || [];
      replyNotify = !(v && v[M.REPLY_NOTIFY_KEY] === false);
      replyPreview = !!(v && v[M.REPLY_PREVIEW_KEY]);
      replySound = !!(v && v[M.REPLY_SOUND_KEY]);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[M.MUTED_CHATS_KEY]) muted = changes[M.MUTED_CHATS_KEY].newValue || [];
      if (changes[M.REPLY_NOTIFY_KEY]) replyNotify = changes[M.REPLY_NOTIFY_KEY].newValue !== false;
      if (changes[M.REPLY_PREVIEW_KEY]) replyPreview = !!changes[M.REPLY_PREVIEW_KEY].newValue;
      if (changes[M.REPLY_SOUND_KEY]) replySound = !!changes[M.REPLY_SOUND_KEY].newValue;
    });
  } catch (e) {}

  // コマンドパレット(palette.js)から使う。scan・tick・pendingCount は調査・テスト用
  M.activity = { isMuted: (path) => muted.includes(path), toggleMute, scan, tick, pendingCount: () => pending.size };
});
