import { ArrowLeftRight, ChevronDown } from 'lucide-react';
import { webProviders, type Provider } from '../../../../shared/bridge';
import { PROVIDER_META } from '../types/study';
import { ProviderGlyph } from './Icons';
import { BoundModelSelector, type ModelPickerBundle } from './ModelSelector';

export type Pair = [Provider, Provider];
const key = 'chatbase-compare-pair';
export function savedPair(): Pair {
  try {
    const pair = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Array.isArray(pair) && pair.length === 2 && pair[0] !== pair[1] && pair.every(id => webProviders.includes(id)))
      return [pair[0], pair[1]];
  } catch { /* Reset invalid preferences. */ }
  return ['chatgpt-web', 'gemini-web'];
}

export function ComparisonPicker({ pair, onChange, picker, disabled }: {
  pair: Pair; onChange: (pair: Pair) => void; picker: ModelPickerBundle; disabled: boolean;
}) {
  function change(next: Pair) {
    localStorage.setItem(key, JSON.stringify(next));
    onChange(next);
  }
  function swap() { change([pair[1], pair[0]]); }
  function side(index: 0 | 1) {
    const provider = pair[index];
    return (
      <div className="flex min-w-0 flex-1 flex-col gap-1 items-start @[560px]:flex-row @[560px]:items-center @[560px]:justify-between">
        <label className="relative inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] focus-within:ring-1 focus-within:ring-[var(--border-strong)] text-[12.5px] font-medium">
          <ProviderGlyph provider={provider} className="size-4" />
          {PROVIDER_META[provider].shortLabel}
          <ChevronDown size={13} className="text-[var(--text-muted)]" />
          <select aria-label={index === 0 ? '左侧平台' : '右侧平台'} value={provider} disabled={disabled}
            className="absolute inset-0 size-full opacity-0 cursor-pointer disabled:cursor-default"
            onChange={event => {
              const id = event.target.value as Provider;
              if (id === pair[1 - index]) return swap();
              change(index === 0 ? [id, pair[1]] : [pair[0], id]);
            }}>
            {webProviders.map(id => <option key={id} value={id}>{PROVIDER_META[id].shortLabel}</option>)}
          </select>
        </label>
        <div className="pl-2 @[560px]:pl-0 min-w-0">
          <BoundModelSelector key={provider} picker={picker} provider={provider} compact align={index === 0 ? 'left' : 'right'} />
        </div>
      </div>
    );
  }
  return <div role="group" aria-label="双端并排平台" className="flex items-center gap-2 pb-2 mb-2 border-b border-[var(--border-subtle)]">
    {side(0)}
    <button type="button" title="互换左右平台" aria-label="互换左右平台" onClick={swap} disabled={disabled}
      className="shrink-0 p-1.5 rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50">
      <ArrowLeftRight size={15} />
    </button>
    {side(1)}
  </div>;
}
