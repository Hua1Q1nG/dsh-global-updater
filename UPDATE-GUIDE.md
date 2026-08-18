# dsh-global-updater 更新检测与升级指南（本插件自身）

> 本文档是给 DSH Agent 执行的操作手册。规则：**DSH 桌面版更新后（或用户告知「桌面端软件已更新」），
> 必须先按本文档自检自更新本插件（第 2 节），再执行 `$DSH_HOME/GLOBAL-UPDATE-GUIDE.md` 的其余流程**；
> 用户在 设置 →「全局插件更新」点击按钮时，宿主会自动执行同样的顺序（自更新优先）。

## 0. 基线信息

- DSH Desktop：0.2.0（曾验证 0.1.9 / 0.1.7）；核心依赖 `@deepseek-ai/*`：0.1.0-rc.6；cordis 4.0.1
- 插件版本：dsh-global-updater 0.1.1
- GitHub 仓库：https://github.com/Hua1Q1nG/dsh-global-updater（分支 main）
- 本机 DSH 家目录 `<DSH_HOME>`：`C:\Users\<用户名>\AppData\Roaming\dsh-desktop\harness`
- 数据目录：`<DSH_HOME>/global-updater/`（registry.json 登记表、state.json 状态、仓库缓存）

## 1. 检测更新

1. 读桌面版本：`<安装目录>\resources\app\package.json` 的 `version`（安装目录以 `findInstallDir()` 为准）；
2. 读核心版本：`<安装目录>\resources\app\node_modules\@deepseek-ai\dsh\package.json` 的 `version`；
3. 判定：核心依赖不变（rc.6 系列）→ 执行第 2 节；核心依赖变化 → 第 2 节 + 第 3 节全量。

## 2. 自检自更新（每次更新后第一步，本插件自身）

1. **文件与语法**：`profiles\node_modules\dsh-global-updater\` 下 `lib/index.js`、`lib/client.js`、
   `package.json`、`cordis.patch.yml` 存在；对两个 js 执行 `node --check`。
2. **API 面核对**（新版本 DSH 中本插件依赖的符号，grep 安装目录）：
   - `dsh-cordis-client-runner` 槽位清单含 `settings.section`（设置页入口）；
   - `dsh-client-modules` 含 `__ModuleLoader__`（客户端加载器）；
   - `dsh-host-webserver` 支持 `kind: "exact"` 路由；
   - `dsh-app-boot` 含 `dsh.bundle` / `cordis.patch.yml`（profile 层机制）。
   任一缺失 → 修改本插件代码适配，重跑测试。
3. **自更新**：下载本仓库到 `<DSH_HOME>/profiles/global-updater-repos/self`，与本地插件目录比对
   `lib/index.js`、`lib/client.js`、`package.json`、`cordis.patch.yml`（行尾归一化）；有差异则覆盖本地
   （重启应用后生效），并提示用户。仓库下载走 **tarball 路线**（每仓库 2 次 API 调用，配额友好）；per-blob
   Git Data 路线仅为 tar 不可用时的兜底。若出现所有插件「github 403」，先查匿名配额
   `GET /rate_limit`（60/小时，一轮 5 仓库必须远低于该值），等待重置或改用 token。
4. **自测**：`node --test tests/host.test.mjs` 期望 4/4 通过（解析/版本/API 面/漂移、
   流水线端到端含假 GitHub、未来插件自动发现）。
5. **运行态**：`GET /global-updater/state` 返回 JSON；`POST /global-updater/run` 返回 started；
   首页 `__DSH_BOOT__` 图谱含 `dsh-global-updater` 条目且 `/plugins/dsh-global-updater/client.js` 为 200。

## 3. 完整体检（核心依赖版本变化时）

在第 2 节基础上，额外：
1. 重跑本插件测试与其余插件测试（prompt-self 6/6、prompt-dots 3/3）；
2. 在浏览器设置页打开「全局插件更新」，点击按钮完整跑一遍并确认 UI 展示正常；
3. 若发现 UI 渲染失败，用 `GET /plugins/dsh-global-updater/client.js` 与浏览器控制台排查，修复后重测。

## 4. 同步 GitHub 仓库

本插件或其文档有改动时：先试普通 git push；失败则按 Git Data API 单提交上传（见 `GLOBAL-UPDATE-GUIDE.md`
第 5 节流程），仓库 `Hua1Q1nG/dsh-global-updater`。注意本仓库同时承载 `install/GLOBAL-UPDATE-GUIDE.md` 的镜像
（规范源在 `dsh-prompt-self` 仓库）。

## 5. 报告模板

```
更新全局插件完成（dsh-global-updater 自检已先行）：
- 桌面版本：X → Y；核心依赖：Z（变化/不变）
- 自更新：已是最新 / 已更新到 …（重启生效）/ 仓库不可达
- API 面：N/N 通过；测试：4/4 + prompt-self 6/6 + prompt-dots 3/3
- 插件体检：…（含新发现插件）；GitHub 同步：…
- 需要用户操作：重启应用 / 提供令牌 / 无
```
