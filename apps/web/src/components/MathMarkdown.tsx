import React, { useState } from 'react';
import katex from 'katex';
import { Check, ChevronDown, Copy, GitBranch } from 'lucide-react';
import { InlineAnnotation } from '../types/study';

function renderLatex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return tex.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  }
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="my-3.5 rounded-xl bg-[#0b0b0d] border border-[var(--border-subtle)] overflow-hidden">
      <div className="px-3.5 py-1.5 bg-white/[0.03] border-b border-[var(--border-subtle)] flex items-center justify-between text-[11.5px] text-[var(--text-muted)] select-none">
        <span className="font-mono-code">{lang || 'code'}</span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          }}
          className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-teal-400" />
              <span className="text-teal-400">已复制</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>复制代码</span>
            </>
          )}
        </button>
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
  // Normalize \( ... \) inline LaTeX into $...$
  const normalized = text.replace(/\\\((.+?)\\\)/g, (_, inner) => `$${inner}$`);
  // Split inline math $...$ and links [label](url) (standalone ![alt](src) lines are handled at block level in O(1)!)
  const parts = normalized.split(/(\$[^$\n]+\$|\[[^\]]+\]\((?:[^()\s]|\([^()]*\))+\))/g);
  const nodes: React.ReactNode[] = [];

  parts.forEach((part, idx) => {
    if (!part) return;

    // Inline math $...$
    if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
      const html = renderLatex(part.slice(1, -1), false);
      nodes.push(<span key={`m-${idx}`} dangerouslySetInnerHTML={{ __html: html }} />);
      return;
    }

    // Markdown link [label](href)
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/\S+)\)$/);
    if (linkMatch) {
      nodes.push(
        <a
          key={`lnk-${idx}`}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-teal-400 hover:underline underline-offset-3"
        >
          {linkMatch[1]}
        </a>
      );
      return;
    }

    part = part.replace(/\\([.\\*_[\]#~>+=|-])/g, '$1');
    // Handle **bold** and `code`
    const tokens = part.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    tokens.forEach((tok, tIdx) => {
      if (!tok) return;
      if (tok.startsWith('**') && tok.endsWith('**')) {
        const inner = tok.slice(2, -2);
        const matchedAnn = annotations?.find((a) => inner.includes(a.anchorText));
        if (matchedAnn && onSelectAnnotation) {
          nodes.push(
            <strong
              key={`b-${idx}-${tIdx}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelectAnnotation(matchedAnn);
              }}
              className="font-semibold text-[var(--text-primary)] study-annotation-anchor inline-flex items-center gap-1"
              title={matchedAnn.note}
            >
              {inner}
              <GitBranch className="w-3 h-3 text-teal-400 inline shrink-0" />
            </strong>
          );
        } else {
          nodes.push(
            <strong key={`b-${idx}-${tIdx}`} className="font-semibold text-[var(--text-primary)]">
              {inner}
            </strong>
          );
        }
        return;
      }

      if (tok.startsWith('`') && tok.endsWith('`')) {
        nodes.push(
          <code
            key={`c-${idx}-${tIdx}`}
            className="px-1.5 py-0.5 mx-0.5 text-[0.88em] rounded-md bg-[var(--bg-hover)] border border-[var(--border-subtle)] font-mono-code"
          >
            {tok.slice(1, -1)}
          </code>
        );
        return;
      }

      if (annotations && annotations.length > 0 && onSelectAnnotation) {
        let remaining = tok;
        let subKey = 0;
        for (const ann of annotations) {
          const pos = remaining.indexOf(ann.anchorText);
          if (pos !== -1) {
            if (pos > 0) {
              nodes.push(
                <React.Fragment key={`t-${idx}-${tIdx}-${subKey++}`}>
                  {remaining.slice(0, pos)}
                </React.Fragment>
              );
            }
            nodes.push(
              <span
                key={`ann-${idx}-${tIdx}-${ann.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectAnnotation(ann);
                }}
                className="study-annotation-anchor text-[var(--text-primary)]"
                title={`批注：${ann.note}（点击在 Side chat 中查看）`}
              >
                {ann.anchorText}
              </span>
            );
            remaining = remaining.slice(pos + ann.anchorText.length);
          }
        }
        if (remaining) {
          nodes.push(<React.Fragment key={`t-end-${idx}-${tIdx}`}>{remaining}</React.Fragment>);
        }
      } else {
        nodes.push(<React.Fragment key={`p-${idx}-${tIdx}`}>{tok}</React.Fragment>);
      }
    });
  });

  return nodes;
}

function Disclosure({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border border-[var(--border-strong)] rounded-2xl p-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex items-center justify-center gap-2 border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] rounded-full text-sm font-medium py-2.5 w-full cursor-pointer"
      >
        {open
          ? label === '自己做完后查看解析'
            ? '收起参考答案'
            : label
                .replace(/^(?:点击|点此)?(?:展开|查看|显示)/, '收起')
                .replace(/^(show|reveal|view)/i, 'Hide')
          : label}
        <ChevronDown
          strokeWidth={1.6}
          className={'size-4 transition-transform ' + (open ? 'rotate-180' : '')}
        />
      </button>
      {open && <div className="mt-4">{children}</div>}
    </div>
  );
}

export function MathMarkdown({
  content,
  annotations,
  onSelectAnnotation,
}: {
  content: string;
  annotations?: InlineAnnotation[];
  onSelectAnnotation?: (ann: InlineAnnotation) => void;
}) {
  // Clean up any legacy screen-reader prefix & normalize \[ ... \] display LaTeX to $$ ... $$
  const cleaned = content
    .replace(
      /^#{1,6}\s*(?:ChatGPT|Gemini|Claude)\s*(?:said|说)\s*[:：]?\s*(?:ChatGPT|Gemini|Claude)?\s*\n*/i,
      ''
    )
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, tex) => `\n$$\n${tex}\n$$\n`);

  // First split fenced code blocks ```lang ... ``` and display math $$ ... $$
  const blocks = cleaned.split(
    /(<details><summary>[^<\n]+<\/summary>[\s\S]*?<\/details>|```[\s\S]*?```|\$\$[\s\S]*?\$\$)/g
  );

  return (
    <div className="study-prose text-base leading-[1.625] text-[var(--text-primary)]">
      {blocks.map((block, bIdx) => {
        const trimmed = block.trim();
        if (!trimmed) return null;
        const detail = trimmed.match(
          /^<details><summary>([^<\n]+)<\/summary>([\s\S]*?)<\/details>$/
        );
        if (detail) {
          return (
            <Disclosure key={'detail-' + bIdx} label={detail[1]}>
              <MathMarkdown
                content={detail[2]}
                annotations={annotations}
                onSelectAnnotation={onSelectAnnotation}
              />
            </Disclosure>
          );
        }

        if (trimmed.startsWith('```') && trimmed.endsWith('```')) {
          const firstNewline = trimmed.indexOf('\n');
          const lang = firstNewline !== -1 ? trimmed.slice(3, firstNewline).trim() : '';
          const body =
            firstNewline !== -1
              ? trimmed.slice(firstNewline + 1, -3).replace(/\n$/, '')
              : trimmed.slice(3, -3);
          return <CodeBlock key={`code-${bIdx}`} lang={lang} code={body} />;
        }

        if (trimmed.startsWith('$$') && trimmed.endsWith('$$')) {
          const tex = trimmed.slice(2, -2);
          const html = renderLatex(tex, true);
          return <div key={`math-block-${bIdx}`} dangerouslySetInnerHTML={{ __html: html }} />;
        }

        const lines = trimmed.split('\n');
        const elements: React.ReactNode[] = [];
        let listItems: { ordered: boolean; text: string; start?: number }[] = [];
        let tableLines: string[] = [];

        const flushList = (keyPrefix: string) => {
          if (listItems.length === 0) return;
          const isOrdered = listItems[0].ordered;
          const ListTag = isOrdered ? 'ol' : 'ul';
          elements.push(
            <ListTag
              key={keyPrefix}
              start={listItems[0].start}
              className={`pl-5 ${
                isOrdered ? 'list-decimal' : 'list-disc'
              } marker:text-[var(--text-muted)]`}
            >
              {listItems.map((item, i) => (
                <li key={i} className="pl-1">
                  {renderInlineFormatting(item.text, annotations, onSelectAnnotation)}
                </li>
              ))}
            </ListTag>
          );
          listItems = [];
        };

        const flushTable = (keyPrefix: string) => {
          if (tableLines.length === 0) return;
          const parseRow = (r: string) =>
            r
              .replace(/^\|/, '')
              .replace(/\|$/, '')
              .split(/(?<!\\)\|/)
              .map((c) => c.replace(/\\\|/g, '|').trim());

          const rows = tableLines.filter((r) => !/^\s*\|?[\s:-]+\|[\s|:-]*$/.test(r)).map(parseRow);

          if (rows.length > 0) {
            const [header, ...body] = rows;
            elements.push(
              <div key={keyPrefix} className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[14px]">
                  <thead className="text-[var(--text-primary)]">
                    <tr>
                      {header.map((cell, ci) => (
                        <th
                          key={ci}
                          className="pl-0 pr-4 py-2 font-medium border-b border-[var(--border-subtle)]"
                        >
                          {renderInlineFormatting(cell, annotations, onSelectAnnotation)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {body.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci} className="pl-0 pr-4 py-2 align-top">
                            {cell.split(/<br\s*\/?>/i).map((seg, si) => (
                              <React.Fragment key={si}>
                                {si > 0 && <br />}
                                {renderInlineFormatting(seg, annotations, onSelectAnnotation)}
                              </React.Fragment>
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

        lines.forEach((line, lIdx) => {
          const t = line.trim();
          if (!t) {
            // A loose Markdown list has blank lines between items.
            if (listItems.length) return;
            flushTable(`tbl-${bIdx}-${lIdx}`);
            return;
          }

          // Markdown table row
          if (t.startsWith('|') && t.endsWith('|') && t.length > 2) {
            flushList(`list-${bIdx}-${lIdx}`);
            tableLines.push(t);
            return;
          }
          flushTable(`tbl-${bIdx}-${lIdx}`);

          // Horizontal divider --- or ***
          if (/^(?:---|\*\*\*|___)\s*$/.test(t)) {
            flushList(`list-${bIdx}-${lIdx}`);
            elements.push(
              <hr
                key={`hr-${bIdx}-${lIdx}`}
                className="my-4 border-0 border-t border-[var(--border-subtle)]"
              />
            );
            return;
          }

          // Standalone block image ![alt](src) — O(1) linear slice handles arbitrarily long data:image/... base64 URIs & URLs with parens!
          if (t.startsWith('![') && t.endsWith(')')) {
            const closeBracket = t.indexOf('](');
            if (closeBracket !== -1) {
              flushList(`list-${bIdx}-${lIdx}`);
              const alt = t.slice(2, closeBracket).trim();
              const src = t.slice(closeBracket + 2, -1).trim();
              if (src) {
                elements.push(
                  <figure key={`img-${bIdx}-${lIdx}`} className="my-3.5">
                    <img
                      src={src}
                      alt={alt || '示意图'}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="mx-auto max-w-full rounded-xl object-contain"
                    />
                    {alt && alt !== '示意图' && (
                      <figcaption className="mt-1.5 text-[12px] text-[var(--text-muted)]">
                        {alt}
                      </figcaption>
                    )}
                  </figure>
                );
                return;
              }
            }
          }

          // Headings # through ######
          const headingMatch = t.match(/^(#{1,6})\s+(.*)$/);
          if (headingMatch) {
            flushList(`list-${bIdx}-${lIdx}`);
            const level = headingMatch[1].length;
            const textBody = headingMatch[2];
            const sizeClass =
              level === 1
                ? 'text-[20px] leading-7 font-semibold'
                : level === 2
                  ? 'text-[18px] leading-6 font-semibold'
                  : level === 3
                    ? 'text-[16px] font-semibold'
                    : 'text-[15px] font-semibold';
            elements.push(
              <h3
                key={`h-${bIdx}-${lIdx}`}
                className={`${sizeClass} tracking-tight text-[var(--text-primary)]`}
              >
                {renderInlineFormatting(textBody, annotations, onSelectAnnotation)}
              </h3>
            );
            return;
          }

          // Blockquote > ...
          const quoteMatch = t.match(/^>\s?(.*)$/);
          if (quoteMatch) {
            flushList(`list-${bIdx}-${lIdx}`);
            elements.push(
              <blockquote
                key={`bq-${bIdx}-${lIdx}`}
                className="pl-3.5 py-0.5 border-l-2 border-[var(--border-strong)] text-[var(--text-secondary)]"
              >
                {renderInlineFormatting(quoteMatch[1], annotations, onSelectAnnotation)}
              </blockquote>
            );
            return;
          }

          // Unordered bullet list
          const bulletMatch = t.match(/^[-*]\s+(.*)$/);
          if (bulletMatch) {
            if (listItems.length > 0 && listItems[0].ordered) {
              flushList(`list-${bIdx}-${lIdx}`);
            }
            listItems.push({ ordered: false, text: bulletMatch[1] });
            return;
          }

          // Ordered list
          const orderedMatch = t.match(/^(\d+)\.\s+(.*)$/);
          if (orderedMatch) {
            if (listItems.length > 0 && !listItems[0].ordered) {
              flushList(`list-${bIdx}-${lIdx}`);
            }
            listItems.push({
              ordered: true,
              text: orderedMatch[2],
              start: Number(orderedMatch[1]),
            });
            return;
          }

          flushList(`list-${bIdx}-${lIdx}`);
          elements.push(
            <p key={`p-${bIdx}-${lIdx}`}>
              {renderInlineFormatting(t, annotations, onSelectAnnotation)}
            </p>
          );
        });

        flushList(`list-final-${bIdx}`);
        flushTable(`tbl-final-${bIdx}`);
        return <React.Fragment key={`seg-${bIdx}`}>{elements}</React.Fragment>;
      })}
    </div>
  );
}
