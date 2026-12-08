# 现在可以从官方商店直接安装了

Social Favboard 的两个部件都已上架官方平台，不用再手动解压、拷文件。

## 1. Obsidian 插件

在线页：https://community.obsidian.md/plugins/social-favboard

或者在 Obsidian 里直接装：

```
设置 → 第三方插件 → 浏览 → 搜索 "Social Favboard" → 安装 → 启用
```

## 2. 浏览器扩展（Edge 加载项商店）

打开 https://microsoftedge.microsoft.com/addons ，搜索 **Social Favboard**，点「获取」。

> Chrome 商店暂未提交。Chrome / Brave / Vivaldi 用户请按主仓库 README 里的「手动加载」方式安装。

## 装完还差两步

**两边都要装。** 只装扩展不装插件，弹窗会一直显示"未连接"，抓到的内容只会堆在暂存里；只装插件不装扩展，白板上永远不会出现卡片。

**填一次白板路径。** 插件设置 →「默认写入白板」，填一个**已经存在**的 `.canvas` 文件路径（插件不会自动创建）。之后打开收藏页正常往下滚就行。

## 已经装了旧版的话

插件 **1.2.17 在打开设置面板时可能把 Obsidian 卡死**，已在 **1.2.19** 修复：设置 → 第三方插件 → 检查更新。

手动加载的扩展请重新下载 `v1.0.15`，覆盖解压到同一个文件夹（Windows 问是否替换时选"全部替换"），再到 `chrome://extensions` 点重新加载。

---

# Now installable straight from the official stores

Both halves of Social Favboard are listed on their official platforms. No more unzipping and copying files by hand.

## 1. The Obsidian plugin

Online: https://community.obsidian.md/plugins/social-favboard

Or from inside Obsidian:

```
Settings → Community plugins → Browse → search "Social Favboard" → Install → Enable
```

## 2. The browser extension (Edge Add-ons)

Open https://microsoftedge.microsoft.com/addons and search for **Social Favboard**, then click **Get**.

> Not on the Chrome Web Store yet. Chrome / Brave / Vivaldi users should follow the manual install steps in the main repository README.

## Two steps left after installing

**You need both.** The extension alone shows "not connected" with everything piling up in the queue; the plugin alone never draws a card.

**Set the board path once.** Plugin settings → **Default board** → a `.canvas` file that **already exists** (the plugin never creates one). Then just open your collection page and scroll.

## If you installed an older version

Plugin **1.2.17 could freeze Obsidian** when you opened its settings panel. Fixed in **1.2.19**: Settings → Community plugins → Check for updates.

If you loaded the extension manually, re-download `v1.0.15`, unzip over the same folder (choose "replace all" if Windows asks), then hit reload on `chrome://extensions`.
