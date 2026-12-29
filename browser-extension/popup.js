const $ = (id) => document.getElementById(id);

/* 所有界面文字取自 _locales，跟随浏览器 UI 语言。
   浏览器是中文就显示中文，英文就显示英文，无需自己判断。 */
function t(key, args) {
  try {
    const m = chrome.i18n.getMessage(key, args);
    if (m) return m;
  } catch (e) {
    /* 上下文失效时忽略 */
  }
  return key;
}

function localize() {
  try {
    const lang = chrome.i18n.getUILanguage();
    if (lang) document.documentElement.lang = lang;
  } catch (e) {
    /* ignore */
  }
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    const m = t(key);
    if (m && m !== key) el.textContent = m;
  });
}

localize();

try {
  $('ver').textContent = 'v' + (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '?');
} catch (e) {
  /* ignore */
}

let paused = false;
let lastTotal = 0;

function setMsg(text, isErr) {
  const el = $('msg');
  el.textContent = text || '';
  el.className = 'msg' + (isErr ? ' err' : '');
}

function renderPower() {
  const b = $('toggle');
  b.textContent = paused ? t('btnResume') : t('btnPause');
  b.className = 'power' + (paused ? ' paused' : '');
  $('powerHint').textContent = paused ? t('hintPaused') : t('hintCollecting');
}

chrome.storage.local.get({ sfbPaused: false }, (v) => {
  paused = !!(v && v.sfbPaused);
  renderPower();
});

$('toggle').addEventListener('click', () => {
  paused = !paused;
  renderPower();
  chrome.storage.local.set({ sfbPaused: paused }, () => {
    chrome.runtime.sendMessage({ type: 'sfb-badge', paused: paused });
    setMsg(paused ? t('msgPaused') : t('msgResumed'));
  });
});

/* ---------- 最新 3 个视频 ---------- */
const STATUS = {
  queued: ['stQueued', 'warn'],
  written: ['stWritten', 'ok'],
  dup: ['stDup', 'gray'],
  junk: ['stJunk', 'danger'],
  pending: ['stPending', 'warn'],
  error: ['stError', 'danger'],
};

function fmtDur(s) {
  const n = Number(s) || 0;
  if (!n) return '';
  const m = Math.floor(n / 60);
  const sec = Math.floor(n % 60);
  return m + ':' + String(sec).padStart(2, '0');
}

function updateNote(total) {
  $('listNote').textContent = total ? t('listNote', [String(total)]) : '';
}

function renderSeen(list) {
  const box = $('list');
  box.textContent = '';
  const arr = Array.isArray(list) ? list : [];
  const top = arr.slice(0, 3);

  if (!top.length) {
    const d = document.createElement('div');
    d.className = 'empty';
    d.textContent = t('listEmpty');
    box.appendChild(d);
    updateNote(lastTotal);
    return;
  }

  for (const it of top) {
    /* 只展示，不跳转：不用 <a>，没有 href，点击无反应 */
    const a = document.createElement('div');
    a.className = 'item';

    const th = document.createElement('div');
    th.className = 'thumb';
    if (it.cover) {
      const img = document.createElement('img');
      img.src = it.cover;
      img.alt = '';
      img.addEventListener('error', () => img.remove());
      th.appendChild(img);
    }

    const tx = document.createElement('div');
    tx.className = 'tx';
    const tt = document.createElement('p');
    tt.className = 'tt';
    tt.textContent = it.title || t('untitled');
    const ms = document.createElement('p');
    ms.className = 'ms';
    ms.textContent =
      [it.author, fmtDur(it.duration)].filter(Boolean).join(' · ') || String(it.platform || '');
    tx.appendChild(tt);
    tx.appendChild(ms);

    const st = STATUS[it.status] || STATUS.pending;
    const pill = document.createElement('span');
    pill.className = 'pill ' + st[1];
    pill.textContent = t(st[0]);

    a.appendChild(th);
    a.appendChild(tx);
    a.appendChild(pill);
    box.appendChild(a);
  }
  updateNote(Math.max(lastTotal, arr.length));
}

try {
  chrome.storage.local.get({ sfbSeen: [] }, (st) => renderSeen(st && st.sfbSeen));
} catch (e) {
  renderSeen([]);
}

async function refresh() {
  chrome.runtime.sendMessage({ type: 'sfb-status' }, (res) => {
    if (chrome.runtime.lastError || !res) {
      $('statusText').textContent = t('statusUnknown');
      return;
    }
    const dot = $('dot');
    dot.className = 'dot ' + (res.connected ? 'on' : 'off');
    $('statusText').textContent = res.connected
      ? t('statusConnected')
      : t('statusDisconnected');
    const pending = res.pending || 0;
    lastTotal = res.tally || 0;
    $('tally').textContent = lastTotal;
    $('queued').textContent = res.queued || 0;
    $('written').textContent = res.written || 0;
    $('dup').textContent = res.dup || 0;
    $('junk').textContent = res.junk || 0;
    $('flush').disabled = pending === 0;
    updateNote(Math.max(lastTotal, 0));
  });
}

/* 清空本次采集：五项计数、最新列表、扩展暂存一起清掉，页面里重新开始一轮 */
$('reset').addEventListener('click', () => {
  setMsg(t('msgResetting'));
  chrome.runtime.sendMessage({ type: 'sfb-reset' }, (res) => {
    if (chrome.runtime.lastError || !res || !res.ok) {
      setMsg(t('msgResetFailed'), true);
      refresh();
      return;
    }
    lastTotal = 0;
    $('tally').textContent = '0';
    $('queued').textContent = '0';
    $('written').textContent = '0';
    $('dup').textContent = '0';
    $('junk').textContent = '0';
    $('flush').disabled = true;
    renderSeen([]);
    setMsg(t('msgReset'));
    refresh();
  });
});

$('flush').addEventListener('click', () => {
  if ($('flush').disabled) return;
  setMsg(t('msgSending'));
  chrome.runtime.sendMessage({ type: 'sfb-flush' }, (res) => {
    if (chrome.runtime.lastError || !res) {
      setMsg(t('msgSendFailed'), true);
      refresh();
      return;
    }
    if (!res.ok) {
      setMsg(res.error || t('msgSendFailed'), true);
    } else if (!res.sent && !res.total) {
      setMsg(t('msgNothingToRetry'));
    } else {
      setMsg(t('msgSent', [String(res.sent), String(res.total)]));
    }
    refresh();
  });
});

/* 数字和列表要「及时」：一有变化就更新，不等下一次轮询 */
try {
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !ch) return;
    if (ch.sfbTally) {
      const tt = ch.sfbTally.newValue || {};
      lastTotal = tt.n || 0;
      $('tally').textContent = lastTotal;
      updateNote(Math.max(lastTotal, 0));
    }
    if (ch.sfbPending) {
      const arr = ch.sfbPending.newValue;
      const n = Array.isArray(arr) ? arr.length : 0;
      $('flush').disabled = n === 0;
    }
    if (ch.sfbSeen) {
      renderSeen(ch.sfbSeen.newValue);
    }
    if (ch.sfbStats) {
      const s = ch.sfbStats.newValue || {};
      $('written').textContent = s.written || 0;
      $('queued').textContent = Math.max(0, (s.queued || 0) - (s.written || 0));
      $('dup').textContent = s.dup || 0;
      $('junk').textContent = s.junk || 0;
    }
  });
} catch (e) {
  /* 旧内核没有 onChanged，靠 1.5s 轮询兜底 */
}

refresh();
setInterval(refresh, 1500);
