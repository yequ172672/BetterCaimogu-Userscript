# BetterCaimogu 助手（踩蘑菇社区增强脚本）

针对踩蘑菇社区（`https://www.caimogu.cc/`）的 Tampermonkey / Violentmonkey / ScriptCat 油猴增强脚本，单文件零依赖，支持自动更新。

---

## 一键安装

> 前置条件：先安装 [Tampermonkey（篡改猴）](https://www.tampermonkey.net/)、[Violentmonkey（暴力猴）](https://violentmonkey.github.io/) 或 [ScriptCat（脚本猫）](https://docs.scriptcat.org/)。

- **GitHub 直装 / 自动更新链接**：
  👉 [点击安装 `better-caimogu.user.js`](https://raw.githubusercontent.com/yequ172672/BetterCaimogu-Userscript/main/better-caimogu.user.js)

### Chrome MV3 用户必读（首次使用）
最新版 Chrome 对用户脚本管理器启用了独立权限限制，如脚本未生效请确认：
1. 地址栏打开 `chrome://extensions/`，开启右上角 **「开发者模式」**。
2. 点击 **Tampermonkey（篡改猴）** 卡片上的 **「详情」**，往下找到并开启 **「允许运行用户脚本（Allow User Scripts）」**。
3. 刷新踩蘑菇网页即可生效。

---

## 核心功能（v1.2.1）

### 1. 发帖 / 回帖图片超限高质量自动压缩（导入 + 粘贴）
- 自动识别并压缩超限图片（正文/评论区目标 **1.95 MB** 以内，发帖头图目标 **4.5 MB** 以内且保护尺寸 **≥ 478 × 160**）。
- **保文字清晰度**：不强行预缩小普通高清图或长截图分辨率，以 **1:1 原分辨率** 从 `0.99` 质量起点试探编码，优先吃满 1.95 MB 预算以保持小字锐利；仅在必要时于 `0.72～0.99` 区间最多 4 步二分逼近或按比例温和缩放。
- 支持系统截图直接粘贴、自动填充 PNG/WebP 透明白底、跳过动图 GIF（防丢失动画）、`OffscreenCanvas` 异步编码及最多 3 张并发压缩。

### 2. 评论区重复回帖折叠（`/post/*.html`）
- 自动归类折叠完全一致的重复回帖与楼中楼回复（忽略多余空白、全角空格、零宽字符与大小写，精确区分行内表情 `.emoji-inline` 与附图）。
- 优先保留**精选评论**与**置顶评论**，重复楼层归拢在代表楼层下方折叠，点击「展开查看 / 收起重复」可随时原地展开高亮浏览。
- 评论区排序栏右侧提供一键开关「重复折叠：开 / 关」，自动适配翻页与动态加载。

### 3. 发帖页自定义多模板（`/post/publish.html`）
- 在标题框上方注入独立模板栏（避开 Quill 工具栏与收益气泡），支持保存多套标题 + 富文本正文 + 圈子 + 标签模板，一键填入。
- 支持模板重命名、删除及 **JSON 导入 / 导出** 备份。

### 4. 通知红点屏蔽与自动已读
- 在顶栏铃铛和通知页 Tab 中仅保留**用户评论**与**系统通知**红点；自动隐藏**点赞**、**站内粉丝**、**B站粉丝**红点及对应底部弹窗提示，同步重算铃铛未读数字并在后台自动标记已读。

### 5. 钱包页今日收入统计 & 顶栏通知简略条
- **钱包页统计大卡片（`https://www.caimogu.cc/user/my/wallet.html`）**：基于官方钱包流水接口汇总当日或昨日的**打赏金蘑菇总额 / 实收收益**及**全部影响力入账 / 扣减**，支持展开明细。
- **顶栏通知栏简略条**：在右上角铃铛下拉菜单底部「查看全部」下方显示 `今日：打赏 +X 金蘑菇 · 影响力 +Y` 与「钱包 ↗」快捷入口。
- **本地持久化缓存**：每日统计结果本地缓存在脚本存储中（今日 **10 分钟**、历史日期 **24 小时**有效，最多保留最近 7 天），跨标签页切换无需重复请求，点击「刷新」可随时强制同步最新入账。

---

## 同步到 GreasyFork

如果希望在 **GreasyFork** 发布供普通用户搜索安装：
1. 登录 [GreasyFork](https://greasyfork.org/) → 点击 **发布你编写的脚本**（或从 URL 导入同步）。
2. 在「从 URL 同步」中填入本仓库的 Raw 地址：
   `https://raw.githubusercontent.com/yequ172672/BetterCaimogu-Userscript/main/better-caimogu.user.js`
3. 以后每次推送到 `main` 分支更新版本号，GreasyFork 即可自动（或手动一键）同步更新。

---

## 本地校验与测试

```bash
npm run check
npm test
```

## 开源协议

[MIT](./LICENSE)
