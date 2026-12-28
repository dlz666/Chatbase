<div align="center">
  <img src="apps/desktop/assets/icon.png" width="64" height="64" alt="Chatbase" />
  <h1>Chatbase</h1>
  <p>本地优先的多平台 AI 对话知识库 —— 把分散在网页端的对话沉淀到本地，按课程与学习资料系统整理、自由修订剪枝，并接入本地 Agent 协同学习。</p>
  <p>
    <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/platforms/chatgpt-dark.svg" /><img src="docs/images/platforms/chatgpt.svg" width="28" height="28" alt="ChatGPT" title="ChatGPT" /></picture>
    &nbsp;&nbsp;&nbsp;
    <img src="docs/images/platforms/gemini.svg" width="28" height="28" alt="Gemini" title="Gemini" />
    &nbsp;&nbsp;&nbsp;
    <img src="docs/images/platforms/claude.svg" width="28" height="28" alt="Claude" title="Claude" />
    &nbsp;&nbsp;&nbsp;
    <img src="docs/images/platforms/deepseek.svg" width="28" height="28" alt="DeepSeek" title="DeepSeek" />
    &nbsp;&nbsp;&nbsp;
    <img src="docs/images/platforms/doubao.svg" width="28" height="28" alt="豆包" title="豆包" />
    &nbsp;&nbsp;&nbsp;
    <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/platforms/qwen-dark.svg" /><img src="docs/images/platforms/qwen.svg" width="28" height="28" alt="千问" title="千问" /></picture>
  </p>
  <p><a href="https://github.com/dlz666/Chatbase/releases/latest">下载 Windows x64 安装包和浏览器扩展</a></p>
</div>

![Chatbase 主界面总览：三层课程目录、多平台对话留存与 LaTeX 公式渲染](docs/images/overview.png)

---

## 主要功能

### 1. 整合对话、留存本地与整理学习资料

- **全本地 SQLite 留存与全文检索**：所有对话、修订稿、批注、公式与图文快照均保存在本机 `data/chatbase.db`；内置 FTS5 trigram 全文检索（少于 3 个字符自动按子串匹配），已移出上下文的消息同样可随时检回。
- **三层课程结构管理**：支持按 **课程 → 章节 → 小节** 组织对话，支持拖拽归档、置顶重要对话/小节、时间流筛选与「未归档」兜底，删除课程时自动保留历史记录与资料。
- **一键导入与同步ai对话**：自动识别网页端对话，支持批量导入与后台每 30 秒自动同步增加。
- **课程资料库与本地文件夹联动**：支持导入 PDF / Markdown / 图片到本机 SQLite 供同课程复用，也可为每门课直接关联本机资料库文件夹（不复制原文件，支持子目录浏览与递归搜索文件），提问时按需勾选即可随问题发出。

![课程关联本地资料文件夹：支持目录浏览、文件名搜索与勾选发送附件](docs/images/materials-folder.png)

### 2. 多平台统一协作

- **一套扩展打通多平台网页Chat**：通过 Chrome / Edge 网页桥接扩展直接复用浏览器已登录的 **ChatGPT、Gemini、Claude、Deepseek** 等网页会话，无需额外购买或配置各家 API Key。
- **单对话内无缝切平台续聊**：同一条本地对话中可随时切换 ChatGPT / Gemini / Claude 或切换模型继续追问，自动携带整理后的干净上下文。
- **双端并排对照**：选择「双端并排」可同时向 ChatGPT 与 Gemini 发起提问并分栏对比回答，一键采纳更优版本或合并两家回答写入主线。
- **原生体验衔接**：优先复用已有 ChatGPT 标签页不乱开新窗口；顶部与侧栏保留按平台区分的「原对话」直达入口；末条未修订回复支持「同步原文」补齐截断正文、图片与折叠解析。

![多平台双端并排对照：同时向 ChatGPT 与 Gemini 提问并择优采纳或合并写入主线](docs/images/multiplatform-compare.png)

### 3. 自行按需更改对话内容

- **自由修订提问与回答**：支持直接编辑任意问答，可还原原文。
- **上下文精准剪枝**：任意单条消息都可一键「移出上下文 / 恢复上下文」。被移出的偏题或废话楼层会自动折叠，不再污染后续追问的上下文。
- **智能上下文同步**：发生历史对话编辑、上下文剪枝、切平台等时，自动重建网页会话，发送整个上下文。
- **Side chat 旁路对话**：遇到临时小问题，可通过顶部「Side chat」、在右侧边栏随手追问；结束后自动折叠归档至主线下方，需要时可一键「纳入上下文」「记为正文批注」或「转为对话」。

![内容修订、上下文剪枝与 Side chat 旁路抽屉](docs/images/edit-prune-sidechat.png)

### 4. 本地 Agent 与 Pi 支持

- **就地轻量本地 Agent**：点击输入框「本地 Agent」或在任意消息中划选文字点击「问 Agent / 改写」，即可通过独立无工具 Pi RPC 进程发起临时追问或局部改写。确认「接受修改」后写入。支持附带文本、可提取文字的 PDF及图片，并独立设置模型与思考等级。
- **桌面端内置 Pi 终端（`Ctrl+J`）**：一键唤起底部原生 Pi 终端，支持「引用当前对话」与划词直引，收起保留会话、支持拖拽调高或最大化。
- **Pi MCP 知识库与资料库联动**：后端自动注册本机 `~/.pi/agent/mcp.json`，让 Pi 直接检索和整理课程目录与对话；批量重命名/移动可通过 `propose_thread_organization` 先在「设置 → Pi 与 MCP」预览确认再整批提交（冲突自动回滚）。在「设置 → 资料库」开启授权后，Pi 还可通过只读工具按需检索和读取本机资料库目录。

![本地 Agent 划词改写 Diff 预览与独立模型/资料面板](docs/images/local-agent.png)

---

## 如何使用

### Windows x64 快速安装

从 [GitHub Releases](https://github.com/dlz666/Chatbase/releases/latest) 下载 `Chatbase-Setup-*.exe` 和 `Chatbase-Web-Bridge-*.zip`。运行安装包，把扩展解压到长期保留的目录，然后直接按第二步连接扩展。桌面版已内置本地服务，Pi 可选装。

### 从源码构建所需环境

- **Node.js 24** 与 **pnpm 10**
- **Chrome 116+** 或对应版本的 **Edge**（用于网页桥接扩展）
- （可选）本机安装 **Pi**（已验证 Pi 1.12.0），用于「本地 Agent」「Pi 终端」与 MCP 整理功能

### 一：安装与启动

在仓库根目录执行：

```powershell
pnpm install
pnpm build
```

根据需要选择启动方式：

- **桌面端启动（推荐，含内置 Pi 终端与系统托盘）**：
  ```powershell
  pnpm desktop          # 构建并启动 Electron 桌面版
  pnpm desktop:dev      # 桌面端前端热更新开发模式
  pnpm desktop:pack     # 打包 Windows 安装包与免安装目录（apps/desktop/release）
  ```
- **浏览器网页版启动**：
  ```powershell
  pnpm dev              # 同时启动前端与本地后端
  ```
  启动后打开 [http://localhost:5173](http://localhost:5173)。后端仅监听 `127.0.0.1:4318`；如已单独启动前端，可运行 `pnpm --filter @chatbase/server start` 启动后端。

### 二：安装并连接浏览器桥接扩展

1. 打开 Chrome 或 Edge 的扩展管理页（`chrome://extensions` / `edge://extensions`），开启右上角**开发者模式**。
2. 点击**加载已解压的扩展程序**，选择解压后包含 `manifest.json` 的目录。若从源码构建，选择仓库内的 `apps/extension/dist`。
3. 在同一浏览器个人资料中登录要使用的网页服务（ChatGPT / Gemini / Claude）。
4. 回到 Chatbase，在左下角确认显示「桥接已连接」。点击连接状态或进入「设置 → 网页桥接」，查看扩展版本或切换 ChatGPT 临时聊天。
   - 后续更新扩展代码后，运行 `pnpm --filter @chatbase/extension build` 并在扩展管理页点击重新加载即可（扩展会自动给已打开的目标标签页补载脚本，无需刷新网页）。

### 三：导入已有对话或建立课程开始提问

- **导入 ChatGPT 已有对话**：
  1. 确保已打开并登录 ChatGPT 网页，在 Chatbase 左侧栏点击**导入 ChatGPT 对话**。

  2. 点击单条下载图标，或搜索后勾选单条/整组点击**导入所选**。导入后默认开启自动增量同步（每 30 秒检查已打开的原对话并仅追加新问答）。
- **新建课程与多平台提问**：
  1. 点击左侧栏**课程空间**查看全部课程。点击课程名展开章节和小节，点击「最近对话」继续上次的讨论。选择**新建课程**可添加课程。
  2. 也可以直接点击**新聊天**先在「未归档」中提问，事后拖拽或通过输入框左下角归属选择器整理进课程。
  3. 在输入框右下角选择平台及模型，直接发送即可。

### 四：配置 Pi 终端与 MCP（可选）

1. 在本机安装 Pi 后，在终端运行 `pi` 并输入 `/login` 完成登录（自定义安装路径可通过环境变量 `CHATBASE_PI_CLI` 指定 `cli.js` 绝对路径）。
2. 在桌面端点击 Pi 按钮打开底部 Pi 终端（Windows 下启动 PowerShell 并进入原生 Pi，输入 `/quit` 可退回 PowerShell），点击「引用当前对话」或划选正文点击终端图标即可把上下文引用填入终端。
3. 在「设置 → Pi 与 MCP」查看与更新 `~/.pi/agent/mcp.json`（后端默认自动注册），支持让 Pi 检索知识库或通过 `propose_thread_organization` 生成待审批的批量整理方案。
4. 如需让 Pi 读取本机讲义与笔记，在「设置 → 资料库」中开启「允许 Pi 通过 MCP 读取资料库」并保存，重启已运行的 Pi 后即可直接提问，例如：「在资料库查找概率统计讲义，读前四页并总结」。



