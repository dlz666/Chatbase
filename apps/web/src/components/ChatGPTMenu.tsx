import { useState } from "react";
import { Check, ChevronDown, RefreshCw, RotateCcw } from "lucide-react";
import { powerOptions } from "../../../../shared/chatgptPower";
import type { ModelSelectorProps } from "./ModelSelector";

type Props = Pick<
  ModelSelectorProps,
  "value" | "thinkingLevel" | "synced" | "onChange" | "onChangeThinkingLevel"
> & { close: () => void; onSync: () => Promise<void>; syncing?: boolean };

export function ChatGPTMenu({
  value,
  thinkingLevel,
  synced,
  onChange,
  onChangeThinkingLevel,
  close,
  onSync,
  syncing = false,
}: Props) {
  const models = synced?.models ?? [];
  const selected = models.find((model) => model.id === value);
  const [showList, setShowList] = useState(!selected);
  const [showOlder, setShowOlder] = useState(
    selected?.description === "旧版模型",
  );
  const listOpen = showList || !selected;
  const current = selected && selected.id === synced?.current;
  const levels =
    !selected || !synced?.thinkingLevels
      ? []
      : current
        ? synced.thinkingLevels
        : powerOptions(selected.id);
  const active = levels.findIndex(
    (level) =>
      level.id ===
      (thinkingLevel ?? (current ? synced?.currentThinkingLevel : undefined)),
  );
  const positionalPower = levels.some((level) => level.id.startsWith("Power "));

  function choose(model?: string) {
    if (!model || model !== value) onChangeThinkingLevel?.(undefined);
    onChange(model);
    if (!model || !synced?.thinkingLevels) close();
    else setShowList(false);
  }

  const row =
    "w-full flex items-center gap-2 px-2.5 py-2 rounded-xl cursor-pointer hover:bg-[var(--bg-hover)] text-left";
  const modelRows = (older: boolean) =>
    models
      .filter((m) => (m.description === "旧版模型") === older)
      .map((m) => (
        <button
          type="button"
          key={m.id}
          className={row}
          aria-pressed={value === m.id}
          onClick={() => choose(m.id)}
        >
          <span className="flex-1 truncate">{m.label}</span>
          {m.id === synced?.current && (
            <span className="text-[11px] text-[var(--text-muted)]">
              网页当前
            </span>
          )}
          {value === m.id && <Check size={15} />}
        </button>
      ));
  const olderRows = modelRows(true);

  return (
    <div className="text-[13px] text-[var(--text-primary)]">
      {listOpen ? (
        <div className="max-h-[min(310px,50vh)] overflow-y-auto">
          <button type="button" className={row} onClick={() => choose()}>
            <span className="flex-1">跟随网页</span>
            {!value && <Check size={15} />}
          </button>
          {value && !selected && (
            <div className="px-2.5 py-1 text-xs text-amber-500">
              {value} 未同步，请重新选择
            </div>
          )}
          {modelRows(false)}
          {olderRows.length > 0 && (
            <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
              <button
                type="button"
                className={row}
                aria-expanded={showOlder}
                onClick={() => setShowOlder(!showOlder)}
              >
                <span className="flex-1">旧版模型</span>
                <ChevronDown
                  size={14}
                  className={showOlder ? "rotate-180" : ""}
                />
              </button>
              {showOlder && olderRows}
            </div>
          )}
          <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void onSync()}
              className={`w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer ${syncing ? "opacity-60" : ""}`}
            >
              <RefreshCw size={12} className={syncing ? "animate-spin" : ""} />
              {syncing ? "同步中…" : "从网页同步模型"}
            </button>
          </div>
        </div>
      ) : (
        <div className="relative px-2 py-1">
          <button
            type="button"
            className="mx-auto block cursor-pointer rounded-xl px-3 py-1 hover:bg-[var(--bg-hover)]"
            onClick={() => setShowList(true)}
            title="选择模型"
          >
            <span className="flex items-center justify-center gap-1 font-medium">
              {selected.label}
              <ChevronDown size={14} />
            </span>
            <span className="text-[12px] text-[var(--text-muted)]">
              {positionalPower
                ? "Power"
                : (levels[active]?.label ?? "沿用网页强度")}
            </span>
          </button>
          {thinkingLevel && (
            <button
              type="button"
              title="恢复网页强度"
              onClick={() => onChangeThinkingLevel?.(undefined)}
              className="absolute right-1 top-1 cursor-pointer rounded-full p-2 hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw size={14} />
            </button>
          )}
          {levels.length > 1 && (
            <div className="mt-2">
              <input
                type="range"
                min={0}
                max={levels.length - 1}
                step={1}
                aria-label="Power"
                aria-valuetext={
                  positionalPower
                    ? "Power"
                    : (levels[active]?.label ?? "沿用网页强度")
                }
                value={active < 0 ? 0 : active}
                onChange={(e) =>
                  onChangeThinkingLevel?.(
                    levels[e.currentTarget.valueAsNumber].id,
                  )
                }
                className="block w-full cursor-pointer accent-[var(--text-primary)]"
              />
              {!positionalPower && (
                <div className="flex justify-between mt-1">
                  {levels.map((level, i) => (
                    <button
                      type="button"
                      key={level.id}
                      aria-pressed={active === i}
                      className={`cursor-pointer py-1 text-[11px] hover:text-[var(--text-primary)] ${active === i ? "font-semibold" : "text-[var(--text-muted)]"}`}
                      onClick={() => onChangeThinkingLevel?.(level.id)}
                    >
                      {level.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
