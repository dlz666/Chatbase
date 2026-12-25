import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

export interface HierarchyModalConfig {
  title: string;
  codeLabel?: string;
  initialCode?: string;
  nameLabel: string;
  initialName: string;
  descLabel?: string;
  initialDesc?: string;
  confirmLabel?: string;
  onConfirm: (values: { code: string; name: string; desc: string }) => void;
}

export function HierarchyDialog({
  config,
  onClose,
}: {
  config: HierarchyModalConfig | null;
  onClose: () => void;
}) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');

  useEffect(() => {
    if (config) {
      setCode(config.initialCode ?? '');
      setName(config.initialName ?? '');
      setDesc(config.initialDesc ?? '');
    }
  }, [config]);

  if (!config) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    config.onConfirm({
      code: code.trim(),
      name: name.trim(),
      desc: desc.trim(),
    });
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-full max-w-[440px] rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
            {config.title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-[13.5px]">
          {config.codeLabel && (
            <div className="space-y-1.5">
              <label className="block text-[12.5px] text-[var(--text-secondary)]">
                {config.codeLabel}
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-[var(--text-primary)]"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-[12.5px] text-[var(--text-secondary)]">
              {config.nameLabel}
            </label>
            <input
              autoFocus
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-[var(--text-primary)]"
            />
          </div>

          {config.descLabel && (
            <div className="space-y-1.5">
              <label className="block text-[12.5px] text-[var(--text-secondary)]">
                {config.descLabel}
              </label>
              <textarea
                rows={2}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-[var(--text-primary)] resize-none"
              />
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2 text-[13px]">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!name.trim()}
            className="px-4 py-1.5 rounded-xl bg-[var(--text-primary)] text-[var(--bg-canvas)] font-medium disabled:opacity-30 cursor-pointer"
          >
            {config.confirmLabel ?? '保存'}
          </button>
        </div>
      </form>
    </div>
  );
}
