export type AIProviderId = import('../../../../shared/bridge.ts').Provider | 'merged';

export type VisualWidgetData =
  | (import('../../../../shared/bridge.ts').Widget & { type?: never })
  | { id: string; kind?: never; type: string; heading: string; caption: string; sourceLabel: string };

export interface SideChatTurn {
  id: string;
  role: 'user' | 'assistant';
  provider?: AIProviderId;
  model?: string;
  content: string;
  quote?: { messageId: string; text: string };
  timestamp?: string;
}

export interface InlineAnnotation {
  id: string;
  anchorText: string;
  note: string;
  sideChatTurns?: SideChatTurn[];
}

export interface MessageNode {
  id: string;
  role: 'user' | 'assistant';
  provider?: AIProviderId;
  model?: string;
  rawContent: string;
  attachmentNames?: string[];
  editedContent: string | null;
  editSummary?: string;
  includedInContext: boolean;
  fromSideChat?: boolean;
  sideGroupId?: string;
  timestamp: string;
  visualWidget?: VisualWidgetData;
  figureSetId?: string | null;
  annotations?: InlineAnnotation[];
}

export type SyncStrategy = 'clean' | 'implicit_patch' | 'clean_reseed';
export type TimeBucket = '今天' | '昨天' | '本周早些时候';

export interface ConversationThread {
  id: string;
  /** Immediate parent (course, chapter or section), null for unfiled chats. */
  parentId: string | null;
  courseId: string | null;
  sectionId: string | null;
  title: string;
  pinned?: boolean;
  timeBucket: TimeBucket;
  updatedAt: string;
  syncStrategy: SyncStrategy;
  remoteSessionLabel?: string;
  hasChatGPTSession?: boolean;
  originals?: { provider: import('../../../../shared/bridge.ts').Provider; url: string }[];
  messages: MessageNode[];
  sideChatMessages?: SideChatTurn[];
}

export interface SectionNode {
  id: string;
  code: string;
  title: string;
  description: string;
  pinned?: boolean;
}

export interface ChapterNode {
  id: string;
  code: string;
  title: string;
  sections: SectionNode[];
}

export interface CourseNode {
  folder?: import('../../../../shared/bridge.ts').CourseFolder;
  id: string;
  title: string;
  subtitle: string;
  chapters: ChapterNode[];
}

export interface McpToolSchema {
  name: string;
  signature: string;
  description: string;
}

export const PROVIDER_META: Record<
  AIProviderId,
  { label: string; shortLabel: string; modeTag: string }
> = {
  'chatgpt-web': { label: 'ChatGPT Web', shortLabel: 'ChatGPT', modeTag: '网页桥接 · 原生交互示意图' },
  'gemini-web': { label: 'Gemini Web', shortLabel: 'Gemini', modeTag: '网页桥接 · 长推导与交叉核验' },
  'claude-web': { label: 'Claude Web', shortLabel: 'Claude', modeTag: '网页桥接 · 结构化精炼表达' },
  'deepseek-web': { label: 'DeepSeek Web', shortLabel: 'DeepSeek', modeTag: '网页桥接 · DeepSeek' },
  'doubao-web': { label: '豆包 Web', shortLabel: '豆包', modeTag: '网页桥接 · 豆包' },
  'qianwen-web': { label: '千问 Web', shortLabel: '千问', modeTag: '网页桥接 · 千问' },
  merged: { label: '多模型融合定稿', shortLabel: '融合定稿', modeTag: 'ChatGPT + Gemini 择优整合' },
};
