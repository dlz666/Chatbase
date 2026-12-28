export type UpdateState = {
  current: string;
  latest?: string;
  available?: boolean;
  phase: 'idle' | 'checking' | 'checked' | 'downloading' | 'installing' | 'error';
  progress?: number;
  message?: string;
  installed: boolean;
  supported: boolean;
};
