import chatgpt from './adapters/chatgpt.adapter';
import gemini from './adapters/gemini.adapter';
import claude from './adapters/claude.adapter';
import type { Dispatch, Widget } from '../../../shared/bridge';

declare global {
  interface Window {
    __CHATBASE_CS_CLEANUP__?: () => void;
  }
}

// Prevent duplicate listener registration if executeScript re-runs in the same isolated world
if (typeof window.__CHATBASE_CS_CLEANUP__ === 'function') {
  try {
    window.__CHATBASE_CS_CLEANUP__();
  } catch {
    // ignore
  }
}

const site =
  location.hostname === 'chatgpt.com'
    ? chatgpt
    : location.hostname === 'claude.ai'
      ? claude
      : gemini;

let busy = false;

const onConnect = (port: chrome.runtime.Port) => {
  if (port.name !== 'chatbase-keepalive') return;
  port.onMessage.addListener((msg) => {
    if (msg?.type === 'PING') port.postMessage({ type: 'PONG', busy });
  });
};

const onMessage = (
  job: Dispatch & { id: string; type: string },
  _: chrome.runtime.MessageSender,
  reply: (response?: unknown) => void
) => {
  if (job.provider !== location.hostname.split('.')[0] + '-web') return;

  if (job.type === 'READY') {
    reply({
      state: busy ? 'STREAMING' : site.checkReadyState(),
      remoteId: site.remoteId(),
      hasAnswers: site.hasAnswers(),
      draft: site.draftState(job.text),
      temporary: site.temporary(),
    });
    return;
  }

  if (job.type === 'TRY_SPA_NEW_CHAT') {
    if (busy) {
      reply({ ok: false });
      return;
    }
    site
      .trySpaNewChat(1600)
      .then((ok) => reply({ ok }))
      .catch(() => reply({ ok: false }));
    return true;
  }

  if (job.type === 'CAPTURE' && !busy && job.remoteId) {
    busy = true;
    site
      .recapture(job.remoteId, job.text)
      .then(reply, (e) => reply({ error: e.message }))
      .finally(() => {
        busy = false;
      });
    return true;
  }
  if (job.type !== 'DISPATCH' || busy) return;
  busy = true;
  const emit = (data: object) =>
    chrome.runtime.sendMessage({ id: job.id, ...data }).catch(() => {});
  const fail = (error: string) => {
    busy = false;
    emit({ type: 'ERROR', error });
  };

  async function start() {
    if (job.remoteId && site.remoteId() !== job.remoteId) {
      throw Error('网页会话不匹配');
    }
    if (!job.remoteId) {
      await site.startNewChat(job);
    }
    let content = '',
      widget: Widget | undefined;
    await site.submitPrompt(job, () =>
      site.observeAssistantResponse(
        () => emit({ type: 'SUBMITTED' }),
        (text) => {
          content = text;
          emit({ type: 'DELTA', content });
        },
        (value) => {
          widget = value;
        },
        (remoteId, figures) => {
          busy = false;
          emit({ type: 'COMPLETE', content, widget, figures, remoteId });
        },
        fail
      )
    );
  }

  start().catch((e) => fail(e.message));
  reply({ accepted: true });
};

chrome.runtime.onConnect.addListener(onConnect);
chrome.runtime.onMessage.addListener(onMessage);

window.__CHATBASE_CS_CLEANUP__ = () => {
  chrome.runtime.onConnect.removeListener(onConnect);
  chrome.runtime.onMessage.removeListener(onMessage);
};
