import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('chatbaseDesktop', {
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
