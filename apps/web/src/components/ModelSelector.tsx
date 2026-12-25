import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, RefreshCw } from "lucide-react";
import type { ModelOption } from "../../../../shared/bridge";
import { ChatGPTMenu } from "./ChatGPTMenu";
import { PROVIDER_META } from "../types/study";

export type WebProviderId = "chatgpt-web" | "gemini-web" | "claude-web";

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

export const PRESET_MODELS: Record<WebProviderId, ModelOption[]> = {
  "chatgpt-web": [],
  "gemini-web": [
    { id: "自动", label: "自动", description: "根据需求调整回答" },
    { id: "快速", label: "快速", description: "Flash 快速响应" },
    { id: "思考", label: "思考", description: "复杂推理与深度分析" },
    { id: "Pro", label: "Pro", description: "高阶数学与代码推理" },
  ],
  "claude-web": [
    { id: "Sonnet", label: "Sonnet", description: "日常学习与写作平衡" },
    { id: "Opus", label: "Opus", description: "深度分析与长推导" },
    { id: "Haiku", label: "Haiku", description: "轻量快速回答" },
  ],
};

export const PRESET_THINKING_LEVELS: Partial<
  Record<WebProviderId, ModelOption[]>
> = {
  "gemini-web": [
    { id: "低", label: "低", description: "快速、高效" },
    { id: "中", label: "中", description: "深度适中" },
    { id: "高", label: "高", description: "超级详尽" },
  ],
};

function getPillModelLabel(
  value: string | undefined,
  options: ModelOption[],
): string {
  if (!value) return "跟随网页";
  const matched = options.find(
    (o) =>
      o.id.toLowerCase() === value.toLowerCase() ||
      o.label.toLowerCase() === value.toLowerCase(),
  );
  // If synced option has a short Latin model codename in description (e.g. "Neon", "Helium"), show it cleanly in the pill
  if (
    matched?.description &&
    /^[A-Za-z0-9.\- ]{2,16}$/.test(matched.description.trim())
  ) {
    return matched.description.trim();
  }
  return matched?.label ?? value;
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
  placement?: "up" | "down";
  align?: "left" | "right";
}

export function ModelSelector({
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
  placement = "up",
  align = "right",
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [flyoutDir, setFlyoutDir] = useState<"right" | "left">("right");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      setThinkingOpen(false);
      return;
    }
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (thinkingOpen) setThinkingOpen(false);
        else setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, thinkingOpen]);

  // Automatically place thinking-level flyout to the right (matching Gemini UI) when viewport allows,
  // or flip cleanly to the left inside narrow drawers / near the right edge of the window.
  useLayoutEffect(() => {
    if (!open || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const spaceRight = window.innerWidth - rect.right;
    setFlyoutDir(spaceRight >= 172 ? "right" : "left");
  }, [open]);

  const hasSynced = !!(synced && synced.models.length > 0);
  const baseOptions = hasSynced ? synced!.models : PRESET_MODELS[provider];
  const thinkingOptions =
    synced?.thinkingLevels && synced.thinkingLevels.length > 0
      ? synced.thinkingLevels
      : PRESET_THINKING_LEVELS[provider];
  const supportsThinking = !!(
    onChangeThinkingLevel &&
    thinkingOptions &&
    thinkingOptions.length > 0
  );

  const isGPT = provider === "chatgpt-web";
  const hasExternalActive =
    !isGPT &&
    !!value &&
    !baseOptions.some((opt) => opt.id.toLowerCase() === value.toLowerCase());
  const pillModel =
    isGPT && value
      ? value.replace(/^GPT-(?=\d)/i, "")
      : getPillModelLabel(value, baseOptions);
  const pillTitle = prefix ? `${prefix} · ${pillModel}` : pillModel;

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      {/* Sleek Gemini-style Rounded Trigger Pill positioned directly left of Send */}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (!open && isGPT && !hasSynced && !syncing) void onSync(provider);
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center gap-1.5 rounded-full transition-colors cursor-pointer border ${
          compact ? "h-7 px-2.5 text-[12px]" : "h-8 px-3 text-[13px]"
        } ${
          open || value || thinkingLevel
            ? "bg-[var(--bg-elevated)] hover:bg-[var(--bg-active)] text-[var(--text-primary)] border-[var(--border-strong)]"
            : "bg-white/[0.04] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border-[var(--border-subtle)]"
        }`}
        title={`选择 ${PROVIDER_META[provider].shortLabel} 模型与思考等级`}
      >
        <span className="max-w-[110px] truncate font-medium">{pillTitle}</span>
        {thinkingLevel && (
          <span className="text-[var(--text-muted)] font-normal shrink-0">
            {thinkingLevel.startsWith("Power ") ? "Power" : thinkingLevel}
          </span>
        )}
        <ChevronDown
          className={`${compact ? "w-3 h-3" : "w-3.5 h-3.5"} text-[var(--text-secondary)] shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          ref={menuRef}
          className={`absolute ${placement === "up" ? "bottom-full mb-2.5" : "top-full mt-2.5"} ${
            align === "right" ? (compact ? "right-0" : "right-8") : "left-0"
          } z-50 ${isGPT ? "w-[268px]" : "w-[232px]"} rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-[0_14px_42px_rgba(0,0,0,0.48)] p-1.5 text-left select-none`}
        >
          {/* Model List (Left checkmark column + crisp 2-line typography) */}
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
              <button
                type="button"
                onMouseEnter={() => setThinkingOpen(false)}
                onClick={() => {
                  onChange(undefined);
                  setOpen(false);
                }}
                className={`w-full px-2.5 py-2 rounded-xl flex items-start gap-2.5 text-left transition-colors cursor-pointer ${
                  !value ? "bg-white/[0.04]" : "hover:bg-[var(--bg-hover)]"
                }`}
              >
                <span className="w-4 h-5 flex items-center justify-center shrink-0">
                  {!value && (
                    <Check className="w-3.5 h-3.5 text-[var(--text-primary)] stroke-[2.2]" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] leading-snug font-medium text-[var(--text-primary)]">
                    跟随网页默认
                  </div>
                  <div className="text-[12px] leading-snug text-[var(--text-muted)] truncate mt-0.5">
                    {synced?.current
                      ? `当前：${synced.current}`
                      : "沿用网页当前选中"}
                  </div>
                </div>
              </button>

              {hasExternalActive && value && (
                <button
                  type="button"
                  onMouseEnter={() => setThinkingOpen(false)}
                  onClick={() => setOpen(false)}
                  className="w-full px-2.5 py-2 rounded-xl flex items-start gap-2.5 text-left bg-white/[0.04] cursor-pointer"
                >
                  <span className="w-4 h-5 flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5 text-[var(--text-primary)] stroke-[2.2]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] leading-snug font-medium text-[var(--text-primary)] truncate">
                      {value}
                    </div>
                    <div className="text-[12px] leading-snug text-[var(--text-muted)] mt-0.5">
                      当前已选
                    </div>
                  </div>
                </button>
              )}

              {baseOptions.map((opt) => {
                const active =
                  !!value && value.toLowerCase() === opt.id.toLowerCase();
                const isWebCurrent =
                  !!synced?.current &&
                  (synced.current.toLowerCase() === opt.label.toLowerCase() ||
                    (opt.description &&
                      synced.current
                        .toLowerCase()
                        .startsWith(opt.description.toLowerCase())));
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onMouseEnter={() => setThinkingOpen(false)}
                    onClick={() => {
                      onChange(opt.id);
                      setOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-xl flex items-start gap-2.5 text-left transition-colors cursor-pointer ${
                      active ? "bg-white/[0.05]" : "hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <span className="w-4 h-5 flex items-center justify-center shrink-0">
                      {active && (
                        <Check className="w-3.5 h-3.5 text-[var(--text-primary)] stroke-[2.2]" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[13.5px] leading-snug font-medium text-[var(--text-primary)] truncate">
                          {opt.label}
                        </span>
                        {isWebCurrent && (
                          <span className="px-1.5 py-0.5 rounded-full text-[10.5px] bg-white/[0.09] text-[var(--text-secondary)] shrink-0 leading-none">
                            当前
                          </span>
                        )}
                      </div>
                      {opt.description && (
                        <div className="text-[12px] leading-snug text-[var(--text-muted)] truncate mt-0.5">
                          {opt.description}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {!isGPT && supportsThinking && (
            <>
              <div className="my-1.5 mx-1.5 border-t border-[var(--border-subtle)]" />

              <div
                className="relative"
                onMouseEnter={() => setThinkingOpen(true)}
                onMouseLeave={() => setThinkingOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => setThinkingOpen((v) => !v)}
                  className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13.5px] transition-colors cursor-pointer ${
                    thinkingOpen
                      ? "bg-[var(--bg-active)] text-[var(--text-primary)]"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {flyoutDir === "left" && (
                    <svg
                      viewBox="0 0 8 10"
                      className="w-2 h-2.5 fill-current text-[var(--text-secondary)] shrink-0"
                      aria-hidden="true"
                    >
                      <path d="M6.5 1.2L1.2 5L6.5 8.8V1.2Z" />
                    </svg>
                  )}
                  <span
                    className={`inline-flex items-center gap-2 ${flyoutDir === "right" ? "pl-3" : ""}`}
                  >
                    <span>思考等级</span>
                    {thinkingLevel && (
                      <span className="text-[12px] text-[var(--text-muted)]">
                        {thinkingLevel}
                      </span>
                    )}
                  </span>
                  {flyoutDir === "right" && (
                    <svg
                      viewBox="0 0 8 10"
                      className="w-2 h-2.5 fill-current text-[var(--text-secondary)] shrink-0"
                      aria-hidden="true"
                    >
                      <path d="M1.5 1.2L6.8 5L1.5 8.8V1.2Z" />
                    </svg>
                  )}
                </button>

                {thinkingOpen && (
                  <div
                    className={`absolute bottom-0 z-[60] ${
                      flyoutDir === "right"
                        ? "left-full pl-2"
                        : "right-full pr-2"
                    }`}
                  >
                    <div className="w-[162px] rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-[0_14px_42px_rgba(0,0,0,0.48)] p-1.5 space-y-0.5">
                      {thinkingOptions!.map((lvl) => {
                        const active =
                          !!thinkingLevel &&
                          thinkingLevel.toLowerCase() === lvl.id.toLowerCase();
                        return (
                          <button
                            key={lvl.id}
                            type="button"
                            onClick={() => {
                              onChangeThinkingLevel?.(
                                active ? undefined : lvl.id,
                              );
                              setThinkingOpen(false);
                              setOpen(false);
                            }}
                            className={`w-full px-2.5 py-2 rounded-xl flex items-start gap-2.5 text-left transition-colors cursor-pointer ${
                              active
                                ? "bg-white/[0.05]"
                                : "hover:bg-[var(--bg-hover)]"
                            }`}
                          >
                            <span className="w-4 h-5 flex items-center justify-center shrink-0">
                              {active && (
                                <Check className="w-3.5 h-3.5 text-[var(--text-primary)] stroke-[2.2]" />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-[13.5px] leading-snug font-medium text-[var(--text-primary)]">
                                {lvl.label}
                              </div>
                              {lvl.description && (
                                <div className="text-[12px] leading-snug text-[var(--text-muted)] mt-0.5">
                                  {lvl.description}
                                </div>
                              )}
                            </div>
                          </button>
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

          {/* Quiet utility footer: Live Sync */}
          <div className="mt-1.5 pt-1.5 mx-1 border-t border-[var(--border-subtle)]">
            <div className="flex items-center px-1.5 py-0.5 text-[11.5px] text-[var(--text-muted)]">
              <button
                type="button"
                disabled={syncing}
                onClick={() => onSync(provider)}
                className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] disabled:opacity-50 transition-colors cursor-pointer"
                title="从已登录的网页标签读取实时模型与思考等级"
              >
                <RefreshCw
                  className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`}
                />
                <span>{syncing ? "同步中…" : "从网页同步"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
