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
});
