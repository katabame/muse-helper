// 1週間のトークン数の実測(isolated world)。
// - Muse でチャットに「/usage on」と送ると、それ以降の返信の下に「185.1k in / 541 out」のようにトークン数が出る
// - 使用率が 1% 上がってから次に上がるまでの間に、このタブで届いた返信の in + out を足し、「1% あたりのトークン数」を測る。
//   何回か測った値の中央値 × 100 を「実測した1週間のトークン数」として設定画面の「トークン数(目安)」に出す
// - 使用率は整数で、読むのは数分ごとなので、区間の始まりと終わりは少しずれる(両端で同じようにずれるので、中央値でならす)
// - 次の区間は測らない(数に入れない): 使用率を読む間が12分を超えた(muse.ai を開いていなかった)・返信が1件も数えられなかった・
//   リセットをまたいだ。サブエージェントやほかの端末での分は数えられないため、その分だけ少なめに出ることがある
// - 返信は、区間の始まりより後に作られたものを、メッセージの ID で1回だけ数える(ほかのタブで数えたものも数えない)
// - 「/status」の結果(Total input tokens・Total output tokens。アカウント全体の累計で、サブエージェントやほかの端末の分も入る)も
//   読んで、その時刻・累計・その時刻の使用率(使用率の記録から)を残す。同じ週の最初と最後の結果の差から
//   「1% あたり = 累計の差 ÷ 使用率の差」を出す(M.measureFromStatus)。こちらがあれば、返信の数を足す方法より優先する
// - 記録は museTokenMeasure: { seg: { used, at, lastAt, weekEnd, tokens, n, broken } | null, ids: [...], samples: [{ at, used, pct, tokens, n }],
//   status: [{ id, at, total, used, week }] }
MuseHelper.feature('token-measure', () => {
  'use strict';
  const M = MuseHelper;
  const KEY = M.TOKEN_MEASURE_KEY;
  const MAX_GAP = 12 * 60 * 1000; // 使用率を読む間がこれより空いたら、その区間は測らない
  const LEAD = 3 * 60 * 1000; // 区間の始まりより少し前に作られた返信も数える(使用率を読む間のずれ)
  const FOOTER = /^([\d.,]+)\s*([kKmM]?)\s*in\s*\/\s*([\d.,]+)\s*([kKmM]?)\s*out$/;

  const num = (n, u) => {
    const v = Number(String(n).replace(/,/g, ''));
    return Number.isFinite(v) ? Math.round(v * (/k/i.test(u) ? 1e3 : /m/i.test(u) ? 1e6 : 1)) : NaN;
  };
  // メッセージの下の「185.1k in / 541 out」→ in + out
  function footerTokens(msg) {
    for (const s of msg.querySelectorAll('span')) {
      if (s.children.length) continue;
      const m = FOOTER.exec(s.textContent.trim());
      if (!m) continue;
      const t = num(m[1], m[2]) + num(m[3], m[4]);
      return Number.isFinite(t) ? t : null;
    }
    return null;
  }

  // 保存は1つずつ順に(読んで・変えて・書く)
  let chain = Promise.resolve();
  function change(fn) {
    chain = chain.then(() => new Promise((done) => {
      try {
        chrome.storage.local.get(KEY, (v) => {
          const data = (v && v[KEY]) || {};
          data.ids = Array.isArray(data.ids) ? data.ids : [];
          data.samples = Array.isArray(data.samples) ? data.samples : [];
          if (fn(data) === false) return done();
          chrome.storage.local.set({ [KEY]: data }, done);
        });
      } catch (e) { done(); }
    }));
  }

  // 使用率を読んだとき
  function onUsage(u, prev) {
    if (!u || !Number.isFinite(u.used) || !u.at) return;
    change((d) => {
      const s = d.seg;
      const weekEnd = u.resetAt || null;
      if (s && s.lastAt >= u.at) return false; // ほかのタブがもう扱った
      if (s && (u.used < s.used || (weekEnd && s.weekEnd && weekEnd !== s.weekEnd))) { d.seg = null; return true; } // リセット
      if (s && u.at - s.lastAt > MAX_GAP) s.broken = true;
      if (s && u.used > s.used) {
        // 区間の終わり: 測れた区間なら記録する
        if (!s.broken && s.n > 0 && s.tokens > 0) {
          d.samples.push({ at: u.at, used: u.used, pct: u.used - s.used, tokens: s.tokens, n: s.n });
          d.samples = d.samples.slice(-30);
        }
        d.seg = null;
      }
      if (!d.seg) {
        // 上がったところ(前に読んだ値より大きい)からだけ、新しい区間を始める
        const rose = prev && Number.isFinite(prev.used) && u.used > prev.used && u.at - (prev.at || 0) <= MAX_GAP;
        if (rose || (s && u.used > s.used)) d.seg = { used: u.used, at: u.at, lastAt: u.at, weekEnd, tokens: 0, n: 0, broken: !rose }; // 前に読んだときから間が空いていたら、始まりがあいまいなので測らない
        return true;
      }
      s.lastAt = u.at;
      return true;
    });
  }

  // 新しく見つけた返信のトークン数を、測っている区間に足す
  const seen = new Set();
  function scan() {
    const found = [];
    for (const m of M.messages()) {
      if (m.user || seen.has(m.id) || m.at == null) continue;
      const t = footerTokens(m.el);
      if (t == null) continue; // まだ書いている途中か、「/usage on」にする前の返信
      seen.add(m.id);
      found.push({ id: m.id, at: m.at, tokens: t });
    }
    if (!found.length) return;
    change((d) => {
      const known = new Set(d.ids);
      let changed = false;
      for (const f of found) {
        if (known.has(f.id)) continue;
        known.add(f.id);
        d.ids.push(f.id);
        changed = true;
        if (d.seg && f.at >= d.seg.at - LEAD) { d.seg.tokens += f.tokens; d.seg.n += 1; }
      }
      d.ids = d.ids.slice(-500);
      return changed;
    });
  }

  // 「/status」の結果の表から、累計(入力 + 出力)を読む
  const STATUS_GAP = 20 * 60 * 1000; // その時刻の使用率は、これより前に読んだ値なら使わない
  function statusTotal(msg) {
    let inp = NaN, out = NaN;
    for (const s of msg.querySelectorAll('span')) {
      if (s.children.length || !s.nextElementSibling) continue;
      const k = s.textContent.trim();
      if (k !== 'Total input tokens' && k !== 'Total output tokens') continue;
      const v = Number(s.nextElementSibling.textContent.trim().replace(/,/g, ''));
      if (k === 'Total input tokens') inp = v; else out = v;
    }
    return Number.isFinite(inp) && Number.isFinite(out) ? inp + out : null;
  }
  const statusSeen = new Set();
  function scanStatus() {
    const found = [];
    for (const m of M.messages()) {
      if (m.user || statusSeen.has(m.id) || m.at == null || !m.el.textContent.includes('Total input tokens')) continue;
      const total = statusTotal(m.el);
      if (total == null) continue;
      statusSeen.add(m.id);
      found.push({ id: m.id, at: m.at, total });
    }
    if (!found.length) return;
    try {
      chrome.storage.local.get([M.HISTORY_KEY, M.USAGE_KEY], (v) => {
        const history = (v && Array.isArray(v[M.HISTORY_KEY]) && v[M.HISTORY_KEY]) || [];
        const f = M.forecast(v && v[M.USAGE_KEY], history);
        for (const s of found) {
          // その時刻より前に読んだ、一番新しい使用率
          let last = null;
          for (const h of history) if (h && h.at <= s.at && (!last || h.at > last.at)) last = h;
          s.used = last && s.at - last.at <= STATUS_GAP ? last.used : null;
          s.week = f && f.weekStart ? Math.floor((s.at - f.weekStart) / M.WEEK) : null; // 0 が今週
        }
        change((d) => {
          d.status = Array.isArray(d.status) ? d.status : [];
          const known = new Set(d.status.map((s) => s.id));
          const add = found.filter((s) => !known.has(s.id));
          if (!add.length) return false;
          d.status = d.status.concat(add).sort((a, b) => a.at - b.at).slice(-60);
          return true;
        });
      });
    } catch (e) {}
  }

  let timer = 0;
  new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => { timer = 0; if (M.alive()) { scan(); scanStatus(); } }, 1000);
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  setTimeout(() => { if (M.alive()) { scan(); scanStatus(); } }, 3000);

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[M.USAGE_KEY] || !M.alive()) return;
      onUsage(changes[M.USAGE_KEY].newValue, changes[M.USAGE_KEY].oldValue);
    });
  } catch (e) {}
});
