import { adapter } from './dom';

export default adapter({
  editor:
    '#prompt-textarea,[data-composer-input] [contenteditable=true][role=textbox],form .ProseMirror[contenteditable=true]',
  send: 'button[data-testid="send-button"],button[data-testid="composer-send-button"],button[type=submit][aria-label="Send" i],button[aria-label*="Send prompt" i],button[aria-label="发送"],button[aria-label*="发送提示"],button[aria-label*="发送消息"]',
  stop: 'button[data-testid="stop-button"],button[data-testid*="stop"],button[aria-label*="Stop" i],button[aria-label*="停止"]',
  user: 'article[data-turn="user"],[data-testid^="conversation-turn-"]:has([data-message-author-role="user"]),[data-user-message-bubble],[data-message-author-role="user"]',
  answer:
    'article[data-turn="assistant"],[data-testid^="conversation-turn-"]:has([data-message-author-role="assistant"]),[data-chatgpt-assistant-response],[data-message-author-role="assistant"]',
  body: '[data-message-author-role="assistant"] .markdown,[data-response-body],.markdown',
  turnDone:
    'button[data-testid="copy-turn-action-button"],button[data-testid="good-response-turn-action-button"]',
  login: '[data-testid="login-button"],a[href*="/auth/login"]',
  newChat:
    '[data-testid="create-new-chat-button"],a[data-testid="create-new-chat-button"],button[aria-label*="New chat" i],a[aria-label*="New chat" i],button[aria-label*="新聊天"],a[aria-label*="新聊天"],a[href="/"]',
  temporary:
    'button[data-testid*="temporary"],button[aria-label*="Temporary chat" i],button[aria-label*="临时聊天"]',
  temporaryActive:
    '[data-testid*="temporary"][aria-pressed="true"],button[aria-label*="Temporary chat" i][aria-pressed=true],button[aria-label*="Turn off temporary" i],button[aria-label*="关闭临时"]',
  session: /\/c\/([\w-]+)/,
  file: 'input[type=file]:not([accept^="image/"])',
});
