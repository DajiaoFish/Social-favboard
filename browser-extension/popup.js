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

let paused = false;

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
    $('pending').textContent = pending;
    $('tally').textContent = res.tally || 0;
    $('flush').disabled = pending === 0;
    $('port').textContent = res.port ? '127.0.0.1:' + res.port : '—';
  });

  $('ver').textContent = 'v' + (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '?');

  /* 自检：最近抓到的一条链接长什么样，小红书有没有带上 xsec_token */
  chrome.storage.local.get('sfbLast', (st) => {
    const raw = (st && st.sfbLast && st.sfbLast.url) || '';
    const el = $('lastUrl');
    if (!raw) {
      el.textContent = '—';
      el.title = '';
      return;
    }
    if (/xiaohongshu\.com/.test(raw)) {
      el.textContent = /xsec_token=/.test(raw) ? t('lastXhsOk') : t('lastXhsNoToken');
    } else if (/douyin\.com/.test(raw)) {
      el.textContent = t('lastDouyinOk');
    } else if (/bilibili\.com/.test(raw)) {
      el.textContent = t('lastBiliOk');
    } else if (/youtube\.com/.test(raw)) {
      el.textContent = t('lastYoutubeOk');
    } else if (/tiktok\.com/.test(raw)) {
      el.textContent = t('lastTiktokOk');
    } else if (/(^|\.|\/\/)(x|twitter)\.com/.test(raw)) {
      /* 纯文字推文没有封面，这里直接标出来，免得以为封面下载失败了 */
      el.textContent = (st.sfbLast && st.sfbLast.kind === 'text') ? t('lastXText') : t('lastXOk');
    } else {
      el.textContent = raw.slice(0, 40);
    }
    el.title = raw;
  });
}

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

$('clear').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'sfb-clear' }, () => {
    setMsg(t('msgCleared'));
    refresh();
  });
});

/* 数字要「及时」：抓取一发生就更新，不等下一次轮询 */
try {
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !ch) return;
    if (ch.sfbTally) {
      const tt = ch.sfbTally.newValue || {};
      $('tally').textContent = tt.n || 0;
    }
    if (ch.sfbPending) {
      const arr = ch.sfbPending.newValue;
      const n = Array.isArray(arr) ? arr.length : 0;
      $('pending').textContent = n;
      $('flush').disabled = n === 0;
    }
  });
} catch (e) {
  /* 旧内核没有 onChanged，靠 1.5s 轮询兜底 */
}

refresh();
setInterval(refresh, 1500);
