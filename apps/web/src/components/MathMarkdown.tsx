import React, { useState } from 'react';
import katex from 'katex';
import { ChevronDown, GitBranch } from 'lucide-react';
import type { InlineAnnotation } from '../types/study';
import { CopyButton } from './ui';

const LATEX_CACHE_LIMIT = 600;
const latexCache = new Map<string, string>();

function renderLatex(tex: string, displayMode: boolean): string {
  const trimmed = tex.trim();
  const key = (displayMode ? 'D:' : 'I:') + trimmed;
  const cached = latexCache.get(key);
  if (cached !== undefined) return cached;

  let html: string;
  try {
    html = katex.renderToString(trimmed, { displayMode, throwOnError: false, strict: false });
  } catch {
    html = trimmed.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  }
  if (latexCache.size >= LATEX_CACHE_LIMIT) {
    const oldest = latexCache.keys().next().value;
    if (oldest !== undefined) latexCache.delete(oldest);
  }
  latexCache.set(key, html);
  return html;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  return (
    <div className="my-3.5 rounded-xl bg-[#0b0b0d] border border-[var(--border-subtle)] overflow-hidden">
      <div className="px-3.5 py-1.5 bg-white/[0.03] border-b border-[var(--border-subtle)] flex items-center justify-between text-[11.5px] text-[var(--text-muted)] select-none">
        <span className="font-mono-code">{lang || 'code'}</span>
        <CopyButton text={code} label="复制代码" className="hover:text-[var(--text-primary)]" />
      </div>
      <pre className="p-3.5 text-[13.5px] leading-[1.65] font-mono-code text-zinc-200 overflow-x-auto">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInlineFormatting(
  text: string,
  annotations: InlineAnnotation[] | undefined,
  onSelectAnnotation?: (ann: InlineAnnotation) => void
): React.ReactNode[] {
  const normalized = text.replace(/\\\((.+?)\\\)/g, (_, inner) => `$${inner}$`);
  const parts = normalized.split(/(\$[^$\n]+\$|\[[^\]]+\]\((?:[^()\s]|\([^()]*\))+\))/g);
  const nodes: React.ReactNode[] = [];

  parts.forEach((part, idx) => {
    if (!part) return;
    if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
      nodes.push(
        <span key={`m-${idx}`} dangerouslySetInnerHTML={{ __html: renderLatex(part.slice(1, -1), false) }} />
      );
      return;
    }
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/\S+)\)$/);
    if (link) {
      nodes.push(
        <a key={`lnk-${idx}`} href={link[2]} target="_blank" rel="noopener noreferrer" className="text-teal-400 hover:underline underline-offset-3">
          {link[1]}
        </a>
      );
      return;
    }

    const clean = part.replace(/\\([.\\*_[\]#~>+=|-])/g, '$1');
    clean.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).forEach((tok, tIdx) => {
      if (!tok) return;
      if (tok.startsWith('**') && tok.endsWith('**')) {
        const inner = tok.slice(2, -2);
        const ann = annotations?.find((a) => inner.includes(a.anchorText));
        if (ann && onSelectAnnotation) {
          nodes.push(
            <strong
              key={`b-${idx}-${tIdx}`}
              onClick={(e) => { e.stopPropagation(); if (window.getSelection()?.isCollapsed && e.detail < 2) onSelectAnnotation(ann); }}
              className="font-semibold text-[var(--text-primary)] study-annotation-anchor inline-flex items-center gap-1"
              title={ann.note}
            >
              {inner}
              <GitBranch className="w-3 h-3 text-teal-400 inline shrink-0" />
            </strong>
          );
        } else {
          nodes.push(<strong key={`b-${idx}-${tIdx}`} className="font-semibold text-[var(--text-primary)]">{inner}</strong>);
        }
        return;
      }
      if (tok.startsWith('`') && tok.endsWith('`')) {
        nodes.push(
          <code key={`c-${idx}-${tIdx}`} className="px-1.5 py-0.5 mx-0.5 text-[0.88em] rounded-md bg-[var(--bg-hover)] border border-[var(--border-subtle)] font-mono-code">
            {tok.slice(1, -1)}
          </code>
        );
        return;
      }
      if (annotations?.length && onSelectAnnotation) {
        let rest = tok;
        let k = 0;
        for (const ann of annotations) {
          const pos = rest.indexOf(ann.anchorText);
          if (pos === -1) continue;
          if (pos > 0) nodes.push(<React.Fragment key={`t-${idx}-${tIdx}-${k++}`}>{rest.slice(0, pos)}</React.Fragment>);
          nodes.push(
            <span
              key={`ann-${idx}-${tIdx}-${ann.id}`}
              onClick={(e) => { e.stopPropagation(); if (window.getSelection()?.isCollapsed && e.detail < 2) onSelectAnnotation(ann); }}
              className="study-annotation-anchor text-[var(--text-primary)]"
              title={`批注：${ann.note}（点击在 Side chat 中查看）`}
            >
              {ann.anchorText}
            </span>
          );
          rest = rest.slice(pos + ann.anchorText.length);
        }
        if (rest) nodes.push(<React.Fragment key={`t-e-${idx}-${tIdx}`}>{rest}</React.Fragment>);
      } else {
        nodes.push(<React.Fragment key={`p-${idx}-${tIdx}`}>{tok}</React.Fragment>);
      }
    });
  });
  return nodes;
}

function Disclosure({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const openLabel =
    label === '自己做完后查看解析'
      ? '收起参考答案'
      : label.replace(/^(?:点击|点此)?(?:展开|查看|显示)/, '收起').replace(/^(show|reveal|view)/i, 'Hide');
  return (
    <div className="border border-[var(--border-strong)] rounded-2xl p-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex items-center justify-center gap-2 border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] rounded-full text-sm font-medium py-2.5 w-full cursor-pointer"
      >
        {open ? openLabel : label}
        <ChevronDown strokeWidth={1.6} className={'size-4 transition-transform ' + (open ? 'rotate-180' : '')} />
      </button>
      {open && <div className="mt-4">{children}</div>}
    </div>
  );
}

const HEADING_SIZES = ['', 'text-[1.25em] leading-snug font-semibold', 'text-[1.125em] leading-snug font-semibold', 'text-[1em] font-semibold'];

export const MathMarkdown = React.memo(function MathMarkdown({
  content,
  annotations,
  onSelectAnnotation,
}: {
  content: string;
  annotations?: InlineAnnotation[];
  onSelectAnnotation?: (ann: InlineAnnotation) => void;
}) {
  const cleaned = content
    .replace(/^#{1,6}\s*(?:ChatGPT|Gemini|Claude)\s*(?:said|说)\s*[:：]?\s*(?:ChatGPT|Gemini|Claude)?\s*\n*/i, '')
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, tex) => `\n$$\n${tex}\n$$\n`);

  const blocks = cleaned.split(
    /(<details><summary>[^<\n]+<\/summary>[\s\S]*?<\/details>|```[\s\S]*?```|\$\$[\s\S]*?\$\$)/g
  );
  const inline = (s: string) => renderInlineFormatting(s, annotations, onSelectAnnotation);

  return (
    <div className="study-prose text-[length:var(--chat-font)] leading-[1.625] text-[var(--text-primary)]">
      {blocks.map((block, bIdx) => {
        const trimmed = block.trim();
        if (!trimmed) return null;

        const detail = trimmed.match(/^<details><summary>([^<\n]+)<\/summary>([\s\S]*?)<\/details>$/);
        if (detail) {
          return (
            <Disclosure key={'detail-' + bIdx} label={detail[1]}>
              <MathMarkdown content={detail[2]} annotations={annotations} onSelectAnnotation={onSelectAnnotation} />
            </Disclosure>
          );
        }

        if (trimmed.startsWith('```') && trimmed.endsWith('```')) {
          const nl = trimmed.indexOf('\n');
          return (
            <CodeBlock
              key={`code-${bIdx}`}
              lang={nl !== -1 ? trimmed.slice(3, nl).trim() : ''}
              code={nl !== -1 ? trimmed.slice(nl + 1, -3).replace(/\n$/, '') : trimmed.slice(3, -3)}
            />
          );
        }

        if (trimmed.startsWith('$$') && trimmed.endsWith('$$')) {
          return <div key={`math-${bIdx}`} dangerouslySetInnerHTML={{ __html: renderLatex(trimmed.slice(2, -2), true) }} />;
        }

        const elements: React.ReactNode[] = [];
        let listItems: { ordered: boolean; text: string; start?: number }[] = [];
        let tableLines: string[] = [];

        const flushList = (key: string) => {
          if (!listItems.length) return;
          const ordered = listItems[0].ordered;
          const Tag = ordered ? 'ol' : 'ul';
          elements.push(
            <Tag key={key} start={listItems[0].start} className={`pl-5 ${ordered ? 'list-decimal' : 'list-disc'} marker:text-[var(--text-muted)]`}>
              {listItems.map((item, i) => <li key={i} className="pl-1">{inline(item.text)}</li>)}
            </Tag>
          );
          listItems = [];
        };

        const flushTable = (key: string) => {
          if (!tableLines.length) return;
          const rows = tableLines
            .filter((r) => !/^\s*\|?[\s:-]+\|[\s|:-]*$/.test(r))
            .map((r) => r.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim()));
          if (rows.length) {
            const [header, ...body] = rows;
            elements.push(
              <div key={key} className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[14px]">
                  <thead className="text-[var(--text-primary)]">
                    <tr>{header.map((c, ci) => <th key={ci} className="pl-0 pr-4 py-2 font-medium border-b border-[var(--border-subtle)]">{inline(c)}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {body.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci} className="pl-0 pr-4 py-2 align-top">
                            {cell.split(/<br\s*\/?>/i).map((seg, si) => (
                              <React.Fragment key={si}>{si > 0 && <br />}{inline(seg)}</React.Fragment>
                            ))}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }
          tableLines = [];
        };

        trimmed.split('\n').forEach((line, lIdx) => {
          const t = line.trim();
          if (!t) {
            if (!listItems.length) flushTable(`tbl-${bIdx}-${lIdx}`);
            return;
          }
          if (t.startsWith('|') && t.endsWith('|') && t.length > 2) {
            flushList(`list-${bIdx}-${lIdx}`);
            tableLines.push(t);
            return;
          }
          flushTable(`tbl-${bIdx}-${lIdx}`);

          if (/^(?:---|\*\*\*|___)\s*$/.test(t)) {
            flushList(`list-${bIdx}-${lIdx}`);
            elements.push(<hr key={`hr-${bIdx}-${lIdx}`} className="my-4 border-0 border-t border-[var(--border-subtle)]" />);
            return;
          }

          if (t.startsWith('![') && t.endsWith(')')) {
            const mid = t.indexOf('](');
            const src = mid !== -1 ? t.slice(mid + 2, -1).trim() : '';
            if (src) {
              flushList(`list-${bIdx}-${lIdx}`);
              const alt = t.slice(2, mid).trim();
              elements.push(
                <figure key={`img-${bIdx}-${lIdx}`} className="my-3.5">
                  <img src={src} alt={alt || '示意图'} loading="lazy" referrerPolicy="no-referrer" className="mx-auto max-w-full rounded-xl object-contain" />
                  {alt && alt !== '示意图' && <figcaption className="mt-1.5 text-[12px] text-[var(--text-muted)]">{alt}</figcaption>}
                </figure>
              );
              return;
            }
          }

          const heading = t.match(/^(#{1,6})\s+(.*)$/);
          if (heading) {
            flushList(`list-${bIdx}-${lIdx}`);
            elements.push(
              <h3 key={`h-${bIdx}-${lIdx}`} className={`${HEADING_SIZES[heading[1].length] || 'text-[15px] font-semibold'} tracking-tight text-[var(--text-primary)]`}>
                {inline(heading[2])}
              </h3>
            );
            return;
          }

          const quote = t.match(/^>\s?(.*)$/);
          if (quote) {
            flushList(`list-${bIdx}-${lIdx}`);
            elements.push(
              <blockquote key={`bq-${bIdx}-${lIdx}`} className="pl-3.5 py-0.5 border-l-2 border-[var(--border-strong)] text-[var(--text-secondary)]">
                {inline(quote[1])}
              </blockquote>
            );
            return;
          }

          const bullet = t.match(/^[-*]\s+(.*)$/);
          if (bullet) {
            if (listItems[0]?.ordered) flushList(`list-${bIdx}-${lIdx}`);
            listItems.push({ ordered: false, text: bullet[1] });
            return;
          }

          const ordered = t.match(/^(\d+)\.\s+(.*)$/);
          if (ordered) {
            if (listItems.length && !listItems[0].ordered) flushList(`list-${bIdx}-${lIdx}`);
            listItems.push({ ordered: true, text: ordered[2], start: Number(ordered[1]) });
            return;
          }

          flushList(`list-${bIdx}-${lIdx}`);
          elements.push(<p key={`p-${bIdx}-${lIdx}`}>{inline(t)}</p>);
        });

        flushList(`list-end-${bIdx}`);
        flushTable(`tbl-end-${bIdx}`);
        return <React.Fragment key={`seg-${bIdx}`}>{elements}</React.Fragment>;
      })}
    </div>
  );
});
