# Multi-Subsystem Risk Control & Deployment Isolation Contract

本文件是整个研究工程的风控与隔离基线，旨在确保**多个独立子系统互不干扰、任何单点更新不会波及其他线上服务或污染生产数据**。所有人类开发者与自动化 Agent 在发布前必须遵守。

---

## 1. 独立子系统隔离矩阵（严禁跨边界联动破坏）

| 子系统 | 代码位置 | 线上入口 / 产物 | 数据/后端 | 发布方式 | 隔离红线 |
|---|---|---|---|---|---|
| **① 眼动追踪实验软件（v4）** | `eye_後` 根目录（`index.html`, `app.js`, `style.css`, `iris-engine.js`） | `https://pcerony.github.io/eye-tracking-tool-3/` | 浏览器本地 `IndexedDB` + 本地文件夹导出 | 推送 `eye_後` `main` → GitHub Actions 自动部署 | 严禁把原始被试数据提交进 Git；严禁改动 `eye-study-recruitment/` |
| **② 招募 / 预约 / 问卷 / 研究者后台** | `eye_後/eye-study-recruitment/`（独立 Git 仓库） | `https://eye-study-recruitment.heisei.space/`（含 `/survey.html`、`/researcher.html`） | Convex **生产库** `resolute-wolf-425.convex.cloud` | 仅从生产构建 `dist/` 发布到 `origin/pages`（保留 `CNAME` 与 `.nojekyll`） | **严禁把开发库 `quiet-yak-901.convex.cloud` 打入生产产物**；改问卷/文案不得改动认证、预约或后台逻辑 |
| **③ 答辩 / 汇报幻灯片** | `eye_後/src/`, `deck-manifest.json` | `eye_後/dist/index.html` | 本地构建，无后端 | `npm run build` | 严禁手改 `dist/index.html`；遵循根 `AGENTS.md` L/M/H 分级 |
| **④ 实验数据与平面资产** | `eye_後/data/`（只读）+ `12data/SIGN Visual Attention Archive/` + `materials/recruitment/` | 本地归档 / 印刷 PDF | OneDrive 本地同步 | 仅追加与去重归档 | 历史原始数据绝对只读；清理中间/测试样本前必须核对校验和并保留完整 4 轮正本 |

---

## 2. 生产环境防串库铁律（Hard Guardrails）

针对子系统 ②（`eye-study-recruitment/`）的高危环境隔离规则：

1. **禁止使用未指定生产变量的 `npm run build` 直接发布线上**：
   - 必须使用 `npm run build:prod`（强制注入 `VITE_CONVEX_URL=https://resolute-wolf-425.convex.cloud` 并自动执行产物校验）。
2. **构建后强制机器校验（Fail-Closed）**：
   - 任何待发布到 `origin/pages` 的 `dist/assets/*.js` **必须包含** `resolute-wolf-425.convex.cloud`，且**绝对禁止包含**开发库 `quiet-yak-901.convex.cloud`。校验失败则中止发布。
3. **保留自定义域名与静态配置**：
   - 更新 `origin/pages` 时必须保留根目录的 `CNAME`（`eye-study-recruitment.heisei.space`）与 `.nojekyll`。
4. **本地防呆配置**：
   - 本地 `.env.production.local`（已被 `.gitignore` 忽略，不入库）固定指向生产库 `https://resolute-wolf-425.convex.cloud`，防止本地误构建。
5. **发布后必须做线上真实核验**：
   - 推送 `pages` 后，必须从线上域名抓取实际响应（`index.html`、`survey.html`、`researcher.html` 及其引用的 JS），确认线上已加载新哈希且指向生产库，未完成线上核验不得宣称发布成功。

---

## 3. 单点更新最小影响原则

- **改问卷只动问卷**：修改 `survey.html` / `src/survey.js` 或图片素材时，不得修改 `convex/auth*`、`src/researcher.js`、`src/student.js` 或环境变量。
- **改眼动软件不动招募系统**：修改根目录 `index.html` / `app.js` / `iris-engine.js` 后，只验证眼动静态资源（HTTP 200、`node --check`）并推送 `eye_後` `main`。
- **Convex 后端变更显式区分环境**：只读查询或部署生产后端必须显式带 `--prod`，且严禁在生产库运行测试 seed 脚本。

---

## 4. 事故复盘台账（Incident Ledger）

| 日期 | 影响子系统 | 根因 | 影响 | 修复与永久防呆 |
|---|---|---|---|---|
| **2026-12-04** | `eye-study-recruitment`（预约页、问卷页、研究者后台） | 更新问卷后执行普通 `npm run build`，Vite 读取本地 `.env.local` 将空开发库 `quiet-yak-901.convex.cloud` 打入 `pages` 分支 | 线上页面全部连向空开发库，后台显示未登录且无数据（生产库 12 份问卷与预约数据未受损） | 1. 重新用生产库 `resolute-wolf-425.convex.cloud` 构建并推送 `pages`（`72e005c`）；2. 增加本地 `.env.production.local`；3. 在 `package.json` 固化 `build:prod` + `verify:prod` 硬性校验；4. 新增本风控契约与子仓库 `AGENTS.md` |
