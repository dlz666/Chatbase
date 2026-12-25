import React, { useState } from 'react';
import { ArrowUp, Folder, Layers, MessageSquare } from 'lucide-react';
import {
  ChapterNode,
  ConversationThread,
  CourseNode,
  PROVIDER_META,
  SectionNode,
} from '../types/study';
import { ProviderGlyph } from './Icons';
import {
  ModelSelector,
  SelectedModelsMap,
  SelectedThinkingLevelsMap,
  SyncedModelsMap,
  WebProviderId,
} from './ModelSelector';

interface SectionHubViewProps {
  course: CourseNode;
  chapter: ChapterNode;
  section: SectionNode;
  threads: ConversationThread[];
  selectedModels: SelectedModelsMap;
  selectedThinkingLevels: SelectedThinkingLevelsMap;
  syncedModels: SyncedModelsMap;
  syncingModelProvider: WebProviderId | null;
  modelSyncErrors: Partial<Record<WebProviderId, string>>;
  onSelectModel: (provider: WebProviderId, model?: string) => void;
  onSelectThinkingLevel: (provider: WebProviderId, level?: string) => void;
  onSyncModels: (provider: WebProviderId) => Promise<void>;
  onSelectThread: (threadId: string) => void;
  onCreateThreadWithMessage: (params: {
    sectionId: string;
    provider: WebProviderId;
    model?: string;
    thinkingLevel?: string;
    prompt: string;
  }) => void;
}

export function SectionHubView({
  course,
  chapter,
  section,
  threads,
  selectedModels,
  selectedThinkingLevels,
  syncedModels,
  syncingModelProvider,
  modelSyncErrors,
  onSelectModel,
  onSelectThinkingLevel,
  onSyncModels,
  onSelectThread,
  onCreateThreadWithMessage,
}: SectionHubViewProps) {
  const [provider, setProvider] = useState<WebProviderId>('chatgpt-web');
  const [prompt, setPrompt] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    onCreateThreadWithMessage({
      sectionId: section.id,
      provider,
      model: selectedModels[provider],
      thinkingLevel: selectedThinkingLevels[provider],
      prompt: prompt.trim(),
    });
    setPrompt('');
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-12">
      <div className="max-w-[720px] mx-auto space-y-8">
        {/* Clean ChatGPT Project-style Folder Header */}
        <div className="space-y-2.5">
          <div className="text-[13px] text-[var(--text-muted)]">
            {course.title} / {chapter.code} {chapter.title}
          </div>

          <div className="flex items-center gap-3">
            <Folder className="w-6 h-6 text-[var(--text-secondary)] stroke-[1.6]" />
            <h1 className="text-[24px] font-semibold tracking-tight text-[var(--text-primary)]">
              {section.code} {section.title}
            </h1>
          </div>

          <p className="text-[14.5px] leading-relaxed text-[var(--text-secondary)]">
            {section.description}
          </p>
        </div>

        {/* Clean Composer without any tag selectors */}
        <form
          onSubmit={handleSubmit}
          className="rounded-3xl bg-[var(--bg-composer)] border border-[var(--border-subtle)] focus-within:border-[var(--border-strong)] p-3.5 transition-colors"
        >
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder={`在「${section.code} ${section.title}」下新建对话...`}
            className="w-full resize-none bg-transparent text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none px-1.5 py-1"
          />

          <div className="pt-2 px-1 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1">
              {(
                ['chatgpt-web', 'gemini-web', 'claude-web'] as WebProviderId[]
              ).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setProvider(id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12.5px] transition-colors cursor-pointer ${
                    provider === id
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium border border-[var(--border-strong)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <ProviderGlyph provider={id} className="w-3.5 h-3.5" />
                  {PROVIDER_META[id].shortLabel}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 ml-auto shrink-0">
              <ModelSelector
                provider={provider}
                placement="down"
                align="right"
                value={selectedModels[provider]}
                thinkingLevel={selectedThinkingLevels[provider]}
                synced={syncedModels[provider]}
                syncing={syncingModelProvider === provider}
                syncError={modelSyncErrors[provider]}
                onChange={(m) => onSelectModel(provider, m)}
                onChangeThinkingLevel={(l) => onSelectThinkingLevel(provider, l)}
                onSync={onSyncModels}
              />

              <button
                type="submit"
                disabled={!prompt.trim()}
                className="w-8 h-8 rounded-full bg-[var(--text-primary)] text-[var(--bg-canvas)] disabled:opacity-30 flex items-center justify-center transition-opacity cursor-pointer"
                title="新建对话并发送"
              >
                <ArrowUp className="w-4 h-4 stroke-[2.2]" />
              </button>
            </div>
          </div>
        </form>

        {/* Clean List of Multiple Conversations in this Section (no tags) */}
        <div className="space-y-2.5">
          <div className="px-1 text-[13px] font-medium text-[var(--text-muted)]">
            本节对话 ({threads.length})
          </div>

          {threads.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-strong)] p-8 text-center space-y-1">
              <div className="text-[14px] text-[var(--text-secondary)]">
                本小节暂无对话
              </div>
              <div className="text-[13px] text-[var(--text-muted)]">
                在上方输入框提问即可开启本节下的第一条对话。
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
              {threads.map((th) => {
                const providers = Array.from(
                  new Set(
                    th.messages
                      .filter((m) => m.role === 'assistant' && m.provider)
                      .map((m) => m.provider!)
                  )
                );
                const hasVisual = th.messages.some((m) => !!m.visualWidget);
                const editedCount = th.messages.filter(
                  (m) => m.editedContent !== null
                ).length;

                return (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => onSelectThread(th.id)}
                    className="w-full px-4 py-3.5 text-left hover:bg-[var(--bg-hover)] transition-colors flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="text-[15px] font-normal text-[var(--text-primary)] truncate">
                        {th.title}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[12.5px] text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <MessageSquare className="w-3.5 h-3.5" />
                          {th.messages.length} 条消息
                        </span>

                        {providers.map((p) => (
                          <span key={p} className="inline-flex items-center gap-1">
                            <ProviderGlyph provider={p} className="w-3 h-3" />
                            {PROVIDER_META[p].shortLabel}
                          </span>
                        ))}

                        {hasVisual && (
                          <span className="inline-flex items-center gap-1 text-teal-400">
                            <Layers className="w-3.5 h-3.5" />
                            交互示意图
                          </span>
                        )}

                        {editedCount > 0 && <span>已修订 {editedCount} 处</span>}
                      </div>
                    </div>

                    <span className="text-[12.5px] text-[var(--text-muted)] shrink-0">
                      {th.updatedAt}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
