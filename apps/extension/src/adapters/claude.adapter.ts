import { adapter } from './dom';

export default adapter({
  editor: 'div.ProseMirror[contenteditable=true],[data-testid="chat-input"][contenteditable=true]',
  send: 'button[data-testid="send-button"],button[aria-label="Send message"],button[aria-label="发送消息"]',
  stop: 'button[aria-label="Stop response"],button[aria-label="停止回复"],[data-testid="stop-button"]',
  user: '[data-testid="user-message"]',
  answer: '[data-is-streaming],.font-claude-response',
  body: '.standard-markdown',
  turnDone: 'button[aria-label*="Copy" i],button[aria-label*="复制"]',
  login: 'a[href="/login"],input[type=email]',
  newChat: 'a[href="/new"]',
  temporary: 'button[aria-label*="incognito" i],button[aria-label*="隐身"]',
  temporaryActive:
    'button[aria-label*="incognito" i][aria-pressed=true],button[aria-label*="Exit incognito" i],button[aria-label*="退出隐身"]',
  session: /^\/chat\/([\w-]+)/,
  file: 'input[type=file]:not([accept^="image/"])',
  modelPicker: {
    triggers: [
      'button[data-testid="model-selector-dropdown"]',
      '[data-testid="model-selector-dropdown"]',
    ],
    fallbackTriggers: [
      'form button[aria-haspopup="menu"]',
      'fieldset button[aria-haspopup="menu"]',
      'main button[aria-haspopup="menu"]',
    ],
    triggerTextRegex: /claude|sonnet|opus|haiku/i,
    menu: '[data-radix-popper-content-wrapper] [role="menu"],[role="menu"],[role="listbox"]',
    item: '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="option"]',
    subMenuTriggers: /more models|更多模型/i,
  },
});
