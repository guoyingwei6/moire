# Moire development

这是 `guoyingwei6/moire` 的个人 `development` 分支，基于上游
[`omniomo/moire`](https://github.com/omniomo/moire)（原 `moirelog/moire`）的 `main`。`main` 保持与上游同步，
本分支集中放置个人 Apple Notes 闪念笔记与轻量列表主题改动。

## 站点与部署

同一个 `development` 分支每次推送后，会由两套互不依赖的平台各自独立构建并托管同一份笔记内容（一主一备）：

1. **主力站点（Cloudflare Pages，日常访问与分享用这个）**
   - 主域名：<https://moires.guoyingwei.top/>
   - 项目默认别名：<https://moire-development.pages.dev/>（Cloudflare Pages 项目 `moire-development`，与主域名指向同一份部署）
2. **备用镜像（GitHub Pages，独立备份静态站）**
   - 镜像地址：<https://guoyingwei6.github.io/moire/>（由本分支 GitHub Actions [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) 执行 `check → build → deploy` 独立托管在 GitHub 服务器，与 Cloudflare 互不依赖；仓库 `github-pages` 环境已限制仅允许 `development` 分支部署，`main` 同步上游时不会覆盖此页面）

## 这个分支增加了什么

### 笔记访问体验

- 每条笔记都有稳定地址：`/memo/<slug>/`，可以直接分享和收录。
- RSS 为每条笔记提供永久链接、完整标题和正文。
- Sitemap 收录所有公开笔记的永久地址。
- Classic 首页采用轻量的标题列表；点击标题进入完整笔记页。
- 当前首页没有接入站内搜索组件，README 不把未接入的功能当成已上线功能。

### 首页性能与 Markdown 逻辑

- Classic 首页只发送标题、日期、标签等列表元数据，不发送渲染后的正文 HTML；完整正文只在详情页使用。
- 标签在 Markdown token 渲染阶段生成，代码块、行内代码、链接和原始 HTML 中的 `#TODO`
  不会被误转换成标签按钮。
- 列表分页大小通过响应式配置读取，切换配置后不会继续使用旧的 `pageSize`。
- Markdown 中的原始 HTML 默认转义输出，避免笔记中未加反引号的标签或脚本破坏页面结构；正文图片默认附加 `loading="lazy" decoding="async"`。
- `classic` 详情页将白底上对比度不足的浅黄链接压深为深琥珀色（`#9a6700`），保持首页外观不变的同时让详情页返回链接、正文外链与标签清晰可读。
- 详情页补充了 `blockquote`、`ul`/`ol` 列表项与待办清单、表格（含宽表横向滚动）、行内代码（不影响 `pre > code`）和 `hr` 的基础样式，避免 Tailwind v4 Preflight 清除默认排版后失去层次；发布时间显示固定为 `Asia/Shanghai` 时区，保证 SSR 与客户端输出一致。
- 页面语言标记设为 `zh-CN`，移除重复且在子路径下会 404 的 `/favicon.svg` 引用；站点规范地址统一为 `https://moires.guoyingwei.top`（覆盖 Canonical、Open Graph、JSON-LD、RSS 与 Sitemap）。
- 保留六种主题：`classic`、`receipt`、`cyberpunk`、`academic`、`bento`、`pixel`。
- 默认关闭热力图，并更新站点作者、仓库链接和站点元信息。

### Apple Notes 内容

`src/memos/` 保存从 iPhone / Mac 同步来的笔记。同步动作只负责把内容提交到
`development`；网站构建再负责 Markdown 解析、主题渲染和静态页面生成。

### `Moire: Sync` 快捷指令（`shortcuts/`）

`shortcuts/` 下新增基于 Cherri（v3.0.0）编译的新版 `Moire: Sync` 快捷指令源码与构建脚本，用于替代旧版 `v1.0.0` 同步逻辑（完全独立自包含，不再依赖旧版 `Moire: Config` 子快捷指令，也不改动旧快捷指令）。

主要特性：

- **配置与密钥直接内嵌**：公开源码顶部中敏感项（Token、仓库所有者与仓库名）保留空占位符，分支/API 地址/Bot 信息提供默认值；若本机存在旧版 `Moire: Config`（需包含完整的 7 项字段）与 `Moire: Sync Notes to Github`（且仅含单条 `Folder == "Blog"` 过滤条件），本地构建时会自动只读提取并迁移到 gitignored 的 `shortcuts/dist/Moire-Sync.shortcut`（权限 `0600`，签名后自动清理明文中间产物）。
- **双方式指定文件夹**：默认使用原生「查找备忘录」文件夹标签（`Blog`），也可直接修改顶部 `@folder_name_override` 按名称匹配切换文件夹。
- **草稿前缀排除**：标题以 `_` 开头的笔记视为草稿，不会发布；若此前已发布后改名为 `_` 开头，会自动从远端删除，去掉 `_` 后重新发布。
- **镜像删除与孤儿图片清理**：在源文件夹中直接删除或移出文件夹的笔记会同步从 `src/memos/` 删除，并清理不再被引用的孤儿图片；同时保留对 `[DEL]` 标记的兼容。
- **离线 WebKit DOM 转 GFM Markdown**：在快捷指令内离线解析备忘录 HTML，支持围栏代码块（保留 `#` 注释与缩进）、行内代码、H2–H4 标题、加粗/斜体/删除线（处理首尾空白）、嵌套列表与待办清单、引用块、管道表格（不输出原始 `<br>`），并过滤 `file:///` 抠图等伪链接残留。
- **多图原位上传与去重**：按正文出现顺序上传附件并在原位替换为相对路径；GIF 保留 `.gif` 格式，其余静态图最长边超过 1920px 时缩放并转为 JPEG（质量 `0.82`、去除元数据），在 `src/memos/images/` 下按 MD5 去重。
- **固定 UTC+8 时间**：文件名与 Frontmatter 统一使用 `+08:00`（`YYYY-MM/YYYYMMDDHHmmss.md`，同秒冲突时追加 `-2` 等后缀）。
- **原子提交与静默增量跳过**：通过 Git Data API 单次提交完成文件增删改，配合 `src/memos/.sync-manifest.json` 跳过未变更笔记；默认无变更不弹窗通知（顶部 `@notify_on_noop = false`）。

本地构建与签名命令（需本机已安装 Cherri v3.0.0；若环境未安装 `pnpm`，可改用 `npm run shortcut:build`）：

```sh
pnpm run shortcut:build
```

该命令通过 Cherri v3.0.0 编译并使用 `/usr/bin/shortcuts sign`（默认 `--mode people-who-know-me`）签名，输出已加入 `.gitignore` 的 `shortcuts/dist/Moire-Sync.shortcut`。如需生成不含任何本地配置与文件夹绑定的纯净模板包，可运行 `MOIRE_SKIP_LOCAL_CONFIG=1 pnpm run shortcut:build`（或 `MOIRE_SKIP_LOCAL_CONFIG=1 npm run shortcut:build`）；构建脚本强制禁止在未设置 `MOIRE_SKIP_LOCAL_CONFIG=1` 时使用 `MOIRE_SIGN_MODE=anyone`，以防止误将个人配置或文件夹绑定上传至公共签名队列。

待真机确认项：iOS/macOS 真机导入、大体积笔记 Data URL、404 Manifest 返回行为、附件顺序与 GIF 动画保留仍待真机实测确认。

## 本地开发与检查

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm run check
pnpm run build
```

`check` 使用 Svelte/TypeScript 检查，`build` 生成可部署的静态站点。

## 工作流边界

- `cleanup-images` 和 `memo-archive` 只手动触发，并固定操作 `development`。
- 图片清理脚本使用参数化的 `git rm`，不会把文件名拼进 Shell 命令。
- `development` 的部署工作流使用锁文件安装依赖、在构建前执行 `check`，并开启 `cancel-in-progress: true`（连续推送多条笔记时自动取消中间排队的旧构建）。
- `main` 不会被本分支的笔记同步、清理或归档工作流自动修改。

## 与独立博客仓库的分工

| 仓库 / 分支 | 定位 | 线上地址 |
| --- | --- | --- |
| `guoyingwei6/moire`（`development`） | 快捷指令同步的轻量闪念标题流与永久 Memo 页 | <https://moires.guoyingwei.top/> |
| `guoyingwei6/moire`（`main`） | 保持与上游 `omniomo/moire` 同步 | — |
| `guoyingwei6/moire-blog`（独立私有库） | 原 `blog` 分支迁出：仿 Montaigne 多栏目 Apple Notes 文件夹静态博客 | <https://moireblog.guoyingwei.top/> |

## License

GPL-3.0.
