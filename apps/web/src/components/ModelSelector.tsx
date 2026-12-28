import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, RefreshCw } from 'lucide-react';
import { modelPickerProviders, type ModelListResult, type ModelOption } from '../../../../shared/bridge';
import { api } from '../api';
import { PROVIDER_META } from '../types/study';
import { ChatGPTMenu } from './ChatGPTMenu';

export type WebProviderId = import('../../../../shared/bridge').Provider;

export interface SyncedModelCache {
  current?: string;
  currentThinkingLevel?: string;
  models: ModelOption[];
  thinkingLevels?: ModelOption[];
  syncedAt: number;
}

export type SelectedModelsMap = Partial<Record<WebProviderId, string>>;
export type SelectedThinkingLevelsMap = Partial<Record<WebProviderId, string>>;
export type SyncedModelsMap = Partial<Record<WebProviderId, SyncedModelCache>>;

export interface ModelPickerBundle {
  selectedModels: SelectedModelsMap;
  selectedThinkingLevels: SelectedThinkingLevelsMap;
  syncedModels: SyncedModelsMap;
  syncingProvider: WebProviderId | null;
  syncErrors: Partial<Record<WebProviderId, string>>;
  onSelectModel: (provider: WebProviderId, model?: string) => void;
  onSelectThinkingLevel: (provider: WebProviderId, level?: string) => void;
  onSyncModels: (provider: WebProviderId) => Promise<void>;
}

const PRESET_MODELS: Record<WebProviderId, ModelOption[]> = {
  'chatgpt-web': [],
  'deepseek-web': [],
  'doubao-web': [],
  'qianwen-web': [],
  'gemini-web': [
    { id: '自动', label: '自动', description: '根据需求调整回答' },
    { id: '快速', label: '快速', description: 'Flash 快速响应' },
    { id: '思考', label: '思考', description: '复杂推理与深度分析' },
    { id: 'Pro', label: 'Pro', description: '高阶数学与代码推理' },
  ],
  'claude-web': [
    { id: 'Sonnet', label: 'Sonnet', description: '日常学习与写作平衡' },
    { id: 'Opus', label: 'Opus', description: '深度分析与长推导' },
    { id: 'Haiku', label: 'Haiku', description: '轻量快速回答' },
  ],
};

const PRESET_THINKING: Partial<Record<WebProviderId, ModelOption[]>> = {
  'gemini-web': [
    { id: '低', label: '低', description: '快速、高效' },
    { id: '中', label: '中', description: '深度适中' },
    { id: '高', label: '高', description: '超级详尽' },
  ],
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || '') as T;
  } catch {
    return fallback;
  }
}

export function useModelPicker(): ModelPickerBundle {
  const [selectedModels, setSelectedModels] = useState<SelectedModelsMap>(() =>
    readStorage('chatbase-selected-models', {})
  );
  const [selectedThinkingLevels, setSelectedThinkingLevels] = useState<SelectedThinkingLevelsMap>(() =>
    readStorage('chatbase-thinking-levels', {})
  );
  const [syncedModels, setSyncedModels] = useState<SyncedModelsMap>(() =>
    readStorage('chatbase-synced-models', {})
  );
  const [syncingProvider, setSyncingProvider] = useState<WebProviderId | null>(null);
  const [syncErrors, setSyncErrors] = useState<Partial<Record<WebProviderId, string>>>({});

  useEffect(() => localStorage.setItem('chatbase-selected-models', JSON.stringify(selectedModels)), [selectedModels]);
  useEffect(() => localStorage.setItem('chatbase-thinking-levels', JSON.stringify(selectedThinkingLevels)), [selectedThinkingLevels]);
  useEffect(() => localStorage.setItem('chatbase-synced-models', JSON.stringify(syncedModels)), [syncedModels]);

  const setMapKey = <T extends Record<string, string | undefined>>(
    setter: React.Dispatch<React.SetStateAction<T>>,
    provider: WebProviderId,
    val?: string
  ) =>
    setter((prev) => {
      const next = { ...prev };
      if (val) next[provider as keyof T] = val as T[keyof T];
      else delete next[provider as keyof T];
      return next;
    });

  const onSelectModel = useCallback((p: WebProviderId, m?: string) => setMapKey(setSelectedModels, p, m), []);
  const onSelectThinkingLevel = useCallback((p: WebProviderId, l?: string) => setMapKey(setSelectedThinkingLevels, p, l), []);

  const onSyncModels = useCallback(async (provider: WebProviderId) => {
    setSyncingProvider(provider);
    setSyncErrors((prev) => ({ ...prev, [provider]: undefined }));
    try {
      const r = await api<ModelListResult>('models', { provider });
      setSyncedModels((prev) => ({
        ...prev,
        [provider]: { current: r.current, currentThinkingLevel: r.currentThinkingLevel, models: r.models, thinkingLevels: r.thinkingLevels, syncedAt: Date.now() },
      }));
      if (!r.models.length) {
        setSyncErrors((prev) => ({ ...prev, [provider]: '未在网页读取到下拉模型项，请确认对应网页标签已加载并登录' }));
      }
    } catch (e) {
      setSyncErrors((prev) => ({ ...prev, [provider]: e instanceof Error ? e.message : '同步模型列表失败' }));
    } finally {
      setSyncingProvider((cur) => (cur === provider ? null : cur));
    }
  }, []);

  return useMemo(
    () => ({ selectedModels, selectedThinkingLevels, syncedModels, syncingProvider, syncErrors, onSelectModel, onSelectThinkingLevel, onSyncModels }),
    [selectedModels, selectedThinkingLevels, syncedModels, syncingProvider, syncErrors, onSelectModel, onSelectThinkingLevel, onSyncModels]
  );
}

function getPillModelLabel(value: string | undefined, options: ModelOption[]): string {
  if (!value) return '跟随网页';
  const low = value.toLowerCase();
  const matched = options.find((o) => o.id.toLowerCase() === low || o.label.toLowerCase() === low);
  if (matched?.description && /^[A-Za-z0-9.\- ]{2,16}$/.test(matched.description.trim())) {
    return matched.description.trim();
  }
  return matched?.label ?? value;
}

function OptionRow({
  label,
  description,
  active,
  badge,
  onClick,
  onMouseEnter,
}: {
  label: string;
  description?: string;
  active: boolean;
  badge?: string;
  onClick: () => void;
  onMouseEnter?: () => void;
}) {
  return (
    <button
      type="button"
      onMouseEnter={onMouseEnter}
      onClick={onClick}
      className={`w-full px-2.5 py-2 rounded-xl flex items-start gap-2.5 text-left transition-colors cursor-pointer ${
        active ? 'bg-white/[0.05]' : 'hover:bg-[var(--bg-hover)]'
      }`}
    >
      <span className="w-4 h-5 flex items-center justify-center shrink-0">
        {active && <Check className="w-3.5 h-3.5 text-[var(--text-primary)] stroke-[2.2]" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[13.5px] leading-snug font-medium text-[var(--text-primary)] truncate">{label}</span>
          {badge && (
            <span className="px-1.5 py-0.5 rounded-full text-[10.5px] bg-white/[0.09] text-[var(--text-secondary)] shrink-0 leading-none">
              {badge}
            </span>
          )}
        </div>
        {description && <div className="text-[12px] leading-snug text-[var(--text-muted)] truncate mt-0.5">{description}</div>}
      </div>
    </button>
  );
}

export interface ModelSelectorProps {
  provider: WebProviderId;
  value?: string;
  thinkingLevel?: string;
  synced?: SyncedModelCache;
  onChange: (model?: string) => void;
  onChangeThinkingLevel?: (level?: string) => void;
  onSync: (provider: WebProviderId) => Promise<void>;
  syncing?: boolean;
  syncError?: string;
  prefix?: string;
  compact?: boolean;
  placement?: 'up' | 'down';
  align?: 'left' | 'right';
}

export const ModelSelector = React.memo(function ModelSelector({
  provider,
  value,
  thinkingLevel,
  synced,
  onChange,
  onChangeThinkingLevel,
  onSync,
  syncing = false,
  syncError,
  prefix,
  compact = false,
  placement = 'up',
  align = 'right',
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [flyoutDir, setFlyoutDir] = useState<'right' | 'left'>('right');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return setThinkingOpen(false);
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') thinkingOpen ? setThinkingOpen(false) : setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, thinkingOpen]);

  useLayoutEffect(() => {
    if (open && menuRef.current) {
      setFlyoutDir(window.innerWidth - menuRef.current.getBoundingClientRect().right >= 172 ? 'right' : 'left');
    }
  }, [open]);

  const hasSynced = !!synced?.models.length;
  const baseOptions = hasSynced ? synced!.models : PRESET_MODELS[provider];
  const thinkingOptions = synced?.thinkingLevels?.length ? synced.thinkingLevels : PRESET_THINKING[provider];
  const isGPT = provider === 'chatgpt-web';
  const supportsThinking = !isGPT && !!(onChangeThinkingLevel && thinkingOptions?.length);
  const hasExternalActive = !isGPT && !!value && !baseOptions.some((o) => o.id.toLowerCase() === value.toLowerCase());
  const pillModel = isGPT && value ? value.replace(/^GPT-(?=\d)/i, '') : getPillModelLabel(value, baseOptions);
  const pillTitle = prefix ? `${prefix} · ${pillModel}` : pillModel;

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (!open && isGPT && !hasSynced && !syncing) void onSync(provider);
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center gap-1.5 rounded-full transition-colors cursor-pointer border ${
          compact ? 'h-7 px-2.5 text-[12px]' : 'h-8 px-3 text-[13px]'
        } ${
          open || value || thinkingLevel
            ? 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-active)] text-[var(--text-primary)] border-[var(--border-strong)]'
            : 'bg-white/[0.04] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
        }`}
        title={`选择 ${PROVIDER_META[provider].shortLabel} 模型与思考等级${prefix ? ' · ' + pillModel : ''}`}
      >
        {prefix && <span className="font-medium @[575px]:hidden">{prefix}</span>}
        <span className={`max-w-[110px] truncate font-medium ${prefix ? 'hidden @[575px]:inline' : ''}`}>{pillTitle}</span>
        {thinkingLevel && (
          <span className={`text-[var(--text-muted)] font-normal shrink-0 ${prefix ? 'hidden @[575px]:inline' : ''}`}>
            {thinkingLevel.startsWith('Power ') ? 'Power' : thinkingLevel}
          </span>
        )}
        <ChevronDown className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} text-[var(--text-secondary)] shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          ref={menuRef}
          className={`absolute ${placement === 'up' ? 'bottom-full mb-2.5' : 'top-full mt-2.5'} ${
            align === 'right' ? (compact ? 'right-0' : 'right-8') : 'left-0'
          } z-50 ${isGPT ? 'w-[268px]' : 'w-[232px]'} rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-[0_14px_42px_rgba(0,0,0,0.48)] p-1.5 text-left select-none`}
        >
          {isGPT ? (
            <ChatGPTMenu
              value={value}
              thinkingLevel={thinkingLevel}
              synced={synced}
              onChange={onChange}
              onChangeThinkingLevel={onChangeThinkingLevel}
              close={() => setOpen(false)}
              onSync={() => onSync(provider)}
              syncing={syncing}
            />
          ) : (
            <div className="max-h-[310px] overflow-y-auto space-y-0.5">
              <OptionRow
                label="跟随网页默认"
                description={synced?.current ? `当前：${synced.current}` : '沿用网页当前选中'}
                active={!value}
                onMouseEnter={() => setThinkingOpen(false)}
                onClick={() => { onChange(undefined); setOpen(false); }}
              />
              {hasExternalActive && value && (
                <OptionRow label={value} description="当前已选" active onMouseEnter={() => setThinkingOpen(false)} onClick={() => setOpen(false)} />
              )}
              {baseOptions.map((opt) => {
                const active = !!value && value.toLowerCase() === opt.id.toLowerCase();
                const isWebCurrent =
                  !!synced?.current &&
                  (synced.current.toLowerCase() === opt.label.toLowerCase() ||
                    (!!opt.description && synced.current.toLowerCase().startsWith(opt.description.toLowerCase())));
                return (
                  <OptionRow
                    key={opt.id}
                    label={opt.label}
                    description={opt.description}
                    active={active}
                    badge={isWebCurrent ? '当前' : undefined}
                    onMouseEnter={() => setThinkingOpen(false)}
                    onClick={() => { onChange(opt.id); setOpen(false); }}
                  />
                );
              })}
            </div>
          )}

          {supportsThinking && (
            <>
              <div className="my-1.5 mx-1.5 border-t border-[var(--border-subtle)]" />
              <div className="relative" onMouseEnter={() => setThinkingOpen(true)} onMouseLeave={() => setThinkingOpen(false)}>
                <button
                  type="button"
                  onClick={() => setThinkingOpen((v) => !v)}
                  className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13.5px] transition-colors cursor-pointer ${
                    thinkingOpen ? 'bg-[var(--bg-active)] text-[var(--text-primary)]' : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {flyoutDir === 'left' && (
                    <svg viewBox="0 0 8 10" className="w-2 h-2.5 fill-current text-[var(--text-secondary)] shrink-0" aria-hidden="true">
                      <path d="M6.5 1.2L1.2 5L6.5 8.8V1.2Z" />
                    </svg>
                  )}
                  <span className={`inline-flex items-center gap-2 ${flyoutDir === 'right' ? 'pl-3' : ''}`}>
                    <span>思考等级</span>
                    {thinkingLevel && <span className="text-[12px] text-[var(--text-muted)]">{thinkingLevel}</span>}
                  </span>
                  {flyoutDir === 'right' && (
                    <svg viewBox="0 0 8 10" className="w-2 h-2.5 fill-current text-[var(--text-secondary)] shrink-0" aria-hidden="true">
                      <path d="M1.5 1.2L6.8 5L1.5 8.8V1.2Z" />
                    </svg>
                  )}
                </button>
                {thinkingOpen && (
                  <div className={`absolute bottom-0 z-[60] ${flyoutDir === 'right' ? 'left-full pl-2' : 'right-full pr-2'}`}>
                    <div className="w-[162px] rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-[0_14px_42px_rgba(0,0,0,0.48)] p-1.5 space-y-0.5">
                      {thinkingOptions!.map((lvl) => {
                        const active = !!thinkingLevel && thinkingLevel.toLowerCase() === lvl.id.toLowerCase();
                        return (
                          <OptionRow
                            key={lvl.id}
                            label={lvl.label}
                            description={lvl.description}
                            active={active}
                            onClick={() => { onChangeThinkingLevel?.(active ? undefined : lvl.id); setThinkingOpen(false); setOpen(false); }}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {syncError && (
            <div className="mt-1.5 mx-1 px-2 py-1.5 rounded-lg text-[11.5px] leading-snug text-amber-400/90 bg-amber-500/[0.08]">
              {syncError}
            </div>
          )}

          {!isGPT && (
            <div className="mt-1.5 pt-1.5 mx-1 border-t border-[var(--border-subtle)] flex items-center px-1.5 py-0.5 text-[11.5px] text-[var(--text-muted)]">
              <button
                type="button"
                disabled={syncing}
                onClick={() => onSync(provider)}
                className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] disabled:opacity-50 transition-colors cursor-pointer"
                title="从已登录的网页标签读取实时模型与思考等级"
              >
                <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? '同步中…' : '从网页同步'}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

export function BoundModelSelector({
  picker,
  provider,
  ...rest
}: { picker: ModelPickerBundle; provider: WebProviderId } & Pick<ModelSelectorProps, 'prefix' | 'compact' | 'placement' | 'align'>) {
  if (!modelPickerProviders.some(id => id === provider)) {
    return <span className="text-xs text-[var(--text-secondary)] whitespace-nowrap" title="请在对应网页选择模型和思考模式">跟随网页</span>;
  }
  return (
    <ModelSelector
      provider={provider}
      value={picker.selectedModels[provider]}
      thinkingLevel={picker.selectedThinkingLevels[provider]}
      synced={picker.syncedModels[provider]}
      syncing={picker.syncingProvider === provider}
      syncError={picker.syncErrors[provider]}
      onChange={(m) => picker.onSelectModel(provider, m)}
      onChangeThinkingLevel={(l) => picker.onSelectThinkingLevel(provider, l)}
      onSync={picker.onSyncModels}
      {...rest}
    />
  );
}
