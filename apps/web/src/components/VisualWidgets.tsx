import React, { useEffect, useRef, useState } from 'react';
import { Pin, PinOff } from 'lucide-react';
import type { VisualWidgetData } from '../types/study';

export function CapturedSandboxWidget({ htmlSource }: { htmlSource: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(300);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (
        event.source === frame.current?.contentWindow &&
        event.data?.type === 'CHATBASE_WIDGET_HEIGHT' &&
        Number.isFinite(event.data.height)
      ) {
        setHeight(Math.max(80, Math.min(1600, event.data.height)));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const srcDoc =
    `<!doctype html><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">` +
    `<style>body{margin:0}svg{max-width:100%}</style>` +
    `<script>addEventListener('DOMContentLoaded',()=>new ResizeObserver(()=>{parent.postMessage({type:'CHATBASE_WIDGET_HEIGHT',height:document.body.scrollHeight},'*')}).observe(document.body))</script>` +
    htmlSource;

  return (
    <iframe
      ref={frame}
      title="交互示意图"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className="w-full border-0"
      height={height}
      srcDoc={srcDoc}
    />
  );
}

export const VisualWidgetCard = React.memo(function VisualWidgetCard({
  widget,
  isPinned = false,
  onTogglePin,
  compact = false,
}: {
  widget: VisualWidgetData;
  isPinned?: boolean;
  onTogglePin?: () => void;
  compact?: boolean;
}) {
  if (!widget.kind) return null;
  return (
    <div className="my-4 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            {widget.sourceLabel}
          </div>
          <h4 className="text-[15px] font-semibold text-[var(--text-primary)] mt-0.5">
            {widget.heading}
          </h4>
        </div>
        {onTogglePin && (
          <button
            type="button"
            onClick={onTogglePin}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              isPinned
                ? 'bg-teal-500/15 text-teal-400 border-teal-500/30'
                : 'bg-[var(--bg-hover)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
            }`}
            title={isPinned ? '取消侧栏钉选' : '钉选至右侧伴读'}
          >
            {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
            {isPinned ? '已钉选' : compact ? '钉选' : '钉选至侧栏'}
          </button>
        )}
      </div>
      <CapturedSandboxWidget htmlSource={widget.source} />
      {widget.caption && (
        <p className="mt-3 text-xs leading-relaxed text-[var(--text-muted)]">{widget.caption}</p>
      )}
    </div>
  );
});
