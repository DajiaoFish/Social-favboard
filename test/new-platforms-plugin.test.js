/**
 * 插件端新平台测试：油管 / TikTok / X
 *
 * 在 vm 里加载 social-favboard/main.js，
 * 校验平台标签、卡片识别、去重记录、以及纯文字卡不生成封面节点。
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  PASS  ' + name);
  } else {
    fail++;
    console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : ''));
  }
}

const BASE = path.resolve(__dirname, '..');
const DIR = path.join(BASE, 'social-favboard');
const src = fs.readFileSync(path.join(DIR, 'main.js'), 'utf8');

class PluginBase {
  constructor(app, manifest) {
    this.app = app;
    this.manifest = manifest || {};
    this._data = {};
  }
  async loadData() {
    return this._data;
  }
  async saveData(d) {
    this._data = d;
  }
  addRibbonIcon() {}
  addCommand() {}
  addSettingTab() {}
}

const mockObsidian = {
  Plugin: PluginBase,
  PluginSettingTab: class {
    constructor(app, plugin) {
      this.app = app;
      this.plugin = plugin;
    }
  },
  Setting: class {},
  Modal: class {},
  Notice: class {
    constructor() {}
  },
  requestUrl: async () => ({ status: 404, arrayBuffer: null }),
  normalizePath: (p) => String(p).replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''),
};

const mockApp = {
  vault: {
    getAbstractFileByPath: () => null,
    adapter: { exists: async () => false, remove: async () => {}, basePath: '/vault' },
    createFolder: async () => {},
    createBinary: async () => {},
    read: async () => '{}',
    getFiles: () => [],
  },
};

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  module: { exports: {} },
  exports: {},
  require: (n) => (n === 'obsidian' ? mockObsidian : require(n)),
  process,
  Buffer,
  URL,
  JSON,
  Math,
  Date,
  Object,
  Array,
  String,
  Number,
  Boolean,
  RegExp,
  Error,
  Map,
  Set,
  Promise,
  Infinity,
  NaN,
  isNaN,
  encodeURIComponent,
  decodeURIComponent,
  window: { require: null },
};
sandbox.global = sandbox;
vm.createContext(sandbox);
vm.runInContext(
  src +
    `
;module.exports.__t = { buildCardText, buildNodes, isCardText, extractIdsFromCanvas, PLATFORM_LABEL, PLATFORMS, countSynced, emptyByPlatform };
`,
  sandbox
);
const Plugin = sandbox.module.exports;
const T = Plugin.__t;

/* =========================================================
 * 一、模块与平台表
 * ========================================================= */
console.log('\n[1] 平台表');
{
  check('模块能加载', typeof Plugin === 'function');
  check('平台表有 6 个平台', T.PLATFORMS.length === 6, T.PLATFORMS);
  check('平台表含 youtube', T.PLATFORMS.includes('youtube'));
  check('平台表含 tiktok', T.PLATFORMS.includes('tiktok'));
  check('平台表含 x', T.PLATFORMS.includes('x'));
  check('油管标签是「油管」', T.PLATFORM_LABEL.youtube === '油管', T.PLATFORM_LABEL.youtube);
  check('TikTok 标签是「TikTok」', T.PLATFORM_LABEL.tiktok === 'TikTok', T.PLATFORM_LABEL.tiktok);
  check('X 标签是「X」', T.PLATFORM_LABEL.x === 'X', T.PLATFORM_LABEL.x);
  check('原有三个标签没变', T.PLATFORM_LABEL.douyin === '抖音' && T.PLATFORM_LABEL.bilibili === 'B站' && T.PLATFORM_LABEL.xhs === '小红书');
}

/* =========================================================
 * 二、卡片正文
 * ========================================================= */
console.log('\n[2] 卡片正文');
{
  const yt = T.buildCardText(
    {
      platform: 'youtube',
      title: '一个油管视频',
      author: '某频道',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      duration: 213,
      at: 0,
    },
    { name: '未分类' }
  );
  check('油管卡片带「油管」标签', yt.indexOf('油管') >= 0, yt);
  check('油管卡片带「打开原视频」', yt.indexOf('[▶ 打开原视频]') >= 0);
  check('油管卡片带时长 3:33', yt.indexOf('3:33') >= 0, yt);

  const tt = T.buildCardText(
    { platform: 'tiktok', title: '一个 TikTok', author: 'someone', url: 'https://www.tiktok.com/@someone/video/7300000000000000001', duration: 15, at: 0 },
    { name: '未分类' }
  );
  check('TikTok 卡片带「TikTok」标签', tt.indexOf('TikTok') >= 0, tt);

  const xt = T.buildCardText(
    { platform: 'x', kind: 'text', title: '一条纯文字推文', author: '某人 @someone', url: 'https://x.com/someone/status/1800000000000000001', at: 0 },
    { name: '未分类' }
  );
  check('X 纯文字卡带「X」标签', /\*\*一条纯文字推文\*\*/.test(xt), xt);
  check('X 纯文字卡不写「原视频」', xt.indexOf('打开原视频') === -1, xt);
  check('X 纯文字卡写「打开原帖」', xt.indexOf('[▶ 打开原帖]') >= 0, xt);

  const xm = T.buildCardText(
    { platform: 'x', kind: 'media', title: '带图推文', url: 'https://x.com/a/status/1800000000000000002', at: 0 },
    { name: '未分类' }
  );
  check('X 带图卡也用「打开原帖」', xm.indexOf('[▶ 打开原帖]') >= 0, xm);
}

/* =========================================================
 * 三、卡片识别（整理白板时靠它认自家卡片）
 * ========================================================= */
console.log('\n[3] 卡片识别');
{
  check('认得油管卡片', T.isCardText('正文\n\n[▶ 打开原视频](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'));
  check('认得 TikTok 卡片', T.isCardText('正文\n\n[▶ 打开原视频](https://www.tiktok.com/@a/video/7300000000000000001)'));
  check('认得 X 卡片', T.isCardText('正文\n\n[▶ 打开原帖](https://x.com/a/status/1800000000000000001)'));
  check('认得 twitter.com 旧域名', T.isCardText('正文\n\n[▶ 打开原帖](https://twitter.com/a/status/1800000000000000001)'));
  check('不把别人的随便一个链接当卡片', T.isCardText('随便一句 https://example.com/x') === false);
}

/* =========================================================
 * 四、去重记录
 * ========================================================= */
console.log('\n[4] 从白板回读去重记录');
{
  const canvas = {
    nodes: [
      { type: 'file', file: 'video-covers/youtube-dQw4w9WgXcQ.jpg' },
      { type: 'text', text: '[▶ 打开原视频](https://www.youtube.com/watch?v=dQw4w9WgXcQ)' },
      { type: 'text', text: '[▶ 打开原视频](https://www.tiktok.com/@a/video/7300000000000000001)' },
      { type: 'text', text: '[▶ 打开原帖](https://x.com/someone/status/1800000000000000001)' },
      { type: 'text', text: '用户自己写的一段话，不是卡片' },
    ],
  };
  const got = T.extractIdsFromCanvas(canvas);
  check('认出油管 id', got.youtube.includes('dQw4w9WgXcQ'), got.youtube);
  check('认出 TikTok id', got.tiktok.includes('7300000000000000001'), got.tiktok);
  check('认出 X id', got.x.includes('1800000000000000001'), got.x);
  check('不会把油管 id 记进抖音', got.douyin.length === 0, got.douyin);
  check('不会把 X id 记进小红书', got.xhs.length === 0, got.xhs);
  check('空表包含全部 6 个键', Object.keys(got).length === 6, Object.keys(got));
  check('countSynced 统计三类共 3 条', T.countSynced(got) === 3, T.countSynced(got));
}

/* =========================================================
 * 五、节点生成
 * ========================================================= */
console.log('\n[5] 节点生成');
{
  const settings = { cardWidth: 340, gapX: 80, gapY: 90, textHeight: 176, maxPerRow: 4 };

  const textOnly = T.buildNodes([], [{ platform: 'x', kind: 'text', title: '纯文字', url: 'https://x.com/a/status/1' }], settings, { name: '未分类', color: '5' });
  check('纯文字卡只生成 1 个文字节点', textOnly.length === 1, textOnly.length);
  check('纯文字卡不生成封面节点', textOnly[0].type === 'text', textOnly[0].type);

  const withCover = T.buildNodes(
    [],
    [{ platform: 'youtube', title: '带封面', url: 'https://www.youtube.com/watch?v=abcdefghijk', imagePath: 'video-covers/youtube-abcdefghijk.jpg' }],
    settings,
    { name: '未分类', color: '5' }
  );
  check('带封面卡生成 2 个节点', withCover.length === 2, withCover.length);
  check('第一个是封面 file 节点', withCover[0].type === 'file');
  check('第二个是文字节点', withCover[1].type === 'text');
}

/* =========================================================
 * 六、旧配置迁移
 * ========================================================= */
console.log('\n[6] 旧配置迁移');
{
  const plugin = new Plugin(mockApp, { id: 'social-favboard', dir: '.obsidian/plugins/social-favboard' });
  plugin._data = { synced: { douyin: ['a'], bilibili: [], xhs: ['b'] } };

  (async () => {
    await plugin.loadSettings();
    const s = plugin.settings.synced;
    check('旧配置保留原有记录', Array.isArray(s.douyin) && s.douyin.length === 1, s.douyin);
    check('迁移后补上 youtube 键', Array.isArray(s.youtube), s.youtube);
    check('迁移后补上 tiktok 键', Array.isArray(s.tiktok), s.tiktok);
    check('迁移后补上 x 键', Array.isArray(s.x), s.x);
    check('新键初始为空', s.youtube.length === 0 && s.tiktok.length === 0 && s.x.length === 0);

    /* 全新安装（没有任何旧配置）也要有六个键 */
    const fresh = new Plugin(mockApp, { id: 'social-favboard', dir: '.obsidian/plugins/social-favboard' });
    fresh._data = {};
    await fresh.loadSettings();
    check('全新安装也有 6 个平台键', Object.keys(fresh.settings.synced).length === 6, Object.keys(fresh.settings.synced));
    check('全新安装各键都是数组', T.PLATFORMS.every((k) => Array.isArray(fresh.settings.synced[k])));

    console.log(`\n========== ${pass} passed, ${fail} failed ==========`);
    process.exit(fail ? 1 : 0);
  })();
}
