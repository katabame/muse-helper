// Muse の検索(Ctrl+K)の結果の日付を日本語で見せる(isolated world)。
// - Muse は各行の文の後ろに「· 1時間前」「· 4日前」のように日付を出す。1週間以内は日本語だが、それより前は
//   「Nov 25」(年が違えば「Nov 25, 2025」のはず)と英語になる。これを「11月25日」「2025年11月25日」で見せる
//   (書き方はライブラリの日時(M.shortDate)と同じ。年がないときは今年とし、今年だと未来になるなら去年)
// - 時刻は出ていないので、マウスを乗せたときの日時は出さない
// - Muse の文字は書き換えず、隠して ::after で日本語を出す(M.showText)
MuseHelper.feature('search-dates', () => {
  'use strict';
  const M = MuseHelper;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DATE = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})(?:, (\d{4}))?$/;

  function label(text, now) {
    const m = DATE.exec(text);
    if (!m) return '';
    const mon = MONTHS.indexOf(m[1]), day = Number(m[2]);
    const thisYear = new Date(now).getFullYear();
    let y = m[3] ? Number(m[3]) : thisYear;
    if (!m[3] && new Date(y, mon, day).getTime() > now + 2 * M.DAY) y -= 1; // 今年だと未来になるなら去年
    const md = `${mon + 1}月${day}日`;
    return y === thisYear ? md : `${y}年${md}`;
  }

  function run() {
    const frame = document.querySelector('[data-testid="hatch-quick-search-frame"]');
    if (!frame) return;
    const now = Date.now();
    for (const s of frame.querySelectorAll('span')) {
      if (s.children.length) continue;
      const prev = s.previousSibling;
      if (!prev || prev.textContent.trim() !== '·') continue; // 「文 · 日付」の日付だけ
      const ja = label(s.textContent.trim(), now);
      if (ja) M.showText(s, ja);
    }
  }

  // 検索の結果はすぐ入れ替わるので、遅らせ続けず 30ms ごとにまとめる
  let timer = 0;
  new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => { timer = 0; if (M.alive()) run(); }, 30);
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  run();
});
