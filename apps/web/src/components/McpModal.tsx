import { useState } from 'react';
import { Check, RefreshCw, Terminal, Trash2, X } from 'lucide-react';
import type { PiMcpStatusInfo, OrganizationPlan } from '../../../../shared/pi';
import { api } from '../api';
import type { McpToolSchema } from '../types/study';
import { CopyButton } from './ui';

declare const __MCP_TOOLS__: McpToolSchema[];
declare const __MCP_PATH__: string;

export function McpModal({
  open,
  onClose,
  mcpStatus,
  plans, review,
}: {
  open: boolean;
  onClose: () => void;
  mcpStatus?: PiMcpStatusInfo;
  plans?: OrganizationPlan[];
  review: (id: string, operation: 'apply' | 'undo' | 'dismiss') => void;
}) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  if (!open) return null;
  const scriptPath = mcpStatus?.mcpScriptPath ?? __MCP_PATH__;
  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        chatbase: {
          command: 'node',
          args: [scriptPath],
          exposure: 'direct',
        },
      },
    },
    null,
    2
  );

  const handleInstall = async () => {
    setBusy(true);
    setFeedback('');
    try {
      await api('pi_mcp_install', { exposure: 'direct' });
      setFeedback('已写入本机 Pi 全局 mcp.json（direct 直连模式），重新启动终端中的 Pi 后生效。');
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : '注册失败');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    setBusy(true);
    setFeedback('');
    try {
      await api('pi_mcp_remove');
      setFeedback('已从 ~/.pi/agent/mcp.json 移除 chatbase 服务。');
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : '移除失败');
    } finally {
      setBusy(false);
    }
  };

  const connected = !!mcpStatus?.registered && !!mcpStatus.upToDate && !!mcpStatus.enabled;

  return (
    <div onClick={onClose} className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[660px] rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Terminal className="w-4 h-4 text-teal-400" />
            <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">Pi 知识库管理</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {plans?.map((plan) => (
            <section key={plan.id} className="bg-[var(--bg-canvas)] rounded-xl p-4 border border-[var(--border-strong)] text-[13px]">
              <h4 className="font-medium">{plan.applied ? '已整理' : '整理预览'} · {plan.changes.length} 条对话</h4>
              <div className="max-h-60 overflow-y-auto my-2 divide-y divide-[var(--border-subtle)]">
                {plan.changes.map(({ threadId, before, after }) => (
                  <div key={threadId} className="py-2 break-words">
                    <p className="text-[var(--text-secondary)]">{before.path} / {before.title}</p>
                    <p><span className="text-[var(--accent-line)]">→ </span>{after.path} / {after.title}</p>
                  </div>
                ))}
              </div>
              <div className="flex justify-end gap-4 items-center">
                <button className="cursor-pointer text-[var(--text-secondary)]" onClick={() => review(plan.id, 'dismiss')}>
                  {plan.applied ? '保留改动并移除记录' : '放弃方案'}
                </button>
                <button className="rounded-full cursor-pointer bg-[var(--text-primary)] text-[var(--bg-canvas)] px-3 py-1.5"
                  onClick={() => review(plan.id, plan.applied ? 'undo' : 'apply')}>{plan.applied ? '撤销整理' : '应用全部'}</button>
              </div>
            </section>
          ))}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                <span className={`w-2 h-2 rounded-full ${connected ? 'bg-teal-400' : 'bg-amber-400'}`} />
                <span>
                  {connected
                    ? `已自动接入本机 Pi${mcpStatus?.piVersion ? ` v${mcpStatus.piVersion}` : ''}`
                    : mcpStatus?.piInstalled
                      ? '本机已安装 Pi，尚未同步最新 MCP 配置'
                      : '未检测到本机 Pi CLI'}
                </span>
              </div>
              <div className="text-[11.5px] text-[var(--text-muted)] font-mono-code truncate">
                {mcpStatus?.configPath ?? '~/.pi/agent/mcp.json'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busy}
                onClick={handleInstall}
                className="px-3 py-1.5 rounded-lg bg-[var(--text-primary)] text-[var(--bg-canvas)] text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                {connected ? <Check className="w-3.5 h-3.5" /> : <RefreshCw className="w-3.5 h-3.5" />}
                <span>{connected ? '重新同步配置' : '一键注册到 Pi'}</span>
              </button>
              {mcpStatus?.registered && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRemove}
                  className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-red-400 hover:bg-red-500/10 cursor-pointer disabled:opacity-40"
                  title="从 ~/.pi/agent/mcp.json 移除"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {feedback && (
            <div className="px-3 py-2 rounded-lg bg-teal-500/10 border border-teal-500/25 text-[12px] text-teal-300">
              {feedback}
            </div>
          )}

          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            终端中的 Pi 使用本机账号、技能和扩展。输入框里的本地 Agent 共用登录信息，关闭 MCP 和工具。
          </p>

          <div className="rounded-xl bg-[#0c0d0e] border border-white/10 overflow-hidden">
            <div className="px-3.5 py-2 border-b border-white/10 flex items-center justify-between text-[11px] text-zinc-400">
              <span className="font-mono-num">~/.pi/agent/mcp.json</span>
              <CopyButton text={mcpConfigJson} label="复制配置" className="hover:text-zinc-200" />
            </div>
            <pre className="p-3.5 text-xs font-mono-num text-zinc-300 overflow-x-auto leading-relaxed">{mcpConfigJson}</pre>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-muted)]">暴露的原子工具列表 ({__MCP_TOOLS__.length})</div>
            <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
              {__MCP_TOOLS__.map((tool) => (
                <div key={tool.name} className="px-3.5 py-2.5 space-y-1">
                  <div className="text-xs font-mono-num font-medium text-teal-400">{tool.signature}</div>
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
