import { adapter } from './dom';

// These sites use the account's current model and reasoning settings.
const common = {
  file: 'input[type=file]:not([accept^="image/"])',
  temporary: '[data-testid="temporary-chat"]',
  temporaryActive: '[data-testid="temporary-chat"][aria-pressed=true]',
  login: 'form[action*="login"] input, [role=dialog] input[type=tel], [role=dialog] input[type=password]',
  stop: 'button[aria-label*="停止生成"], button[aria-label*="停止回答"], button[aria-label*="Stop generating" i]',
  turnDone: 'button[aria-label*="复制"], [data-testid*="copy_message"], [aria-label*="Copy" i]',
  // Streaming content, footers and the composer use repeated data-testid attributes.
  repeatedTestIds: true,
};

export const deepseek = adapter({
  ...common,
  editor: 'textarea#chat-input,textarea.ds-scroll-area,textarea[placeholder*="DeepSeek" i],textarea[placeholder*="发送消息"]',
  send: '[role=button][aria-label="发送"],[role=button][aria-label="Send" i],button[type=submit],[data-testid="send-button"]',
  enterToSend: true,
  stop: common.stop + ',[role=button][aria-label*="停止"],[role=button][aria-label*="Stop" i]',
  user: '.ds-message:not(:has(.ds-markdown)):not(:has(.ds-think-content)),[data-role="user"]',
  answer: '.ds-message:has(.ds-markdown),[data-role="assistant"]',
  body: '.ds-markdown:not(.ds-think-content *),.ds-markdown--block',
  newChat: 'a[href="/"],[aria-label="开启新对话"],[data-testid="new-chat"]',
  session: /^\/a\/chat\/s\/([\w-]+)\/?$/,
});

export const doubao = adapter({
  ...common,
  editor: '[data-testid="chat_input_input"] [contenteditable=true],textarea[data-testid="chat_input_input"],textarea.semi-input-textarea',
  send: '#flow-end-msg-send,[data-testid="chat_input_send_button"],button[data-chat-action=send]',
  stop: common.stop + ',[data-testid="chat_input_stop_button"],[data-chat-action=stop],#flow-end-msg-stop',
  user: '[data-testid="send_message"],[data-message-role="user"]',
  answer: '[data-testid="receive_message"],[data-message-role="assistant"],[data-testid="message_content"]:has([class*="flow-markdown-body"])',
  body: '[class*="flow-markdown-body"],[class*="markdown-body"],[data-testid="message_text_content"]',
  newChat: '[data-testid="create_conversation_button"],a[href="/chat/"]',
  session: /^\/chat\/(?!new\/?$)([\w-]+)\/?$/,
});

export const qianwen = adapter({
  ...common,
  editor: '[data-slate-editor=true][contenteditable=true],[role=textbox][contenteditable=true][data-placeholder*="千问"],textarea[placeholder*="千问"]',
  send: 'button[data-session-switch-target="send-query"],button[aria-label="发送消息"],button[aria-label="发送"]',
  stop: common.stop + ',[data-session-switch-target=stop-query],button[aria-label="停止"]',
  user: '[data-role="user"],[data-role="user-message"],[data-message-role=user],[data-testid="user-message"],[class*="questionItem"]',
  answer: '[data-role="assistant"],[data-message-role="assistant"],[data-role="assistant-message"],[data-testid="assistant-message"],[data-role="answer"],[class*="answerItem"],[class*="answer-content"],.qwen-markdown,.markdown-body',
  body: '.qwen-markdown,.markdown-body,[class*="markdown-body"],[class*="markdownParagraph"],[data-role="markdown"]',
  newChat: '[data-testid="new-chat"],[data-session-switch-target="new-chat"],a[href="/"]',
  session: /^\/chat\/([\w-]+)\/?$/,
});
