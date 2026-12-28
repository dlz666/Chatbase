import { usePreferences } from '../preferences';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Maximize2, Minimize2, Terminal, RotateCcw, MessageSquarePlus } from 'lucide-react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

const bridge = window.chatbaseDesktop?.terminal;
const button = 'inline-flex items-center gap-1 rounded-md p-1.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer';

export default function PiTerminal({ open, dark, context, pending, onHide, onMcp }: {
  open: boolean;
  dark: boolean;
  context?: string;
  pending: { text: string } | null;
  onHide: () => void;
  onMcp: () => void;
}) {
  const { prefs } = usePreferences();
  const fitRef = useRef<FitAddon | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<XTerm | null>(null);
  const [height, setHeight] = useState(() => Number(localStorage.getItem('terminalHeight')) || 326);
  const [max, setMax] = useState(false);
  const [cwd, setCwd] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const consumed = useRef<typeof pending>(null);

  useEffect(() => {
    if (!bridge || !host.current) return;
    const target = host.current;
    const term = new XTerm({
      fontFamily: '"Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace',
      fontSize: prefs.terminalFont, lineHeight: 1.15, cursorBlink: true, scrollback: 10000, allowProposedApi: false,
    });
    terminal.current = term;
    const fit = new FitAddon();
    fitRef.current = fit;
    term.loadAddon(fit);
    term.open(target);
    term.attachCustomKeyEventHandler((e) => {
      if (!e.ctrlKey && !e.metaKey) return true;
      const key = e.key.toLowerCase();
      if ((key === 'j' || key === ',') && !e.shiftKey) return false;
      const copy = key === 'c' && term.hasSelection();
      if (!copy && key !== 'v') return true;
      if (e.type === 'keydown') {
        e.preventDefault();
        if (copy) void navigator.clipboard.writeText(term.getSelection());
        else void navigator.clipboard.readText().then((text) => term.paste(text));
      }
      return false;
    });
    let disposed = false;
    let started = false;
    const unsubscribe = bridge.subscribe((data) => term.write(data), (code) => {
      setCwd('');
      setError('终端已退出 (' + code + ')');
    });
    term.onData((data) => bridge.write(data));
    term.onResize(({ cols, rows }) => { if (started) bridge.resize(cols, rows); });
    const observer = new ResizeObserver(() => {
      if (!target.clientWidth || !target.clientHeight || disposed) return;
      fit.fit();
      if (started) return;
      started = true;
      bridge.start(term.cols, term.rows).then((dir) => {
        if (!disposed) { setCwd(dir); term.focus(); }
      }).catch((e) => { if (!disposed) setError(String(e)); });
    });
    observer.observe(target);
    return () => { disposed = true; unsubscribe(); observer.disconnect(); term.dispose(); terminal.current = null; fitRef.current = null; };
  }, [attempt]);

  useEffect(() => {
    if (!terminal.current) return;
    terminal.current.options.theme = dark
      ? { background: '#0f0f10', foreground: '#ececec', cursor: '#2dd4bf' }
      : { background: '#ffffff', foreground: '#202024', cursor: '#0f766e', selectionBackground: '#b2dfdb' };
  }, [dark, attempt]);

  useEffect(() => {
    if (!terminal.current) return;
    terminal.current.options.fontSize = prefs.terminalFont;
    if (open && host.current?.clientWidth) fitRef.current?.fit();
  }, [prefs.terminalFont, open]);

  function paste(text: string) {
    // Never inject line breaks, terminal control sequences or an implicit Enter into a shell.
    terminal.current?.paste('# Chatbase ' + text.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, ' ') + ' ');
    terminal.current?.focus();
  }

  useEffect(() => {
    if (!open || !cwd) return;
    terminal.current?.focus();
    if (pending && consumed.current !== pending) { consumed.current = pending; paste(pending.text); }
  }, [open, pending, cwd]);

  return (
    <section aria-label="Pi 终端" data-docked={!max || undefined} style={{ height: max ? 'calc(100% - 48px)' : 'min(' + height + 'px, max(160px, 100% - 300px))' }}
      className={open ? 'relative shrink-0 flex flex-col bg-[var(--bg-canvas)] border-t border-[var(--border-strong)]' : 'hidden'}>
      <div className="absolute -top-1 h-2 w-full cursor-row-resize z-10 hover:bg-[var(--accent-soft)] touch-none"
        onDoubleClick={() => setMax(!max)}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          setMax(false);
          setHeight(Math.max(150, Math.min(window.innerHeight - 300, window.innerHeight - e.clientY)));
        }}
        onPointerUp={() => localStorage.setItem('terminalHeight', String(height))} />
      <div className="h-10 px-3 flex items-center gap-2 shrink-0 text-[12px] text-[var(--text-secondary)] select-none">
        <Terminal size={15} /><strong className="font-medium text-[var(--text-primary)]">Pi 终端</strong>
        <span className="flex-1 truncate font-mono-code text-[var(--text-muted)]" title={cwd}>{cwd}</span>
        {context && cwd && <button className={button} title="填入对话 ID 和标题，按回车前可以补充要求" onClick={() => paste(context)}>
          <MessageSquarePlus size={14}/>引用当前对话
        </button>}
        <button className={button} onClick={onMcp}>MCP</button>
        <button className={button} title={max ? '还原' : '最大化'} onClick={() => setMax(!max)}>{max ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}</button>
        <button className={button} title="收起终端 (Ctrl+J)" onClick={onHide}><ChevronDown size={17}/></button>
      </div>
      {error && <div className="mx-3 text-xs text-[var(--text-secondary)]">{error} <button className={button}
        onClick={() => { setAttempt(attempt + 1); setError(''); }}><RotateCcw size={14}/>重新启动</button></div>}
      <div ref={host} className="flex-1 min-h-0 mx-3 mb-1" />
    </section>
  );
}
