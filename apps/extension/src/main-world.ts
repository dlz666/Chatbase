// Runs in MAIN world at document_start on chatgpt.com, gemini.google.com, claude.ai.
// 1. Prevents Chromium background-tab requestAnimationFrame freeze (0 FPS) so React/ProseMirror
//    multi-turn composer submission & streaming renders never stall when Chatbase is focused.
// 2. Passively tracks active conversation HTTP streams (read-only clone, zero request mutation)
//    so mid-turn pauses for image/diagram generation never prematurely truncate capture.

declare global {
  interface Window {
    __CHATBASE_MAIN_INSTALLED__?: boolean;
  }
}

if (!window.__CHATBASE_MAIN_INSTALLED__) {
  window.__CHATBASE_MAIN_INSTALLED__ = true;

  // --- 1. Hidden-tab requestAnimationFrame fallback ---
  const nativeRAF = window.requestAnimationFrame.bind(window);
  const nativeCAF = window.cancelAnimationFrame.bind(window);
  const timerIds = new Set<number>();
  let syntheticId = 1_000_000;

  window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
    if (document.hidden) {
      const id = ++syntheticId;
      const handle = window.setTimeout(() => {
        timerIds.delete(id);
        idToHandle.delete(id);
        try {
          callback(performance.now());
        } catch (err) {
          setTimeout(() => {
            throw err;
          }, 0);
        }
      }, 16);
      // Map synthetic id via closure attribute on map
      idToHandle.set(id, handle);
      timerIds.add(id);
      return id;
    }
    return nativeRAF(callback);
  };

  const idToHandle = new Map<number, number>();
  window.cancelAnimationFrame = (id: number): void => {
    if (timerIds.has(id)) {
      timerIds.delete(id);
      const h = idToHandle.get(id);
      if (h !== undefined) {
        window.clearTimeout(h);
        idToHandle.delete(id);
      }
      return;
    }
    nativeCAF(id);
  };

  // --- 2. Passive read-only conversation stream busy tracker ---
  let activeStreams = 0;
  const syncAttr = () => {
    const el = document.documentElement;
    if (!el) return;
    el.dataset.chatbaseNetBusy = activeStreams > 0 ? '1' : '0';
    if (activeStreams > 0) {
      el.dataset.chatbaseLastNetAt = String(Date.now());
    }
  };

  const isConversationEndpoint = (url: string, method: string): boolean => {
    if (method.toUpperCase() !== 'POST') return false;
    return (
      // ChatGPT conversation SSE endpoints
      /\/backend-api\/(?:f\/)?conversation(?:\?|$|\/)/.test(url) ||
      // Gemini BardChatUi StreamGenerate endpoint
      /StreamGenerate|BardChatUi/i.test(url) ||
      // Claude completion stream endpoint
      /\/api\/organizations\/[^/]+\/chat_conversations\/[^/]+\/completion/.test(url)
    );
  };

  const beginStream = () => {
    activeStreams++;
    syncAttr();
  };
  const endStream = () => {
    activeStreams = Math.max(0, activeStreams - 1);
    syncAttr();
  };

  // Passive fetch wrapper (does NOT alter url, headers, body, or response)
  const nativeFetch = window.fetch;
  window.fetch = async function (...args: Parameters<typeof fetch>): Promise<Response> {
    let url = '';
    let method = 'GET';
    try {
      const input = args[0];
      const init = args[1];
      if (typeof input === 'string') {
        url = input;
      } else if (input instanceof URL) {
        url = input.href;
      } else if (input instanceof Request) {
        url = input.url;
        method = input.method || method;
      }
      if (init?.method) method = init.method;
    } catch {
      // ignore
    }

    const tracked = isConversationEndpoint(url, method);
    if (tracked) beginStream();

    try {
      const response = await nativeFetch.apply(this, args);
      if (tracked) {
        try {
          const clone = response.clone();
          if (clone.body) {
            const reader = clone.body.getReader();
            (async () => {
              try {
                while (true) {
                  const { done } = await reader.read();
                  if (document.documentElement) {
                    document.documentElement.dataset.chatbaseLastNetAt = String(Date.now());
                  }
                  if (done) break;
                }
              } catch {
                // stream aborted or closed
              } finally {
                endStream();
              }
            })();
          } else {
            endStream();
          }
        } catch {
          endStream();
        }
      }
      return response;
    } catch (err) {
      if (tracked) endStream();
      throw err;
    }
  };

  // Passive XHR tracker (Gemini Web frequently uses XHR for StreamGenerate!)
  const nativeOpen = XMLHttpRequest.prototype.open;
  const nativeSend = XMLHttpRequest.prototype.send;
  const trackedXhrs = new WeakSet<XMLHttpRequest>();

  XMLHttpRequest.prototype.open = function (
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    try {
      if (isConversationEndpoint(String(url), method)) {
        trackedXhrs.add(this);
      }
    } catch {
      // ignore
    }
    // @ts-expect-error preserving native open overload args
    return nativeOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (...args: Parameters<XMLHttpRequest['send']>) {
    if (trackedXhrs.has(this)) {
      beginStream();
      const onProgress = () => {
        if (document.documentElement) {
          document.documentElement.dataset.chatbaseLastNetAt = String(Date.now());
        }
      };
      const onDone = () => {
        this.removeEventListener('progress', onProgress);
        this.removeEventListener('loadend', onDone);
        endStream();
      };
      this.addEventListener('progress', onProgress);
      this.addEventListener('loadend', onDone);
    }
    return nativeSend.apply(this, args);
  };
}

export {};
