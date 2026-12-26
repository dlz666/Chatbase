import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import katex from 'katex';
import type { Figure, SampledFigure, StaticFigure } from '../../../../shared/bridge';
import { oldDivider, plainSnapshot, safeStyle, snapshotControls, snapshotImage, snapshotLink, snapshotProperties, snapshotTags } from '../../../../shared/snapshot';
import { DiagramView } from './DiagramView';
import { api } from '../api';
import { MathMarkdown } from './MathMarkdown';

function safeSnapshot(source: string) {
  // Template contents remain inert during parsing, including external images.
  // Make the captured body a normal element so its canvas color survives parsing.
  const parsed = document.createElement('template');
  const body = /^\s*<body\b/i.test(source);
  parsed.innerHTML = body ? source.replace(/<body\b/i, '<div').replace(/<\/body>\s*$/i, '</div>') : source;
  const canvas = body ? parsed.content.firstElementChild as HTMLElement : null;
  const root = document.createDocumentFragment();
  let count = 0;
  function copy(node: Node, depth: number): Node | undefined {
    if (node instanceof Text) return document.createTextNode(node.data);
    if (!(node instanceof HTMLElement) || node.matches('script,style,template,iframe,object,embed,link,meta,noscript') ||
        depth > 70 || ++count > 14000) return;
    const tag = node.localName;
    if (tag === 'input' && !node.matches('[type=range],[type=checkbox],[type=radio],[type=button]')) return;
    const out = document.createElement(snapshotTags.has(tag) ? tag : 'span');
    for (const { name, value } of [...node.attributes]) {
      if (name === 'style') {
        for (const property of snapshotProperties) {
          const v = node.style.getPropertyValue(property).trim();
          if (safeStyle(property, v)) out.style.setProperty(property, v);
        }
      } else if (/^aria-(?:label|checked|pressed|selected|valuemin|valuemax|valuenow|valuetext|disabled)$/.test(name) ||
          /^(?:role|alt|colspan|rowspan|min|max|step|value|type|start)$/.test(name)) {
        out.setAttribute(name, value.slice(0, 512));
      } else if (['disabled','checked','selected','multiple','open','reversed'].includes(name)) {
        out.setAttribute(name, '');
      } else if (tag === 'img' && name === 'src' && snapshotImage.test(value)) {
        out.setAttribute('src', value);
      } else if (tag === 'a' && name === 'href' && snapshotLink(value)) {
        out.setAttribute('href', value);
        out.setAttribute('target', '_blank');
        out.setAttribute('rel', 'noopener noreferrer');
      }
    }
    if (out.matches(snapshotControls)) {
      out.setAttribute('aria-disabled', 'true');
      if (out.matches('button,input,select')) out.setAttribute('disabled', '');
    }
    const tex = node.getAttribute('data-tex');
    if (tex && tex.length < 16000) {
      try {
        katex.render(tex, out, { displayMode: node.hasAttribute('data-display'), throwOnError: false, trust: false });
        return out;
      } catch { /* Retain readable TeX below. */ }
    }
    for (const child of node.childNodes) {
      const safe = copy(child, depth + 1);
      if (safe) out.append(safe);
    }
    return out;
  }
  for (const child of (canvas ?? parsed.content).childNodes) {
    const safe = copy(child, 0);
    if (safe) root.append(safe);
  }
  return { root, background: canvas?.style.backgroundColor || '' };
}

export const StaticFigureView = React.memo(function StaticFigureView({ figure }: { figure: StaticFigure }) {
  const viewport = useRef<HTMLElement>(null);
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = viewport.current!, content = page.current!;
    const { root, background } = safeSnapshot(figure.html);
    content.replaceChildren(root);
    content.style.backgroundColor = background;
    // Preserve the relationship between grid tracks, text metrics and absolute
    // positions. Only the outer canvas scales, never the individual children.
    const fit = () => {
      const scale = Math.min(1, Math.max(.65, frame.clientWidth / figure.width));
      content.style.transform = 'scale(' + scale + ')';
      const bounds = content.parentElement!;
      bounds.style.width = Math.ceil(figure.width * scale) + 'px';
      bounds.style.height = Math.ceil(content.offsetHeight * scale) + 'px';
    };
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    observer.observe(content);
    fit();
    return () => observer.disconnect();
  }, [figure]);
  return (
    <figure ref={viewport} className="study-static-figure" style={{ width: 'min(100%, ' + figure.width + 'px)' }}>
      <div className="study-static-bounds">
        <div ref={page} className="study-static-content" style={{ width: figure.width }} />
      </div>
    </figure>
  );
});

const figureCache = new Map<string, Figure[]>();

export const MessageBody = React.memo(function MessageBody({
  figureSetId,
  ...props
}: React.ComponentProps<typeof MathMarkdown> & { figureSetId?: string | null }) {
  const [data, setData] = useState<{ id: string; figures: Figure[] } | undefined>(() => {
    if (!figureSetId) return undefined;
    const cached = figureCache.get(figureSetId);
    return cached ? { id: figureSetId, figures: cached } : undefined;
  });

  useEffect(() => {
    if (!figureSetId) return;
    const cached = figureCache.get(figureSetId);
    if (cached) {
      setData({ id: figureSetId, figures: cached });
      return;
    }
    let cancelled = false;
    api<Figure[]>('figures', { id: figureSetId })
      .then((figures) => {
        figureCache.set(figureSetId, figures);
        if (!cancelled) setData({ id: figureSetId, figures });
      })
      .catch(() => {}); // The stored Markdown still includes the original static diagram.
    return () => {
      cancelled = true;
    };
  }, [figureSetId]);

  if (!data || data.id !== figureSetId) return <MathMarkdown {...props} />;
  const parts: React.ReactNode[] = [];
  let sourceCursor = 0;
  for (const [index, figure] of data.figures.entries()) {
    const offset = 'html' in figure ? figure.offset : undefined;
    const pos = offset !== undefined && offset >= sourceCursor && props.content.startsWith(figure.anchor, offset)
      ? offset : props.content.indexOf(figure.anchor, sourceCursor);
    if (pos < sourceCursor) continue;
    if ('html' in figure && plainSnapshot(figure, props.content, pos)) continue;
    if (props.content.slice(sourceCursor, pos).trim())
      parts.push(<MathMarkdown key={index} {...props} content={props.content.slice(sourceCursor, pos)} />);
    parts.push('html' in figure && oldDivider(figure)
      ? <hr key={data.id + index} className="border-[var(--border-subtle)]" />
      : 'html' in figure
      ? <StaticFigureView key={data.id + index} figure={figure} />
      : 'layout' in figure
      ? <DiagramView key={data.id + index} figure={figure} {...props} />
      : <InlineFigure key={data.id + index} figure={figure} {...props} />);
    sourceCursor = pos + figure.anchor.length;
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {parts}
      {props.content.slice(sourceCursor).trim() && <MathMarkdown {...props} content={props.content.slice(sourceCursor)} />}
    </div>
  );
});

function InlineFigure({
  figure,
  annotations,
  onSelectAnnotation,
}: { figure: SampledFigure } & React.ComponentProps<typeof MathMarkdown>) {
  const { frames, rows, initial } = figure;
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      frames.findIndex((f) => f.value === initial)
    )
  );
  const frame = frames[index];
  const min = frames[0].value,
    max = frames[frames.length - 1].value;
  const title = frame.cells[rows.indexOf('title')] || '交互示意图';
  const label = frame.cells[rows.indexOf('row')]?.split('\n')[0] || title;
  const full = (state: typeof frame, i: number) => (figure.prefixes?.[i] ?? '') + state.cells[i];
  const original = frames.find((f) => f.value === initial) ?? frames[0];
  let details = figure.anchor.match(/<details>[\s\S]*?<\/details>$/)?.[0] ?? '';
  rows.forEach((type, i) => {
    if (type === 'detail-svg') details = details.replace(full(original, i), () => full(frame, i));
  });
  const rich = (s: string) => (s.includes('$') ? <MathMarkdown content={s} /> : s);
  return (
    <figure
      aria-label={title}
      className="inline-figure rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 flex flex-col gap-3 tabular-nums"
    >
      {rows.map((type, i) => {
        const cell = full(frame, i);
        switch (type) {
          case 'detail-svg':
            return null;
          case 'grid':
            return (
              <div key={i} className="flex gap-2">
                {cell.split('\n').map((pair, j) => {
                  const [key, value] = pair.split('\t');
                  return (
                    <div
                      key={j}
                      className="min-w-0 flex-1 rounded-xl bg-[var(--bg-hover)] px-3 py-2"
                    >
                      <div className="text-sm text-[var(--text-secondary)]">{rich(key)}</div>
                      <div className="text-lg font-semibold break-words">{rich(value ?? '')}</div>
                    </div>
                  );
                })}
              </div>
            );
          case 'presets':
            return (
              <div key={i} className="flex flex-wrap gap-2">
                {cell.split('\n').map((label, j) => {
                  const target = /^[-+]?\d+(?:\.\d+)?(?:°|%)?$/.test(label)
                    ? parseFloat(label)
                    : NaN;
                  const to = frames.findIndex((f) => f.value === target);
                  return to < 0 ? (
                    <span key={j}>{label}</span>
                  ) : (
                    <button
                      key={j}
                      type="button"
                      aria-pressed={index === to}
                      onClick={() => setIndex(to)}
                      className="flex-1 text-sm rounded-full border border-[var(--border-strong)] py-2 px-2 hover:bg-[var(--bg-hover)] aria-pressed:bg-[var(--bg-active)] cursor-pointer"
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            );
          case 'math':
            return (
              <div key={i} className="rounded-xl bg-[var(--bg-hover)] px-3 py-3 text-center">
                {rich(cell)}
              </div>
            );
          case 'svg':
            return (
              cell.startsWith('data:image/svg+xml') && (
                <img key={i} src={cell} alt={title} className="w-full rounded-lg" />
              )
            );
          case 'title':
            return (
              <h3 key={i} className="font-semibold">
                {rich(cell)}
              </h3>
            );
          case 'result':
            return (
              <output key={i} className="text-2xl font-semibold leading-tight">
                {cell}
              </output>
            );
          case 'divider':
            return <hr key={i} className="border-[var(--border-strong)]" />;
          case 'bar':
            return (
              <div
                key={i}
                className="h-2 overflow-hidden rounded-full bg-[var(--bg-active)]"
                aria-hidden
              >
                <div
                  className="bg-blue-500 h-full rounded-full"
                  style={{ width: Math.max(0, Math.min(100, parseFloat(cell) || 0)) + '%' }}
                />
              </div>
            );
          case 'row':
            return (
              <div
                key={i}
                className="flex items-baseline justify-between gap-3 text-sm font-medium"
              >
                {cell.split('\n').map((v, j) => (
                  <span key={j} className={j ? 'text-lg font-semibold' : ''}>
                    {rich(v)}
                  </span>
                ))}
              </div>
            );
          case 'slider':
            return (
              <div key={i}>
                <input
                  type="range"
                  aria-label={label}
                  min={min}
                  max={max}
                  step={frames[1].value - min}
                  value={frame.value}
                  className="block w-full cursor-pointer accent-[var(--text-primary)]"
                  onKeyDown={(event) => {
                    if (event.key !== 'PageUp' && event.key !== 'PageDown') return;
                    event.preventDefault();
                    const delta = event.key === 'PageUp' ? 10 : -10;
                    setIndex((i) => Math.max(0, Math.min(frames.length - 1, i + delta)));
                  }}
                  onChange={(event) => {
                    const target = event.currentTarget.valueAsNumber;
                    setIndex(
                      frames.reduce(
                        (best, f, i) =>
                          Math.abs(f.value - target) < Math.abs(frames[best].value - target)
                            ? i
                            : best,
                        0
                      )
                    );
                  }}
                />
                {cell && (
                  <div className="flex justify-between mt-1 text-xs text-[var(--text-muted)]">
                    {cell.split('\n').map((v, j) => (
                      <span key={j}>{v}</span>
                    ))}
                  </div>
                )}
              </div>
            );
          default:
            return (
              cell && (
                <p key={i} className="text-sm text-[var(--text-secondary)]">
                  {cell}
                </p>
              )
            );
        }
      })}
      {details && (
        <MathMarkdown
          content={details}
          annotations={annotations}
          onSelectAnnotation={onSelectAnnotation}
        />
      )}
    </figure>
  );
}
