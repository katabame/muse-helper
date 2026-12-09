// ページ側(MAIN world)で動作: Muse の React Query キャッシュから使用率のデータを読み、5分ごと(上級者モードで変更可)に取り直す。
//
// 使用率は ["subscription", <ユーザーID>, "agreement"] というクエリに入っている
// ({ usage: { percentUsed, resetsAt, quotaStatus }, tier: { tierCode, name }, usageRowLabel, topupBalance, topupTotal, ... })。
// このクエリは設定画面を開いたときに初めて作られるため、それを見つけたら取得処理(queryFn)を覚えておき、
// 以降は設定画面を開かなくても queryClient.fetchQuery で取り直す。
// さらに、その取得で使われた Next.js のサーバーアクションの呼び出し(POST + Next-Action ヘッダー)を
// localStorage に覚えておき、ページを開き直したあとも(設定画面を開かずに)同じ呼び出しで取り直す。
// Muse が更新されてアクションが変わると、呼び出しは HTTP 409(「Server Action unavailable.」・x-nextjs-action-not-found)で失敗する。
// そのときは、Muse の今のページ(/ の HTML)が読み込むスクリプトをたどって、使用率を取るアクション(fetchSubscriptionAction)の
// 新しい ID を探し、覚え直して取り直す(discoverAction。同じページでは1時間に1回まで)。
// まだ何も覚えていないときも、ID が見つかれば {"includeAgreement":true} を送る呼び出しを自分で作って取る。
// 結果は window.postMessage で isolated world の content.js / settings.js へ渡す。
(() => {
  'use strict';
  if (window.__museUsageInstalled) return;
  window.__museUsageInstalled = true;

  const REFRESH_MS = 5 * 60 * 1000; // 自動更新の間隔(既定)
  // 上級者モードで変えた間隔(content.js が保存された値を読んでから <html> の属性で伝える。1分未満にはしない)
  const INTERVAL_ATTR = 'data-muse-helper-usage-interval';
  const refreshMs = () => Math.max(60000, Number(document.documentElement.getAttribute(INTERVAL_ATTR)) || REFRESH_MS);
  // 間隔が届くまでは自動で取りに行かない(既定の5分で早めに取りに行かないため)。
  // content.js が動いていないときに止まったままにならないよう、10秒たったら既定の間隔で動く
  const startedAt = Date.now();
  const intervalKnown = () => document.documentElement.hasAttribute(INTERVAL_ATTR) || Date.now() - startedAt > 10000;
  const MSG = 'muse-helper';

  let qc = null; // QueryClient
  let opts = null; // 覚えた { queryKey, queryFn }
  let lastFetchAt = 0; // 最後に取得できた時刻
  let lastAttemptAt = 0; // 最後に取得を試みた時刻(失敗しても自動更新の間隔ぶんは間をあける)
  let lastError = '';
  let fetching = false;
  const dbg = { findAttempts: 0, events: 0, usageEvents: 0, emits: 0, lastEmit: null, posts: 0 };

  // どれかのタブが最後に取得を試みた時刻(muse.ai を複数のタブで開いていても、間隔ごとに1回だけ取りに行くため)。
  // 取得した値は chrome.storage 経由でほかのタブにも届く
  const SHARED_KEY = 'museHelperUsageFetchAt';
  const sharedAt = () => { try { return Number(localStorage.getItem(SHARED_KEY)) || 0; } catch (e) { return 0; } };
  const markShared = () => { try { localStorage.setItem(SHARED_KEY, String(Date.now())); } catch (e) {} };
  const RECIPE_KEY = 'museHelperUsageAction'; // 覚えたサーバーアクションの呼び出し { url, headers, body, at }
  const KEEP_HEADERS = ['next-action', 'next-router-state-tree', 'content-type', 'accept'];
  let recipe = null;
  try { recipe = JSON.parse(localStorage.getItem(RECIPE_KEY) || 'null'); } catch (e) {}
  if (!recipe || typeof recipe.url !== 'string' || !recipe.headers || !recipe.headers['next-action']) recipe = null;
  let recipeFails = 0; // 続けて失敗した回数(2回で使えなくなったとみなす)
  const recipeOk = () => !!recipe && recipeFails < 2;

  // ---------- 使用率を取るサーバーアクションの ID を、Muse のスクリプトから探す ----------
  const ACTION_NAME = '"fetchSubscriptionAction"';
  const CHUNK_RE = /static\/immutable\/chunks\/[\w-]+\.js/g;
  const DISCOVER_KEY = 'museHelperUsageDiscoverAt';
  const DISCOVER_GAP = 60 * 60 * 1000;
  const DISCOVER_MAX = 800; // 読むスクリプトの数の上限
  let discovering = null;
  // force: 手動で取り直すとき(1時間の間隔を待たない)
  function discoverAction(force = false) {
    if (discovering) return discovering;
    let last = 0;
    try { last = Number(localStorage.getItem(DISCOVER_KEY)) || 0; } catch (e) {}
    if (!force && Date.now() - last < DISCOVER_GAP) return Promise.resolve(null);
    try { localStorage.setItem(DISCOVER_KEY, String(Date.now())); } catch (e) {}
    discovering = (async () => {
      // 開いているタブが古い版のままでも新しい ID が分かるよう、今の / の HTML から始める
      const html = await (await origFetch.call(window, '/', { credentials: 'same-origin' })).text();
      const seen = new Set();
      const queue = [...new Set(html.match(CHUNK_RE) || [])];
      let n = 0;
      while (queue.length && n < DISCOVER_MAX) {
        const batch = queue.splice(0, 8).filter((u) => !seen.has(u));
        batch.forEach((u) => seen.add(u));
        n += batch.length;
        const texts = await Promise.all(batch.map((u) => origFetch.call(window, `/_next/${u}`).then((r) => (r.ok ? r.text() : '')).catch(() => '')));
        for (const t of texts) {
          const i = t.indexOf(ACTION_NAME);
          if (i >= 0) {
            const m = t.slice(Math.max(0, i - 300), i).match(/createServerReference\)\("([0-9a-f]{40,})"[^)]*$/);
            if (m) return m[1];
          }
          for (const m of t.matchAll(CHUNK_RE)) if (!seen.has(m[0])) queue.push(m[0]);
        }
      }
      return null;
    })().catch(() => null).finally(() => { dbg.discoveredAt = new Date().toLocaleTimeString(); discovering = null; });
    return discovering;
  }
  // 見つけた ID で呼び出しを作り直す(覚えていた呼び出しがあれば、ID だけ差し替える)
  function useAction(id) {
    const base = recipe || { url: '/', headers: { accept: 'text/x-component' }, body: '[{"includeAgreement":true}]' };
    recipe = { ...base, headers: { ...base.headers, 'next-action': id }, at: Date.now(), discovered: true };
    recipeFails = 0;
    dbg.discoveredId = id.slice(0, 8);
    try { localStorage.setItem(RECIPE_KEY, JSON.stringify(recipe)); } catch (e) {}
  }

  const isUsageKey = (k) => Array.isArray(k) && k[0] === 'subscription' && k[2] === 'agreement';

  function post(type, payload) {
    dbg.posts++;
    try { window.postMessage({ source: MSG, type, ...payload }, location.origin); } catch (e) {}
  }

  function postStatus() {
    let err = lastError;
    if (!opts && recipe && !recipeOk()) err = 'Muse が更新され、使用率の取り方が分からなくなりました。ページを読み込み直すか、設定画面の「一般」を一度開いてください';
    post('usage-status', { auto: !!opts || recipeOk(), lastFetchAt, lastError: err, intervalMs: refreshMs() });
  }

  // クエリの結果を渡す(必要な項目だけ)
  function emit(q) {
    const d = q && q.state && q.state.data;
    if (!d || !d.usage || !Number.isFinite(d.usage.percentUsed)) return;
    // Muse 自身が取得した直後に、こちらからも重ねて取り直さないようにする
    if (q.state.dataUpdatedAt) lastFetchAt = Math.max(lastFetchAt, q.state.dataUpdatedAt);
    emitData(d, q.state.dataUpdatedAt || Date.now());
  }
  function emitData(d, at) {
    const u = d.usage;
    dbg.emits++;
    dbg.lastEmit = { percentUsed: u.percentUsed, resetsAt: u.resetsAt, at };
    post('usage', {
      data: {
        percentUsed: u.percentUsed,
        resetsAt: Number.isFinite(u.resetsAt) ? u.resetsAt * 1000 : null,
        quotaStatus: typeof u.quotaStatus === 'string' ? u.quotaStatus : '',
        label: typeof d.usageRowLabel === 'string' ? d.usageRowLabel : '',
        topupBalance: Number.isFinite(d.topupBalance) ? d.topupBalance : null,
        topupTotal: Number.isFinite(d.topupTotal) ? d.topupTotal : null,
        // 追加のトークンの表示(「0%使用済み(残り30億トークン)」)。topupBalance は画面のトークン数とは単位が違う
        // (30億トークンのとき 120000000)ので、残りはこの文字列から読む
        topupLabel: typeof d.topupRowValueLabel === 'string' ? d.topupRowValueLabel : '',
        // プラン(「HATCH_FREE」「Muse無料」)。1週間のトークン数の目安を決めるのに使う(common.js の weeklyTokens)
        tierCode: d.tier && typeof d.tier.tierCode === 'string' ? d.tier.tierCode : '',
        tierName: d.tier && typeof d.tier.name === 'string' ? d.tier.name : '',
        at,
      },
    });
  }

  // ---------- サーバーアクションの呼び出しを覚える・呼び直す ----------
  // 応答(Next.js の RSC 形式。「1:{...}」のような行の並び)から、usage.percentUsed を持つオブジェクトを探す
  function findUsage(o, depth = 0) {
    if (!o || typeof o !== 'object' || depth > 8) return null;
    if (o.usage && typeof o.usage === 'object' && Number.isFinite(o.usage.percentUsed)) return o;
    for (const v of Array.isArray(o) ? o : Object.values(o)) {
      const r = findUsage(v, depth + 1);
      if (r) return r;
    }
    return null;
  }
  function parseUsage(text) {
    if (typeof text !== 'string' || !text.includes('percentUsed')) return null;
    for (const line of text.split('\n')) {
      const m = line.match(/^[0-9a-f]+:(.*)$/);
      for (const src of m ? [m[1]] : [line]) {
        try { const r = findUsage(JSON.parse(src)); if (r) return r; } catch (e) {}
      }
    }
    return null;
  }

  const origFetch = window.fetch;
  function headerObj(h) {
    const out = {};
    if (!h) return out;
    const each = h instanceof Headers ? [...h.entries()] : Array.isArray(h) ? h : Object.entries(h);
    for (const [k, v] of each) out[String(k).toLowerCase()] = String(v);
    return out;
  }
  // Muse のページ自身へのサーバーアクション(POST + Next-Action)で、応答に使用率が入っていたものを覚える
  function learn(input, init, promise) {
    const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    if (method !== 'POST') return;
    const h = { ...headerObj(input && input.headers), ...headerObj(init && init.headers) };
    if (!h['next-action'] || typeof (init && init.body) !== 'string') return;
    const url = new URL(typeof input === 'string' ? input : input.url || String(input), location.href);
    if (url.origin !== location.origin) return;
    const headers = {};
    for (const k of KEEP_HEADERS) if (h[k]) headers[k] = h[k];
    const body = init.body;
    promise.then((res) => res.clone().text()).then((text) => {
      if (!parseUsage(text)) return;
      recipe = { url: url.pathname + url.search, headers, body, at: Date.now() };
      recipeFails = 0;
      try { localStorage.setItem(RECIPE_KEY, JSON.stringify(recipe)); } catch (e) {}
      dbg.learnedAt = new Date().toLocaleTimeString();
      postStatus();
    }).catch(() => {});
  }
  window.fetch = function (input, init) {
    const p = origFetch.apply(this, arguments);
    try { learn(input, init, p); } catch (e) {}
    return p;
  };

  // 覚えた呼び出しで取り直す(設定画面を開いていないとき)
  const callRecipe = () => origFetch.call(window, recipe.url, { method: 'POST', headers: recipe.headers, body: recipe.body, credentials: 'same-origin' });
  const actionGone = (res) => res.status === 409 || res.status === 404 || res.headers.has('x-nextjs-action-not-found');
  async function replay(force = false) {
    if (fetching) return;
    if (!recipeOk()) {
      // 覚えた呼び出しがない・使えなくなったときは、新しい ID を探してみる
      const id = await discoverAction(force);
      if (!id || (recipe && recipe.headers['next-action'] === id)) return;
      useAction(id);
    }
    fetching = true;
    lastAttemptAt = Date.now();
    try {
      let res = await callRecipe();
      if (actionGone(res)) {
        // Muse が更新されてアクションの ID が変わった: 新しい ID を探して1回だけ取り直す
        const old = recipe.headers['next-action'];
        const id = await discoverAction(force);
        if (!id || id === old) { recipeFails = 2; throw new Error(`HTTP ${res.status}(Muse の更新で使用率の取り方が変わりました)`); }
        useAction(id);
        res = await callRecipe();
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = parseUsage(await res.text());
      if (!d) throw new Error('応答に使用率が含まれていません');
      lastFetchAt = Date.now();
      lastError = '';
      recipeFails = 0;
      emitData(d, lastFetchAt);
    } catch (e) {
      recipeFails++;
      lastError = String((e && e.message) || e).slice(0, 200);
    } finally {
      fetching = false;
      postStatus();
    }
  }

  function remember(q) {
    if (q && isUsageKey(q.queryKey) && q.options && typeof q.options.queryFn === 'function') {
      const first = !opts;
      opts = { queryKey: q.queryKey, queryFn: q.options.queryFn };
      if (first) postStatus();
    }
  }

  // ---------- QueryClient を探す ----------
  // 本物の QueryClient か。
  // Muse には、どんなプロパティ名でも関数を返す Proxy(通信クライアントなど)もあり、
  // getQueryCache を「持っている」ように見えるうえ、呼ぶと Muse 側で例外になる(副作用の恐れもある)。
  // ありえない名前のプロパティを読んで(読むだけなら副作用はない)関数が返ってくるものは Proxy とみなして除外し、
  // 残ったものだけ getQueryCache() の戻り値の形を確かめる。
  function isQueryClient(v) {
    if (!v || typeof v !== 'object') return false;
    try {
      if (typeof v.getQueryCache !== 'function' || typeof v.fetchQuery !== 'function') return false;
      if (typeof v['__museHelperNoSuchProp_' + Math.random().toString(36).slice(2)] !== 'undefined') return false;
      const c = v.getQueryCache();
      return !!c && typeof c.getAll === 'function' && typeof c.subscribe === 'function' && Array.isArray(c.getAll());
    } catch (e) {
      return false;
    }
  }

  function findClient() {
    dbg.findAttempts++;
    const host = document.querySelector('[data-message-id]') ||
      [...document.querySelectorAll('body > div *')].find((e) => Object.keys(e).some((k) => k.startsWith('__reactFiber$')));
    if (!host) return null;
    const fk = Object.keys(host).find((k) => k.startsWith('__reactFiber$'));
    if (!fk) return null;
    let f = host[fk];
    // 祖先側に QueryClientProvider がいるはずなので、まず上にたどる
    for (; f; f = f.return) {
      const p = f.memoizedProps;
      for (const v of [p && p.client, p && p.value]) if (isQueryClient(v)) return v;
    }
    return null;
  }

  function attach(client) {
    const cache = client.getQueryCache();
    qc = client;
    cache.getAll().filter((q) => isUsageKey(q.queryKey)).forEach((q) => { remember(q); emit(q); });
    cache.subscribe((ev) => {
      dbg.events++;
      const q = ev && ev.query;
      if (!q || !isUsageKey(q.queryKey)) return;
      dbg.usageEvents++;
      dbg.lastUsageEvent = `${ev.type}/${ev.action && ev.action.type}`;
      remember(q);
      if (ev.type === 'updated' && ev.action && ev.action.type === 'success') emit(q);
    });
    postStatus();
  }

  // ---------- 自動更新 ----------
  async function refresh() {
    if (!qc || !opts || fetching) return;
    fetching = true;
    lastAttemptAt = Date.now();
    try {
      await qc.fetchQuery({ ...opts, staleTime: 0 }); // 成功するとキャッシュの購読経由で emit される
      lastFetchAt = Date.now();
      lastError = '';
    } catch (e) {
      lastError = String((e && e.message) || e).slice(0, 200);
    } finally {
      fetching = false;
      postStatus();
    }
    // Muse 自身の取得が失敗したとき(開いたままのタブが古い版のままなど)は、覚えた呼び出しで取り直す
    if (lastError) await replay();
  }

  function tick() {
    if (!qc) {
      const c = findClient();
      if (c) {
        try { attach(c); } catch (e) { qc = null; dbg.attachError = String((e && e.message) || e).slice(0, 200); }
      }
    }
    // タブが裏にあっても取り直す(バッジや通知・使用率の記録を新しく保つため)。
    // ただし、ほかのタブが間隔の内に取りに行っていれば任せる
    if (fetching || !intervalKnown() || Date.now() - Math.max(lastFetchAt, lastAttemptAt, sharedAt()) < refreshMs()) return;
    if (qc && opts) { markShared(); refresh(); }
    else { markShared(); replay(); } // 覚えた呼び出しがなければ、新しく探す(1時間に1回まで)
  }

  // 調査用: Muse の QueryClient(devtools-main.js から使う。見つかっていなければ探す)
  window.__museQueryClient = () => qc || findClient();

  // 調査用: 今すぐ取り直す(devtools-main.js から使う)
  window.__museUsageRefresh = async () => {
    if (qc && opts) await refresh();
    else {
      await replay(true);
      if (!lastFetchAt && !recipeOk()) return { ok: false, reason: lastError || '取得の方法が分かりません(設定画面の「一般」を一度開いてください)' };
    }
    return { ok: !lastError, lastError, lastFetchAt: lastFetchAt ? new Date(lastFetchAt).toLocaleTimeString() : null };
  };

  // 調査用: DevTools の Console で __museUsageDebug() を実行すると内部状態を返す
  window.__museUsageDebug = () => ({
    clientFound: !!qc,
    fetchRemembered: !!opts,
    actionRemembered: recipe ? { at: new Date(recipe.at).toLocaleString(), fails: recipeFails } : null,
    usageQueriesInCache: qc ? qc.getQueryCache().getAll().filter((q) => isUsageKey(q.queryKey)).map((q) => ({
      status: q.state.status, hasUsage: !!(q.state.data && q.state.data.usage), updatedSecAgo: q.state.dataUpdatedAt ? Math.round((Date.now() - q.state.dataUpdatedAt) / 1000) : null,
    })) : null,
    lastFetchAt: lastFetchAt ? new Date(lastFetchAt).toLocaleTimeString() : null,
    lastError,
    ...dbg,
  });

  // isolated world 側(設定画面など)からの状態の問い合わせ
  window.addEventListener('message', (e) => {
    if (e.source === window && e.data && e.data.source === MSG && e.data.type === 'usage-status-request') postStatus();
  });
  // タブに戻ってきたとき、前回から間隔以上たっていればすぐ取り直す
  // (裏のタブのタイマーは Chrome により間引かれ、1分に1回程度になることがある)
  document.addEventListener('visibilitychange', tick);
  setInterval(tick, 5000);
  tick();
})();
