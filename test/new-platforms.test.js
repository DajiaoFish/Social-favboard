/**
 * 新平台解析测试：油管 / TikTok / X
 *
 * 直接在 vm 里加载扩展的 content.js，喂真实的响应结构进去，
 * 校验解析结果、页面闸门、以及「没有自动滚动」这条底线。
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
const EXT = path.join(BASE, 'browser-extension');
const src = fs.readFileSync(path.join(EXT, 'content.js'), 'utf8');

function load(hostname, pathname, search) {
  const loc = { hostname, pathname: pathname || '/', search: search || '', href: '' };
  const sandbox = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    location: loc,
    chrome: { runtime: { sendMessage() {}, lastError: null } },
    document: { body: null, querySelectorAll: () => [], addEventListener: () => {} },
    JSON,
    Object,
    Array,
    String,
    Number,
    Math,
    Date,
    RegExp,
    Map,
    Set,
    Promise,
    Error,
    isNaN,
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = () => {};
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { T: sandbox.__sfbTest, loc };
}

/* =========================================================
 * 底线：扩展不做任何滚动
 * ========================================================= */
console.log('\n[0] 底线：扩展自己不滚动页面');
{
  check('content.js 里没有 scrollTo/scrollBy/scroll 调用', !/\.scroll(To|By|IntoView)?\s*\(/.test(src));
  check('content.js 里没有 wheel 事件模拟', !/dispatchEvent\s*\(\s*new\s+WheelEvent/.test(src));
  check('content.js 里没有 IntersectionObserver 驱动滚动', !/IntersectionObserver/.test(src));
  check('inject.js 里同样没有滚动代码', !/scroll|wheel/i.test(fs.readFileSync(path.join(EXT, 'inject.js'), 'utf8')));
}

/* =========================================================
 * 一、油管
 * ========================================================= */
console.log('\n[1] 油管：稍后观看 / 喜欢 的播放列表');
{
  const { T } = load('www.youtube.com', '/playlist', '?list=WL');

  const ytInitial = {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      itemSectionRenderer: {
                        contents: [
                          {
                            playlistVideoRenderer: {
                              videoId: 'dQw4w9WgXcQ',
                              title: { runs: [{ text: 'Rick Astley - Never Gonna Give You Up' }] },
                              thumbnail: {
                                thumbnails: [
                                  { url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/default.jpg', width: 120, height: 90 },
                                  { url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', width: 480, height: 360 },
                                ],
                              },
                              lengthText: { simpleText: '3:33' },
                              shortBylineText: { runs: [{ text: 'Rick Astley' }] },
                            },
                          },
                          {
                            playlistVideoRenderer: {
                              videoId: 'abcdefghijk',
                              title: { simpleText: '没有作者字段的视频' },
                              thumbnail: { thumbnails: [] },
                              lengthText: { simpleText: '1:02:05' },
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };

  const out = T.parsePayload('yt-initial', ytInitial);
  check('首屏解析出 2 条', out.length === 2, out.length);

  const a = out[0] || {};
  check('标题正确', a.title === 'Rick Astley - Never Gonna Give You Up', a.title);
  check('作者正确', a.author === 'Rick Astley', a.author);
  check('封面取最大尺寸（480 那张）', a.cover === 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', a.cover);
  check('时长 3:33 -> 213 秒', a.duration === 213, a.duration);
  check('链接是 watch?v=', a.url === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', a.url);
  check('平台标记为 youtube', a.platform === 'youtube', a.platform);

  const b = out[1] || {};
  check('缺作者时不报错，留空', b.author === '');
  check('缺缩略图时兜底拼 hqdefault', b.cover === 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg', b.cover);
  check('时长 1:02:05 -> 3725 秒', b.duration === 3725, b.duration);

  /* 新版 lockupViewModel（油管正在逐步替换旧渲染器） */
  const lockup = {
    contents: {
      lockupViewModel: {
        contentId: 'zzzzzzzzzzz',
        metadata: {
          lockupMetadataViewModel: {
            title: { content: '新版卡片标题' },
            metadataRows: [
              { metadataParts: [{ text: { content: '某频道' } }, { text: { content: '12万次观看' } }] },
            ],
          },
        },
        contentImage: {
          thumbnailViewModel: {
            image: {
              sources: [
                { url: 'https://i.ytimg.com/vi/zzzzzzzzzzz/hqdefault.jpg', width: 480, height: 360 },
                { url: 'https://i.ytimg.com/vi/zzzzzzzzzzz/hq720.jpg', width: 1280, height: 720 },
              ],
            },
          },
        },
      },
    },
  };
  const lo = T.parsePayload('yt-initial', lockup);
  check('lockupViewModel 也能解析', lo.length === 1, lo.length);
  check('lockup 标题正确', lo[0] && lo[0].title === '新版卡片标题', lo[0] && lo[0].title);
  check('lockup 作者取第一个元数据', lo[0] && lo[0].author === '某频道', lo[0] && lo[0].author);
  check('lockup 封面取最大尺寸', lo[0] && lo[0].cover === 'https://i.ytimg.com/vi/zzzzzzzzzzz/hq720.jpg', lo[0] && lo[0].cover);

  /* 滚动时页面自己发的 continuation 响应 */
  const cont = T.parsePayload('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', ytInitial);
  check('browse continuation 走同一套解析', cont.length === 2, cont.length);

  /* 页面闸门 */
  const { T: T2 } = load('www.youtube.com', '/watch', '?v=dQw4w9WgXcQ');
  check('单视频页不解析（没有 list=）', T2.parsePayload('yt-initial', ytInitial).length === 0);
  check('PAGE_OK：单视频页为 false', T2.PAGE_OK.youtube() === false);

  const { T: T3 } = load('www.youtube.com', '/playlist', '?list=LL');
  check('喜欢的视频页（list=LL）允许', T3.PAGE_OK.youtube() === true);
  check('喜欢的视频页能解析', T3.parsePayload('yt-initial', ytInitial).length === 2);
}

/* =========================================================
 * 二、TikTok
 * ========================================================= */
console.log('\n[2] TikTok：收藏 / 点赞');
{
  const { T } = load('www.tiktok.com', '/@someone/favorites', '');

  const payload = {
    statusCode: 0,
    itemList: [
      {
        id: '7300000000000000001',
        desc: '这个转场好厉害 #剪辑 #教程',
        author: { uniqueId: 'someone', nickname: '某人' },
        video: {
          duration: 15,
          cover: 'http://p16-sign-va.tiktokcdn.com/obj/tos-maliva-p-0068/cover.jpeg',
          originCover: 'http://p16-sign-va.tiktokcdn.com/origin.jpeg',
        },
        stats: { diggCount: 1000 },
      },
      {
        id: '7300000000000000002',
        desc: '没有封面的那条',
        author: { uniqueId: 'another' },
        video: {},
      },
    ],
  };

  const out = T.parsePayload('https://www.tiktok.com/api/post/item_list/?aid=1988&count=20', payload);
  check('解析出 2 条', out.length === 2, out.length);

  const a = out[0] || {};
  check('标题正确', a.title === '这个转场好厉害 #剪辑 #教程', a.title);
  check('作者取 uniqueId', a.author === 'someone', a.author);
  check('封面转 https', a.cover === 'https://p16-sign-va.tiktokcdn.com/obj/tos-maliva-p-0068/cover.jpeg', a.cover);
  check('时长 15 秒', a.duration === 15, a.duration);
  check('链接带作者名', a.url === 'https://www.tiktok.com/@someone/video/7300000000000000001', a.url);
  check('平台标记为 tiktok', a.platform === 'tiktok', a.platform);
  check('话题被抽出来', a.tags.join(',') === '剪辑,教程', a.tags);

  check('无封面时 cover 为空', out[1] && out[1].cover === '', out[1] && out[1].cover);
  check('无封面时链接仍带作者', out[1] && out[1].url === 'https://www.tiktok.com/@another/video/7300000000000000002');

  /* 页面闸门：推荐流 / 别人主页不该收 */
  const { T: feed } = load('www.tiktok.com', '/foryou', '');
  check('推荐流不解析', feed.parsePayload('https://www.tiktok.com/api/post/item_list/', payload).length === 0);

  const { T: profile } = load('www.tiktok.com', '/@someone', '');
  check('别人主页作品不解析', profile.parsePayload('https://www.tiktok.com/api/post/item_list/', payload).length === 0);

  const { T: liked } = load('www.tiktok.com', '/@someone/liked', '');
  check('点赞页允许', liked.PAGE_OK.tiktok() === true);
  check('点赞页能解析', liked.parsePayload('https://www.tiktok.com/api/post/item_list/', payload).length === 2);
}

/* =========================================================
 * 三、X
 * ========================================================= */
console.log('\n[3] X：书签 / 喜欢');
{
  const { T } = load('x.com', '/i/bookmarks', '');

  const graphql = {
    data: {
      bookmark_timeline_v2: {
        timeline: {
          instructions: [
            {
              type: 'TimelineAddEntries',
              entries: [
                {
                  entryId: 'tweet-1800000000000000001',
                  content: {
                    itemContent: {
                      tweet_results: {
                        result: {
                          __typename: 'Tweet',
                          rest_id: '1800000000000000001',
                          core: {
                            user_results: { result: { legacy: { screen_name: 'someone', name: '某人' } } },
                          },
                          legacy: {
                            full_text: '一条带图的推文 #设计',
                            extended_entities: {
                              media: [
                                { media_url_https: 'https://pbs.twimg.com/media/ABC123.jpg' },
                                { media_url_https: 'https://pbs.twimg.com/media/DEF456.jpg' },
                              ],
                            },
                          },
                        },
                      },
                    },
                  },
                },
                {
                  entryId: 'tweet-1800000000000000002',
                  content: {
                    itemContent: {
                      tweet_results: {
                        result: {
                          __typename: 'Tweet',
                          rest_id: '1800000000000000002',
                          core: {
                            user_results: { result: { legacy: { screen_name: 'writer', name: '写字的人' } } },
                          },
                          legacy: { full_text: '纯文字的一条，没有图。' },
                        },
                      },
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    },
  };

  const out = T.parsePayload('https://x.com/i/api/graphql/abc123/Bookmarks', graphql);
  check('解析出 2 条', out.length === 2, out.length);

  const a = out[0] || {};
  check('带图推文：kind = media', a.kind === 'media', a.kind);
  check('带图推文：取首图并加 name=large', a.cover === 'https://pbs.twimg.com/media/ABC123.jpg?name=large', a.cover);
  check('带图推文：作者 = 昵称 @账号', a.author === '某人 @someone', a.author);
  check('带图推文：链接指向原推', a.url === 'https://x.com/someone/status/1800000000000000001', a.url);
  check('带图推文：正文当标题', a.title === '一条带图的推文 #设计', a.title);
  check('话题被抽出来', a.tags.join(',') === '设计', a.tags);

  const b = out[1] || {};
  check('纯文字推文：kind = text', b.kind === 'text', b.kind);
  check('纯文字推文：cover 为空（不走下载封面）', b.cover === '', b.cover);
  check('纯文字推文：正文保留', b.title === '纯文字的一条，没有图。', b.title);

  /* 视频推文：media_url_https 就是封帧，不加 name=large */
  const video = {
    data: {
      timeline: {
        entries: [
          {
            content: {
              itemContent: {
                tweet_results: {
                  result: {
                    rest_id: '1800000000000000003',
                    core: { user_results: { result: { legacy: { screen_name: 'vid', name: '拍视频的' } } } },
                    legacy: {
                      full_text: '一段视频',
                      extended_entities: {
                        media: [
                          {
                            type: 'video',
                            media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/123/img/xyz.jpg',
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    },
  };
  const vo = T.parsePayload('https://x.com/i/api/graphql/q/Likes', video);
  check('视频推文：封面用封帧', vo[0] && vo[0].cover === 'https://pbs.twimg.com/amplify_video_thumb/123/img/xyz.jpg', vo[0] && vo[0].cover);
  check('视频推文：kind = media', vo[0] && vo[0].kind === 'media');

  /* 长推文：正文在 note_tweet 里 */
  const longTweet = {
    data: {
      timeline: {
        entries: [
          {
            content: {
              itemContent: {
                tweet_results: {
                  result: {
                    rest_id: '1800000000000000004',
                    core: { user_results: { result: { legacy: { screen_name: 'long', name: '长文' } } } },
                    legacy: { full_text: '开头一小段… https://t.co/xxx' },
                    note_tweet: { note_tweet_results: { result: { text: '这才是完整的正文，后面还有很长很长一段。' } } },
                  },
                },
              },
            },
          },
        ],
      },
    },
  };
  const lt = T.parsePayload('https://x.com/i/api/graphql/q/Bookmarks', longTweet);
  check('长推文取 note_tweet 的完整正文', lt[0] && lt[0].title === '这才是完整的正文，后面还有很长很长一段。', lt[0] && lt[0].title);

  /* 引用推文：外层没图、被引用的有图 → 只收外层，且不被当成图卡 */
  const quoted = {
    data: {
      timeline: {
        entries: [
          {
            content: {
              itemContent: {
                tweet_results: {
                  result: {
                    rest_id: '1800000000000000005',
                    core: { user_results: { result: { legacy: { screen_name: 'outer', name: '转发的人' } } } },
                    legacy: { full_text: '看看这条' },
                    quoted_status_result: {
                      result: {
                        rest_id: '1800000000000000099',
                        core: { user_results: { result: { legacy: { screen_name: 'inner', name: '被引用的人' } } } },
                        legacy: {
                          full_text: '被引用的原文',
                          extended_entities: {
                            media: [{ media_url_https: 'https://pbs.twimg.com/media/QUOTED.jpg' }],
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    },
  };
  const qo = T.parsePayload('https://x.com/i/api/graphql/q/Bookmarks', quoted);
  check('引用推文只收外层 1 条', qo.length === 1, qo.length);
  check('引用推文不拿被引用的图当封面', qo[0] && qo[0].cover === '', qo[0] && qo[0].cover);
  check('引用推文走纯文字卡', qo[0] && qo[0].kind === 'text');

  /* 页面闸门 */
  const { T: home } = load('x.com', '/home', '');
  check('首页时间线不解析', home.parsePayload('https://x.com/i/api/graphql/q/HomeTimeline', graphql).length === 0);

  const { T: tw } = load('twitter.com', '/i/bookmarks', '');
  check('twitter.com 旧域名也认', tw.PLAT_OK !== undefined || tw.PAGE_OK.x() === true);
  check('twitter.com 能解析书签', tw.parsePayload('https://twitter.com/i/api/graphql/q/Bookmarks', graphql).length === 2);

  const { T: likes } = load('x.com', '/someone/likes', '');
  check('喜欢页允许', likes.PAGE_OK.x() === true);
  check('喜欢页能解析', likes.parsePayload('https://x.com/i/api/graphql/q/Likes', graphql).length === 2);
}

/* =========================================================
 * 四、原有三个平台照旧
 * ========================================================= */
console.log('\n[4] 原有三平台没被改坏');
{
  const { T } = load('www.douyin.com', '/user/self', '');
  const d = T.parsePayload('https://www.douyin.com/aweme/v1/web/aweme/favorite/', {
    aweme_list: [
      {
        aweme_id: '7300000000000000001',
        desc: '这个转场好厉害',
        author: { nickname: '某某导演' },
        video: { duration: 15200, cover: { url_list: ['http://p3-sign.douyinpic.com/a.jpeg'] } },
      },
    ],
  });
  check('抖音仍解析 1 条', d.length === 1);
  check('抖音时长仍是秒', d[0].duration === 15);

  const { T: B } = load('www.bilibili.com', '/medialist/play/ml1', '');
  const b = B.parsePayload('https://api.bilibili.com/x/v3/fav/resource/list?media_id=1', {
    data: { medias: [{ bvid: 'BV1xx411c7mD', title: '建模教程', cover: 'http://i0.hdslb.com/a.jpg', duration: 305, upper: { name: 'UP' } }] },
  });
  check('B站仍解析 1 条', b.length === 1);
  check('B站标题正确', b[0].title === '建模教程');

  const { T: X } = load('www.xiaohongshu.com', '/user/profile/abc/collected', '');
  const x = X.parsePayload('https://edith.xiaohongshu.com/api/sns/web/v1/user/collected', {
    data: { notes: [{ note_id: '65f0a1b2c3d4e5f60718293a', display_title: '配色参考', user: { nickname: '设计薯' } }] },
  });
  check('小红书仍解析 1 条', x.length === 1);
  check('小红书链接仍正确', x[0].url === 'https://www.xiaohongshu.com/explore/65f0a1b2c3d4e5f60718293a');
}

/* =========================================================
 * 四之二、小红书的专辑（/board/<id>）
 * 收藏页看不到已归进专辑的笔记，专辑页必须单独认。
 * ========================================================= */
console.log('\n[4b] 小红书专辑：/board/<id>');
{
  const { T, loc } = load('www.xiaohongshu.com', '/board/6b1ccb6e000000003100bab1', '?source=web_user_page');
  check('专辑页通过页面闸门', T.PAGE_OK.xhs() === true, loc.pathname);

  const board = T.parsePayload('https://edith.xiaohongshu.com/api/sns/web/v1/board/note_list?board_id=6b1ccb6e000000003100bab1', {
    code: 0,
    data: {
      notes: [
        { note_id: '65f0a1b2c3d4e5f607183001', display_title: '美术：明暗关系', cover: { url_default: 'http://sns-webpic-qc.xhscdn.com/b.jpg' }, user: { nickname: '大小角鱼' } },
      ],
    },
  });
  check('专辑解析出 1 条', board.length === 1, board.length);
  check('专辑标题正确', board[0] && board[0].title === '美术：明暗关系');
  check('专辑作者正确', board[0] && board[0].author === '大小角鱼');
  check('专辑封面转 https', board[0] && board[0].cover.startsWith('https://'));

  /* 接口把字段裹在 note_card 里也能收 */
  const wrapped = T.parsePayload('https://edith.xiaohongshu.com/api/sns/web/v1/board/note_list', {
    data: { items: [{ note_card: { note_id: '65f0a1b2c3d4e5f607183002', display_title: '裹一层', user: { nickname: '设计薯' } } }] },
  });
  check('note_card 包裹也能解析', wrapped.length === 1 && wrapped[0].title === '裹一层', wrapped.length);

  /* 带 token 时，来源标记用 pc_board */
  const withTok = T.parsePayload('https://edith.xiaohongshu.com/api/sns/web/v1/board/note_list', {
    data: { notes: [{ note_id: '65f0a1b2c3d4e5f607183003', display_title: '有 token', xsec_token: 'TOK_BOARD' }] },
  });
  check('专辑 token 拼成 pc_board', withTok[0] && withTok[0].url.indexOf('xsec_source=pc_board') > 0, withTok[0] && withTok[0].url);

  /* 专辑页之外不误收：笔记详情页路径不该过闸门 */
  const { T: detail } = load('www.xiaohongshu.com', '/explore/65f0a1b2c3d4e5f607184000', '');
  check('笔记详情页仍不采集', detail.PAGE_OK.xhs() === false);

  /* 收藏页的解析结果不受影响 */
  const { T: fav } = load('www.xiaohongshu.com', '/user/profile/abc/collected', '');
  const f = fav.parsePayload('https://edith.xiaohongshu.com/api/sns/web/v1/user/collected', {
    data: { notes: [{ note_id: '65f0a1b2c3d4e5f607185000', display_title: '收藏页', user: { nickname: '小红薯' } }] },
  });
  check('收藏页仍解析 1 条', f.length === 1, f.length);
}

/* =========================================================
 * 四之三、专辑名：只取用户在平台上起的那个名字
 * ========================================================= */
console.log('\n[5] 容错');
{
  const { T } = load('www.youtube.com', '/playlist', '?list=WL');
  check('空对象不崩', T.parsePayload('yt-initial', {}).length === 0);
  check('数组当响应不崩', T.parsePayload('yt-initial', [1, 2, 3]).length === 0);
  check('null 不崩', T.parsePayload('yt-initial', null).length === 0);

  const { T: T2 } = load('x.com', '/i/bookmarks', '');
  check('X 空响应不崩', T2.parsePayload('https://x.com/i/api/graphql/q/Bookmarks', {}).length === 0);
  check('X 无 legacy 的节点跳过', T2.parsePayload('https://x.com/i/api/graphql/q/Bookmarks', { data: { rest_id: '1' } }).length === 0);

  const { T: T3 } = load('www.tiktok.com', '/@a/favorites', '');
  check('TikTok 空 itemList 不崩', T3.parsePayload('https://www.tiktok.com/api/post/item_list/', { itemList: [] }).length === 0);
  check('TikTok 缺 id 跳过', T3.parsePayload('https://www.tiktok.com/api/post/item_list/', { itemList: [{ desc: 'no id' }] }).length === 0);
}

console.log(`\n========== ${pass} passed, ${fail} failed ==========`);
process.exit(fail ? 1 : 0);
