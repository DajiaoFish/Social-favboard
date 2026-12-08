# Privacy Policy / 隐私政策

**Social Favboard browser extension**

Last updated / 最后更新：2026-12-03

---

## English

### Summary

Social Favboard reads the videos and posts you have already saved on Douyin, Bilibili, Xiaohongshu, YouTube, TikTok or X and hands that list to an Obsidian plugin running on your own computer. Everything happens on your device. There is no server, no account, no analytics, and no upload.

### 1. What this extension is

A browser extension that runs only on `douyin.com`, `bilibili.com`, `space.bilibili.com`, `xiaohongshu.com`, `youtube.com`, `tiktok.com`, `x.com` and `twitter.com`, plus the local loopback address `127.0.0.1`. It has no server-side component.

### 2. What data it processes

Only on your own collection pages (Douyin "Liked"/"Favorites", a Bilibili favorites folder or its Watch Later list, Xiaohongshu "Collected"/"Liked", YouTube "Watch Later"/"Liked videos" or a self-made playlist, TikTok "Favorites"/"Liked", X "Bookmarks"/"Likes"), it reads the entries the page has already loaded and displayed:

- video title
- author / uploader name
- cover image address (URL string only)
- link to the video
- duration, where the platform provides it
- the moment the entry was collected

It does **not** read your messages, comments, private notes, profile details, contacts, location, passwords, payment data, or your browsing history on other sites.

### 3. Where the data goes

1. It is held in memory in the page while you scroll.
2. It is written to `chrome.storage.local` as a queue of items not yet delivered.
3. It is sent over the loopback interface to `127.0.0.1` (ports 27123-27128), where the Obsidian plugin receives it and writes it into your vault.

**It never leaves your device.** There is no remote endpoint, no cloud sync, and no backup service.

### 4. What we never do

- We do not upload, transmit or store your data on any server — we have none.
- We do not sell, rent or share data with third parties.
- We do not use advertising, tracking pixels, analytics or telemetry.
- We do not read cookies, session tokens or your login credentials.
- We do not modify, post, like, follow or save anything on the platforms on your behalf.

One detail worth stating plainly: cover images are not downloaded by the extension. Only their web address is passed along. When Obsidian displays a card, your own device requests that image from the platform's image server, exactly as a browser would. That request goes to the platform, not to us, and we never see it.

### 5. Data retention and your controls

- The pending queue is capped at 5,000 entries and each entry is removed once the local plugin has accepted it.
- A daily counter and the address of the most recent item are kept locally for the popup display.
- You can pause collection at any time from the extension popup.
- You can clear the pending queue at any time with the "clear" button.
- Uninstalling the extension removes all of its local storage.

We cannot recover or delete your data for you, because we never receive it.

### 6. Permissions and why they are needed

| Permission | Purpose |
|---|---|
| `storage` | Keep the delivery queue, port number, pairing token, daily counter and pause switch between browser sessions. |
| `https://www.douyin.com/*` | Run the content script on your own Douyin collection pages. |
| `https://www.bilibili.com/*`, `https://space.bilibili.com/*` | Run the content script on your own Bilibili favorites folder or Watch Later page. |
| `https://www.xiaohongshu.com/*` | Run the content script on your own Xiaohongshu collection pages. |
| `https://www.youtube.com/*` | Run the content script on your Watch Later page, your Liked videos page or a self-made playlist. |
| `https://www.tiktok.com/*` | Run the content script on your own TikTok Favorites or Liked page. |
| `https://x.com/*`, `https://twitter.com/*` | Run the content script on your own X Bookmarks or Likes page. |
| `http://127.0.0.1/*` | Deliver items to the Obsidian plugin on the same machine. Local traffic only. |

No permission is requested for cookies, web requests, tabs, history or downloads.

### 7. Remote code

No remote code is used. All scripts are plain local files bundled in the package. There is no `eval`, no dynamic code injection, and nothing is loaded from a CDN.

### 8. Children

The extension is a general-purpose utility and is not directed at children. It does not knowingly process data from children.

### 9. Changes

If this policy changes, the updated version will be published at this address with a new date. Material changes will also be noted in the release notes.

### 10. Contact

Questions or requests: open an issue at
https://github.com/DajiaoFish/Social-favboard/issues

---

## 中文

### 概述

Social Favboard 读取你在抖音、B站、小红书、油管、TikTok 或 X 上已经收藏的视频与帖子，把这份列表交给运行在你自己电脑上的 Obsidian 插件。整个过程都在你的设备上完成，没有服务器、没有账号、没有统计，也不上传。

### 1. 这是什么

一个只作用于 `douyin.com`、`bilibili.com`、`space.bilibili.com`、`xiaohongshu.com`、`youtube.com`、`tiktok.com`、`x.com`、`twitter.com` 八个站点，以及本机回环地址 `127.0.0.1` 的浏览器扩展。不含任何服务端组件。

### 2. 处理哪些数据

仅在你自己已登录的收藏类页面上（抖音「喜欢/收藏」、B站收藏夹与「稍后再看」、小红书「收藏/赞过」、油管「稍后观看/喜欢的视频」或自建播放列表、TikTok「收藏/点赞」、X「书签/喜欢」），读取该页面已经加载并显示出来的条目：

- 视频标题
- 作者 / UP主名称
- 封面图地址（只保留网址字符串）
- 视频链接
- 平台提供时的时长
- 该条目被收录的时刻

**不读取**你的私信、评论、私密笔记、个人资料、通讯录、位置、密码、支付信息，也不读取你在其他网站的浏览记录。

### 3. 数据去向

1. 滚动页面时暂存在页面内存中。
2. 写入 `chrome.storage.local`，作为尚未送达的待发送队列。
3. 通过回环地址发送到 `127.0.0.1`（端口 27123–27128），由 Obsidian 插件接收并写入你的仓库。

**数据不离开你的设备。** 没有远程接口、没有云同步、没有备份服务。

### 4. 我们不会做的事

- 不上传、不传输、不存储你的数据到任何服务器——我们没有服务器。
- 不出售、不出租、不与第三方共享数据。
- 不使用广告、追踪像素、统计分析或遥测。
- 不读取 Cookie、会话令牌或你的登录凭证。
- 不代替你在平台上修改、发布、点赞、关注或收藏任何内容。

有一点需要明确说明：封面图不由扩展下载，只传递图片网址。当 Obsidian 显示卡片时，是你自己的设备去向平台的图片服务器请求这张图，和浏览器正常显示页面一样。这个请求发给平台，不经过我们，我们也看不到。

### 5. 数据保留与你的控制权

- 待发送队列上限 5000 条，被本机插件接收后即从队列移除。
- 当日抓取计数与最近一条条目的地址保存在本地，仅用于弹窗显示。
- 你可以随时在扩展弹窗中暂停收集。
- 你可以随时用「清空暂存」按钮清除待发送队列。
- 卸载扩展会一并清除它的全部本地存储。

我们无法替你恢复或删除数据，因为我们从未收到过这些数据。

### 6. 权限与用途

| 权限 | 用途 |
|---|---|
| `storage` | 在浏览器会话之间保留待发送队列、端口号、配对令牌、当日计数与暂停开关。 |
| `https://www.douyin.com/*` | 在你本人的抖音收藏页面上运行内容脚本。 |
| `https://www.bilibili.com/*`、`https://space.bilibili.com/*` | 在你本人的 B站收藏夹或「稍后再看」页面上运行内容脚本。 |
| `https://www.xiaohongshu.com/*` | 在你本人的小红书收藏页面上运行内容脚本。 |
| `https://www.youtube.com/*` | 在你本人的稍后观看页、喜欢的视频页或自建播放列表页上运行内容脚本。 |
| `https://www.tiktok.com/*` | 在你本人的 TikTok 收藏或点赞页面上运行内容脚本。 |
| `https://x.com/*`、`https://twitter.com/*` | 在你本人的 X 书签或喜欢页面上运行内容脚本。 |
| `http://127.0.0.1/*` | 把条目送达同一台机器上的 Obsidian 插件，仅本机通信。 |

未申请 Cookie、网络请求、标签页、浏览历史、下载等任何权限。

### 7. 远程代码

不使用远程代码。所有脚本均为随包提交的本地明文文件，没有 `eval`，没有动态代码注入，也不从 CDN 加载任何内容。

### 8. 儿童

本扩展是通用工具，不面向儿童，也不会有意处理儿童的数据。

### 9. 政策变更

本政策如有修改，更新版本会发布在此地址并标注新日期；重要变更也会在版本说明中注明。

### 10. 联系方式

问题或请求请提交至：
https://github.com/DajiaoFish/Social-favboard/issues
