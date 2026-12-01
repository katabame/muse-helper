// 週次サマリーの画像(isolated world)。今週の使用率と利用の記録を 1200×675 の画像(PNG)に描き、保存・コピーできるようにする。
// - 開き方: 設定画面の「利用の記録」→「週次サマリーを画像で作る」/ コマンドパレットの「週次サマリーを画像で作る」
// - 週は使用率のリセットで区切る(リセット日時が分からなければ、今日までの7日間)
// - 先週: open({ prev: true }) で、直前のリセットまでの1週間を描く(コマンドパレット・設定画面から。
//   リセットのあと muse.ai を開いたときに、右下のお知らせで勧める(週に1回。設定でオフにできる))
// - 中身: 使用率と週の推移(目安の線つき)・送ったメッセージ / 届いた返信 / 送った文字数 / ブックマークの数(先週との差)・
//   日ごとのメッセージ数(自分 / 相手)・よく送る時間帯。メッセージの本文や会話の名前は入れない(人に見せても困らないように)
// - 色: 自分 = 紫、相手 = オレンジ、使用率 = 青(明るい表示・暗い表示それぞれで、色覚の違いでも見分けられることを確かめた組み合わせ)。
//   色だけに頼らないよう、凡例と数字を必ず添える
MuseHelper.feature('summary', () => {
  'use strict';
  const M = MuseHelper;
  const ID = 'muse-helper-summary';
  const W = 1200, H = 675, SCALE = 2;
  const DAY = 24 * 60 * 60 * 1000, WEEK = 7 * DAY;
  const WD = ['日', '月', '火', '水', '木', '金', '土'];

  const THEME = {
    light: { bg: '#f7f6f3', card: '#ffffff', ink: '#1a1a19', sub: '#5f5e5a', muted: '#8a8984', grid: 'rgba(0,0,0,.08)', me: '#6a4ce2', other: '#f47230', usage: '#257de0', empty: 'rgba(0,0,0,.06)' },
    dark: { bg: '#1c1c1b', card: '#262624', ink: '#f0efec', sub: '#b9b8b3', muted: '#8f8e89', grid: 'rgba(255,255,255,.08)', me: '#9887ef', other: '#e76624', usage: '#338ced', empty: 'rgba(255,255,255,.06)' },
  };

  const style = document.createElement('style');
  style.textContent = `
    #${ID} { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); z-index: 2147483001;
      /* 低い(横長の)ウィンドウでも画像とボタンが一度に見えるように、高さに合わせて幅を縮める(画像は 16:9) */
      width: max(min(320px, calc(100vw - 32px)), min(760px, calc(100vw - 32px), calc((100vh - 200px) * 16 / 9 + 34px))); max-height: calc(100vh - 32px); overflow-y: auto; box-sizing: border-box; padding: 14px 16px 16px;
      font: 13px/1.5 ${M.FONT}; color: #1a1a19; background: #fff; border: 1px solid rgba(0,0,0,.1); border-radius: 14px;
      box-shadow: 0 12px 40px rgba(0,0,0,.25); pointer-events: auto; }
    html.dark #${ID} { color: #f0efec; background: #262624; border-color: rgba(255,255,255,.1); }
    #${ID}-scrim { position: fixed; inset: 0; z-index: 2147483000; background: rgba(0,0,0,.35); pointer-events: auto; }
    html[data-muse-summary] #muse-usage-badge { z-index: 2147482999 !important; }
    #${ID} button { all: unset; box-sizing: border-box; cursor: pointer; }
    #${ID} button:focus-visible { outline: 2px solid #2a78d6; outline-offset: 2px; }
    #${ID} .sm-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; font-size: 15px; font-weight: 600; }
    #${ID} .sm-head span { flex: 1; }
    #${ID} .sm-close { width: 28px; height: 28px; display: grid; place-items: center; border-radius: 6px; opacity: .6; }
    #${ID} .sm-close:hover { opacity: 1; background: rgba(128,128,128,.15); }
    #${ID} img { display: block; width: 100%; height: auto; border-radius: 10px; border: 1px solid rgba(128,128,128,.2); }
    #${ID} .sm-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; }
    #${ID} .sm-btn { padding: 6px 14px; border-radius: 8px; font-weight: 600; background: rgba(128,128,128,.16); }
    #${ID} .sm-btn:hover { background: rgba(128,128,128,.26); }
    #${ID} .sm-btn.primary { color: #fff; background: #2a78d6; }
    #${ID} .sm-btn.primary:hover { background: #1f66bd; }
    #${ID} .sm-status { flex: 1; min-width: 12em; font-size: 12px; opacity: .7; }
    #${ID} .sm-note { margin-top: 8px; font-size: 11px; opacity: .6; }`;
  document.documentElement.appendChild(style);

  // ---------- データ ----------
  const load = (extra = []) => new Promise((resolve) => {
    try {
      chrome.storage.local.get([M.USAGE_KEY, M.HISTORY_KEY, M.ACTIVITY_KEY, M.BOOKMARKS_KEY, ...extra], (v) => resolve(v || {}));
    } catch (e) { resolve({}); }
  });

  // prev: 直前のリセットまでの1週間(先週)。リセット日時が分からなければ、今週と同じ扱いにする(戻り値の prev が false)
  function compute(v, now, wantPrev) {
    const state = v[M.USAGE_KEY] || null;
    const history = Array.isArray(v[M.HISTORY_KEY]) ? v[M.HISTORY_KEY] : [];
    const days = (v[M.ACTIVITY_KEY] && v[M.ACTIVITY_KEY].days) || {};
    const marks = v[M.BOOKMARKS_KEY] || {};
    const f = state ? M.forecast(state, history, now) : null;
    // 週の区切り: リセット日時から。分からなければ今日までの7日間
    let start, end, byReset = false, isPrev = false;
    // 直前のリセット: 今の値がリセット前のもの(リセット後にまだ取り直していない)ならそのリセット、そうでなければ今週の始まり
    const lastReset = f ? (f.resetPassed ? f.resetAt : f.weekStart) : null;
    if (wantPrev && lastReset && lastReset <= now) {
      end = lastReset; start = end - WEEK; byReset = true; isPrev = true;
      now = end - 1; // 先週の終わりの時点として描く(未来の日・「リセットまで」を出さない)
    } else if (f && !f.resetPassed) { start = f.weekStart; end = f.resetAt; byReset = true; } else {
      const t = new Date(now); t.setHours(0, 0, 0, 0);
      start = t.getTime() - 6 * DAY; end = start + WEEK;
    }
    const dayList = (from) => Array.from({ length: 7 }, (_, i) => {
      const t = from + i * DAY;
      return { t, key: M.dayKey(t), d: days[M.dayKey(t)] || {} };
    });
    const week = dayList(start), prev = dayList(start - WEEK);
    const sum = (list, k) => list.reduce((n, x) => n + (Number(x.d[k]) || 0), 0);
    const hours = Array(24).fill(0);
    for (const x of week) for (const [h, n] of Object.entries(x.d.hours || {})) if (hours[h] != null) hours[h] += Number(n) || 0;
    const bm = (from, to) => Object.values(marks).filter((b) => b && b.savedAt >= from && b.savedAt < to).length;
    // 使用率の推移: 今週の記録(最後に値が下がった後だけ)と、今の値
    let pts = history.filter((s) => s && Number.isFinite(s.used) && s.at >= start && s.at <= now).sort((a, b) => a.at - b.at);
    for (let i = pts.length - 1; i > 0; i--) if (pts[i].used < pts[i - 1].used) { pts = pts.slice(i); break; }
    if (state && Number.isFinite(state.used) && state.at >= start && state.at <= now && (!pts.length || state.at > pts[pts.length - 1].at)) pts.push({ used: state.used, at: state.at });
    return {
      now, start, end, byReset, week, prev: isPrev, f: isPrev ? null : f,
      // 先週は、その週の最後に取得した値
      used: isPrev ? (pts.length ? pts[pts.length - 1].used : null)
        : state && Number.isFinite(state.used) && (!f || !f.resetPassed) ? state.used : null,
      sent: sum(week, 'sent'), recv: sum(week, 'recv'), sentChars: sum(week, 'sentChars'), recvChars: sum(week, 'recvChars'),
      prevSent: sum(prev, 'sent'), prevRecv: sum(prev, 'recv'), prevSentChars: sum(prev, 'sentChars'),
      bookmarks: bm(start, Math.min(now, end) + 1), prevBookmarks: bm(start - WEEK, start),
      hours, pts,
    };
  }

  // ---------- 描画 ----------
  const fmtDate = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`; };
  const num = (n) => Math.round(n).toLocaleString('ja-JP');
  const diff = (a, b) => (b ? `${a - b >= 0 ? '+' : '−'}${num(Math.abs(a - b))}` : '');

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  // 棒: 上の角だけ丸め、下は基線にそろえる
  function bar(ctx, x, y, w, h, color) {
    if (h <= 0) return;
    const r = Math.min(4, w / 2, h);
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  function text(ctx, s, x, y, size, color, opts = {}) {
    ctx.font = `${opts.weight || 400} ${size}px ${M.FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = opts.align || 'left';
    ctx.textBaseline = opts.base || 'alphabetic';
    ctx.fillText(s, x, y);
    return ctx.measureText(s).width;
  }
  // Muse Helper のアイコン(icons/icon.svg と同じ形)を描く。画像を読み込むと canvas が汚れてコピーできなくなることがあるので、形を直接描く
  function logo(ctx, x, y, size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 128, size / 128);
    roundRect(ctx, 0, 0, 128, 128, 28);
    ctx.fillStyle = '#1d1d21';
    ctx.fill();
    const g = ctx.createLinearGradient(0, 0, 128, 128);
    g.addColorStop(0, '#1f5fe0');
    g.addColorStop(1, '#2f97ff');
    ctx.strokeStyle = g;
    ctx.lineWidth = 12.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(new Path2D('M16 50 L31 28 L25 90 L55 32 L50 90 L79 44 L77 78'));
    ctx.fillStyle = '#1d1d21';
    ctx.beginPath(); ctx.arc(100, 100, 19, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5eead4';
    ctx.beginPath(); ctx.arc(100, 100, 14.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1d1d21';
    ctx.fill(new Path2D('M100 90 Q101.4 98.6 110 100 Q101.4 101.4 100 110 Q98.6 101.4 90 100 Q98.6 98.6 100 90 Z'));
    ctx.restore();
  }
  function card(ctx, c, x, y, w, h) {
    roundRect(ctx, x, y, w, h, 18);
    ctx.fillStyle = c.card;
    ctx.fill();
  }
  function legend(ctx, c, x, y, items) {
    let cx = x;
    for (const [label, color] of items) {
      roundRect(ctx, cx, y - 10, 12, 12, 3);
      ctx.fillStyle = color;
      ctx.fill();
      cx += 18 + text(ctx, label, cx + 18, y, 14, c.sub) + 16;
    }
  }

  function draw(s, dark) {
    const c = dark ? THEME.dark : THEME.light;
    const cv = document.createElement('canvas');
    cv.width = W * SCALE;
    cv.height = H * SCALE;
    const ctx = cv.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, W, H);

    // 見出し(何の画像かが分かるように、アイコンと「Muse の利用状況」を上に添える)
    logo(ctx, 48, 20, 24);
    text(ctx, 'Muse 利用状況レポート(週間)', 82, 38, 15, c.sub, { weight: 600 });
    const name = M.otherName();
    text(ctx, name && name !== '相手' ? `${name}との1週間` : 'Muse での1週間', 48, 86, 34, c.ink, { weight: 700 });
    const last = Math.min(s.now, s.end - 1);
    text(ctx, `${fmtDate(s.start)} 〜 ${fmtDate(last)}${s.byReset ? '' : '(直近7日)'}`, W - 48, 86, 20, c.sub, { align: 'right' });

    // 使用率(左上)
    const ux = 48, uy = 108, uw = 520, uh = 262;
    card(ctx, c, ux, uy, uw, uh);
    text(ctx, s.prev ? '先週の使用率' : '今週の使用率', ux + 28, uy + 40, 16, c.sub);
    if (s.used != null) {
      const wv = text(ctx, `${Math.round(s.used)}%`, ux + 28, uy + 104, 64, c.ink, { weight: 700 });
      const f = s.f;
      const notes = [];
      if (f && !f.resetPassed) {
        const left = f.resetAt - s.now;
        notes.push(left > DAY ? `リセットまで あと${Math.floor(left / DAY)}日` : `リセットまで あと${Math.max(1, Math.round(left / 3600000))}時間`);
        if (Number.isFinite(f.diff)) notes.push(Math.abs(f.diff) < 1 ? '目安どおり' : `目安より ${Math.round(Math.abs(f.diff))}% ${f.diff > 0 ? '多い' : '少ない'}`);
      }
      // カードの右端に入りきらなければ、文字を小さくする
      const room = uw - 28 - wv - 16 - 24, line = notes.join(' ・ ');
      let size = 16;
      ctx.font = `400 ${size}px ${M.FONT}`;
      while (size > 11 && ctx.measureText(line).width > room) { size--; ctx.font = `400 ${size}px ${M.FONT}`; }
      text(ctx, line, ux + 28 + wv + 16, uy + 100, size, c.sub);
    } else {
      text(ctx, '—', ux + 28, uy + 104, 64, c.muted, { weight: 700 });
      text(ctx, '設定画面の「一般」(利用状況)を開くと取得します', ux + 100, uy + 100, 14, c.muted);
    }
    // 推移(週の始まり 0% → リセット 100% の目安の線と、記録の線)
    const gx = ux + 28, gy = uy + 128, gw = uw - 56, gh = 106;
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.grid;
    for (const p of [0, 50, 100]) {
      const y = gy + gh - (p / 100) * gh;
      ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx + gw, y); ctx.stroke();
      text(ctx, `${p}%`, gx + gw, y - 4, 11, c.muted, { align: 'right' });
    }
    const X = (t) => gx + ((t - s.start) / (s.end - s.start)) * gw;
    const Y = (u) => gy + gh - (Math.min(100, Math.max(0, u)) / 100) * gh;
    if (s.byReset) {
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = c.muted;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(X(s.start), Y(0)); ctx.lineTo(X(s.end), Y(100)); ctx.stroke();
      ctx.setLineDash([]);
      // 「目安」は点線の途中(右の目盛りの「100%」と重ならない位置)に添える
      const mt = s.start + (s.end - s.start) * 0.8;
      text(ctx, '目安', X(mt) - 6, Y(80) - 6, 11, c.muted, { align: 'right' });
    }
    if (s.pts.length) {
      ctx.strokeStyle = c.usage;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      s.pts.forEach((p, i) => (i ? ctx.lineTo(X(p.at), Y(p.used)) : ctx.moveTo(X(p.at), Y(p.used))));
      ctx.stroke();
      const lp = s.pts[s.pts.length - 1];
      ctx.beginPath(); ctx.arc(X(lp.at), Y(lp.used), 5, 0, Math.PI * 2);
      ctx.fillStyle = c.usage; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = c.card; ctx.stroke();
    }
    // 日付の目盛り(週の始まりと終わり)
    text(ctx, fmtDate(s.start), gx, gy + gh + 18, 11, c.muted);
    text(ctx, fmtDate(s.end - 1), gx + gw, gy + gh + 18, 11, c.muted, { align: 'right' });

    // 数のタイル(右上 2×2)
    const tiles = [
      ['送ったメッセージ', num(s.sent), diff(s.sent, s.prevSent)],
      [`届いた返信`, num(s.recv), diff(s.recv, s.prevRecv)],
      ['送った文字数', num(s.sentChars), diff(s.sentChars, s.prevSentChars)],
      ['ブックマーク', num(s.bookmarks), diff(s.bookmarks, s.prevBookmarks)],
    ];
    const tx = 592, ty = 108, tw = (W - 48 - tx - 16) / 2, th = (uh - 16) / 2;
    tiles.forEach(([label, value, d], i) => {
      const x = tx + (i % 2) * (tw + 16), y = ty + Math.floor(i / 2) * (th + 16);
      card(ctx, c, x, y, tw, th);
      text(ctx, label, x + 24, y + 36, 15, c.sub);
      const vw = text(ctx, value, x + 24, y + 88, 40, c.ink, { weight: 700 });
      if (d) text(ctx, `${s.prev ? '前の週' : '先週'}より ${d}`, x + 24 + vw + 12, y + 86, 14, c.muted);
    });

    // 日ごとのメッセージ(左下)
    const dx = 48, dy = 388, dw = 640, dh = 239;
    card(ctx, c, dx, dy, dw, dh);
    text(ctx, '日ごとのメッセージ', dx + 28, dy + 38, 16, c.sub);
    legend(ctx, c, dx + dw - 190, dy + 37, [['自分', c.me], [name && name !== '相手' ? name : '相手', c.other]]);
    const bx = dx + 28, by = dy + 62, bw = dw - 56, bh = 128;
    const max = Math.max(1, ...s.week.map((x) => Math.max(Number(x.d.sent) || 0, Number(x.d.recv) || 0)));
    const slot = bw / 7, gw2 = Math.min(22, (slot - 20) / 2);
    let best = -1, bestN = 0;
    s.week.forEach((x, i) => { const n = (Number(x.d.sent) || 0) + (Number(x.d.recv) || 0); if (n > bestN) { bestN = n; best = i; } });
    ctx.strokeStyle = c.grid; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(bx, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.stroke();
    s.week.forEach((x, i) => {
      const cx = bx + slot * i + slot / 2;
      const future = x.t > s.now;
      const hs = ((Number(x.d.sent) || 0) / max) * bh, hr = ((Number(x.d.recv) || 0) / max) * bh;
      if (future) {
        bar(ctx, cx - gw2 - 1, by + bh - 4, gw2 * 2 + 2, 4, c.empty);
      } else {
        bar(ctx, cx - gw2 - 1, by + bh - hs, gw2, hs, c.me);
        bar(ctx, cx + 1, by + bh - hr, gw2, hr, c.other);
      }
      const d = new Date(x.t);
      text(ctx, `${d.getMonth() + 1}/${d.getDate()}`, cx, by + bh + 22, 12, future ? c.muted : c.sub, { align: 'center' });
      text(ctx, WD[d.getDay()], cx, by + bh + 40, 12, c.muted, { align: 'center' });
      // 数字は一番多かった日だけ(すべての棒には付けない)
      if (i === best && bestN) text(ctx, `${num(bestN)}件`, cx, by + bh - Math.max(hs, hr) - 8, 13, c.ink, { align: 'center', weight: 600 });
    });

    // よく送る時間帯(右下)
    const hx = 704, hy = 388, hw = W - 48 - hx, hh = 239;
    card(ctx, c, hx, hy, hw, hh);
    text(ctx, 'よく送る時間帯', hx + 28, hy + 38, 16, c.sub);
    const hmax = Math.max(...s.hours);
    const peak = s.hours.indexOf(hmax);
    if (hmax > 0) text(ctx, `${peak}時台が一番多い`, hx + hw - 28, hy + 38, 14, c.ink, { align: 'right', weight: 600 });
    const ax = hx + 28, ay = hy + 62, aw = hw - 56, ah = 128;
    const hs2 = aw / 24;
    ctx.strokeStyle = c.grid;
    ctx.beginPath(); ctx.moveTo(ax, ay + ah); ctx.lineTo(ax + aw, ay + ah); ctx.stroke();
    if (hmax > 0) {
      s.hours.forEach((n, h) => bar(ctx, ax + hs2 * h + 1, ay + ah - (n / hmax) * ah, hs2 - 2, (n / hmax) * ah, c.me));
    } else {
      text(ctx, 'まだ記録がありません', ax + aw / 2, ay + ah / 2, 14, c.muted, { align: 'center' });
    }
    for (const h of [0, 6, 12, 18]) text(ctx, `${h}時`, ax + hs2 * h + hs2 / 2, ay + ah + 22, 12, c.muted, { align: 'center' });
    text(ctx, '自分が送ったメッセージ', ax, ay + ah + 40, 12, c.muted);

    // 下に、作った拡張機能の名前と入手先
    text(ctx, 'Muse Helper(muse.ai の非公式の拡張機能)で作成', 48, H - 18, 13, c.muted);
    text(ctx, 'github.com/katabame/muse-helper', W - 48, H - 18, 14, c.sub, { align: 'right', weight: 600 });
    return cv;
  }

  // ---------- パネル ----------
  const panel = () => document.getElementById(ID);
  let blob = null, url = '';

  const scrim = () => document.getElementById(`${ID}-scrim`);
  const DRAG = ['dragenter', 'dragover', 'dragleave', 'drop'];

  function close() {
    const p = panel();
    if (p) p.remove();
    const sc = scrim();
    if (sc) sc.remove();
    delete document.documentElement.dataset.museSummary;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    for (const t of DRAG) window.removeEventListener(t, noDrop, true);
    if (url) URL.revokeObjectURL(url);
    url = '';
    blob = null;
  }
  function outside(e) { if (panel() && !panel().contains(e.target)) close(); }
  function onKey(e) {
    const p = panel();
    if (!p) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    // フォーカスをパネルの中だけで回す(裏の Muse の画面に移らないように)
    if (e.key === 'Tab') {
      const f = [...p.querySelectorAll('button')];
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      e.preventDefault();
      e.stopPropagation();
      f[(i < 0 ? 0 : i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  }
  // パネルを開いている間は、画像などを画面に落としても Muse に渡さない(入力欄への添付を防ぐ)。
  // 画像をデスクトップなどページの外へドラッグして保存するのはそのまま使える
  function noDrop(e) {
    if (!panel()) return;
    e.stopImmediatePropagation();
    if (e.type === 'dragleave') return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  }

  async function open(opts) {
    if (!M.alive()) return;
    const prev = !!(opts && opts.prev);
    close();
    closePrompt();
    const p = M.el('div');
    p.id = ID;
    p.lang = 'ja';
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', '週次サマリー');
    const head = M.el('div', 'sm-head');
    const title = M.el('span', '', prev ? '週次サマリー(先週)' : '週次サマリー');
    head.appendChild(title);
    const x = M.el('button', 'sm-close');
    x.type = 'button';
    x.setAttribute('aria-label', '閉じる');
    x.appendChild(M.icon(M.ICON_CROSS));
    x.addEventListener('click', close);
    head.appendChild(x);
    const img = M.el('img');
    img.alt = '';
    const bar = M.el('div', 'sm-bar');
    const save = M.el('button', 'sm-btn', '画像を保存');
    save.type = 'button';
    const copy = M.el('button', 'sm-btn primary', '画像をコピー'); // 既定の操作(最初に置き、フォーカスする)
    copy.type = 'button';
    const status = M.el('div', 'sm-status', '作っています…');
    status.setAttribute('role', 'status');
    const post = M.el('button', 'sm-btn', 'X にポスト');
    post.type = 'button';
    bar.append(copy, post, save, status);
    const note = M.el('div', 'sm-note', 'メッセージの本文や会話の名前は入りません。数は、muse.ai を開いている間に Muse Helper が数えたものです。');
    p.append(head, img, bar, note);
    // 設定画面(Radix のダイアログ)の上で開いても、押したときに設定画面が閉じないように
    p.addEventListener('pointerdown', (e) => e.stopPropagation());
    p.setAttribute('aria-modal', 'true');
    // 裏の Muse の画面を覆って、開いている間は操作できないようにする(押すと閉じる)
    const sc = M.el('div');
    sc.id = `${ID}-scrim`;
    sc.addEventListener('pointerdown', (e) => e.stopPropagation()); // 設定画面の上で開いたとき、設定画面まで閉じないように
    document.body.append(sc, p);
    document.documentElement.dataset.museSummary = '';
    for (const t of DRAG) window.addEventListener(t, noDrop, true);
    setTimeout(() => {
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('keydown', onKey, true);
    });

    const now = Date.now();
    const s = compute(await load(), now, prev);
    if (prev && !s.prev) title.textContent = '週次サマリー(リセット日時が分からないため、直近7日)';
    await document.fonts.ready.catch(() => {});
    const cv = draw(s, document.documentElement.classList.contains('dark'));
    blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    if (!panel() || panel() !== p || !blob) return;
    url = URL.createObjectURL(blob);
    img.src = url;
    img.alt = `週次サマリー: 使用率 ${s.used != null ? Math.round(s.used) + '%' : '不明'}、送ったメッセージ ${s.sent}件、届いた返信 ${s.recv}件、送った文字数 ${s.sentChars}文字、ブックマーク ${s.bookmarks}件` +
      (Math.max(...s.hours) > 0 ? `、よく送る時間帯は ${s.hours.indexOf(Math.max(...s.hours))}時台` : '');
    status.textContent = '';
    const file = `muse-summary-${M.dayKey(s.prev ? s.now : now)}.png`;
    save.addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = url;
      a.download = file;
      document.body.appendChild(a);
      a.click();
      a.remove();
      status.textContent = `${file} を保存しました`;
    });
    const copyImage = () => navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(() => true, () => false);
    copy.addEventListener('click', async () => {
      status.textContent = await copyImage()
        ? 'コピーしました。X の投稿欄などに貼り付けられます'
        : 'コピーできませんでした。「画像を保存」を使ってください';
    });
    // X の投稿画面を文章を入れた状態で開く。X の投稿画面の URL では画像を渡せないので、
    // 先に画像をコピーしておき、投稿欄に貼り付けてもらう
    post.addEventListener('click', async () => {
      const copied = await copyImage();
      const parts = [];
      if (s.used != null) parts.push(`使用率 ${Math.round(s.used)}%`);
      parts.push(`送ったメッセージ ${num(s.sent)}件`);
      const msg = `${s.prev ? '先週' : '今週'}の Muse の利用状況(${parts.join('・')})\n\nMuse Helper で作成\nhttps://github.com/katabame/muse-helper`;
      window.open(`https://x.com/intent/post?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
      const paste = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘V' : 'Ctrl+V';
      status.textContent = copied
        ? `画像をコピーしました。開いた X の投稿欄に貼り付けてください(${paste})`
        : 'X を開きました。画像はコピーできなかったので、「画像を保存」から添付してください';
    });
    copy.focus({ preventScroll: true });
  }

  // ---------- リセットのあとに先週のサマリーを勧める ----------
  // 週の使用率がリセットされたあと muse.ai を開いたら、右下に小さなお知らせを出す。
  // 「作る」「閉じる」のどちらかを押したら、その週はもう出さない(museSummaryPrompted にリセット日時を残す)。
  // 先週の記録(メッセージの数か使用率)がないとき、リセットから1週間以上たったときは出さない
  const PROMPT_ID = 'muse-helper-summary-prompt';
  const promptStyle = document.createElement('style');
  promptStyle.textContent = `
    #${PROMPT_ID} { position: fixed; right: 24px; bottom: 96px; z-index: 2147482990; width: min(340px, calc(100vw - 32px)); box-sizing: border-box;
      padding: 14px 16px; font: 13px/1.5 ${M.FONT}; color: #1a1a19; background: #fff; border: 1px solid rgba(0,0,0,.1);
      border-radius: 14px; box-shadow: 0 8px 28px rgba(0,0,0,.22); pointer-events: auto; }
    html.dark #${PROMPT_ID} { color: #f0efec; background: #262624; border-color: rgba(255,255,255,.1); }
    /* 設定画面など Muse のダイアログが開いている間は隠す(閉じるとまた出る) */
    html:has([role="dialog"][data-state="open"]) #${PROMPT_ID} { display: none; }
    #${PROMPT_ID} .sp-title { font-weight: 600; font-size: 14px; margin-bottom: 4px; }
    #${PROMPT_ID} .sp-sub { opacity: .75; font-size: 12px; }
    #${PROMPT_ID} .sp-bar { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
    #${PROMPT_ID} button { all: unset; box-sizing: border-box; cursor: pointer; }
    #${PROMPT_ID} button:focus-visible { outline: 2px solid #2a78d6; outline-offset: 2px; }
    #${PROMPT_ID} .sp-btn { padding: 5px 12px; border-radius: 8px; font-weight: 600; background: rgba(128,128,128,.16); }
    #${PROMPT_ID} .sp-btn:hover { background: rgba(128,128,128,.26); }
    #${PROMPT_ID} .sp-btn.primary { color: #fff; background: #6a4ce2; }
    #${PROMPT_ID} .sp-btn.primary:hover { background: #5b3fd0; }
    #${PROMPT_ID} .sp-never { margin-left: auto; font-size: 11px; opacity: .6; text-decoration: underline; }
    #${PROMPT_ID} .sp-never:hover { opacity: .9; }`;
  document.documentElement.appendChild(promptStyle);

  const promptEl = () => document.getElementById(PROMPT_ID);
  function closePrompt() { const e = promptEl(); if (e) e.remove(); }
  // 半日以内のずれは同じリセットとみなす(リセット日時が表示の文字から推定したものだと、取り直すたびに少しずれることがあるため)
  const HALF_DAY = DAY / 2;
  let prompting = false;

  async function maybePrompt() {
    if (prompting || !M.alive() || promptEl() || panel()) return;
    prompting = true;
    try {
      const v = await load([M.SUMMARY_PROMPT_KEY, M.SUMMARY_PROMPTED_KEY]);
      if (v[M.SUMMARY_PROMPT_KEY] === false) return;
      const now = Date.now();
      const s = compute(v, now, true);
      if (!s.prev || now - s.end > WEEK) return;
      if ((Number(v[M.SUMMARY_PROMPTED_KEY]) || 0) > s.end - HALF_DAY) return;
      if (!s.sent && !s.recv && !s.pts.length) return;
      if (promptEl() || panel()) return;
      const done = () => { try { chrome.storage.local.set({ [M.SUMMARY_PROMPTED_KEY]: s.end }); } catch (e) {} closePrompt(); };
      const p = M.el('div');
      p.id = PROMPT_ID;
      p.lang = 'ja';
      p.setAttribute('role', 'dialog');
      p.setAttribute('aria-label', '先週のサマリー');
      p.appendChild(M.el('div', 'sp-title', '先週のサマリーを画像にしませんか?'));
      p.appendChild(M.el('div', 'sp-sub',
        `${fmtDate(s.end)} に週の使用率がリセットされました。先週の使用率と利用の記録を1枚の画像にできます(あとからコマンドパレットの「先週のサマリー」でも作れます)。`));
      const bar = M.el('div', 'sp-bar');
      const make = M.el('button', 'sp-btn primary', '作る');
      make.type = 'button';
      make.addEventListener('click', () => { done(); open({ prev: true }); });
      const later = M.el('button', 'sp-btn', '閉じる');
      later.type = 'button';
      later.addEventListener('click', done);
      const never = M.el('button', 'sp-never', '今後は表示しない');
      never.type = 'button';
      never.title = '設定画面の「利用の記録」でもう一度オンにできます';
      never.addEventListener('click', () => { try { chrome.storage.local.set({ [M.SUMMARY_PROMPT_KEY]: false }); } catch (e) {} done(); });
      bar.append(make, later, never);
      p.appendChild(bar);
      // 設定画面(Radix のダイアログ)の上に出ていても、押したときに設定画面が閉じないように
      p.addEventListener('pointerdown', (e) => e.stopPropagation());
      document.body.appendChild(p);
    } finally {
      prompting = false;
    }
  }

  // ページを開いたとき(使い方ガイドや更新後の変更点と重ならないよう少し待つ)と、使用率を取り直したとき(リセット後の値が届いたとき)
  setTimeout(maybePrompt, 4000);
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes[M.USAGE_KEY] || changes[M.SUMMARY_PROMPT_KEY])) {
        if (changes[M.SUMMARY_PROMPT_KEY] && changes[M.SUMMARY_PROMPT_KEY].newValue === false) closePrompt();
        else maybePrompt();
      }
    });
  } catch (e) {}

  M.summary = { open, close };
});
