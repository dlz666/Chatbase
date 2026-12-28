import { createContext, useContext, useEffect, useLayoutEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { WebProviderId } from './components/ModelSelector';

export type SettingsPage = 'general' | 'chat' | 'library' | 'bridge' | 'pi' | 'keys';

export const options = {
  theme: ['dark', 'light', 'system'],
  fontSize: [16, 14, 18, 20],
  chatWidth: [768, 920, 1120],
  defaultProvider: ['chatgpt-web', 'gemini-web', 'claude-web'] satisfies WebProviderId[],
  sendKey: ['enter', 'ctrl'],
  autoScroll: [true, false],
  temporary: [false, true],
  terminalFont: [14, 12, 16, 18, 20],
} as const;
type Preferences = { [K in keyof typeof options]: typeof options[K][number] };

function readSettings(): Preferences {
  return Object.fromEntries(Object.entries(options).map(([name, choices]) => {
    const saved = localStorage.getItem('chatbase-' + name);
    return [name, choices.find((item) => String(item) === saved) ?? choices[0]];
  })) as Preferences;
}

function usePreferenceState() {
  const [prefs, setPrefs] = useState(readSettings);
  const [settings, openSettings] = useState<SettingsPage | null>(null);
  const [media] = useState(() => window.matchMedia('(prefers-color-scheme: dark)'));
  const [systemDark, setSystemDark] = useState(media.matches);
  const darkMode = prefs.theme === 'system' ? systemDark : prefs.theme === 'dark';

  useEffect(() => {
    const update = () => setSystemDark(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [media]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', darkMode);
    root.style.colorScheme = darkMode ? 'dark' : 'light';
    window.chatbaseDesktop?.setTheme(darkMode ? 'dark' : 'light');
  }, [darkMode]);
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--chat-font', prefs.fontSize + 'px');
    document.documentElement.style.setProperty('--chat-width', prefs.chatWidth + 'px');
  }, [prefs.fontSize, prefs.chatWidth]);

  function update<K extends keyof Preferences>(name: K, value: Preferences[K]) {
    localStorage.setItem('chatbase-' + name, String(value));
    setPrefs((prev) => ({ ...prev, [name]: value }));
  }
  function isSendKey(e: KeyboardEvent) {
    return e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.nativeEvent.isComposing &&
      e.keyCode !== 229 && (prefs.sendKey === 'enter' || e.ctrlKey || e.metaKey);
  }
  return { prefs, update, darkMode, settings, openSettings, isSendKey };
}

const PreferencesContext = createContext<ReturnType<typeof usePreferenceState> | null>(null);
export function PreferencesProvider({ children }: { children: ReactNode }) {
  return <PreferencesContext.Provider value={usePreferenceState()}>{children}</PreferencesContext.Provider>;
}
export function usePreferences() {
  return useContext(PreferencesContext)!;
}
