export type Provider = 'chatgpt-web' | 'gemini-web' | 'claude-web';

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
export interface Figure {
  anchor: string;
  rows: string[];
  prefixes?: string[];
  initial: number;
  frames: { value: number; cells: string[] }[];
}

export interface Answer {
  figures?: Figure[];
  content: string;
  model?: string;
  remoteId?: string;
  widget?: Widget;
}

export interface ModelListResult {
  provider: Provider;
  current?: string;
  currentThinkingLevel?: string;
  models: ModelOption[];
  thinkingLevels?: ModelOption[];
}
