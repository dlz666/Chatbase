import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react';

export type MenuItem = {
  label: string;
  icon?: LucideIcon;
  disabled?: boolean;
  danger?: boolean;
  divider?: boolean;
} & ({ run: () => void; choices?: never } | { choices: MenuItem[]; run?: never });

type Popup = { x: number; y: number; items: MenuItem[]; trigger: HTMLElement; id?: string };

export function useActionMenu() {
  const [popup, setPopup] = useState<Popup | null>(null);
  function show(event: MouseEvent<HTMLElement>, items: MenuItem[], id?: string) {
    event.preventDefault();
    event.stopPropagation();
    const trigger = event.currentTarget;
    const rect = trigger.getBoundingClientRect();
    const atPointer = event.type === 'contextmenu' && (event.clientX || event.clientY);
    setPopup({
      x: atPointer ? event.clientX : rect.left, y: atPointer ? event.clientY : rect.bottom + 5,
      items, trigger, id,
    });
  }
  return { show, activeId: popup?.id, menu: popup && createPortal(
    <ActionMenu popup={popup} dismiss={() => setPopup(null)} />, document.body,
  ) };
}

function ActionMenu({ popup, dismiss }: { popup: Popup; dismiss: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [nested, setNested] = useState<MenuItem | null>(null);
  const items = nested?.choices ?? popup.items;
  const close = () => {
    dismiss();
    const trigger = popup.trigger;
    (trigger.matches('button') ? trigger : trigger.querySelector('button'))?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const el = root.current!;
    el.style.left = Math.max(6, Math.min(popup.x, window.innerWidth - el.offsetWidth - 6)) + 'px';
    el.style.top = Math.max(6, Math.min(popup.y, window.innerHeight - el.offsetHeight - 6)) + 'px';
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    el.scrollTop = 0;
  }, [popup, nested]);
  useEffect(() => {
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) dismiss();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', outside, true);
    document.addEventListener('focusin', outside);
    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', outside, true);
      document.removeEventListener('focusin', outside);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('blur', dismiss);
    };
  }, [dismiss]);

  return <div ref={root} role="menu" aria-label={nested?.label ?? '操作'} onContextMenu={(e) => e.preventDefault()}
    onKeyDown={(event) => {
      const buttons = Array.from(root.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      switch (event.key) {
        case 'Escape': close(); break;
        case 'ArrowLeft': if (nested) setNested(null); break;
        case 'ArrowRight': if (buttons[index]?.hasAttribute('aria-haspopup')) buttons[index].click(); break;
        case 'ArrowDown': buttons[(index + 1) % buttons.length]?.focus(); break;
        case 'ArrowUp': buttons[(index + buttons.length - 1) % buttons.length]?.focus(); break;
        case 'Home': buttons[0]?.focus(); break;
        case 'End': buttons.at(-1)?.focus(); break;
        case 'Tab': dismiss(); return;
        default: return;
      }
      event.preventDefault();
      event.stopPropagation();
    }}
    style={{ width: nested ? 292 : 218 }}
    className="app-no-drag fixed z-[90] max-w-[96vw] max-h-[min(420px,94vh)] overflow-auto overscroll-contain rounded-xl p-1.5 border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xl text-[13.5px]">
    {nested && <button type="button" role="menuitem" onClick={() => setNested(null)}
      className="flex w-full items-center gap-1 py-2 px-1.5 rounded-lg text-[var(--text-secondary)] cursor-pointer hover:bg-[var(--bg-hover)]">
      <ChevronLeft size={16}/>{nested.label}
    </button>}
    {items.map(({ label, icon: Icon, disabled, danger, divider, ...action }, i) => (
      <div key={label + i} className={divider ? 'mt-1 pt-1 border-t border-[var(--border-subtle)]' : ''}>
        <button type="button" role="menuitem" title={label} disabled={disabled} aria-haspopup={action.choices ? 'menu' : undefined}
          className={'flex items-center gap-2.5 w-full text-left px-2.5 py-2 rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-default focus-visible:outline-none ' +
            (danger ? 'text-red-500 enabled:hover:bg-red-500/10 focus-visible:bg-red-500/10' : 'enabled:hover:bg-[var(--bg-active)] focus-visible:bg-[var(--bg-active)]')}
          onClick={() => {
            if (action.choices) setNested(items[i]);
            else { close(); action.run(); }
          }}>
          {Icon && <Icon size={16} strokeWidth={1.75} className="shrink-0" />}
          <span className={nested ? 'break-words min-w-0' : 'truncate'}>{label}</span>
          {action.choices && <ChevronRight size={15} className="ml-auto" />}
        </button>
      </div>
    ))}
  </div>;
}
