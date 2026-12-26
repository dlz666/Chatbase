import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { ConversationThread } from '../types/study';

const ORDER_KEY = 'chatbase-sidebar-order';
const THREAD_TYPE = 'application/x-chatbase-thread';
type Order = Record<string, string[]>;
export const PINNED = 'pinned';
export const groupKey = (parentId: string | null) => parentId === null ? 'unfiled' : 'section:' + parentId;

function readOrder(): Order {
  try {
    const saved = JSON.parse(localStorage.getItem(ORDER_KEY) ?? '{}');
    return saved && Object.values(saved).every(Array.isArray) ? saved : {};
  } catch {
    return {};
  }
}

// Keep new conversations at the top, in their original activity order.
export function sortThreads(items: ConversationThread[], order?: string[]) {
  if (!order) return;
  const rank = new Map(order.map((id, index) => [id, index]));
  items.sort((a, b) => (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1));
}

type Position = 'before' | 'after' | 'inside';

export function useThreadDrag(move: (id: string, parentId: string | null) => Promise<boolean>) {
  const [order, setOrder] = useState(readOrder);
  const [source, setSource] = useState<ConversationThread | null>(null);
  const target = useRef<HTMLElement | null>(null);
  const timer = useRef<number | undefined>(undefined);

  function clearTarget() {
    window.clearTimeout(timer.current);
    if (target.current) delete target.current.dataset.drop;
    target.current = null;
  }

  function finish() {
    clearTarget();
    setSource(null);
  }

  useEffect(() => {
    if (!source) return;
    window.addEventListener('dragend', finish);
    return () => {
      window.removeEventListener('dragend', finish);
      clearTarget();
    };
  }, [source]);

  function start(event: DragEvent, thread: ConversationThread) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(THREAD_TYPE, thread.id);
    setSource(thread);
  }

  function highlight(element: HTMLElement, position: Position) {
    if (target.current !== element) {
      clearTarget();
      target.current = element;
    }
    element.dataset.drop = position;
  }

  function leave(event: DragEvent) {
    if (event.currentTarget !== target.current) return;
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    clearTarget();
  }

  function dropProps(
    parentId: string | null,
    items: ConversationThread[],
    { anchor, pinned, expand }: { anchor?: ConversationThread; pinned?: boolean; expand?: () => void } = {}
  ) {
    if (!source || source.id === anchor?.id || (pinned && !source.pinned)) return;
    const moving = !pinned && source.parentId !== parentId;
    if (!moving && !anchor && !expand) return;
    const position = (event: DragEvent): Position => {
      if (!anchor) return 'inside';
      const rect = event.currentTarget.getBoundingClientRect();
      return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    };
    return {
      onDragOver(event: DragEvent<HTMLElement>) {
        const entered = target.current !== event.currentTarget;
        highlight(event.currentTarget, position(event));
        if (expand && entered) timer.current = window.setTimeout(expand, 550);
        if (!moving && !anchor) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
      },
      onDragLeave: leave,
      async onDrop(event: DragEvent) {
        event.preventDefault();
        if (!moving && !anchor) return;
        expand?.();
        const side = position(event);
        finish();
        if (event.dataTransfer.getData(THREAD_TYPE) !== source.id) return;
        if (moving && !(await move(source.id, parentId))) return;
        const ids = items.map((t) => t.id).filter((id) => id !== source.id);
        const index = anchor ? ids.indexOf(anchor.id) + (side === 'after' ? 1 : 0) : 0;
        ids.splice(index, 0, source.id);
        if (!moving && items.every((t, i) => t.id === ids[i])) return;
        const key = pinned ? PINNED : groupKey(parentId);
        const next = { ...order };
        if (moving) {
          const oldKey = groupKey(source.parentId);
          if (next[oldKey]) next[oldKey] = next[oldKey].filter((id) => id !== source.id);
        }
        if (anchor || next[key]) next[key] = ids;
        setOrder(next);
        try {
          localStorage.setItem(ORDER_KEY, JSON.stringify(next));
        } catch {
          // Keep ordering usable for this session when storage is unavailable.
        }
      },
    };
  }

  return { order, source, start, dropProps };
}
