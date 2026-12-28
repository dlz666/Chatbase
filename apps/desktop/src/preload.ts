import type { UpdateState } from '../../../shared/updates';
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('chatbaseDesktop', {
  updates: {
    get: (): Promise<UpdateState> => ipcRenderer.invoke('updates:get'),
    run: (action: 'check' | 'install'): Promise<void> => ipcRenderer.invoke('updates:run', action),
    subscribe(callback: (state: UpdateState) => void) {
      const listener = (_: unknown, state: UpdateState) => callback(state);
      ipcRenderer.on('updates:state', listener);
      return () => ipcRenderer.off('updates:state', listener);
    },
  },
  terminal: {
    start: (cols: number, rows: number): Promise<string> => ipcRenderer.invoke('pty:start', cols, rows),
    write: (input: string) => ipcRenderer.send('pty:write', input),
    resize: (cols: number, rows: number) => ipcRenderer.send('pty:resize', cols, rows),
    subscribe(data: (text: string) => void, exit: (code: number) => void) {
      const onData = (_: unknown, text: string) => data(text);
      const onExit = (_: unknown, code: number) => exit(code);
      ipcRenderer.on('pty:data', onData);
      ipcRenderer.on('pty:exit', onExit);
      return () => {
        ipcRenderer.off('pty:data', onData);
        ipcRenderer.off('pty:exit', onExit);
      };
    },
  },
  isDesktop: true as const,
  platform: process.platform,
  serverOrigin: ipcRenderer.sendSync('chatbase:get-server-origin') as string,
  setTheme: (theme: 'dark' | 'light') => ipcRenderer.send('chatbase:set-theme', theme),
  pickDirectory: (defaultPath?: string, purpose?: 'course') => ipcRenderer.invoke('chatbase:pick-directory', defaultPath, purpose) as Promise<string | null>,
  openExternal: (url: string) => ipcRenderer.send('chatbase:open-external', url),
});
