export const modelPickerProviders = ['chatgpt-web', 'gemini-web', 'claude-web'] as const;
export const webProviders = [...modelPickerProviders, 'deepseek-web', 'doubao-web', 'qianwen-web'] as const;
export type Provider = typeof webProviders[number];

export const conversationPrefix = {
  'chatgpt-web': 'https://chatgpt.com/c/',
  'gemini-web': 'https://gemini.google.com/app/',
  'claude-web': 'https://claude.ai/chat/',
  'deepseek-web': 'https://chat.deepseek.com/a/chat/s/',
  'doubao-web': 'https://www.doubao.com/chat/',
  'qianwen-web': 'https://www.qianwen.com/chat/',
} as const;

export const MAX_MATERIAL_BYTES = 20 * 1024 * 1024;
export const MAX_MATERIALS = 5;

export interface CourseMaterial {
  id: string;
  courseId: string | null;
  name: string;
  size: number;
  folderId?: string;
  path?: string;
}

export type CourseFolder = { id: string; path: string };
export type CourseListing = {
  entries: ({ type: 'directory'; path: string } | { type: 'file'; path: string; file: CourseMaterial })[];
  nextOffset: number | null;
  skipped: number;
};

export interface Attachment {
  name: string;
  type: string;
  base64: string;
}

export interface ModelOption {
  id: string;
  label: string;
  description?: string;
}

export interface Dispatch {
  provider: Provider;
  model?: string;
  thinkingLevel?: string;
  remoteId?: string;
  temporary?: boolean;
  text: string;
  markdownAttachment?: string;
  attachments?: Attachment[];
}

export interface Widget {
  id: string;
  kind: 'svg' | 'sandbox_html';
  source: string;
  heading: string;
  caption: string;
  sourceLabel: string;
}

// One entry per original card row. No provider markup or scripts are executed.
export interface SampledFigure {
  anchor: string;
  rows: string[];
  prefixes?: string[];
  initial: number;
  frames: { value: number; cells: string[] }[];
}

// Older saved diagrams used a simplified layout tree.
export interface DiagramNode {
  kind: string;
  text?: string;
  label?: string;
  role?: string;
  value?: string;
  checked?: boolean;
  disabled?: boolean;
  children?: DiagramNode[];
  options?: { label: string; selected?: boolean; disabled?: boolean }[];
  columns?: number;
  span?: number;
  grow?: number;
  width?: number;
  gap?: number;
  pad?: number;
  center?: boolean;
  border?: boolean;
  background?: string;
  color?: string;
  selected?: boolean;
  range?: [number, number, number];
  display?: 'grid' | 'flex' | 'inline' | 'block' | 'table' | 'table-row' | 'table-cell';
  direction?: 'row' | 'column';
  wrap?: boolean;
  widthPx?: number;
  heightPx?: number;
  media?: string;
}

export interface Diagram {
  anchor: string;
  layout: DiagramNode;
  staticControls?: boolean;
}

// Only a visual block, rebuilt from inert markup and computed styles. The
// searchable Markdown remains the fallback for edits or unavailable resources.
export interface StaticFigure {
  anchor: string;
  offset?: number;
  html: string;
  width: number;
  height: number;
  staticControls: boolean;
}

export type Figure = SampledFigure | Diagram | StaticFigure;

export interface Answer {
  figures?: Figure[];
  staticCards?: number;
  content: string;
  model?: string;
  remoteId?: string;
  widget?: Widget;
}

export interface HistoryCatalog {
  items: HistoryItem[];
  projects: { id: string; title: string; empty?: boolean }[];
  incomplete?: boolean;
}

export interface HistoryItem {
  pinned?: boolean;
  projectId?: string;
  localOnly?: boolean;
  remoteId: string;
  title: string;
  open: boolean;
  threadId?: string;
  autoSync?: boolean;
}

export interface HistorySnapshot {
  // A complete re-read used to check whether an older import only captured a middle window.
  full?: boolean;
  remoteId: string;
  title: string;
  // One stable key per completed exchange. Only send bodies after the saved prefix.
  keys: string[];
  turns: { question: string; answer: Answer }[];
}

export interface ModelListResult {
  provider: Provider;
  current?: string;
  currentThinkingLevel?: string;
  models: ModelOption[];
  thinkingLevels?: ModelOption[];
}
