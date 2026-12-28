<div align="center">
  <img src="apps/desktop/assets/icon.png" width="64" height="64" alt="Chatbase" />
  <h1>Chatbase</h1>
  <p>A local-first, multi-platform AI conversation knowledge base — consolidate web chats into local storage, organize study materials by course, edit & prune context freely, and work alongside a local Agent.</p>
  <p><strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a></p>
  <p><a href="https://github.com/dlz666/Chatbase/releases/latest">Download for Windows x64 and get the browser extension</a></p>
</div>

![Chatbase Workspace Overview: 3-level course hierarchy, multi-platform threads, and LaTeX rendering](docs/images/overview.png)

---

## Key Features

### 1. Consolidate Chats, Store Locally & Organize Study Materials

- **Local-First SQLite Storage & Full-Text Search**: All conversations, revisions, annotations, LaTeX formulas, and rich visual snapshots live in your local `data/chatbase.db`. Built-in SQLite FTS5 trigram search (with substring fallback for queries under 3 characters) keeps even context-excluded messages searchable.
- **3-Level Course Hierarchy**: Organize threads by **Course → Chapter → Section**, with drag-and-drop filing, pinning for key threads/sections, timeline filtering, and an **Unfiled** (`未归档`) fallback so deleting a course never wipes your chats or materials.
- **One-Click ChatGPT History Import & Incremental Sync**: Automatically reads ChatGPT's **Pinned**, **Projects**, and **Recent** groups, maps each project to an existing or newly created local course, supports batch imports, and incrementally syncs open threads every 30 seconds in the background.
- **Course Materials & Linked Local Folders**: Upload PDFs, Markdown files, or images directly into local SQLite for course-wide reuse, or link each course directly to a local study folder (no files copied into the database; browse subdirectories and search filenames recursively) and attach selected files on demand when asking a question.

![Course-Linked Local Materials Folder: browse subdirectories, search filenames, and attach files on demand](docs/images/materials-folder.png)

### 2. Multi-Platform Workflow

- **One Browser Extension, Three Web AI Platforms**: Use the Chrome / Edge Web Bridge extension to drive your already signed-in **ChatGPT, Gemini, and Claude** web sessions directly — no extra API keys required.
- **Switch Platforms Mid-Thread**: Seamlessly switch between ChatGPT, Gemini, Claude, or specific models within the same local conversation while carrying over your curated context.
- **Dual Side-by-Side Comparison**: Choose **Dual Side-by-Side** (`双端并排`) to query ChatGPT and Gemini simultaneously, compare responses side by side, and adopt the better answer or merge both into the main thread.
- **Native Session Continuity**: Reuses existing ChatGPT tabs cleanly instead of spawning clutter; provides per-platform **Original Chat** (`原对话`) links in the header and sidebar; supports **Sync Original** (`同步原文`) on the latest unedited reply to recover truncated text, images, and collapsible explanations.

![Multi-Platform Dual Side-by-Side Comparison: query ChatGPT and Gemini together and adopt or merge into the thread](docs/images/multiplatform-compare.png)

### 3. Edit Conversation Content & Prune Context

- **Inline Editing & Revision History**: Edit any user prompt or assistant reply (including Markdown and LaTeX formulas). Original replies are always preserved so you can **Compare Original** (`对比原文`) or **Restore Original** (`还原原文`) at any time.
- **Message-Level Context Pruning**: Toggle **Exclude from Context / Restore to Context** (`移出上下文 / 恢复上下文`) on any message. Pruned tangents collapse cleanly out of subsequent prompts while remaining stored and searchable locally.
- **Smart Context Sync**: Small tweaks to the latest assistant reply (diff span ≤ 180 UTF-16 code units) are patched inline on your next follow-up. Older edits, context pruning, platform switches, or adopted comparisons automatically start a clean web session seeded with your exact kept context.
- **Side Chat Scratchpad**: For quick clarifying questions, unfamiliar notation, or detours, open **Side chat** from the top bar, type `/side` in the composer, or highlight any text and click **Side chat**. Side chats automatically fold beneath the main thread without polluting main context, and can be promoted into context, pinned as inline annotations, or converted into standalone threads.

![Message Revisions, Context Pruning, and Side Chat Drawer](docs/images/edit-prune-sidechat.png)

### 4. Local Agent & Pi Integration

- **In-Place Local Agent**: Click **Local Agent** (`本地 Agent`) in the composer or highlight any text and choose **Ask Agent** (`问 Agent`) / **Rewrite** (`改写`) to invoke an isolated, tool-free Pi RPC process. Save answers as inline annotations, preview and append to the message body, or send to Side chat; rewrites render a character-level diff preview directly beneath the target message before you accept. Supports attached text files, text-extractable PDFs (up to 60,000 chars total), and images, with independent model and thinking-level controls.
- **Built-In Pi Terminal (`Ctrl+J`)**: Toggle a native Pi terminal inside the desktop app with one-click current-thread or text-selection quoting, drag-to-resize height, maximize mode, and persistent sessions while collapsed.
- **Pi MCP Knowledge Base & Study Library Access**: Automatically registers Chatbase in `~/.pi/agent/mcp.json` so Pi can search and organize your courses and threads. Batch renames/moves via `propose_thread_organization` appear in **Pi MCP** for preview, batch apply, or atomic rollback on conflict. Enable read-only library access in **Settings → Library** (`设置 → 资料库`) to let Pi browse and read your local notes directory on demand.

![Local Agent Selection Rewrite Diff Preview and Independent Model/Materials Bar](docs/images/local-agent.png)

---

## How to Use

### Windows x64 quick start

Download the `Chatbase-Setup-*.exe` installer and `Chatbase-Web-Bridge-*.zip` from [GitHub Releases](https://github.com/dlz666/Chatbase/releases/latest). Run the installer, extract the ZIP into a folder you plan to keep, then go to step 2 to connect the extension. The installer includes the local server. Pi is optional.

### Prerequisites for building from source

- **Node.js 24** and **pnpm 10**
- **Chrome 116+** or an equivalent version of **Edge** (for the Web Bridge extension)
- *(Optional)* **Pi** installed locally (verified on Pi 1.12.0) for Local Agent, Pi Terminal, and MCP workflows

### 1. Install & Launch

Run from the repository root:

```powershell
pnpm install
pnpm build
```

Choose how to run Chatbase:

- **Desktop App (Recommended — includes built-in Pi Terminal & system tray)**:
  ```powershell
  pnpm desktop          # Build and launch the Electron desktop app
  pnpm desktop:dev      # Desktop app with web hot-reload
  pnpm desktop:pack     # Build Windows installer & portable directory (apps/desktop/release)
  ```
- **Web App (Browser Mode)**:
  ```powershell
  pnpm dev              # Start both frontend and local backend
  ```
  Open [http://localhost:5173](http://localhost:5173). The backend listens only on `127.0.0.1:4318`. If running the frontend separately, start the backend with `pnpm --filter @chatbase/server start`.

### 2. Install & Connect the Browser Bridge Extension

1. Open Chrome or Edge Extensions (`chrome://extensions` / `edge://extensions`) and enable **Developer mode**.
2. Click **Load unpacked** and select the extracted folder containing `manifest.json` (or `apps/extension/dist` for a source build).
3. Sign in to the AI web services you want to use (ChatGPT / Gemini / Claude) in that same browser profile.
4. Look for **Bridge connected** (`桥接已连接`) in the bottom-left corner. Click the status or go to **Settings → Web Bridge** to check the extension version or toggle Temporary Chat for new ChatGPT sessions.
   - After rebuilding extension code (`pnpm --filter @chatbase/extension build`), click Reload in the browser extensions page; content scripts are injected into already open tabs automatically without needing to refresh them.

### 3. Import Existing Chats or Create Courses

- **Import ChatGPT History**:
  1. Keep an authenticated ChatGPT tab open, then click **Import ChatGPT Chats** (`导入 ChatGPT 对话`) in the sidebar.
  2. Chats are grouped by **Pinned**, **Projects**, and **Recent**. Map each ChatGPT project to a local course (defaults to matching a unique same-name course or creating one; you can also choose any existing course or **Unfiled**).
  3. Import individual chats via the download button, or search and batch-import selected threads/groups. Auto-sync is enabled by default (checks open original chats every 30s and appends new turns) and can be toggled per thread or triggered manually.
- **Create Courses & Multi-Platform Threads**:
  1. Use **Course Space / New Course** (`课程空间 / 新建课程`) or the top-left **Chatbase** menu to create courses, chapters, and sections — or start right away with **New Chat** (`新聊天`) in **Unfiled** and drag threads into folders later.
  2. Pick a platform (**ChatGPT / Gemini / Claude / Dual Side-by-Side**) and model at the bottom-right of the composer to send.

### 4. Link Local Study Material Folders

1. Go to **Settings → Library** (`设置 → 资料库`), choose your local **Library Root** directory (e.g., `D:\StudyNotes`), and save.
2. Click `…` next to a course → **Link Material Folder** (`关联资料文件夹`) (or click the paperclip **Materials** button in the composer → **Link Folder**), pick the course's subfolder (or enter its relative path), and save. Every chapter and section under that course shares this folder.
3. Click the paperclip **Materials** (`资料`) icon while composing to browse subdirectories, recursively search filenames, or switch to **Uploaded** (`已上传`) for files stored in local SQLite. Checked files are read from disk only at send time and uploaded to the selected platform(s) without copying folder files into the database.

### 5. Edit, Prune, Side Chat & Local Rewrite

- **Direct Editing**: Hover a message and click **Edit** (`编辑 / 修改`) to revise Markdown and LaTeX directly; use **Compare Original** (`对比原文`) or **Restore Original** (`还原原文`) anytime.
- **Context Pruning**: Click **Exclude from Context** (`移出上下文`) to collapse a message out of future prompts; click **Restore** (`恢复纳入`) whenever you want it back.
- **Side Chat**: Open **Side chat** from the top-right bar, type `/side your question` in the main composer, or highlight text and choose **Side chat**. Save helpful replies as inline annotations or promote the whole side conversation into a standalone thread.
- **Local Agent**:
  - Click **Local Agent** (`本地 Agent`) in the composer for quick contextual Q&A (press `Esc` to return with your main draft intact).
  - Highlight a passage in any prompt or reply and click **Ask Agent** (`问 Agent`) or **Rewrite** (`改写`). Rewrites display an inline diff preview underneath the message and only commit when you click **Accept** (`接受修改`). If a selection matches multiple places in Markdown, widen the selection or use the message-level **Rewrite** button.

### 6. Set Up Pi Terminal & MCP (Optional)

1. Install Pi locally, run `pi` in a terminal, and execute `/login` (for custom installations, set `CHATBASE_PI_CLI` to the absolute path of Pi's `cli.js`).
2. Press **`Ctrl+J`** in the desktop app to toggle the bottom Pi Terminal (launches PowerShell into native Pi on Windows; type `/quit` to drop back to PowerShell). Use **Quote Current Thread** (`引用当前对话`) or highlight text and click the terminal icon to insert a reference.
3. Open **Settings → Pi & MCP** to inspect or update `~/.pi/agent/mcp.json` (auto-registered on startup by default) and review/apply batch organization plans proposed via `propose_thread_organization`.
4. To let Pi read local study materials via MCP, enable **Allow Pi to read library via MCP** in **Settings** (`设置`), save, and restart any running Pi session.

### Settings and context menus

Open **Settings** in the bottom-left corner or press `Ctrl+,` to search across categories. **General** controls the theme (light, dark or system), chat font size, reading width and panel width reset. **Chat** controls the default platform for new chats, the send shortcut and automatic scrolling. Preferences save locally as you change them. Use **Save** to apply changes to the library directory and Pi read access.

Right-click a course, chapter, section or conversation to access its **…** menu. You can create chats in a specific folder, move conversations, edit titles and manage linked folders. Right-click **Materials** for folder and upload actions or **Pi** to reference the current chat or open MCP settings.

### Keyboard Shortcuts

| Shortcut / Command | Action |
| --- | --- |
| `Ctrl / Cmd + ,` | Open settings |
| `Ctrl / Cmd + B` | Toggle left sidebar |
| `Ctrl / Cmd + K` | Open & focus global sidebar search |
| `Ctrl / Cmd + Shift + S` | Toggle right Side chat drawer |
| `Ctrl / Cmd + J` | Toggle bottom Pi Terminal (Desktop app) |
| `Esc` | Exit Local Agent and restore main draft |
| `/side <prompt>` | Start a Side chat turn directly from the main composer |

---

## Additional Notes

### Local Data & Backups

- First launch initializes an empty database at `data/chatbase.db` (override via `CHATBASE_DB`). Stop the server before backing up and copy any adjacent `-wal` and `-shm` files together. The local SQLite database is unencrypted.
- The UI refreshes via `/ws/ui`; streaming drafts stay in memory until completion, then persist cleanly. If a web session drops mid-reply, inspect the browser tab first to avoid duplicate submissions.
- Full-text search uses SQLite FTS5 trigram indexing and stays synchronized across edits, restores, and renames.

### Web Bridge, Context Scope & Attachment Limits

- **Tab Reuse & Submission Check**: Connects to one browser at a time. The extension prioritizes reusing the bound ChatGPT tab or an idle tab and prompts you first if open tabs contain drafts, attachments, active replies, or temporary chats. Submissions display a pending confirmation state and warn after ~8 seconds rather than auto-resending. Complete any human verification in the target tab and retry.
- **Context Transmission Strategy**: Only minor edits to the latest assistant message (diff span ≤ 180 UTF-16 code units) patch in place. Historical edits, context toggles, adopted side-by-side replies, model switches, or unbound threads start a new session with retained text and visual summaries. Contexts reaching 6,000 code units (including wrapper tags) automatically switch to uploading `context.md`.
- **Temporary Mode & Side Chat Snapshots**: With Temporary Chat enabled under **Web Bridge**, each Side chat uses an isolated temporary session replaying the main-thread snapshot taken at its first turn plus prior side turns; clearing or promoting re-samples the snapshot. Sending aborts if temporary mode or attachments cannot be verified.
- **Attachment & Folder Limits**: Up to 5 attachments totaling ≤ 20 MB per message (subject to target platform format rules). Dual Side-by-Side uploads selected files to both ChatGPT and Gemini; Side chat does not currently support attachments. Deleting local materials does not retract already uploaded remote files, and switching platforms or reseeding requires re-selecting attachments. Changing the library root deactivates previous course-folder links (restored if switched back); unlinking never deletes files on disk.
- **Import & Visual Snapshot Boundaries**: Imports cover rendered complete Q&A pairs on the active web branch (including image-only prompts) with a 60-second retry window, stopping on branch changes or missing turns; original attachments are not auto-imported. Visual snapshots preserve background colors, searchable text, and computed styles without executing remote scripts (up to 256 snapshots per reply, falling back to Markdown beyond that). Web adapters live in `apps/extension/src/adapters/`.

### Pi Terminal, Local Agent & MCP Details

- **Environment Variables**: Terminal defaults to a `workspace` folder next to the database and stores sessions in `pi-sessions` (override via `CHATBASE_PI_CWD` and `CHATBASE_PI_SESSION_DIR`). Set `CHATBASE_SKIP_AUTO_MCP=1` to disable automatic MCP registration on startup.
- **Local Agent Isolation**: Runs in an isolated Pi RPC process with no saved Pi session and with tools, MCP, extensions, and project context files disabled. Sends the selected (or latest in-context) main message, up to 2 preceding in-context messages, up to 4 ephemeral follow-up turns, and checked materials. **When using a cloud model, your prompt, context, and selected files are sent to that model provider.**
- **MCP Tools** (schemas in [shared/tools.ts](shared/tools.ts)):
  - `propose_thread_organization`: Stages up to 100 thread moves/renames for preview, batch apply, or undo in **Pi MCP**, rolling back atomically on conflicts.
  - `organize_material`: Moves or renames uploaded course materials while preserving contents (moving a thread across courses does not automatically move its materials).
  - `list_library_files` / `read_library_file`: Controlled by the read-only switch in **Settings** (independent from Pi Terminal's own shell permissions and manual composer attachments). Supports paginated directory listing, recursive filename search, skipping symlinks/junctions, chunked UTF-8 text reads, per-page PDF text extraction (no OCR), direct reads for PNG/JPEG/WebP/GIF ≤ 4 MB, and chunked `format=bytes` reads. When using a cloud model, retrieved filenames and contents may be sent to that model provider.

---

## Development & Verification

```powershell
pnpm test
```

- `pnpm test` runs against an isolated in-memory database, a mock WebSocket bridge, and a real stdio MCP client without contacting external AI websites.
- With the frontend running, open the [Capture Comparison Test Page](http://localhost:5173/test/capture.html) to verify visual snapshots, math rendering, nested explanations, and narrow-screen scaling using mock fixtures.
- Run `pnpm --filter @chatbase/extension exec vite --port 5175` and open the [Local Send Test Page](http://localhost:5175/test/send.html) to test editor input and submission confirmation.
