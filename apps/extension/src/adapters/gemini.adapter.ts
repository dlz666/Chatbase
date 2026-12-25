import { adapter } from './dom';

export default adapter({
  editor:
    'rich-textarea .ql-editor,.ql-editor[contenteditable=true],div[contenteditable=true][role=textbox]',
  send: 'button.send-button:not(.stop),.send-button.submit button,.send-button-container button:not(.stop),button[aria-label="发送"],button[aria-label="发送消息"],button[aria-label="Send message" i],button[aria-label="Send" i]',
  stop: 'button.send-button.stop,.send-button.stop button,button.stop,.send-button-container.stop button,button[aria-label*="停止"],button[aria-label*="Stop" i]',
  user: 'user-query,.user-query-container',
  answer: 'model-response,.model-response-container',
  body: 'message-content .markdown,message-content,.model-response-text',
  turnDone:
    'message-actions,copy-button,button[aria-label*="复制"],button[aria-label*="Copy" i]',
  login: 'a[href*="accounts.google.com/ServiceLogin"]',
  newChat:
    '[data-test-id="new-chat-button"],a[href$="/app"],button[aria-label*="发起新对话"],a[aria-label*="发起新对话"],button[aria-label*="New chat" i],a[aria-label*="New chat" i]',
  temporary: 'button[aria-label*="Temporary chat" i],button[aria-label*="临时对话"]',
  temporaryActive:
    'button[aria-label*="Temporary" i][aria-pressed="true"],button[aria-label*="关闭临时"]',
  session: /\/app\/([\w-]+)/,
  file: 'input[type=file]:not([accept^="image/"])',
  clearDraftOnConflict: true,
  modelPicker: {
    triggers: [
      '[data-test-id="bard-mode-menu-button"]',
      'bard-mode-switcher button',
      'button[data-test-id*="mode-switcher"]',
      '[data-test-id="logo-pill-label-container"] button',
      '.input-area-switch-label button',
      'button.input-area-switch',
    ],
    fallbackTriggers: [
      'input-area-v2 button[aria-haspopup="menu"]',
      '.input-area-container button[aria-haspopup="menu"]',
      'bard-mode-switcher [role="button"]',
      'header button[aria-haspopup="menu"]',
    ],
    triggerTextRegex: /gemini|flash|pro|thinking|fast|ultra|deep|neon|helium|carbon|auto|2\.\d|3\.\d|快速|思考|推理|深度|自动/i,
    menu: 'gem-menu[data-visible="true"],.cdk-overlay-pane .mat-mdc-menu-panel,.cdk-overlay-pane [role="menu"],.mat-mdc-menu-panel,[role="menu"],[role="listbox"]',
    item: 'gem-menu-item,button.mat-mdc-menu-item,[role="menuitem"],[role="menuitemradio"],[role="option"]',
    thinkingTrigger: /思考等级|thinking\s*level|reasoning\s*(level|effort)|推理等级/i,
  },
});
