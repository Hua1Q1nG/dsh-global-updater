# dsh-global-updater

> DSH 插件：在**设置页提供「全局插件更新」按钮**，一键体检本机部署的**所有**插件（含未来新装插件）。
> 检测到 DSH 桌面版更新时，自动先**自检自更新本工具**、再为新版本适配其余插件；
> 支持 GitHub 漂移比对与一键同步。

## ✨ 功能特性

- **设置页按钮**：设置 →「全局插件更新」，点击即运行完整流水线，进度与结果实时展示；
- **自动发现插件**：扫描 <code>profiles/node_modules</code> 真实目录（带 <code>dsh</code> 元数据）、
  <code>cordis.patch.yml</code> insert 条目与 <code>.agent-presets</code> 挂载行 —— 未来新装插件自动纳入；
- **自更新优先**：启动时检测 DSH 桌面版本号变化 → 自动执行（先比对并自更新本工具，再处理其余插件）；
- **逐插件体检**：文件完整、语法检查、接线完整、启动图谱条目、client bundle 200、测试套件（node --test）；
- **GitHub 漂移与同步**：本地与仓库逐文件比对（行尾归一化）；漂移时在 UI 输入一次性 token 即可一键同步
  （Git Data API，token 不落盘）；
- **零依赖、零构建**：宿主侧纯 Node 内置模块，客户端纯浏览器 JS。

## 📦 安装

~~~bash
dsh plugin --profile web add github:Hua1Q1nG/dsh-global-updater
~~~

或手动：复制到 <code>$DSH_HOME/profiles/node_modules/dsh-global-updater</code>，并在
<code>profiles/web/cordis.patch.yml</code> 追加：

~~~yaml
- insert:
    - id: global-updater
      name: 'dsh-global-updater'
~~~

然后刷新 Web GUI。数据目录 <code>$DSH_HOME/global-updater/</code> 会自动创建（登记表 registry.json、
状态 state.json、仓库缓存）。

## 🧠 工作原理

1. **宿主流水线**（<code>lib/index.js</code>）：版本检测 → 自检自更新（自身文件/语法/API 面/仓库比对/自测）→
   环境检查（settings.yaml 预设等）→ 插件发现与逐项体检 → 漂移汇总；
2. **HTTP API**：<code>GET /global-updater/state</code>、<code>POST /global-updater/run</code>、
   <code>POST /global-updater/sync</code>（token 仅内存使用，不落盘）；
3. **设置页 UI**（<code>lib/client.js</code>）：轮询状态、展示进度/结果/待同步项，token 输入与同步按钮。

## 🔄 与全局指令的配合

- 用户对 DSH 说「更新全局插件」→ Agent 按 <code>$DSH_HOME/GLOBAL-UPDATE-GUIDE.md</code> 执行（本工具是其第 0 步）；
- 用户在设置页点按钮 → 同一套流水线直接在界面跑；
- DSH 桌面版更新后启动 → 自动执行一次（自更新优先），结果在设置页可见。

## 🧪 测试

~~~bash
node --test tests/host.test.mjs   # 期望 4/4
~~~

## 📂 目录结构

~~~text
dsh-global-updater/
├── package.json / cordis.patch.yml
├── lib/index.js      # 宿主流水线 + HTTP API + 自动检测
├── lib/client.js     # 设置页「全局插件更新」UI
├── tests/host.test.mjs
├── install/registry.json.example
├── UPDATE-GUIDE.md   # 本插件的更新检测与升级指南
└── README.md
~~~

## 📄 License

[MIT](./LICENSE) © Hua1Q1nG
