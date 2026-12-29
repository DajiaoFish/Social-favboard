/**
 * background.js —— 后台服务
 *
 * 负责：把页面收集到的条目暂存到扩展本地存储，并转发给本机的 Obsidian 插件。
 * 只和 127.0.0.1 通信，不接触任何平台。
 */

const PORT_RANGE = [27123, 27124, 27125, 27126, 27127, 27128];
const APP_TAG = 'social-favboard';

/* 界面文案统一取自 _locales，跟随浏览器语言 */
const t = (key, args) => {
  try {
    return chrome.i18n.getMessage(key, args) || key;
  } catch (e) {
    return key;
  }
};

let bridgeCache = null;

async function getBridge(force) {
  if (bridgeCache && !force) return bridgeCache;

  const st = await chrome.storage.local.get(['sfbPort', 'sfbToken']);
  if (st.sfbPort && !force) {
    try {
      const r = await fetch(`http://127.0.0.1:${st.sfbPort}/ping`);
      if (r.ok) {
        const j = await r.json();
        if (j && j.app === APP_TAG) {
          bridgeCache = { port: st.sfbPort, token: j.token || st.sfbToken || '' };
          return bridgeCache;
        }
      }
    } catch (e) {
      /* 落到下面的探测 */
    }
  }

  for (const p of PORT_RANGE) {
    try {
      const r = await fetch(`http://127.0.0.1:${p}/ping`);
      if (!r.ok) continue;
      const j = await r.json();
      if (j && j.app === APP_TAG) {
        bridgeCache = { port: p, token: j.token || '' };
        await chrome.storage.local.set({ sfbPort: p, sfbToken: bridgeCache.token });
        return bridgeCache;
      }
    } catch (e) {
      /* 端口没开，继续试下一个 */
    }
  }
  return null;
}

async function loadPending() {
  const st = await chrome.storage.local.get('sfbPending');
  return Array.isArray(st.sfbPending) ? st.sfbPending : [];
}

/* ---------- 本次采集：统计与最近看到的内容 ----------
 * 一次「打开 / 刷新收藏页」= 一次采集（内容脚本会先发 sfb-session）。
 * 弹窗只显示本次采集的五项：看到 / 待写入 / 已写入 / 已收过 / 被过滤。
 * 每一条都被插件给了结果：
 *   queued 已交给插件排队 / written 已写进白板 / dup 早就收过 / junk 被插件拦下
 *   pending 还在扩展暂存里没送达
 * 这里只存用户本机，最多留 60 条，不发给任何平台。 */
const SEEN_MAX = 2000;

function emptyStats() {
  return { queued: 0, dup: 0, junk: 0, written: 0, startedAt: Date.now() };
}

let statsQueue = Promise.resolve();

async function doBumpStats(delta) {
  if (!delta) return;
  const st = await chrome.storage.local.get({ sfbStats: null });
  let s = st.sfbStats;
  if (!s || typeof s !== 'object') s = emptyStats();
  s.queued = (s.queued || 0) + (delta.queued || 0);
  s.dup = (s.dup || 0) + (delta.dup || 0);
  s.junk = (s.junk || 0) + (delta.junk || 0);
  s.written = (s.written || 0) + (delta.written || 0);
  await chrome.storage.local.set({ sfbStats: s });
}

function bumpStats(delta) {
  statsQueue = statsQueue.then(() => doBumpStats(delta)).catch(() => {});
  return statsQueue;
}

async function readStats() {
  const st = await chrome.storage.local.get({ sfbStats: null });
  const s = st.sfbStats;
  return s && typeof s === 'object' ? s : emptyStats();
}

/* 新一次采集开始：五项计数和最新 3 条一起清零。
   用 Promise 串起来，保证后面的条目/计数一定在清零之后写入。 */
let sessionPending = Promise.resolve();

function startSession() {
  sessionPending = sessionPending
    .then(async () => {
      await chrome.storage.local.set({
        sfbStats: emptyStats(),
        sfbTally: { n: 0, startedAt: Date.now() },
        sfbSeen: [],
        /* 本次采集每个 key 的处理结果（key -> queued/dup/junk/written），
           计数都以它为准，重发同一批不会重复累加，也不受「最近 60 条」上限影响 */
        sfbResults: {},
      });
      lastSyncSig = '';
      /* 通知插件也开新一轮：插件设置页的「已采集 / 未写入队列」跟弹窗同步清零 */
      try {
        const b = await getBridge(false);
        if (b) {
          await fetch(`http://127.0.0.1:${b.port}/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-SFB-Token': b.token },
            body: '{}',
          });
        }
      } catch (e) {
        /* 插件没开 / 连不上不影响采集 */
      }
      scheduleSync(150);
    })
    .catch(() => {});
  return sessionPending;
}

async function countResults(items, results) {
  const st = await chrome.storage.local.get({ sfbResults: {} });
  const map = st.sfbResults && typeof st.sfbResults === 'object' ? st.sfbResults : {};
  const delta = { queued: 0, dup: 0, junk: 0 };
  let changed = false;
  for (const it of items) {
    if (!it || !it.id || !it.platform) continue;
    const k = it.platform + ':' + it.id;
    const r = results && results[k];
    if (r !== 'queued' && r !== 'dup' && r !== 'junk' && r !== 'written') continue;
    const cur = map[k];
    /* 同一个 key 重发时结果一样就不再计数；已写入的不再降级 */
    if (cur === r || cur === 'written') continue;
    map[k] = r;
    delta[r]++;
    changed = true;
  }
  if (changed) {
    await chrome.storage.local.set({ sfbResults: map });
    await bumpStats(delta);
    scheduleSync();
  }
}

async function recordSeen(incoming, results) {
  const st = await chrome.storage.local.get({ sfbSeen: [] });
  const list = Array.isArray(st.sfbSeen) ? st.sfbSeen : [];
  const map = new Map();
  for (const it of list) {
    if (it && it.key) map.set(it.key, it);
  }
  for (const it of incoming) {
    if (!it || !it.id || !it.platform) continue;
    const key = it.platform + ':' + it.id;
    const prev = map.get(key);
    let status = results && results[key] ? results[key] : 'pending';
    /* 已经写进白板的，重发同一批时别被降级回「待写入」 */
    if ((status === 'queued' || status === 'dup' || status === 'pending') && prev && prev.status === 'written') {
      status = 'written';
    }
    map.set(key, {
      key: key,
      platform: it.platform,
      id: String(it.id),
      title: String(it.title || '').slice(0, 200),
      author: String(it.author || '').slice(0, 60),
      cover: String(it.cover || ''),
      duration: Number(it.duration) || 0,
      url: String(it.url || ''),
      at: Number(it.at) || Date.now(),
      status: status,
    });
  }
  const next = Array.from(map.values())
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, SEEN_MAX);
  await chrome.storage.local.set({ sfbSeen: next });
  scheduleSync();
}

async function markWritten(keys) {
  if (!keys || !keys.size) return 0;
  /* 计数以本次采集的 key 结果表为准，不受「最近 60 条」显示上限影响；
     以前只改 sfbSeen 里的条目，超过 60 条之后的写入永远标不上，导致两边数字对不上 */
  const st = await chrome.storage.local.get({ sfbResults: {} });
  const map = st.sfbResults && typeof st.sfbResults === 'object' ? st.sfbResults : {};
  let added = 0;
  for (const k of keys) {
    if (map[k] === 'queued') {
      map[k] = 'written';
      added++;
    }
  }
  if (!added) return 0;
  await chrome.storage.local.set({ sfbResults: map });
  await bumpStats({ written: added });
  /* 展示用的最近列表同步一下状态（仅显示） */
  const st2 = await chrome.storage.local.get({ sfbSeen: [] });
  const list = Array.isArray(st2.sfbSeen) ? st2.sfbSeen : [];
  let changed = 0;
  for (const it of list) {
    if (it && it.status === 'queued' && keys.has(it.key)) {
      it.status = 'written';
      changed++;
    }
  }
  if (changed) await chrome.storage.local.set({ sfbSeen: list });
  scheduleSync(150);
  return added;
}

let tallyQueue = Promise.resolve();

async function doBumpTally(n) {
  const st = await chrome.storage.local.get({ sfbTally: { n: 0 } });
  let t = st.sfbTally;
  if (!t || typeof t !== 'object') t = { n: 0, startedAt: Date.now() };
  t.n = (t.n || 0) + n;
  await chrome.storage.local.set({ sfbTally: t });
  return t.n;
}

/* 多个标签页同时上报时要串行写，否则读-改-写会互相覆盖，数字越抓越少 */
function bumpTally(n) {
  tallyQueue = tallyQueue.then(() => doBumpTally(n)).catch(() => {});
  return tallyQueue;
}

async function readTally() {
  const st = await chrome.storage.local.get({ sfbTally: { n: 0 } });
  const t = st.sfbTally;
  return t && typeof t === 'object' ? t.n || 0 : 0;
}

/* 把这一轮的采集清单推给插件设置页，保证两边「已采集」数字一致。
   只在数据变化时发送，避免频繁写盘；失败（插件没开）就跳过。 */
let syncTimer = null;
let syncRunning = false;
let syncAgain = false;
let lastSyncSig = '';

function scheduleSync(delay) {
  if (syncTimer) return;
  syncTimer = setTimeout(() => {
    syncTimer = null;
    pushSyncSnapshot();
  }, typeof delay === 'number' ? delay : 600);
}

async function pushSyncSnapshot() {
  if (syncRunning) {
    syncAgain = true;
    return;
  }
  syncRunning = true;
  try {
    const st = await chrome.storage.local.get({ sfbSeen: [], sfbTally: { n: 0 }, sfbStats: null, sfbResults: {} });
    const items = Array.isArray(st.sfbSeen) ? st.sfbSeen : [];
    const seen = (st.sfbTally && st.sfbTally.n) || items.length;
    const stat = st.sfbStats || {};
    const sig = [seen, items.length, stat.queued || 0, stat.written || 0, stat.dup || 0, stat.junk || 0, items[0] ? items[0].key + ':' + items[0].status : ''].join('|');
    if (sig === lastSyncSig) return;
    const b = await getBridge(false);
    if (!b) return;
    const res = await fetch(`http://127.0.0.1:${b.port}/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SFB-Token': b.token },
      body: JSON.stringify({ seen, items }),
    });
    if (res.ok) lastSyncSig = sig;
  } catch (e) {
    /* 插件没开 / 网络失败，下次变化再推 */
  } finally {
    syncRunning = false;
    if (syncAgain) {
      syncAgain = false;
      scheduleSync(200);
    }
  }
}

async function savePending(arr) {
  await chrome.storage.local.set({ sfbPending: arr.slice(-5000) });
}

async function postItems(items) {
  const b = await getBridge(false);
  if (!b) throw new Error(t('errNoPlugin'));

  const res = await fetch(`http://127.0.0.1:${b.port}/collect`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-SFB-Token': b.token,
    },
    body: JSON.stringify({ items }),
  });

  if (res.status === 401) {
    bridgeCache = null;
    await chrome.storage.local.remove(['sfbPort', 'sfbToken']);
    throw new Error(t('errBadToken'));
  }
  if (!res.ok) throw new Error(t('errHttp', [String(res.status)]));

  return await res.json();
}

async function handleItems(incoming) {
  const existing = await loadPending();
  const map = new Map();
  for (const it of existing) {
    if (it && it.id) map.set(it.platform + ':' + it.id, it);
  }
  for (const it of incoming) {
    if (it && it.id) map.set(it.platform + ':' + it.id, it);
  }
  const all = Array.from(map.values());
  await savePending(all);

  /* 自检用：记下最近一条能用的链接，弹窗里一眼看出小红书有没有带 xsec_token */
  try {
    const withTok = incoming.filter((it) => it.platform === 'xhs' && /xsec_token=/.test(it.url || ''));
    const last = withTok.length ? withTok[withTok.length - 1] : incoming[incoming.length - 1];
    if (last && last.url) {
      await chrome.storage.local.set({
        sfbLast: {
          url: String(last.url).slice(0, 600),
          platform: last.platform || '',
          kind: last.kind || '',
          at: Date.now(),
        },
      });
    }
  } catch (e) {
    /* ignore */
  }

  let sent = 0;
  let error = '';
  try {
    /*
     * 连以前积压的一起发。
     * 旧版只发 incoming，只要有一次没连上 Obsidian，那批就永远卡在暂存里，
     * 用户看不到任何提示 —— 这正是「滚了半天白板没反应」的根因。
     */
    /* 暂存里的全部发过去，不再只取最后 300 条（取尾部会让更早的条目永远轮不到） */
    const batch = all;
    let batchResults = null;
    try {
      const j = await postItems(batch);
      if (j && j.ok) {
        sent = j.accepted || 0;
        batchResults = (j && j.results) || {};
        await countResults(batch, batchResults);
        /* 插件已经处理过的（含被它过滤掉的）都算送达，不再重发，否则角标永远清不掉 */
        const done = new Set(batch.map((it) => it.platform + ':' + it.id));
        const rest = (await loadPending()).filter((it) => !done.has(it.platform + ':' + it.id));
        await savePending(rest);
      }
    } catch (e) {
      error = (e && e.message) || String(e);
    }

    try {
      if (batchResults) await recordSeen(batch, batchResults);
      else await recordSeen(incoming, null);
    } catch (e) {
      /* 记录失败不影响投递 */
    }
  } catch (e) {
    error = (e && e.message) || String(e);
  }

  await refreshBadge();
  return { ok: !error, sent, total: (await loadPending()).length, error };
}

/**
 * 工具栏角标：
 *   暂停 → OFF（灰）
 *   有积压没送出去 → 数字（橙），用户不用打开弹窗就知道还有东西没进 Obsidian
 *   正常 → 空
 */
async function updateBadge(paused, count) {
  try {
    let text = '';
    if (paused) text = 'OFF';
    else if (count > 0) text = count > 99 ? '99+' : String(count);
    await chrome.action.setBadgeText({ text });

    if (paused) {
      await chrome.action.setBadgeBackgroundColor({ color: '#b4b2a9' });
      await chrome.action.setTitle({ title: t('badgePaused') });
    } else if (count > 0) {
      await chrome.action.setBadgeBackgroundColor({ color: '#e08a3c' });
      await chrome.action.setTitle({ title: t('badgePending', [String(count)]) });
    } else {
      await chrome.action.setBadgeBackgroundColor({ color: '#4a8f5b' });
      await chrome.action.setTitle({ title: t('badgeActive') });
    }
  } catch (e) {
    /* 旧版浏览器可能不支持，不影响主流程 */
  }
}

/* 读一次状态再刷新角标，避免各处重复算 */
async function refreshBadge() {
  let paused = false;
  try {
    const v = await chrome.storage.local.get({ sfbPaused: false });
    paused = !!(v && v.sfbPaused);
  } catch (e) {
    /* ignore */
  }
  const pending = await loadPending();
  await updateBadge(paused, pending.length);
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg) return;

  if (msg.type === 'sfb-badge') {
    refreshBadge();
    return;
  }

  if (msg.type === 'sfb-poke') {
    /* 内容脚本定时轻戳：有变化就把采集清单推给插件，相当于插件那边的「刷新」能拿到最新数据 */
    scheduleSync(100);
    return;
  }

  if (msg.type === 'sfb-session') {
    startSession().then(function () {
      try {
        sendResponse({ ok: true });
      } catch (e) {
        /* ignore */
      }
    });
    return true;
  }

  if (msg.type === 'sfb-items') {
    (async function () {
      try {
        await sessionPending;
        const r = await handleItems(Array.isArray(msg.items) ? msg.items : []);
        sendResponse(r);
      } catch (e) {
        sendResponse({ ok: false, error: (e && e.message) || String(e) });
      }
    })();
    return true;
  }

  if (msg.type === 'sfb-tally') {
    const n = Number(msg.n) || 0;
    if (n > 0) {
      sessionPending.then(() => bumpTally(n)).catch(() => {});
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false });
    }
    return;
  }

  if (msg.type === 'sfb-status') {
    (async function () {
      try {
        await sessionPending;
      } catch (e) {
        /* ignore */
      }
      const b = await getBridge(false);
      const pending = await loadPending();
      const tally = await readTally();

      /* 本次采集计数 + 插件那边的队列条数 / 已写入名单 */
      let queueCount = null;
      try {
        if (b) {
          const r = await fetch(`http://127.0.0.1:${b.port}/state`);
          if (r.ok) {
            const j = await r.json();
            if (j && j.ok) {
              queueCount = Number(j.queueCount) || 0;
              const written = new Set(Array.isArray(j.written) ? j.written : []);
              await markWritten(written);
            }
          }
        }
        const s = await readStats();
        sendResponse({
          connected: !!b,
          port: b ? b.port : null,
          pending: pending.length,
          tally: tally,
          queueCount: queueCount,
          queued: Math.max(0, (s.queued || 0) - (s.written || 0)),
          written: s.written || 0,
          dup: s.dup || 0,
          junk: s.junk || 0,
        });
      } catch (e) {
        const s = await readStats();
        sendResponse({
          connected: !!b,
          port: b ? b.port : null,
          pending: pending.length,
          tally: tally,
          queueCount: null,
          queued: Math.max(0, (s.queued || 0) - (s.written || 0)),
          written: s.written || 0,
          dup: s.dup || 0,
          junk: s.junk || 0,
        });
      }
    })();
    return true;
  }

  if (msg.type === 'sfb-flush') {
    (async function () {
      try {
        await sessionPending;
        const all = await loadPending();
        if (!all.length) {
          sendResponse({ ok: true, sent: 0, total: 0 });
          return;
        }
        const j = await postItems(all);
        const results = (j && j.results) || {};
        try {
          await countResults(all, results);
          await recordSeen(all, results);
        } catch (e) {
          /* 记录失败不影响投递 */
        }
        const done = new Set((j && j.ids) || []);
        const rest = all.filter((it) => !done.has(it.platform + ':' + it.id));
        await savePending(rest);
        sendResponse({ ok: true, sent: (j && j.accepted) || 0, total: rest.length });
      } catch (e) {
        sendResponse({ ok: false, error: (e && e.message) || String(e) });
      }
    })();
    return true;
  }

  if (msg.type === 'sfb-reset') {
    /* 清空本次采集（五项计数、最新列表、扩展暂存），并让页面里的内容脚本重新开始一轮 */
    (async function () {
      try {
        await startSession();
        await savePending([]);
        refreshBadge();
        try {
          chrome.tabs.query({}, function (tabs) {
            for (const tab of tabs || []) {
              if (!tab || tab.id === undefined || tab.id === null) continue;
              try {
                chrome.tabs.sendMessage(tab.id, { type: 'sfb-reset' }, function () {
                  void chrome.runtime.lastError;
                });
              } catch (e) {
                /* 不是收集页 / 页面里没有内容脚本，忽略 */
              }
            }
            sendResponse({ ok: true });
          });
        } catch (e) {
          sendResponse({ ok: true });
        }
      } catch (e) {
        sendResponse({ ok: false, error: (e && e.message) || String(e) });
      }
    })();
    return true;
  }

  if (msg.type === 'sfb-clear') {
    (async function () {
      await savePending([]);
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === 'sfb-reset-bridge') {
    (async function () {
      bridgeCache = null;
      await chrome.storage.local.remove(['sfbPort', 'sfbToken']);
      const b = await getBridge(true);
      sendResponse({ ok: !!b, port: b ? b.port : null });
    })();
    return true;
  }
});

chrome.runtime.onInstalled.addListener(function () {
  getBridge(true);
});

// 浏览器重启后角标要跟着恢复，否则 Icon 上什么都不显示，看不出已暂停 / 还有积压
try {
  refreshBadge();
} catch (e) {
  /* 忽略 */
}
