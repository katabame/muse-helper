// 送信したプロンプトの履歴(isolated world)。
// - 記録: 送信の操作(Enter・送信ボタン)のときの文章を控え、入力欄が空になったら(= 送られたら)musePromptHistory に残す。
//   全部の会話で1つの履歴(新しい順)。同じ文章を送り直したら、増やさずに先頭へ移す
// - 呼び出し: 入力欄が空のときの ↑ で直前に送った文章、続けて ↑ でさらに前、↓ で戻る。
//   呼び出した文章を書き換えたり、カーソルを動かしたりしたら、↑↓ はふつうのカーソル移動に戻る
// - コマンドパレット(palette.js)の「送信履歴」からも選べる。どちらも入力欄に入れるだけで、送信はしない
// - この端末の中だけに保存し、バックアップには入れない(common.js の BACKUP_SKIP)
MuseHelper.feature('prompts', () => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.PROMPTS_KEY, ON_KEY = M.PROMPTS_ENABLED_KEY;
  const SEND_WINDOW = 5000; // 送信の操作からこの時間内に入力欄が空になったら「送られた」とみなす(drafts.js と同じ)

  let list = []; // [{ text, at, chatPath }] 新しい順
  let enabled = true;

  // チャットの入力欄。M.composerInput は見つからないときにほかの textarea を返すので、チャットのものだけに絞る
  function composer() {
    const t = M.composerInput();
    return t && (['メッセージ', 'Message'].includes(t.getAttribute('aria-label')) || t.closest('[data-hatch-shell-composer-layer]')) ? t : null;
  }

  // ---------- 記録 ----------
  let pending = null; // 送信の操作をした文章 { text, at, chatPath }
  let timer = 0;

  // sendkey.js(改行にする)と guard.js(送信前の確認)は window で止めるので、document まで届いたものだけが送信の操作
  function intent(t) {
    if (!enabled || !t.value.trim()) return;
    pending = { text: t.value, at: Date.now(), chatPath: location.pathname };
    clearInterval(timer);
    timer = setInterval(confirmSent, 50);
  }
  function confirmSent() {
    const t = composer();
    if (pending && t && !t.value) { record(pending); pending = null; }
    if (!pending || Date.now() - pending.at > SEND_WINDOW) { pending = null; clearInterval(timer); }
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing || e.keyCode === 229) return;
    const t = composer();
    if (t && e.target === t) intent(t);
  }, true);
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest && e.target.closest('button');
    const t = b && composer();
    if (t && b === M.sendButton(t)) intent(t);
  }, true);
  // 送ってすぐ次を書き始めたときは、その文字が入る前に、空になっているかを確かめる
  document.addEventListener('beforeinput', () => { if (pending) confirmSent(); }, true);
  // 送られなかった文章を自分で消したときは、記録しない(送信で空になるときは、操作による input イベントが出ない)
  document.addEventListener('input', (e) => {
    if (pending && e.isTrusted && !e.target.value && e.target === composer()) pending = null;
  }, true);

  // ほかのタブの記録を消さないよう、保存されている履歴を読んでから足す
  let queue = Promise.resolve();
  function record(p) {
    queue = queue.then(async () => {
      const v = await chrome.storage.local.get([KEY, M.ADVANCED_KEY]);
      const old = Array.isArray(v[KEY]) ? v[KEY] : [];
      const max = M.advanced(v[M.ADVANCED_KEY]).promptMax;
      await chrome.storage.local.set({ [KEY]: [p, ...old.filter((x) => x.text !== p.text)].slice(0, max) });
    }).catch(() => {});
  }

  // ---------- ↑↓ で呼び出す ----------
  let nav = null; // { t, list, i } 呼び出している途中(list は始めたときの履歴)

  // 呼び出した文章のまま、カーソルも末尾のまま
  const browsing = (t) => !!nav && nav.t === t && t.value === nav.list[nav.i].text &&
    t.selectionStart === t.value.length && t.selectionEnd === t.value.length;

  function fill(t, text) {
    t.focus();
    t.select();
    M.insertText(t, text);
    t.scrollTop = t.scrollHeight;
  }

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.keyCode === 229) return;
    const t = composer();
    if (!t || e.target !== t || !M.alive()) return;
    const up = e.key === 'ArrowUp';
    if (!browsing(t)) {
      nav = null;
      if (!up || t.value || !list.length) return;
      // この会話に復元していない下書きがあれば、上書きされる前に「以前の下書き」に残す
      if (M.drafts) M.drafts.keepCurrent((text) => !list.some((x) => x.text === text));
      nav = { t, list, i: -1 };
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    const i = nav.i + (up ? 1 : -1);
    if (i >= nav.list.length) return; // いちばん古い
    if (i < 0) {
      const { text } = nav.list[0];
      nav = null;
      fill(t, '');
      if (M.drafts) M.drafts.forget(location.pathname, text); // 呼び出しただけの文章を「以前の下書き」に残さない
      return;
    }
    nav.i = i;
    fill(t, nav.list[i].text);
  }, true);

  // ---------- コマンドパレットから使う ----------
  M.prompts = {
    list: () => list,
    // 今の入力欄のカーソル位置(選んでいる文字があればそこ)に入れる
    insert(text) {
      const t = composer();
      if (t) M.insertText(t, text);
    },
  };

  try {
    chrome.storage.local.get([KEY, ON_KEY], (v) => {
      list = (v && Array.isArray(v[KEY]) && v[KEY]) || [];
      enabled = !(v && v[ON_KEY] === false);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[KEY]) list = changes[KEY].newValue || [];
      if (changes[ON_KEY]) enabled = changes[ON_KEY].newValue !== false;
    });
  } catch (e) {}
});
