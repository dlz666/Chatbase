import React from 'react';
import type { Diagram, DiagramNode } from '../../../../shared/bridge';
import { MathMarkdown } from './MathMarkdown';
import './diagram.css';

type Props = React.ComponentProps<typeof MathMarkdown> & { figure: Diagram };

export function DiagramView({ figure, annotations, onSelectAnnotation }: Props) {
  const render = (node: DiagramNode, i: number): React.ReactNode => {
    const { kind, text, children, columns, span, grow, width, gap, pad, color, background, options } = node;
    const grid = node.display === 'grid' || kind === 'grid';
    const row = node.direction === 'row' || kind === 'row' || kind === 'segmented-control' || kind === 'options';
    const tinted = background && background !== 'surface';
    const style: React.CSSProperties = {
      display: node.display === 'inline' ? 'inline-flex' : grid ? 'grid' : node.display ?? 'flex',
      flexDirection: row ? 'row' : 'column', flexWrap: node.wrap ? 'wrap' : undefined,
      gridTemplateColumns: grid ? 'repeat(' + (columns ?? 2) + ', minmax(0, 1fr))' : undefined,
      gridColumn: span ? 'span ' + span : undefined,
      flex: grow ? grow + ' 1 0%' : undefined, width: node.widthPx ? node.widthPx : width ? width + '%' : undefined,
      height: node.heightPx || undefined,
      alignItems: node.center ? 'center' : undefined, gap, padding: pad,
      color: color ?? (tinted ? '#18202d' : undefined),
      backgroundColor: tinted ? background : node.selected ? 'var(--bg-active)' : undefined,
      border: node.border ? '1px solid var(--border-strong)' : undefined,
    };
    if (kind === 'slider' && node.range)
      return <label key={i} data-part={kind} aria-label={node.label}>
        <span>{node.label ? node.label + ' ' : ''}{node.value ?? node.range[1]}</span>
        <input aria-label={node.label ?? '当前滑块值'} type="range" disabled min={node.range[0]} max={node.range[2]} value={node.range[1]} />
      </label>;
    if (kind === 'select') return <label key={i} data-part={kind}>
      {node.label && <span>{node.label} </span>}
      <select aria-label={node.label ?? node.value ?? '已选选项'} disabled value={node.value ?? ''}>
        {(options ?? [{ label: node.value ?? '', selected: true }]).map((option, index) =>
          <option key={index} value={option.label}>{option.label}</option>)}
      </select>
    </label>;
    if (kind === 'button') return <span key={i} data-part={kind} aria-disabled="true">{text ?? node.value}</span>;
    if (kind === 'image' && (node.media || (node.value && /^(https?:|data:image\/)/i.test(node.value))))
      return <img key={i} data-part={kind} src={node.media ?? node.value} alt={text ?? ''} loading="lazy" referrerPolicy="no-referrer" />;
    if (kind === 'svg' && node.media)
      return <div key={i} data-part={kind} role="img" aria-label={text ?? node.label ?? '示意图'} dangerouslySetInnerHTML={{ __html: node.media }} />;
    return <div key={i} data-part={kind} style={style} role={kind === 'options' ? 'group' : undefined} aria-label={node.label}>
      {text && <MathMarkdown content={text} annotations={annotations} onSelectAnnotation={onSelectAnnotation} />}
      {options?.map((option, index) =>
        <span key={'o' + index} aria-current={option.selected ? 'true' : undefined} aria-disabled={option.disabled || undefined}>{option.label}</span>)}
      {children?.map(render)}
    </div>;
  };
  return <figure className="study-diagram" data-static-controls={figure.staticControls || undefined}>
    {render(figure.layout, 0)}
  </figure>;
}
