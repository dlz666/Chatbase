import { UpdateSettings } from './UpdateSettings';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Check, Download, FolderOpen, Keyboard, MessageSquare, Search, Settings, Terminal, Wifi, X } from 'lucide-react';
import { PROVIDER_META } from '../types/study';
import { options, usePreferences, type SettingsPage } from '../preferences';
import { LibraryPanel } from './LibrarySettings';
import { McpSettings } from './McpSettings';
import './settings.css';

type Props = ComponentProps<typeof McpSettings> & {
  page: SettingsPage;
  bridgeVersion: string | null;
  resetPanels: () => void;
};
const pages = {
  general: { title: '常规', icon: Settings },
  chat: { title: '对话', icon: MessageSquare },
  library: { title: '资料库', icon: FolderOpen },
  bridge: { title: '网页桥接', icon: Wifi },
  pi: { title: 'Pi 与 MCP', icon: Terminal },
  keys: { title: '快捷键', icon: Keyboard },
  updates: { title: '关于与更新', icon: Download },
};
const pageIds = Object.keys(pages) as SettingsPage[];

function Row({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <div className="flex items-center gap-4 justify-between">
    <div>
      <div className="font-medium">{title}</div>
      {note && <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">{note}</p>}
    </div>
    {children}
  </div>;
}

function Toggle({ name, active, toggle }: { name: string; active: boolean; toggle: () => void }) {
  return <button type="button" role="switch" aria-label={name} aria-checked={active} onClick={toggle}
    className="shrink-0 rounded-full bg-[var(--border-strong)] aria-checked:bg-[var(--accent-line)] w-9 p-0.5 cursor-pointer">
    <span className={'block size-4 rounded-full bg-white transition-transform ' + (active ? 'translate-x-4' : '')} />
  </button>;
}

function Choice<T extends string | number>({ title, note, values, value, change, label }: {
  title: string; note?: string; values: readonly T[]; value: T; change: (v: T) => void; label: (v: T) => string;
}) {
  return <Row title={title} note={note}>
    <select aria-label={title} className="settings-control" value={value}
      onChange={(e) => change(values[e.currentTarget.selectedIndex])}>
      {values.map((v) => <option key={v} value={v}>{label(v)}</option>)}
    </select>
  </Row>;
}

function ThemePicker() {
  const { prefs, update } = usePreferences();
  return <div role="group" aria-label="主题">
    <div className="font-medium mb-3">主题</div>
    <div className="grid grid-cols-3 gap-3">
      {(['light', 'dark', 'system'] as const).map((theme) =>
        <button type="button" key={theme} aria-pressed={prefs.theme === theme}
          className="theme-choice" onClick={() => update('theme', theme)}>
          <span className="theme-sample" data-theme={theme} aria-hidden="true">
            <span className="sample-tree"><i/><i/><i/></span>
            <span className="sample-thread"><i/><i/><i/><i/></span>
          </span>
          <span className="flex gap-1.5 items-center justify-center text-[13px]">
            {prefs.theme === theme && <Check size={14} strokeWidth={2.5} className="text-[var(--accent-line)]" />}
            {{ dark: '深色', light: '浅色', system: '跟随系统' }[theme]}
          </span>
        </button>)}
    </div>
  </div>;
}

function Shortcuts() {
  const { prefs } = usePreferences();
  const ctrl = window.chatbaseDesktop?.platform === 'darwin' ? '⌘' : 'Ctrl';
  const keys = [
    ['打开设置', ctrl, ','],
    ['搜索对话与章节', ctrl, 'K'],
    ['展开 / 收起侧边栏', ctrl, 'B'],
    ['切换 Side chat', ctrl, 'Shift', 'S'],
    ...(window.chatbaseDesktop?.terminal ? [['切换 Pi 终端', ctrl, 'J']] : []),
    ['发送消息', ...(prefs.sendKey === 'ctrl' ? [ctrl] : []), 'Enter'],
    ['换行', ...(prefs.sendKey === 'enter' ? ['Shift'] : []), 'Enter'],
    ['关闭菜单或设置', 'Esc'],
  ];
  return <div className="divide-y divide-[var(--border-subtle)]">
    {keys.map(([title, ...combo]) => <div key={title} className="flex items-center justify-between py-3.5">
      {title}<span className="flex gap-1.5">{combo.map((key) => <kbd key={key}>{key}</kbd>)}</span>
    </div>)}
  </div>;
}

export function SettingsDialog({ page, bridgeVersion, resetPanels, ...mcp }: Props) {
  const { prefs, update, openSettings } = usePreferences();
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [dirty, setDirty] = useState(false);
  const [reset, setReset] = useState(false);
  const pending = mcp.plans?.filter((plan) => !plan.applied).length;
  const ready = !!(mcp.mcpStatus?.registered && mcp.mcpStatus.upToDate && mcp.mcpStatus.enabled);
  const q = query.trim().toLowerCase();

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => { body.current?.scrollTo(0, 0); }, [page, q]);
  function navigate(target: SettingsPage) {
    setQuery('');
    openSettings(target);
  }
  function close() {
    if (!dirty || window.confirm('资料库设置尚未保存，放弃改动并关闭？')) openSettings(null);
  }

  // Keep panels mounted when filtering so unfinished directory edits and MCP feedback survive navigation.
  const groups: Record<SettingsPage, [string, ReactNode][]> = {
    general: [
      ['主题 颜色 外观 深色 浅色 跟随系统 theme dark light', <ThemePicker />],
      ['对话字号 聊天字号 字体大小 文字 阅读 font', <Choice title="对话字号" values={[...options.fontSize].sort((a, b) => a - b)}
        value={prefs.fontSize} change={(v) => update('fontSize', v)} label={(v) => v + ' px'} />],
      ['阅读宽度 对话宽度 布局 宽屏', <Choice title="对话宽度" values={options.chatWidth} value={prefs.chatWidth}
        change={(v) => update('chatWidth', v)} label={(v) => ({ 768: '标准', 920: '加宽', 1120: '宽屏' })[v]} />],
      ['侧栏布局 侧边栏 布局 重置 面板宽度 恢复默认', <Row title="侧栏布局" note="恢复左侧目录和右侧伴读面板的默认宽度。">
        <button type="button" className="settings-control" onClick={() => { resetPanels(); setReset(true); }}>
          {reset ? '已恢复' : '恢复默认'}</button></Row>],
    ],
    chat: [
      ['新对话默认平台 新聊天 模型 ChatGPT Gemini Claude DeepSeek 豆包 千问 Qwen', <Choice title="新对话默认平台" note="已有对话优先沿用上次回复的平台。"
        values={options.defaultProvider} value={prefs.defaultProvider} change={(v) => update('defaultProvider', v)}
        label={(v) => PROVIDER_META[v].shortLabel} />],
      ['发送快捷键 发送键 回车 换行 Ctrl Enter Shift', <Choice title="发送快捷键"
        note={prefs.sendKey === 'enter' ? '按 Shift + Enter 换行。' : '按 Enter 换行。'}
        values={options.sendKey} value={prefs.sendKey} change={(v) => update('sendKey', v)}
        label={(v) => v === 'enter' ? 'Enter' : (window.chatbaseDesktop?.platform === 'darwin' ? '⌘' : 'Ctrl') + ' + Enter'} />],
      ['自动跟随回复 自动滚动 最新消息', <Row title="自动跟随回复" note="生成回复时，主对话和 Side chat 自动滚动到底部。">
        <Toggle name="自动跟随回复" active={prefs.autoScroll} toggle={() => update('autoScroll', !prefs.autoScroll)} /></Row>],
    ],
    library: [
      ['资料库目录 路径 文件夹 课程 讲义 允许 Pi 通过 MCP 读取资料库 权限 预览 library', <LibraryPanel
        mcpReady={ready} onDirty={setDirty} openMcp={() => navigate('pi')} />],
    ],
    bridge: [
      ['扩展 浏览器 连接 状态 Chrome Edge Chatbase Web Bridge', <Row title="Chatbase Web Bridge"
        note={bridgeVersion === null ? '请在 Chrome 或 Edge 中加载 apps/extension/dist 扩展。'
          : bridgeVersion ? '扩展 v' + bridgeVersion + ' 已连接，发送时会检查网页登录状态。'
          : '请在浏览器扩展管理页重新加载 Chatbase Web Bridge。'}>
        <span className="flex items-center gap-2 shrink-0 text-[13px]">
          <span className={'size-2 rounded-full ' + (bridgeVersion ? 'bg-[var(--accent-line)]' : 'bg-amber-500')} />
          {bridgeVersion === null ? '未连接' : bridgeVersion ? '已连接' : '需重载'}
        </span>
      </Row>],
      ['ChatGPT 临时聊天 隐私 会话 temporary', <Row title="ChatGPT 临时聊天"
        note="新建 ChatGPT 网页会话时使用临时聊天。对话仍会保存在本地。">
        <Toggle name="ChatGPT 临时聊天" active={prefs.temporary} toggle={() => update('temporary', !prefs.temporary)} /></Row>],
    ],
    pi: [
      ...(window.chatbaseDesktop?.terminal ? [['终端字号 字体大小 terminal', <Choice title="终端字号"
        values={[...options.terminalFont].sort((a, b) => a - b)} value={prefs.terminalFont}
        change={(v) => update('terminalFont', v)} label={(v) => v + ' px'} />] as [string, ReactNode]] : []),
      ['知识库 管理 整理方案 注册 手动配置 可用工具 本地 Agent', <McpSettings {...mcp} />],
    ],
    updates: [['检查更新 下载 安装 版本 GitHub Release 扩展', <UpdateSettings bridgeVersion={bridgeVersion} />]],
    keys: [['键盘 快捷键 搜索 发送 侧边栏 Side chat 终端 shortcuts', <Shortcuts />]],
  };
  const matches = (id: SettingsPage, tags: string) => q
    ? q.split(/\s+/).every((word) => (pages[id].title + ' ' + tags).toLowerCase().includes(word))
    : id === page;
  const found = pageIds.some((id) => groups[id].some(([tags]) => matches(id, tags)));

  return (
    <dialog ref={dialog} aria-label="设置" className="settings-window"
      onCancel={(e) => { e.preventDefault(); if (query) setQuery(''); else close(); }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          search.current?.select();
        }
      }}>
      <div className="settings-layout">
        <div className="settings-nav">
          <h2 className="text-[18px] font-semibold px-2 mb-4">设置</h2>
          <label className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-[var(--bg-hover)] border border-transparent focus-within:border-[var(--accent-line)]">
            <Search size={15} className="shrink-0 text-[var(--text-secondary)]" />
            <input ref={search} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索设置"
              aria-label="搜索设置" className="w-full min-w-0 text-[13px] outline-none" />
            {query && <button type="button" aria-label="清空搜索" onClick={() => setQuery('')}><X size={14} /></button>}
          </label>
          <nav aria-label="设置分类">
            {pageIds.map((id) => {
              const { title, icon: Icon } = pages[id];
              return <button key={id} type="button" aria-current={!q && page === id ? 'page' : undefined}
                aria-label={title} aria-description={id === 'library' && dirty ? '有未保存的改动' : undefined}
                onClick={() => navigate(id)}>
                <Icon size={16} strokeWidth={1.75} />{title}
                {id === 'pi' && !!pending && <span className="ml-auto text-xs text-[var(--accent-line)]">{pending}</span>}
                {id === 'library' && dirty && <span aria-label="未保存" className="ml-auto size-1.5 bg-amber-500 rounded-full" />}
              </button>;
            })}
          </nav>
        </div>
        <div className="min-w-0 min-h-0 flex flex-col">
          <div className="settings-heading">
            <h2 className="text-[17px] font-semibold">{q ? '搜索结果' : pages[page].title}</h2>
            <button type="button" aria-label="关闭设置" onClick={close}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"><X size={18} /></button>
          </div>
          <div ref={body} className="settings-body">
            {pageIds.map((id) => <section key={id} hidden={!groups[id].some(([tags]) => matches(id, tags))}>
              {q && <h3 className="text-[13px] font-medium text-[var(--accent-line)] pt-5">{pages[id].title}</h3>}
              {groups[id].map(([tags, content]) => <div key={tags} hidden={!matches(id, tags)} className="settings-entry">{content}</div>)}
            </section>)}
            {!found && <div className="flex flex-col items-center gap-3 py-16 text-[var(--text-secondary)]">
              <Search size={22} /><span>没有找到相关设置</span>
              <button className="text-[var(--accent-line)]" onClick={() => setQuery('')}>清空搜索</button>
            </div>}
          </div>
        </div>
      </div>
    </dialog>
  );
}
