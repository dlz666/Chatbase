import React, { useState } from 'react';
import { ArrowUp, Check, Copy } from 'lucide-react';
import { PROVIDER_META } from '../types/study';
import { ProviderGlyph } from './Icons';
import { webProviders } from '../../../../shared/bridge';
import type { WebProviderId } from './ModelSelector';

export function CopyButton({
  text,
  label = '复制',
  className = '',
  iconClass = 'w-3.5 h-3.5',
}: {
  text: string;
  label?: string;
  className?: string;
  iconClass?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${className}`}
    >
      {copied ? (
        <>
          <Check className={`${iconClass} text-teal-400`} />
          <span className="text-teal-400">已复制</span>
        </>
      ) : (
        <>
          <Copy className={iconClass} />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

export function ProviderPills({
  providers = webProviders,
  active,
  onSelect,
  compact = false,
}: {
  providers?: readonly WebProviderId[];
  active: string;
  onSelect: (id: WebProviderId) => void;
  compact?: boolean;
}) {
  return (
    <>
      {compact ? (
        <label className="flex items-center gap-1 text-xs font-medium cursor-pointer">
          <ProviderGlyph provider={active as WebProviderId} />
          <select aria-label="旁路对话平台" value={active} onChange={(e) => onSelect(e.target.value as WebProviderId)}
            className="bg-[var(--bg-composer)] cursor-pointer max-w-24">
            {providers.map((id) => <option key={id} value={id}>{PROVIDER_META[id].shortLabel}</option>)}
          </select>
        </label>
      ) : providers.map((id) => (
        <button
          key={id}
          type="button"
          onClick={() => onSelect(id)}
          className={`inline-flex items-center rounded-full transition-colors cursor-pointer ${
            compact ? 'gap-1 px-2 py-0.5 text-[11.5px]' : 'gap-1.5 px-2.5 py-1 text-[12.5px]'
          } ${
            active === id
              ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium border border-[var(--border-strong)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <ProviderGlyph provider={id} className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
          {PROVIDER_META[id].shortLabel}
        </button>
      ))}
    </>
  );
}

export function SendButton({
  disabled,
  title = '发送',
  compact = false,
}: {
  disabled: boolean;
  title?: string;
  compact?: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={disabled}
      title={title}
      className={`${
        compact ? 'w-7 h-7' : 'w-8 h-8'
      } rounded-full bg-[var(--text-primary)] text-[var(--bg-canvas)] disabled:opacity-30 flex items-center justify-center transition-opacity shrink-0 cursor-pointer`}
    >
      <ArrowUp className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} stroke-[2.2]`} />
    </button>
  );
}

export function ResizeHandle({
  edge,
  onMouseDown,
  onDoubleClick,
}: {
  edge: 'left' | 'right';
  onMouseDown: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
}) {
  return (
    <div
      onMouseDown={onMouseDown}
      onDoubleClick={onDoubleClick}
      title="左右拖拽调整侧栏宽度（双击恢复默认）"
      className={`absolute top-0 ${edge === 'right' ? '-right-[3px]' : '-left-[3px]'} bottom-0 w-[6px] z-30 cursor-col-resize group flex justify-center`}
    >
      <div className="w-[2px] h-full bg-transparent group-hover:bg-white/20 group-active:bg-blue-400/60 transition-colors" />
    </div>
  );
}
