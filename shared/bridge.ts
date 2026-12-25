export type Provider = 'chatgpt-web' | 'gemini-web' | 'claude-web';
export interface Dispatch {
  provider: Provider;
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
  remoteId?: string;
  widget?: Widget;
}
