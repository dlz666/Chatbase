# Chatbase — Engineering Handoff Document (for Codex / GPT)

> **Purpose**: This document hands off **Chatbase** from interactive architecture & UI prototyping to full-stack implementation. Read every section carefully—especially **Section 2 (Product & UI Guardrails)**—before modifying UI code or designing backend/extension modules.

---

## 1. Project Vision & Core Pain Points Solved

**Chatbase** is a local-first, desktop-grade (ChatGPT / Codex Desktop aesthetic) **Multi-AI Study Conversation Knowledge Base (`对话知识库`)**. It fixes three fundamental pain points of learning with web AI tools:

1. **Fragmented, Flat Chat History -> Structured Course Hierarchy + Isolated Side Chats**
   * Organizes conversations into `Course (课程) -> Chapter (章节) -> Section Folder (小节) -> Multiple Conversations per Section (一节多对话)`, alongside `Pinned (置顶)`, `Unfiled (未归档)`, and a 1-click **Chronological Timeline filter (`今天 / 昨天 / 本周早些时候`)**.
   * Includes an official Codex/ChatGPT-style **`Side chat`** right panel (and `/side` command) so rabbit-hole prerequisite questions inherit context without polluting the main conversation stream (with 1-click promotion to a standalone section thread if desired).
2. **Immutable AI Responses -> Surgical Context Editing & Noise Pruning**
   * Every User or Assistant turn can be **edited in-place** (`editedContent` overrides `rawContent`, preserving diff/restore) or **excluded from subsequent context** (`includedInContext = false`, collapsing tangential turns).
3. **Siloed Web AIs & Expensive Visuals -> Zero-API-Cost Browser Bridge + Pure `pi` MCP**
   * Instead of paying per-token API costs or losing ChatGPT Web's built-in visual teaching prompts, a **Chrome/Edge Manifest V3 Extension** drives real logged-in `chatgpt.com` / `gemini.google.com` / `claude.ai` tabs in the background—sending prompts and capturing streaming Markdown, LaTeX, **and live interactive SVG/HTML visual explanation widgets** into local storage for permanent offline interaction and split-screen pinning (`伴读示意图`).
   * Exposes a **pure, zero-system-prompt MCP Server (`chatbase-mcp`)** so the user's local **`pi` agent** (logged in via user's own `pi /login` account) can inspect, reorganize, edit, and merge conversations directly.

---

## 2. Strict Product & UI Guardrails (DO NOT VIOLATE)

These constraints were explicitly established with the user during UI iteration:

1. **NO Mastery / LMS Bloat**:
   * Do **not** add mastery progress indicators (`未开始 / 学习中 / 已掌握` circles or progress bars), top mode tabs (`对话探究 | 本节精要 | 盲点自测`), or flashcard/quiz modules. Keep the product strictly a clean **Conversation Knowledge Base**.
2. **NO Conversation Purpose Tags**:
   * Do **not** add category/purpose tags (`概念导学`, `公式推演`, `例题拆解`, etc.) to conversations or composers. A section folder (`5.2 电流环的磁矩`) simply contains multiple conversations distinguished by their clean titles.
3. **NO Emoji Icons in Chrome/UI**:
   * Never use emojis (`📚`, `📥`, `🟢`, `📌`, `✏️`) as UI icons. Use restrained 1.5–1.75px monochrome vector icons (`lucide-react` and `src/components/Icons.tsx`).
4. **Exact Dark-Mode Color Polarity & Native Typography**:
   * **Left Sidebar is lighter elevated charcoal (`#1c1c1e`, active pill `#302e32`)**; **Right Main Canvas is deeper obsidian (`#0f0f10`, composer/user bubble `#1e1e21`, right drawer `#161618`)**. Do not invert them back.
   * Keep the native OS sans-serif stack (`ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", ...`). Do not force monospace or webfont overrides onto sidebar titles/numbers.
   * Keep the left sidebar horizontally resizable (`216px–480px`, double-click divider to reset) and keep the Codex-style `···` context menus rendered with `fixed` positioning so they float cleanly across the sidebar border without `overflow` clipping.
   * Keep the `Side chat` button in the **top-right conversation header** (and `/side` slash command / text-selection popup)—do **not** put a `Side chat` button in the bottom action bar of every assistant message.
5. **NO Built-in Persona System Prompts for `pi`**:
   * The user logs into `pi` (`@earendil-works/pi-coding-agent`) with their personal account (`/login`). Heavy system-prompt overrides can trigger provider guardrails. Expose **only** objective, self-explanatory MCP Tool schemas (`name`, `description`, `inputSchema`) via `packages/mcp-server`.

---

## 3. Current Workspace Inventory

Monorepo root: `d:\Projects\Chatbase` (Node `v24+`, `pnpm v10+`).

```text
Chatbase/
├── package.json                  # Root scripts: `pnpm dev`, `pnpm build`
├── pnpm-workspace.yaml           # Workspaces: apps/*, packages/*
├── HANDOFF.md                    # This handoff guide
└── apps/
    └── web/                      # Vite 6 + React 19 + TypeScript + Tailwind v4 + KaTeX
        ├── index.html
        ├── vite.config.ts        # Runs on http://localhost:5173
        └── src/
            ├── index.css         # Theme CSS variables, KaTeX styles, .sidebar-fade-text
            ├── main.tsx
            ├── App.tsx           # State orchestration, resizable sidebar, breadcrumbs, Side chat
            ├── types/
            │   └── study.ts      # Core domain types (CourseNode, ChapterNode, SectionNode, ConversationThread, MessageNode, SideChatTurn, VisualWidgetData)
            ├── data/
            │   └── mockStudyData.ts  # Current realistic mock dataset & MCP tool descriptors
            └── components/
                ├── Sidebar.tsx          # Codex-style tree + timeline filter toggle + fixed ··· menus
                ├── SectionHubView.tsx   # ChatGPT Project-style folder view for a Section's multiple chats
                ├── ConversationView.tsx # Borderless reading stream, inline editor, context toggle, dual-model arena, pill composer
                ├── RightDrawer.tsx      # Official-style Side chat + Pinned Interactive Diagram companion
                ├── VisualWidgets.tsx    # Interactive SVG widgets + pin-to-side-panel controls
                ├── MathMarkdown.tsx     # Markdown + KaTeX renderer + inline dashed annotation anchors
                ├── HierarchyDialog.tsx  # Create/Edit modal for Courses, Chapters, Sections, Thread titles
                ├── McpModal.tsx         # UI preview of local Pi MCP configuration
                └── Icons.tsx            # Minimal monochrome SVG glyphs for ChatGPT / Gemini / Claude / Merged
```

**Verify current frontend**:
```powershell
pnpm install
pnpm build   # Passes cleanly (`tsc -b && vite build`)
pnpm dev     # Starts dev server at http://localhost:5173
```

---

## 4. Implementation Roadmap for Codex

Execute the remaining engineering work in **4 ordered milestones**:

### Milestone 1: Local Backend API + SQLite Persistence (`apps/server` or `packages/db`)

Replace in-memory React state in `apps/web` with a lightweight local Node TypeScript backend (e.g., `Hono` or `Fastify` + `ws` on `http://127.0.0.1:4318`) backed by **SQLite** (`better-sqlite3` + `drizzle-orm` + **SQLite FTS5**).

#### Required SQLite Schema (`data/chatbase.db`)
* `courses`: `id TEXT PK`, `title TEXT`, `subtitle TEXT`, `sort_order INT`, `created_at INT`
* `chapters`: `id TEXT PK`, `course_id TEXT FK`, `code TEXT`, `title TEXT`, `sort_order INT`
* `sections`: `id TEXT PK`, `chapter_id TEXT FK`, `code TEXT`, `title TEXT`, `description TEXT`, `pinned INT DEFAULT 0`, `sort_order INT`
* `threads`:
  * `id TEXT PK`, `course_id TEXT NULL`, `section_id TEXT NULL`, `title TEXT`, `pinned INT DEFAULT 0`
  * `sync_strategy TEXT DEFAULT 'clean'` (`'clean' | 'implicit_patch' | 'clean_reseed'`)
  * `last_edit_diff_json TEXT NULL` (stores concise `{ before, after }` snippet when `sync_strategy = 'implicit_patch'`)
  * `chatgpt_conv_id TEXT NULL`, `gemini_conv_id TEXT NULL`, `claude_conv_id TEXT NULL`
  * `created_at INT`, `updated_at INT`
* `messages`:
  * `id TEXT PK`, `thread_id TEXT FK`, `role TEXT` (`'user' | 'assistant'`), `provider TEXT NULL`
  * `raw_content TEXT`, `edited_content TEXT NULL`, `included_in_context INT DEFAULT 1`
  * `visual_widget_json TEXT NULL` (supports both built-in widget types and captured `{ kind: 'svg' | 'sandbox_html', source: string, heading: string, caption: string, sourceLabel: string }`)
  * `annotations_json TEXT NULL`
  * `sort_order INT`, `created_at INT`
* `side_chat_messages`:
  * `id TEXT PK`, `thread_id TEXT FK`, `role TEXT`, `provider TEXT NULL`, `content TEXT`, `quote_json TEXT NULL`, `created_at INT`
* `messages_fts` (FTS5 virtual table):
  * Index `thread_id`, `message_id`, thread `title`, and `COALESCE(edited_content, raw_content)` so sidebar search queries full conversation bodies and LaTeX formulas instantaneously.

#### Seed & Live UI Sync
* On first boot if `data/chatbase.db` is empty, seed from `INITIAL_COURSES` and `INITIAL_THREADS` so the app works out-of-the-box.
* Expose a WebSocket channel (`/ws/ui`) that broadcasts `{ type: 'STATE_INVALIDATED', scope, id }` whenever data is mutated (whether by the UI, the Chrome Extension, or `pi` via MCP), so the React frontend updates live without manual refresh.

---

### Milestone 2: Chrome / Edge Bidirectional Real-Tab Bridge Extension (`apps/extension`)

Build a **Manifest V3** browser extension (TypeScript + Vite/CRX) that bridges local Chatbase with real logged-in tabs (`https://chatgpt.com/*`, `https://gemini.google.com/*`, `https://claude.ai/*`).

#### Critical Anti-Ban Rule
* **NEVER** spoof background `fetch('/backend-api/conversation')` requests directly from the service worker or local server. ChatGPT enforces Cloudflare Turnstile + Sentinel Proof-of-Work tokens, and Gemini enforces rotating session cookies/signatures.
* **ALWAYS** operate on real browser tabs via DOM input injection (`ProseMirror` / `contenteditable` input events + native send button click) so the official web client executes its own PoW/signing pipeline natively.

#### Decoupled DOM Adapter Pattern
Isolate all DOM selectors & site-specific logic in declarative adapter files so future web UI updates require editing only selectors:
* `apps/extension/src/adapters/chatgpt.adapter.ts`
* `apps/extension/src/adapters/gemini.adapter.ts`
* `apps/extension/src/adapters/claude.adapter.ts`

Each adapter must implement:
1. `checkReadyState()`: detects whether logged in, idle, streaming, or blocked by a Cloudflare human-verification checkbox (if verification is visible, emit `CAPTCHA_REQUIRED` so Chatbase UI prompts the user to click the tab once).
2. `startNewChat({ temporary?: boolean })`: navigates/clicks `New chat` (and toggles `Temporary Chat` when `temporary: true`).
3. `submitPrompt({ text, markdownAttachment? })`:
   * Inserts text cleanly into `#prompt-textarea` (ChatGPT ProseMirror) or `.ql-editor` (Gemini Quill) using `InputEvent` / `DataTransfer` paste so React/ProseMirror internal state updates reliably.
   * If `markdownAttachment` is provided (for large context migrations), attaches an in-memory `File([content], 'context.md', { type: 'text/markdown' })` via `DataTransfer` onto the file dropzone/input before clicking Send.
4. `observeAssistantResponse(onDelta, onVisualWidget, onComplete)`:
   * Streams incremental Markdown + LaTeX (`katex` annotations / `<annotation encoding="application/x-tex">` extraction from rendered KaTeX in DOM, or main-world SSE tap so raw LaTeX delimiters `$...$` and `$$...$$` are preserved losslessly!).
   * **Tip for lossless Markdown & Widget capture**: Injecting a lightweight `MAIN`-world read-only `window.fetch` stream tee (passive tap—never modifying outgoing headers or requests!) on `chatgpt.com` and `gemini.google.com` lets you read the exact raw Markdown/LaTeX stream AND raw interactive visualization HTML/SVG widget payloads directly as the official page receives them, avoiding brittle HTML-to-Markdown reverse parsing! Combine with `"all_frames": true` fallback for sandboxed visualization iframes (`*.oaiusercontent.com`).

#### Local Sandbox Rendering for Captured Interactive Widgets
* Extend `apps/web/src/components/VisualWidgets.tsx` with a `<CapturedSandboxWidget htmlSource={...} />` component using `<iframe sandbox="allow-scripts" srcDoc={wrappedHtml} />` and a `ResizeObserver` -> `parent.postMessage({ type: 'CHATBASE_WIDGET_HEIGHT', height })` script shim so captured ChatGPT Dynamic Visual Explanations remain 100% clickable, draggable, and offline-capable inside Chatbase (both inline and when pinned to `伴读示意图`).

#### MV3 Service Worker Keepalive
* Connect the MV3 background service worker to `ws://127.0.0.1:4318/ws/bridge` and send a 20-second ping frame (Chrome 116+ keeps MV3 service workers alive while an active WebSocket exchanges messages), plus auto-reconnect with exponential backoff.

---

### Milestone 3: Context Sync Engine ("Hot Context Migration" & Side Chat Isolation)

Implement the context synchronization state machine in `apps/server/src/syncEngine.ts` to reconcile local message edits/exclusions with immutable remote web sessions:

1. **Lazy Dirty Marking (No Immediate Tab Churn)**:
   * Minor single-turn edit on the latest assistant message -> mark `sync_strategy = 'implicit_patch'` and record `{ beforeSnippet, afterSnippet }`.
   * Toggling any message `included_in_context = false`, editing older turns, merging dual-AI answers, or switching provider mid-thread (e.g., Turn 1 was `chatgpt-web`, Turn 2 targets `gemini-web`) -> mark `sync_strategy = 'clean_reseed'`.

2. **Dispatch Resolution on Next User Send (`Q_new`)**:
   * **Case A (`clean` & same provider & existing `remote_conv_id`)**:
     * Send `Q_new` directly into the bound web conversation.
   * **Case B (`implicit_patch` & same provider)**:
     * Keep the existing web conversation open (preserving ability to iterate on an active visual diagram).
     * Wire payload sent to web input:
       ```text
       [上下文修订同步：上一轮回复中关于“...”的表述已修正定稿为“...”，后续回答请严格以此为准]

       {Q_new}
       ```
     * Store **only** clean `{Q_new}` in local SQLite `messages`, and reset `sync_strategy = 'clean'`.
   * **Case C (`clean_reseed` or cross-provider relay)**:
     * Query local SQLite for `messages WHERE thread_id = ? AND included_in_context = 1 ORDER BY sort_order ASC`.
     * Assemble each message using `edited_content ?? raw_content` (if a turn includes a `visualWidget`, append `[附交互示意图：{heading} — {caption}]`).
     * Instruct extension to open a **New Chat** (optionally `temporary: true` if user enables "Keep official ChatGPT sidebar clean" in bridge settings).
     * If assembled `<conversation_context>` is `< 6,000` chars, prepend inline with a framing instruction (`[以下是此前已确认的讨论记录，请以此作为唯一上下文背景，直接回答最后的新问题，无需重复总结前文]`); if `>= 6,000` chars, pass `<conversation_context>` as `markdownAttachment: context.md` and put only framing + `{Q_new}` in the text input.
     * Store **only** clean `{Q_new}` in local SQLite, update `chatgpt_conv_id` / `gemini_conv_id` to the new session URL ID, and reset `sync_strategy = 'clean'`.

3. **Side Chat Isolation**:
   * Whenever the user sends a message in `Side chat` (or via `/side`), dispatch to the extension with `temporary: true` (`Temporary Chat` tab/mode), seeding the main thread's clean context snapshot on the first side-chat turn. Main thread's `remote_conv_id` is never touched.

---

### Milestone 4: Pure Zero-Prompt MCP Server for Local `pi` (`packages/mcp-server`)

Build a standard stdio MCP server using `@modelcontextprotocol/sdk` (`packages/mcp-server/src/index.ts`, compiled to `dist/index.js`) so the user can mount it directly into their logged-in `pi` environment.

* **Strict Rule**: Do **not** register persuasive/persona `prompts` or hidden instructions. Register **only** clean, factual `tools` that operate via the local Chatbase server HTTP API (so UI WebSocket invalidation fires automatically in real time):
  1. `list_course_tree({ includeUnfiled?: boolean })` — Returns courses, chapters, sections, and thread summaries.
  2. `create_or_update_hierarchy({ level: 'course' | 'chapter' | 'section', id?: string, parentId?: string, code?: string, title: string, description?: string })` — Creates or edits hierarchy nodes.
  3. `move_node({ kind: 'chapter' | 'section' | 'thread', id: string, targetParentId: string | null })` — Reorganizes chapters, sections, or files unfiled threads into sections.
  4. `get_thread_messages({ threadId: string, onlyInContext?: boolean })` — Reads full messages (`id`, `role`, `provider`, `rawContent`, `editedContent`, `includedInContext`, `annotations`).
  5. `update_message_content({ threadId: string, messageId: string, editedContent: string | null })` — Updates or resets `editedContent` on a message (automatically sets appropriate `sync_strategy` on the thread).
  6. `set_message_context_flag({ threadId: string, messageId: string, includedInContext: boolean })` — Excludes or restores tangential Q&A turns from context.
  7. `upsert_inline_annotation({ threadId: string, messageId: string, anchorText: string, note: string })` — Writes or updates a concise dashed-underline note on an anchor phrase.
  8. `search_knowledge_base({ query: string, limit?: number })` — Runs FTS5 full-text search across all courses and conversations.

---

## 5. Frontend Polish Backlog (Iterate Alongside Milestones)

As noted during UI review, the visual skeleton is in place (`apps/web`) and ready for ongoing refinement:
* **Full GFM + Code Highlighting**: Upgrade `MathMarkdown.tsx` to support Markdown tables, fenced code blocks with syntax highlighting + copy button, and blockquotes while preserving KaTeX `$...$` / `$$...$$` and inline annotation anchors.
* **Keyboard Shortcuts & Command Palette**: Add `Ctrl/Cmd + K` global FTS5 search modal, `Ctrl/Cmd + B` sidebar collapse toggle, and `Ctrl/Cmd + Shift + S` Side chat toggle.
* **Drag-and-Drop Organization**: Allow dragging unfiled chats or conversations directly onto section folders in `Sidebar.tsx` in addition to the `··· -> 移至分区` menu.
* **Inline Diff View**: When clicking `对比原文` on an edited message, optionally offer a clean word/line diff highlight view alongside raw toggle.
