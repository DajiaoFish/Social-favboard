/**
 * content.js —— 运行在扩展隔离世界
 *
 * 两条数据来源合并去重：
 *   1. 接收 inject.js 从页面主世界转来的接口响应（信息最全）
 *   2. 直接扫已渲染卡片的 DOM（钩子失效时兜底）
 *
 * 全程只读，不发起任何面向平台的请求。
 */
(function () {
  'use strict';
  if (window.__sfbContentReady) return;
  window.__sfbContentReady = true;

  const host = location.hostname;
  let PLAT = null;
  if (/douyin\.com$/i.test(host)) PLAT = 'douyin';
  else if (/bilibili\.com$/i.test(host)) PLAT = 'bilibili';
  else if (/xiaohongshu\.com$/i.test(host)) PLAT = 'xhs';
  else if (/(^|\.)youtube\.com$/i.test(host)) PLAT = 'youtube';
  else if (/(^|\.)tiktok\.com$/i.test(host)) PLAT = 'tiktok';
  else if (/(^|\.)(x|twitter)\.com$/i.test(host)) PLAT = 'x';
  if (!PLAT) return;

  const LINK_PATTERNS = {
    douyin: /\/(?:video|note|slides)\/(\d{15,25})/,
    bilibili: /\/video\/(BV[0-9A-Za-z]{10}|av\d+)/i,
    xhs: /\/(?:explore|discovery\/item)\/([0-9a-f]{16,32})/,
    youtube: /[?&]v=([A-Za-z0-9_-]{11})/,
    tiktok: /\/video\/(\d{15,25})/,
    x: /\/status(?:es)?\/(\d{10,25})/,
  };

  const COVER_HOSTS = {
    douyin: /(douyinpic|byteimg|aweme|douyin\.com)/i,
    bilibili: /(hdslb|bilibili)/i,
    xhs: /(xhscdn|xiaohongshu)/i,
    youtube: /(ytimg\.com|ggpht\.com|youtube\.com)/i,
    tiktok: /(tiktokcdn|ibyteimg|byteoversea|tiktok\.com)/i,
    x: /(twimg\.com)/i,
  };

  /* 无意义标题黑名单：图片 alt 常是 "icon" 这类占位文本 */
  const JUNK_TITLE = /^(icon|图标|头像|avatar|封面|cover|logo|placeholder|img|image|图片|视频|video|直播中|live)$/i;
  /* 平台占位声明（被删除/屏蔽视频的标题就是这段举报页脚），收进来全是垃圾卡 */
  const JUNK_HINT = /违法和不良信息举报|专项举报|算法推荐|网络文化经营许可证|京网文|[\w.+-]+@(?:douyin|bytedance|bilibili|xiaohongshu)\.com|400-\d{3,4}-\d{3,4}/i;

  function isJunkTitle(t) {
    const s = String(t || '').trim();
    if (s.length < 2) return true;
    /* 结构化判定：占位页脚一律是「｜ 某某许可证/声明 ｜」的包裹格式 */
    if (/^[｜|].+[｜|]$/.test(s)) return true;
    return JUNK_TITLE.test(s) || JUNK_HINT.test(s);
  }

  /* DOM 扫描只在「收藏 / 喜欢」这类页面上进行。
     首页、播放页、搜索页一律不扫——那里的视频链接是推荐流和评论区，
     不是你的收藏，扫进来全是垃圾数据。 */
  const PAGE_OK = {
    douyin: () => /^\/user\//i.test(location.pathname || ''),
    bilibili: () => /favlist|medialist|watchlater|toview/i.test(location.pathname || ''),
    /* 个人页的收藏 / 赞过，以及「专辑」页（/board/<id>，已分类的收藏）
       专辑里的笔记只会走专辑页，收藏页看不到，所以这条路径必须认 */
    xhs: () => /\/user\/profile|\/board\/|collected|favorite|liked/i.test(location.pathname || ''),
    /* 油管：只有带 list= 的播放列表页才收。WL=稍后观看，LL=喜欢的视频，PL/UU=自建列表 */
    youtube: () => /[?&]list=/i.test(location.search || ''),
    /* TikTok：只认收藏/点赞这两个页签，别人主页和推荐流一律不收 */
    tiktok: () => /favorite|liked|collection|saved/i.test((location.pathname || '') + (location.search || '')),
    /* X：只认书签页和「喜欢」页，首页时间线和别人的时间线一律不收 */
    x: () => /\/i\/bookmarks/i.test(location.pathname || '') || /\/likes\/?$/i.test(location.pathname || ''),
  };

  const seen = new Set();
  const pending = new Map();

  /* 一次页面生命周期 = 一次采集。首次在收藏/喜欢页真的开始抓时告诉后台清零计数。 */
  const SESSION_ID = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let sessionAnnounced = false;
  function announceSession() {
    if (sessionAnnounced) return;
    if (!PLAT || !PAGE_OK[PLAT] || !PAGE_OK[PLAT]()) return;
    sessionAnnounced = true;
    try {
      chrome.runtime.sendMessage({ type: 'sfb-session', session: SESSION_ID });
    } catch (e) {
      /* 扩展上下文失效，忽略 */
    }
  }

  /* 总开关：paused = true 时彻底停止抓取（不扫描、不接收、不发送） */
  let paused = false;

  function makeUrl(id, author) {
    if (PLAT === 'douyin') return `https://www.douyin.com/video/${id}`;
    if (PLAT === 'bilibili') return id.startsWith('av') ? `https://www.bilibili.com/video/${id}` : `https://www.bilibili.com/video/${id}`;
    if (PLAT === 'youtube') return `https://www.youtube.com/watch?v=${id}`;
    if (PLAT === 'tiktok') {
      const u = String(author || '').replace(/^@/, '');
      return u ? `https://www.tiktok.com/@${u}/video/${id}` : `https://www.tiktok.com/video/${id}`;
    }
    if (PLAT === 'x') {
      const u = String(author || '').replace(/^@/, '').split(/\s+/).pop() || '';
      return u ? `https://x.com/${u}/status/${id}` : `https://x.com/i/status/${id}`;
    }
    return `https://www.xiaohongshu.com/explore/${id}`;
  }

  /* 小红书 2024 底起，笔记页必须带 xsec_token 才能打开，
     否则就是「当前笔记暂时无法浏览，请打开小红书App扫码查看」。
     token 就在页面自己的数据里：接口响应的字段、或卡片 <a> 的 href 参数。
     优先用现成 href，其次用响应里的 token 拼接，都没有才退回裸链接。
     全程不额外发请求。 */
  function xhsUrl(id, href, token, source) {
    if (href && /xsec_token=/i.test(href)) return href;
    if (token) {
      return `https://www.xiaohongshu.com/explore/${id}?xsec_token=${encodeURIComponent(token)}&xsec_source=${source || 'pc_user'}`;
    }
    return `https://www.xiaohongshu.com/explore/${id}`;
  }

  /* 页面卡片链接上没有 token（实测 41 条全是裸链接），
     token 只出现在接口响应的数据里。这里对转来的响应做一次通用扫描：
     任何一层对象只要同时有 note_id/id 和 xsec_token，就记下来备用。
     只读内存里的数据，不发请求。 */
  const tokenMap = new Map();

  function harvestTokens(node, depth) {
    if (!node || typeof node !== 'object' || (depth || 0) > 10) return;
    if (Array.isArray(node)) {
      for (const c of node) harvestTokens(c, (depth || 0) + 1);
      return;
    }
    const tok = node.xsec_token;
    if (typeof tok === 'string' && tok.length > 6) {
      const id = node.note_id || node.id;
      if (typeof id === 'string' && /^[0-9a-f]{16,32}$/i.test(id) && !tokenMap.has(id)) {
        tokenMap.set(id, tok);
        if (tokenMap.size > 5000) {
          tokenMap.delete(tokenMap.keys().next().value);
        }
      }
    }
    for (const k in node) {
      const v = node[k];
      if (v && typeof v === 'object') harvestTokens(v, (depth || 0) + 1);
    }
  }

  /* 从地址栏里捞 token：/explore/<id>?xsec_token=... */
  function harvestNav(href) {
    const m = String(href || '').match(/\/explore\/([0-9a-f]{16,32})[^#]*[?&]xsec_token=([^&#]+)/i);
    if (!m) return false;
    let tok = m[2];
    try {
      tok = decodeURIComponent(tok);
    } catch (e) {
      /* 用原值 */
    }
    if (tokenMap.get(m[1]) !== tok) {
      tokenMap.set(m[1], tok);
      return true;
    }
    return false;
  }

  /* 上报「又抓到几条」：弹窗里的数字靠这个跳动。
     只报真正新进 pending 的条数，接口与 DOM 重复命中不重复计。 */
  function bump(n) {
    if (!n) return;
    try {
      chrome.runtime.sendMessage({ type: 'sfb-tally', n: n, session: SESSION_ID }, function () {
        /* 后台没起来时会报 lastError，读一下消掉，免得控制台刷红字 */
        void chrome.runtime.lastError;
      });
    } catch (e) {
      /* 扩展上下文失效，忽略 */
    }
  }

  /* 给还没 token 的待发送条目补上（来自接口数据的那份） */
  function applyTokens() {
    let changed = false;
    for (const it of pending.values()) {
      if (it.platform === 'xhs' && !hasToken(it.url)) {
        const tok = tokenMap.get(it.id);
        if (tok) {
          it.url = xhsUrl(it.id, '', tok, 'pc_user');
          changed = true;
        }
      }
    }
    if (changed) scheduleFlush();
  }

  function hasToken(u) {
    return /xsec_token=/i.test(String(u || ''));
  }

  function add(item) {
    if (paused) return false;
    if (!item || !item.id) return false;
    announceSession();

    const prev = pending.get(item.id);
    if (prev) {
      /* 同一个 id 可能先被接口抓到（那时没有 xsec_token），后被 DOM 抓到（href 里带 token）。
         这里用后来的信息补齐，避免先到的那条把更好的链接挡掉。 */
      let better = false;
      if (hasToken(item.url) && !hasToken(prev.url)) {
        prev.url = item.url;
        better = true;
      }
      if (!prev.title && item.title) {
        prev.title = item.title;
        better = true;
      }
      if (!prev.cover && item.cover) {
        prev.cover = item.cover;
        better = true;
      }
      if (!prev.author && item.author) {
        prev.author = item.author;
        better = true;
      }
      if (better) scheduleFlush();
      return false;
    }

    if (seen.has(item.id)) return false;
    seen.add(item.id);
    /* 收录时间：抓到的这一刻，卡片上显示到「日」 */
    if (!item.at) item.at = Date.now();
    pending.set(item.id, item);
    return true;
  }

  /* =======================================================
   * 一、接口响应 → 卡片
   * ======================================================= */

  /* ---------- 油管 ----------
     首屏 ytInitialData 和滚动时页面自己发的 browse 响应是同一套结构。
     里面装着 playlistVideoRenderer（经典播放列表项）、videoRenderer、
     lockupViewModel（新版卡片的容器）。递归找这三种，命中即停，不重复计。 */
  function ytText(t) {
    if (!t) return '';
    if (typeof t === 'string') return t;
    if (t.simpleText) return String(t.simpleText);
    if (Array.isArray(t.runs)) return t.runs.map((r) => (r && r.text) || '').join('');
    if (t.content) return typeof t.content === 'string' ? t.content : ytText(t.content);
    return '';
  }

  function ytSeconds(s) {
    const p = String(s || '').split(':').map(Number);
    if (!p.length || p.some(isNaN)) return 0;
    return p.reduce((a, b) => a * 60 + b, 0);
  }

  function ytThumb(id, thumbs) {
    let best = '';
    let bestW = -1;
    if (Array.isArray(thumbs)) {
      for (const t of thumbs) {
        const u = t && (t.url || t.src);
        const w = Number(t && t.width) || 0;
        if (u && w >= bestW) {
          best = String(u);
          bestW = w;
        }
      }
    }
    if (best) return best.replace(/^\/\//, 'https://');
    return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
  }

  function ytItemFromVideo(v) {
    const id = String(v.videoId || '');
    const byline = ytText(v.shortBylineText || v.ownerText || v.longBylineText);
    return {
      id,
      platform: 'youtube',
      title: ytText(v.title).replace(/\s+/g, ' ').trim().slice(0, 300),
      author: byline.replace(/\s+/g, ' ').trim().slice(0, 80),
      cover: ytThumb(id, (v.thumbnail && v.thumbnail.thumbnails) || []),
      url: `https://www.youtube.com/watch?v=${id}`,
      duration: ytSeconds(ytText(v.lengthText)),
      tags: [],
    };
  }

  function ytItemFromLockup(l) {
    const id = String(l.contentId || '');
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
    const md = (l.metadata && l.metadata.lockupMetadataViewModel) || {};
    let byline = '';
    try {
      const rows = md.metadataRows || [];
      for (const r of rows) {
        for (const p of r.metadataParts || []) {
          const t = ytText(p && p.text);
          if (t) {
            byline = t;
            break;
          }
        }
        if (byline) break;
      }
    } catch (e) {
      /* 结构变了就留空，不影响标题和封面 */
    }
    const src =
      (l.contentImage && l.contentImage.thumbnailViewModel && l.contentImage.thumbnailViewModel.image && l.contentImage.thumbnailViewModel.image.sources) || [];
    return {
      id,
      platform: 'youtube',
      title: ytText(md.title).replace(/\s+/g, ' ').trim().slice(0, 300),
      author: String(byline).replace(/\s+/g, ' ').trim().slice(0, 80),
      cover: ytThumb(id, src),
      url: `https://www.youtube.com/watch?v=${id}`,
      duration: 0,
      tags: [],
    };
  }

  function ytWalk(node, out, depth, budget) {
    if (!node || typeof node !== 'object') return;
    if (depth > 32 || budget.n <= 0) return;
    budget.n--;
    if (Array.isArray(node)) {
      for (const c of node) ytWalk(c, out, depth + 1, budget);
      return;
    }
    const pv = node.playlistVideoRenderer;
    if (pv && pv.videoId) {
      out.push(ytItemFromVideo(pv));
      return;
    }
    const vr = node.videoRenderer;
    if (vr && vr.videoId) {
      out.push(ytItemFromVideo(vr));
      return;
    }
    const lk = node.lockupViewModel;
    if (lk && lk.contentId) {
      const it = ytItemFromLockup(lk);
      if (it) out.push(it);
      return;
    }
    for (const k in node) {
      const c = node[k];
      if (c && typeof c === 'object') ytWalk(c, out, depth + 1, budget);
    }
  }

  function uniqById(list) {
    const m = new Map();
    for (const it of list) {
      if (it && it.id && !m.has(it.id)) m.set(it.id, it);
    }
    return Array.from(m.values());
  }

  function parseYouTube(d) {
    /* 只在带 list= 的播放列表页收。首页推荐、搜索结果、单视频页一律不收 */
    if (!PAGE_OK.youtube()) return [];
    const out = [];
    try {
      ytWalk(d, out, 0, { n: 40000 });
    } catch (e) {
      /* 单条结构异常不影响其它 */
    }
    return uniqById(out);
  }

  /* ---------- TikTok ----------
     与抖音同源：itemList[] 里就是完整字段，封面/时长/作者一次给全。
     只认收藏与点赞页，主页作品和推荐流不收。 */
  function parseTikTok(d) {
    if (!PAGE_OK.tiktok()) return [];
    const out = [];
    const list = d.itemList || (d.data && d.data.itemList) || [];
    for (const it of list) {
      if (!it || !it.id) continue;
      const v = it.video || {};
      const uniq = (it.author && (it.author.uniqueId || it.author.nickname)) || '';
      const cover = v.cover || v.originCover || v.dynamicCover || '';
      out.push({
        id: String(it.id),
        platform: 'tiktok',
        title: String(it.desc || '').replace(/\s+/g, ' ').trim().slice(0, 300),
        author: uniq,
        cover: String(cover).replace(/^http:/, 'https:'),
        url: makeUrl(String(it.id), uniq),
        duration: v.duration ? Math.round(Number(v.duration)) : 0,
        tags: (String(it.desc || '').match(/#[^\s#]+/g) || []).map((s) => s.slice(1)).slice(0, 10),
      });
    }
    return out;
  }

  /* ---------- X ----------
     GraphQL 响应嵌套极深，不按固定路径取，而是找「有 rest_id 又有 full_text」
     的对象当推文。引用推文在匹配点上就停住，不往里钻，避免把被引用的推文
     当成单独一条收进来（否则卡片会指向 A 而封面是 B）。 */
  function xItem(r) {
    const lg = r.legacy || {};
    const core = r.core || {};
    const ul = (core.user_results && core.user_results.result && core.user_results.result.legacy) || {};
    const screen = String(ul.screen_name || '');
    const name = String(ul.name || screen);

    /* 长推文正文在 note_tweet 里，legacy.full_text 是被截断的那份 */
    let text = String(lg.full_text || '');
    const note = r.note_tweet && r.note_tweet.note_tweet_results && r.note_tweet.note_tweet_results.result;
    if (note && note.text) text = String(note.text);
    if (!text.trim()) return null;

    const media = (lg.extended_entities && lg.extended_entities.media) || (lg.entities && lg.entities.media) || [];
    let cover = '';
    if (media.length) {
      const m0 = media[0] || {};
      cover = String(m0.media_url_https || m0.media_url || '').replace(/^http:/, 'https:');
      /* 只给 /media/ 下的图加大图参数；视频封帧（amplify_video_thumb）不吃这个参数 */
      if (cover && /\/media\//.test(cover) && !/\?/.test(cover)) cover += '?name=large';
    }

    const id = String(r.rest_id);
    return {
      id,
      platform: 'x',
      /* kind=text 时 cover 为空，插件端据此走「纯文字卡」而不是下载封面 */
      kind: cover ? 'media' : 'text',
      title: text.replace(/\s+/g, ' ').trim().slice(0, 300),
      author: name && screen ? `${name} @${screen}` : screen || name,
      cover,
      url: screen ? `https://x.com/${screen}/status/${id}` : `https://x.com/i/status/${id}`,
      duration: 0,
      tags: (text.match(/#[^\s#]+/g) || []).map((s) => s.slice(1)).slice(0, 10),
    };
  }

  function xWalk(node, out, depth, budget, ids) {
    if (!node || typeof node !== 'object') return;
    if (depth > 16 || budget.n <= 0) return;
    budget.n--;
    if (Array.isArray(node)) {
      for (const c of node) xWalk(c, out, depth + 1, budget, ids);
      return;
    }
    if (node.rest_id && node.legacy && (node.legacy.full_text || (node.note_tweet && node.note_tweet.note_tweet_results))) {
      const it = xItem(node);
      if (it && !ids.has(it.id)) {
        ids.add(it.id);
        out.push(it);
      }
      return;
    }
    for (const k in node) {
      const c = node[k];
      if (c && typeof c === 'object') xWalk(c, out, depth + 1, budget, ids);
    }
  }

  function parseX(d) {
    /* 只在书签页和「喜欢」页收，首页时间线不收 */
    if (!PAGE_OK.x()) return [];
    const out = [];
    try {
      xWalk(d, out, 0, { n: 20000 }, new Set());
    } catch (e) {
      /* 结构变了就当这一批没看懂，下一批再试 */
    }
    return out;
  }

  /* ---------- 小红书 ----------
     一条笔记 → 一张卡片。收藏页、赞过页、专辑页三处的字段是同一套
     （notes / items，每条带 note_id、display_title、cover、user），
     解析只写一份，避免三份逻辑各自漂移。
     有的接口会把字段裹在 note_card 里，这里统一往里让一层。 */
  function xhsItemsFrom(d, url) {
    const out = [];
    const dd = d.data || d;
    const list = dd.notes || dd.items || dd.note_list || [];
    for (const it of list) {
      if (!it) continue;
      const card = it.note_card || it;
      const id = it.note_id || it.id || card.note_id || card.id;
      if (!id) continue;
      const cover =
        (card.cover && (card.cover.url_default || card.cover.url_pre || card.cover.url)) ||
        (Array.isArray(card.image_list) && card.image_list[0] && card.image_list[0].url_default) ||
        '';
      const token = it.xsec_token || card.xsec_token || tokenMap.get(String(id)) || '';
      /* 专辑页的 token 用 pc_board 取，和收藏页分开，免得服务端按来源校验 */
      const source = /board/i.test(url) ? 'pc_board' : /collect/i.test(url) ? 'pc_collect' : 'pc_user';
      out.push({
        id: String(id),
        platform: 'xhs',
        title: String(card.display_title || card.title || it.display_title || it.title || '').trim().slice(0, 300),
        author: (card.user && card.user.nickname) || (it.user && it.user.nickname) || '',
        cover: String(cover).replace(/^http:/, 'https:'),
        url: xhsUrl(String(id), '', token, source),
        duration: 0,
        tags: [].concat((card.note_card && card.note_card.tag_list) || card.tag_list || card.tags || it.tag_list || [])
          .map((x) => (typeof x === 'string' ? x : x && x.name))
          .filter(Boolean)
          .slice(0, 10),
      });
    }
    return out;
  }

  function parsePayload(url, d) {
    const out = [];
    try {
      if (/^yt-initial$/i.test(url) || /youtubei\/v1\//i.test(url)) {
        out.push.apply(out, parseYouTube(d));
      } else if (/item_list/i.test(url)) {
        out.push.apply(out, parseTikTok(d));
      } else if (/\/api\/graphql\//i.test(url)) {
        out.push.apply(out, parseX(d));
      } else if (/aweme\/v1\/web\/aweme\/(favorite|collection)/i.test(url)) {
        const list = d.aweme_list || (d.data && d.data.aweme_list) || [];
        for (const it of list) {
          if (!it || !it.aweme_id) continue;
          const v = it.video || {};
          const coverList =
            (v.cover && v.cover.url_list) ||
            (v.origin_cover && v.origin_cover.url_list) ||
            (v.dynamic_cover && v.dynamic_cover.url_list) ||
            [];
          out.push({
            id: String(it.aweme_id),
            platform: 'douyin',
            title: String(it.desc || '').replace(/\s+/g, ' ').trim().slice(0, 300),
            author: (it.author && it.author.nickname) || '',
            cover: coverList.length ? String(coverList[coverList.length - 1]).replace(/^http:/, 'https:') : '',
            url: `https://www.douyin.com/video/${it.aweme_id}`,
            duration: v.duration ? Math.round(v.duration / 1000) : 0,
            tags: (String(it.desc || '').match(/#[^\s#]+/g) || []).map((s) => s.slice(1)).slice(0, 10),
          });
        }
      } else if (/fav\/resource\/list/i.test(url)) {
        const dd = d.data || d;
        const list = dd.medias || [];
        for (const it of list) {
          if (!it || !it.bvid) continue;
          out.push({
            id: String(it.bvid),
            platform: 'bilibili',
            title: String(it.title || '').trim().slice(0, 300),
            author: (it.upper && it.upper.name) || '',
            cover: String(it.cover || '').replace(/^http:/, 'https:'),
            url: `https://www.bilibili.com/video/${it.bvid}`,
            duration: Number(it.duration) || 0,
            tags: [].concat(it.tags || it.tag_list || []).map((x) => (typeof x === 'string' ? x : x && x.name)).filter(Boolean).slice(0, 10),
          });
        }
      } else if (/history\/toview/i.test(url)) {
        /* B站「稍后再看」：data.list[]，字段比收藏夹的 medias 浅一层，时长已是秒 */
        const dd = d.data || d;
        const list = dd.list || [];
        for (const it of list) {
          if (!it || !it.bvid) continue;
          out.push({
            id: String(it.bvid),
            platform: 'bilibili',
            title: String(it.title || '').trim().slice(0, 300),
            author: (it.owner && it.owner.name) || (it.author && it.author.name) || '',
            cover: String(it.pic || it.cover || '').replace(/^http:/, 'https:'),
            url: `https://www.bilibili.com/video/${it.bvid}`,
            duration: Number(it.duration) || 0,
            tags: [],
          });
        }
      } else if (/note\/user_posted|user\/(collected|liked)|note\/feed|liked_list|collect_list|collected|liked/i.test(url)) {
        out.push.apply(out, xhsItemsFrom(d, url));
      } else if (PLAT === 'xhs' && /board|note_list/i.test(url)) {
        /* 小红书「专辑」（/board/<id>）：接口名不像收藏页那样固定，
           路径或参数里带 board、或叫 note_list，就按同一套字段收。
           专辑页上首页推荐、笔记详情用的不是这两种名字，不会误收。 */
        out.push.apply(out, xhsItemsFrom(d, url));
      }
    } catch (e) {
      /* 单条格式异常不影响其它 */
    }
    return out;
  }

  window.addEventListener('message', function (ev) {
    if (ev.source !== window) return;
    const m = ev.data;
    if (!m || m.__sfbBridge !== 1) return;

    if (m.nav) {
      if (harvestNav(m.nav)) applyTokens();
      return;
    }

    /* token 挖掘只对小红书有意义；油管和 X 的响应动辄几 MB，没必要跟着走一遍 */
    if (PLAT === 'xhs') harvestTokens(m.d);
    const items = parsePayload(m.u || '', m.d);
    applyTokens();
    if (!items.length) return;
    let n = 0;
    for (const it of items) if (add(it)) n++;
    if (n) {
      bump(n);
      scheduleFlush();
    }
  });

  /* =======================================================
   * 二、DOM 兜底扫描
   * ======================================================= */
  function climb(node, maxUp) {
    let cur = node;
    for (let i = 0; i < maxUp && cur; i++) {
      if (cur.querySelector && cur.querySelector('img')) return cur;
      cur = cur.parentElement;
    }
    return (node && node.parentElement) || node;
  }

  function pickImage(box, plat) {
    if (!box) return null;
    const imgs = box.querySelectorAll('img');
    const hostRe = COVER_HOSTS[plat];
    let best = null;
    let bestScore = -1;

    for (const img of imgs) {
      const src = img.currentSrc || img.src || '';
      if (!src || src.startsWith('data:')) continue;
      /* 跳过头像/图标类图片，它们的 alt 几乎都是 "icon" */
      if (/avatar|头像|icon/i.test(img.className || '')) continue;
      const w = img.naturalWidth || img.clientWidth || 0;
      const h = img.naturalHeight || img.clientHeight || 0;
      let score = w * h;
      if (hostRe.test(src)) score += 1e9;
      if (score > bestScore) {
        best = img;
        bestScore = score;
      }
    }
    return best;
  }

  function pickTitle(a, box, img, plat) {
    const candidates = [];

    /* 新平台的选择器不走 class 猜谜，直接认它们的稳定标记 */
    if (box) {
      if (plat === 'x') {
        const tt = box.querySelector('[data-testid="tweetText"]');
        if (tt && tt.innerText) candidates.push(tt.innerText);
      } else if (plat === 'youtube') {
        const yt = box.querySelector('#video-title');
        if (yt) {
          const t = yt.getAttribute && yt.getAttribute('title');
          if (t) candidates.push(t);
          if (yt.textContent) candidates.push(yt.textContent);
        }
      }
    }

    if (img && img.alt) candidates.push(img.alt);

    if (box) {
      const t = box.querySelector('[class*="title"],[class*="desc"],[class*="caption"]');
      if (t && t.textContent) candidates.push(t.textContent);
    }
    if (a.title) candidates.push(a.title);
    const aria = a.getAttribute('aria-label');
    if (aria) candidates.push(aria);
    if (box) {
      const lines = (box.innerText || '')
        .split('\n')
        .map((s) => s.trim())
        .filter((s) => s.length > 1 && s.length < 200)
        .sort((x, y) => y.length - x.length);
      candidates.push.apply(candidates, lines);
    }

    /* 逐个候选挑，跳过 "icon" 这类占位文本 */
    for (const c of candidates) {
      const s = String(c || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      if (!isJunkTitle(s)) return s;
    }
    return '';
  }

  function pickAuthor(box, plat) {
    if (!box) return '';
    /* X 的作者在 User-Name 区块里，class 是乱的，只认 data-testid 和 href */
    if (plat === 'x') {
      const un = box.querySelector('[data-testid="User-Name"] a[href^="/"]');
      if (un) {
        const h = String(un.getAttribute('href') || '').split('/').filter(Boolean)[0];
        if (h && h.length < 25) return h;
      }
    }
    const el = box.querySelector('[class*="author"],[class*="up-name"],[class*="nickname"],[class*="username"]');
    if (el && el.textContent) {
      const t = el.textContent.trim();
      if (t && t.length < 40) return t;
    }
    const lines = (box.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean);
    for (const t of lines) {
      if (/^@/.test(t)) return t.replace(/^@/, '').slice(0, 40);
    }
    return '';
  }

  function scanDom() {
    const re = LINK_PATTERNS[PLAT];
    if (!re) return 0;

    const pageOk = PAGE_OK[PLAT];
    if (pageOk && !pageOk()) return 0;
    announceSession();

    const anchors = document.querySelectorAll('a[href]');
    let added = 0;

    for (const a of anchors) {
      let href = '';
      try {
        href = a.href || '';
      } catch (e) {
        continue;
      }
      const m = href.match(re);
      if (!m) continue;

      const id = m[1];
      if (!id || seen.has(id)) continue;

      const box = climb(a, 6);
      const img = pickImage(box, PLAT);
      const title = pickTitle(a, box, img, PLAT);

      /* 标题是 "icon" 这类占位文本 → 大概率不是真视频卡片，丢弃 */
      if (isJunkTitle(title)) continue;

      const author = pickAuthor(box, PLAT);
      const cover = img ? img.currentSrc || img.src || '' : '';

      if (add({
        id,
        platform: PLAT,
        ...(PLAT === 'x' ? { kind: cover ? 'media' : 'text' } : {}),
        title,
        author,
        cover,
        url: PLAT === 'xhs' ? xhsUrl(id, href, '', '') : makeUrl(id, author),
        duration: 0,
      })) {
        added++;
      }
    }
    return added;
  }

  /* =======================================================
   * 三、节流调度
   * ======================================================= */
  let scanTimer = null;
  let flushTimer = null;
  let tickTimer = null;
  let pokeTimer = null;
  let mo = null;

  function scheduleScan() {
    if (paused || scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      const n = scanDom();
      if (n) {
        bump(n);
        scheduleFlush();
      }
    }, 900);
  }

  function scheduleFlush() {
    if (paused) return;
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 2600);
  }

  /* 小红书 token 最可靠的来源是页面里卡片的 <a href>。
     发送前统一给还没有 token 的条目补一次，只读当前 DOM，不发任何请求。 */
  function repairXhsUrls(items) {
    if (PLAT !== 'xhs') return;

    /* 第一优先：接口响应里收来的 token */
    for (const it of items) {
      if (it.platform === 'xhs' && !hasToken(it.url)) {
        const tok = tokenMap.get(it.id);
        if (tok) it.url = xhsUrl(it.id, '', tok, 'pc_user');
      }
    }

    /* 第二优先：页面卡片 href（实测这个页面上没有，留作兜底） */
    const need = items.filter(function (it) {
      return it.platform === 'xhs' && !hasToken(it.url);
    });
    if (!need.length) return;

    const map = new Map();
    try {
      const anchors = document.querySelectorAll('a[href]');
      for (const a of anchors) {
        const href = a.href || '';
        if (!hasToken(href)) continue;
        const m = href.match(LINK_PATTERNS.xhs);
        if (m && m[1] && !map.has(m[1])) map.set(m[1], href);
      }
    } catch (e) {
      return;
    }

    for (const it of need) {
      const href = map.get(it.id);
      if (href) it.url = href;
    }
  }

  function flush() {
    if (!pending.size) return;
    const items = Array.from(pending.values()).slice(0, 200);
    repairXhsUrls(items);
    try {
      chrome.runtime.sendMessage({ type: 'sfb-items', items: items, session: SESSION_ID }, function (res) {
        if (chrome.runtime.lastError) return;
        if (res && res.ok) {
          for (const it of items) pending.delete(it.id);
          /* 一次最多送 200 条；还有剩的接着排下一批，别让它们滞留在页面暂存里 */
          if (pending.size) scheduleFlush();
        }
      });
    } catch (e) {
      /* 扩展上下文失效（比如刚更新），忽略 */
    }
  }

  function boot() {
    if (tickTimer) return;
    /* 直接打开带 token 的笔记地址时，先把地址里的 token 记下来 */
    try {
      harvestNav(location.href);
    } catch (e) {
      /* ignore */
    }
    scheduleScan();
    try {
      if (!mo) {
        mo = new MutationObserver(function () {
          scheduleScan();
        });
        mo.observe(document.body, { childList: true, subtree: true });
      }
    } catch (e) {
      /* body 还没准备好 */
    }
    // 兜底：定时全扫一次
    tickTimer = setInterval(scheduleScan, 12000);
    // 每 2.5 秒轻戳一次后台，让插件设置页能同步到最新采集清单
    if (!pokeTimer) {
      pokeTimer = setInterval(function () {
        try {
          chrome.runtime.sendMessage({ type: 'sfb-poke' }, function () {
            void chrome.runtime.lastError;
          });
        } catch (e) {
          /* ignore */
        }
      }, 2500);
    }
  }

  /* 彻底停下：清掉所有定时器、断开 DOM 监听 */
  function halt() {
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (mo) {
      try {
        mo.disconnect();
      } catch (e) {
        /* 忽略 */
      }
      mo = null;
    }
  }

  /* 暂停 / 恢复。互斥且幂等，重复调用不会产生副作用。 */
  function applyPause(p) {
    p = !!p;
    if (p === paused) return;
    paused = p;
    if (paused) {
      flush(); // 已抓到手的先送出去，不丢数据
      halt();
    } else {
      boot();
    }
    updateBadge();
  }

  /* 标签页标题旁边挂个记号，不看弹窗也知道停没停 */
  function updateBadge() {
    try {
      chrome.runtime.sendMessage({ type: 'sfb-badge', paused: paused });
    } catch (e) {
      /* 扩展上下文失效，忽略 */
    }
  }

  /* 从共享存储读开关状态，并跟随变化（所有标签页立即同步） */
  function watchPause() {
    try {
      chrome.storage.local.get({ sfbPaused: false }, function (v) {
        const p = !!(v && v.sfbPaused);
        if (p) {
          paused = true;
          updateBadge();
        } else {
          boot();
        }
      });
      chrome.storage.onChanged.addListener(function (ch, area) {
        if (area !== 'local' || !ch || !ch.sfbPaused) return;
        applyPause(ch.sfbPaused.newValue);
      });
    } catch (e) {
      /* 没有 chrome API（比如测试环境），直接按开启处理 */
      boot();
    }
  }

  /* 弹窗里点「清空本次采集」：清掉本页已扫记录和未发送暂存，重新开始一轮采集 */
  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || msg.type !== 'sfb-reset') return;
      seen.clear();
      pending.clear();
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      sessionAnnounced = false;
      announceSession();
      scheduleScan();
      try {
        sendResponse({ ok: true });
      } catch (e) {
        /* ignore */
      }
      return true;
    });
  } catch (e) {
    /* 没有 chrome API（测试环境），忽略 */
  }

  // 调试出口：方便在控制台核对解析结果，也用于自动化测试
  window.__sfbTest = {
    parsePayload,
    parseYouTube,
    parseTikTok,
    parseX,
    xhsItemsFrom,
    pickTitle,
    pickAuthor,
    pickImage,
    makeUrl,
    xhsUrl,
    hasToken,
    repairXhsUrls,
    harvestTokens,
    harvestNav,
    tokenMap,
    pending,
    isJunkTitle,
    scanDom,
    PAGE_OK,
    add,
    setPaused: function (p) {
      paused = !!p;
    },
    isPaused: function () {
      return paused;
    },
  };

  if (document.body) watchPause();
  else document.addEventListener('DOMContentLoaded', watchPause, { once: true });
})();
