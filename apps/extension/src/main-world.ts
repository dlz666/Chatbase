// Runs in MAIN world at document_start on supported chat pages.
// 1. Prevents Chromium background-tab requestAnimationFrame freeze (0 FPS).
// 2. Passively tracks active conversation HTTP streams (read-only clone, zero request mutation).

declare global {
  interface Window {
    __CHATBASE_MAIN_INSTALLED__?: boolean;
  }
}

if (!window.__CHATBASE_MAIN_INSTALLED__) {
  window.__CHATBASE_MAIN_INSTALLED__ = true;

  // 1. Hidden-tab requestAnimationFrame fallback
  const nativeRAF = window.requestAnimationFrame.bind(window);
  const nativeCAF = window.cancelAnimationFrame.bind(window);
  const syntheticHandles = new Map<number, number>();
  let syntheticId = 1_000_000;

  window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
    if (!document.hidden) return nativeRAF(callback);
    const id = ++syntheticId;
    const handle = window.setTimeout(() => {
      syntheticHandles.delete(id);
      callback(performance.now());
    }, 16);
    syntheticHandles.set(id, handle);
    return id;
  };

  window.cancelAnimationFrame = (id: number): void => {
    const handle = syntheticHandles.get(id);
    if (handle !== undefined) {
      syntheticHandles.delete(id);
      window.clearTimeout(handle);
      return;
    }
    nativeCAF(id);
  };

  // 2. Passive read-only conversation stream busy tracker
  let activeStreams = 0;
  const touchNet = () => {
    if (document.documentElement) {
      document.documentElement.dataset.chatbaseLastNetAt = String(Date.now());
    }
  };
  const setStreamDelta = (delta: number) => {
    activeStreams = Math.max(0, activeStreams + delta);
    if (!document.documentElement) return;
    document.documentElement.dataset.chatbaseNetBusy = activeStreams > 0 ? '1' : '0';
    if (activeStreams > 0) touchNet();
  };

  const isConversationEndpoint = (url: string, method: string): boolean =>
    method.toUpperCase() === 'POST' &&
    (/\/backend-api\/(?:f\/)?conversation(?:\?|$|\/)/.test(url) ||
      /StreamGenerate|BardChatUi/i.test(url) ||
      /\/(?:chat\/completion|chat\/completions|chat\/stream|completion\/stream|chat\/v\d+\/completion)(?:[/?]|$)/i.test(url) ||
      /\/api\/organizations\/[^/]+\/chat_conversations\/[^/]+\/completion/.test(url));

  const nativeFetch = window.fetch;
  window.fetch = async function (...args: Parameters<typeof fetch>): Promise<Response> {
    let url = '';
    let method = args[1]?.method ?? 'GET';
    const input = args[0];
    if (typeof input === 'string') url = input;
    else if (input instanceof URL) url = input.href;
    else if (input instanceof Request) {
      url = input.url;
      if (!args[1]?.method) method = input.method || method;
    }

    const tracked = isConversationEndpoint(url, method);
    if (tracked) setStreamDelta(1);
    try {
      const response = await nativeFetch.apply(this, args);
      if (tracked) {
        try {
          const body = response.clone().body;
          if (body) {
            const reader = body.getReader();
            (async () => {
              try {
                while (!(await reader.read()).done) touchNet();
              } catch {
                // stream aborted
              } finally {
                setStreamDelta(-1);
              }
            })();
          } else {
            setStreamDelta(-1);
          }
        } catch {
          setStreamDelta(-1);
        }
      }
      return response;
    } catch (err) {
      if (tracked) setStreamDelta(-1);
      throw err;
    }
  };

  const nativeOpen = XMLHttpRequest.prototype.open;
  const nativeSend = XMLHttpRequest.prototype.send;
  const trackedXhrs = new WeakSet<XMLHttpRequest>();

  XMLHttpRequest.prototype.open = function (method: string, url: string | URL, ...rest: unknown[]) {
    if (isConversationEndpoint(String(url), method)) trackedXhrs.add(this);
    // @ts-expect-error preserving native open overload args
    return nativeOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (...args: Parameters<XMLHttpRequest['send']>) {
    if (trackedXhrs.has(this)) {
      setStreamDelta(1);
      const onDone = () => {
        this.removeEventListener('progress', touchNet);
        this.removeEventListener('loadend', onDone);
        setStreamDelta(-1);
      };
      this.addEventListener('progress', touchNet);
      this.addEventListener('loadend', onDone);
    }
    return nativeSend.apply(this, args);
  };
}

export {};
