import React, { useState } from 'react';
import { Check, Copy, Terminal, X } from 'lucide-react';
import type { McpToolSchema } from '../types/study';

declare const __MCP_TOOLS__: McpToolSchema[];
declare const __MCP_PATH__: string;

export function McpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: { chatbase: { command: 'node', args: [__MCP_PATH__] } },
    },
    null,
    2
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[620px] rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Terminal className="w-4 h-4 text-teal-500" />
            <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
              Pi 本地接入配置 · Chatbase MCP Server
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            采用<strong>零内置敏感提示词</strong>设计：你只需使用自己的账号通过{' '}
            <code className="px-1.5 py-0.5 rounded bg-[var(--bg-hover)] font-mono-num">
              pi /login
            </code>{' '}
            正常登录原生 Pi，挂载下方标准 MCP
            服务即可。所有工具仅暴露客观数据结构与用途说明，不注入任何人设覆写指令。
          </p>

          {/* Config snippet */}
          <div className="rounded-xl bg-[#0c0d0e] border border-white/10 overflow-hidden">
            <div className="px-3.5 py-2 border-b border-white/10 flex items-center justify-between text-[11px] text-zinc-400">
              <span className="font-mono-num">mcp.json</span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(mcpConfigJson);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="inline-flex items-center gap-1 hover:text-zinc-200 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-teal-400" />
                    <span className="text-teal-400">已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>复制配置</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-3.5 text-xs font-mono-num text-zinc-300 overflow-x-auto leading-relaxed">
              {mcpConfigJson}
            </pre>
          </div>

          {/* Tools list */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-muted)]">
              暴露的原子工具列表 ({__MCP_TOOLS__.length})
            </div>

            <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
              {__MCP_TOOLS__.map((tool) => (
                <div key={tool.name} className="px-3.5 py-2.5 space-y-1">
                  <div className="text-xs font-mono-num font-medium text-teal-500">
                    {tool.signature}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">{tool.description}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
