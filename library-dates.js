// ライブラリのカード(スペース・ドキュメント(/library/artifacts)、画像・動画・ポッドキャスト(/library/media)など)の日時を日本語で見せる(isolated world)。
// - Muse はカードの下に「スペース · 16m 前」「Fri」「Nov 24」のような英語の短い日時を出し、
//   その要素の title に「Dec 6, 4:21 AM」のような日時を付けている。title から日時を読み、
//   「16分前」「金曜日」「11月24日」(書き方は common.js の M.shortDate)で見せ、title も「2026/12/6 4:21」にする
//   (Muse Helper の時刻の表記が12時間なら「2026/12/6 4:21 am」)
// - title に年がないときは今年とする(今年だと未来になるときは去年)
// - Muse の文字は書き換えず、隠して ::after で日本語を出す(M.showText)。読んだ日時は data-mh-at に残す
//   (title を日本語にしたあとも、「◯分前」を進められるように。Muse が title を付け直したら読み直す)
// - ライブラリのファイルの一覧(/library/files)は files-sort.js が受け持つ
MuseHelper.feature('library-dates', () => {
  'use strict';
  const M = MuseHelper;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // 「Dec 6, 4:21 AM」「Dec 6, 2025, 4:21 AM」
  const FULL = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}),(?: (\d{4}),)? (\d{1,2}):(\d{2})\s?(AM|PM)$/;
  // 画面に出ている短い表示(これに当てはまる要素だけを差し替える)
  const SHORT = /^(Just now|now|\d+\s?[smhdw]( ago| 前)?|(Mon|Tue|Wed|Thu|Fri|Sat|Sun)|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}(, \d{4})?)$/;

  function parse(title, now) {
    const m = FULL.exec(title.trim());
    if (!m) return NaN;
    const [, mon, day, year, h, min, ap] = m;
    const hour = (Number(h) % 12) + (ap === 'PM' ? 12 : 0);
    const make = (y) => new Date(y, MONTHS.indexOf(mon), Number(day), hour, Number(min)).getTime();
    if (year) return make(Number(year));
    const y = new Date(now).getFullYear();
    const t = make(y);
    return t > now + 2 * M.DAY ? make(y - 1) : t; // 年がない: 今年だと未来になるなら去年
  }

  function run() {
    if (!location.pathname.startsWith('/library/')) return;
    const now = Date.now();
    for (const s of document.querySelectorAll('span[title], span[data-mh-at]')) {
      if (s.closest('[id^="muse-"]')) continue;
      const fromTitle = parse(s.getAttribute('title') || '', now);
      if (!Number.isNaN(fromTitle)) {
        if (!SHORT.test(s.textContent.trim())) continue; // 日時の短い表示ではない
        if (s.dataset.mhAt !== String(fromTitle)) s.dataset.mhAt = String(fromTitle);
      }
      const at = Number(s.dataset.mhAt);
      if (!Number.isFinite(at)) continue;
      M.showText(s, M.shortDate(at, now));
      const full = M.fullDate(at, M.fmt12()); // Muse Helper の時刻の表記(12 / 24時間)で
      if (s.title !== full) s.title = full;
    }
  }

  let timer = 0;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (M.alive()) run(); }, 150);
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title', 'data-muse-ts-format'] }); // 表記を変えたときも
  setInterval(() => { if (M.alive()) run(); }, 60 * 1000); // 「◯分前」を進める
  run();
});
