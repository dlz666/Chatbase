import { captureInteractions } from './interactive';
import TurndownService from 'turndown';
import type { Dispatch, Widget, Figure } from '../../../../shared/bridge';

const md = new TurndownService({ codeBlockStyle: 'fenced', headingStyle: 'atx' });
md.remove(['script', 'style', 'button', 'iframe', 'nav', 'footer']);

md.addRule('details', {
  filter: (el) => el.hasAttribute('data-chatbase-details'),
  replacement: (_, el) => '\n\n' + (el as Element).getAttribute('data-chatbase-details') + '\n\n',
});

// Extract raw LaTeX from KaTeX / MathML annotations BEFORE stripping aria-hidden visual spans
md.addRule('tex', {
  filter: (node) =>
    node instanceof Element &&
    node.matches('.katex,.katex-display,math') &&
    !!node.querySelector('annotation[encoding="application/x-tex"]'),
  replacement: (_, node) => {
    const el = node as Element;
    const tex = el.querySelector('annotation[encoding="application/x-tex"]')!.textContent ?? '';
    return el.matches('.katex-display,[display=block]')
      ? '\n\n$$' + tex.trim() + '$$\n\n'
      : '$' + tex.trim() + '$';
  },
});

// Convert HTML <table> (and ARIA role="table") into clean GitHub-Flavored Markdown tables
md.addRule('gfmTable', {
  filter: (node) =>
    node.nodeName === 'TABLE' || (node instanceof Element && node.getAttribute('role') === 'table'),
  replacement: (_, node) => {
    const table = node as HTMLElement;
    const trList = Array.from(table.querySelectorAll('tr,[role="row"]')).filter(
      (tr) => tr.closest('table,[role="table"]') === table
    );
    if (!trList.length) return '';

    const matrix: string[][] = [];
    let maxCols = 0;

    for (const tr of trList) {
      const cells = Array.from(tr.children).filter(
        (c): c is HTMLElement =>
          c.tagName === 'TH' ||
          c.tagName === 'TD' ||
          c.getAttribute('role') === 'columnheader' ||
          c.getAttribute('role') === 'cell' ||
          c.getAttribute('role') === 'gridcell'
      );
      if (!cells.length) continue;
      const row = cells.map((cell) => {
        const wrap = document.createElement('div');
        Array.from(cell.childNodes).forEach((n) => wrap.appendChild(n.cloneNode(true)));
        const cellMd = md
          .turndown(wrap)
          .replace(/\r?\n+/g, '<br>')
          .replace(/\|/g, '\\|')
          .trim();
        return cellMd || ' ';
      });
      maxCols = Math.max(maxCols, row.length);
      matrix.push(row);
    }

    if (!matrix.length || maxCols === 0) return '';

    const padRow = (r: string[]) => {
      const copy = [...r];
      while (copy.length < maxCols) copy.push(' ');
      return `| ${copy.join(' | ')} |`;
    };

    const headerLine = padRow(matrix[0]);
    const dividerLine = `| ${Array(maxCols).fill('---').join(' | ')} |`;
    const bodyLines = matrix.slice(1).map(padRow);

    return `\n\n${[headerLine, dividerLine, ...bodyLines].join('\n')}\n\n`;
  },
});

// Preserve fenced code blocks cleanly without ChatGPT/Gemini toolbar header noise
md.addRule('fencedPre', {
  filter: (node) => node.nodeName === 'PRE' && !!node.querySelector('code'),
  replacement: (_, node) => {
    const pre = node as HTMLElement;
    const code = pre.querySelector('code')!;
    const langMatch =
      code.className.match(/language-([\w+-]+)/) ||
      pre.querySelector('[class*="language-"]')?.className.match(/language-([\w+-]+)/);
    const lang = langMatch?.[1] ?? '';
    const raw = (code.textContent ?? '').replace(/\n$/, '');
    return `\n\n\`\`\`${lang}\n${raw}\n\`\`\`\n\n`;
  },
});

function resolveImgSrc(img: HTMLImageElement): string {
  const fromSrcset = (img.getAttribute('srcset') || '').split(',')[0]?.trim().split(/\s+/)[0];
  return (
    img.getAttribute('data-chatbase-inlined') ||
    (img.getAttribute('src')?.startsWith('data:') && img.getAttribute('src')) ||
    img.currentSrc ||
    img.getAttribute('src') ||
    img.getAttribute('data-src') ||
    fromSrcset ||
    ''
  );
}

function isTinyIconOrAvatar(img: HTMLImageElement, src: string): boolean {
  if (!src || src.startsWith('chrome-extension:')) return true;
  if (/avatar|favicon|profile_photo|googleusercontent\.com\/a\//i.test(img.alt + ' ' + src)) {
    return true;
  }
  const attrW = Number(img.getAttribute('width') || 0);
  const attrH = Number(img.getAttribute('height') || 0);
  if ((attrW > 0 && attrW < 36) || (attrH > 0 && attrH < 36)) return true;
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  if (w > 0 && w < 36 && h > 0 && h < 36) return true;
  return false;
}

// Preserve meaningful content images inside explanations
md.addRule('contentImage', {
  filter: (node) => node.nodeName === 'IMG',
  replacement: (_, node) => {
    const img = node as HTMLImageElement;
    const src = resolveImgSrc(img);
    if (isTinyIconOrAvatar(img, src)) return '';
    const alt = (img.alt || '示意图').replace(/[\[\]\n]/g, ' ').trim();
    return `\n\n![${alt}](${src})\n\n`;
  },
});

md.addRule('svg', {
  filter: (el) => el.nodeName.toLowerCase() === 'svg',
  replacement: () => '',
});

const visible = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].find(
    (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
  );

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until<T>(check: () => T, error: string, timeout = 12000) {
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(200)) {
    const result = check();
    if (result) return result;
  }
  throw Error(error);
}

const normalizeText = (s: string) =>
  s
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function focusAndPlaceCaret(editor: HTMLElement, selectAll = false) {
  editor.focus();
  const sel = window.getSelection();
  if (!sel) return;
  try {
    const range = document.createRange();
    range.selectNodeContents(editor);
    if (!selectAll) range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    // ignore
  }
}

function triggerRealClick(el: HTMLElement) {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'] as const) {
    el.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window })
    );
  }
  el.click();
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(Error('empty'));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function prepareTurnImages(root: HTMLElement) {
  // Only scroll unloaded lazy images into view. Inline diagrams are already present.
  for (const img of root.querySelectorAll<HTMLImageElement>('img[loading=lazy]')) {
    if (!img.complete) img.loading = 'eager';
  }

  const imgs = Array.from(root.querySelectorAll<HTMLImageElement>('img'));
  await Promise.all(
    imgs.map(async (img) => {
      if (img.loading === 'lazy') img.loading = 'eager';
      const src = resolveImgSrc(img);
      if (!src || img.hasAttribute('data-chatbase-inlined') || isTinyIconOrAvatar(img, src)) {
        return;
      }

      if (!img.complete) {
        await new Promise<void>((res) => {
          img.addEventListener('load', () => res(), { once: true });
          img.addEventListener('error', () => res(), { once: true });
          setTimeout(res, 3000);
        });
      }

      // Inline blob: or authenticated Google/OpenAI image URLs so they render reliably in Chatbase
      const needsInline =
        src.startsWith('blob:') ||
        /googleusercontent\.com|ggpht\.com|oaiusercontent\.com/i.test(src);

      if (!needsInline) return;

      try {
        const resp = await fetch(src, { credentials: 'include' });
        if (resp.ok) {
          const blob = await resp.blob();
          if (blob.size > 0 && blob.size < 1_800_000 && blob.type.startsWith('image/')) {
            const dataUrl = await blobToDataUrl(blob);
            img.setAttribute('data-chatbase-inlined', dataUrl);
            return;
          }
        }
      } catch {
        // Fallback to canvas below
      }

      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (w >= 36 && h >= 36) {
          const scale = Math.min(1, 1280 / Math.max(w, h));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(w * scale);
          canvas.height = Math.round(h * scale);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/webp', 0.86);
            if (dataUrl.length < 1_800_000) {
              img.setAttribute('data-chatbase-inlined', dataUrl);
            }
          }
        }
      } catch {
        // Cross-origin tainted canvas; keep original https src (rendered with referrerPolicy="no-referrer")
      }
    })
  );
}

export interface Site {
  editor: string;
  send: string;
  stop: string;
  user: string;
  answer: string;
  body: string;
  turnDone?: string;
  login: string;
  newChat: string;
  temporary: string;
  temporaryActive: string;
  file: string;
  session: RegExp;
}

export function adapter(site: Site) {
  const remoteId = () => location.pathname.match(site.session)?.[1];
  const hasAnswers = () => !!document.querySelector(site.answer);
  const isNetBusy = () => document.documentElement?.dataset.chatbaseNetBusy === '1';

  const temporary = () =>
    !!visible(site.temporaryActive) ||
    (location.hostname === 'chatgpt.com' &&
      new URLSearchParams(location.search).get('temporary-chat') === 'true');

  function checkReadyState() {
    if (
      visible(
        'iframe[src*="challenges.cloudflare.com"],#challenge-running,#challenge-stage,.cf-turnstile'
      ) ||
      /Just a moment|请稍候/.test(document.title)
    )
      return 'CAPTCHA_REQUIRED';
    if (visible(site.login) || /\/login\b/.test(location.pathname)) return 'LOGIN_REQUIRED';
    if (visible(site.stop) || isNetBusy()) return 'STREAMING';
    return visible(site.editor) ? 'IDLE' : 'LOADING';
  }

  // Fast SPA reset attempt; returns true if already on or switched to blank new chat
  async function trySpaNewChat(timeoutMs = 2000): Promise<boolean> {
    if (!remoteId() && !hasAnswers()) return true;
    const button = visible(site.newChat);
    if (!button) return false;
    triggerRealClick(button);
    for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(150)) {
      if (!remoteId() && !hasAnswers()) return true;
    }
    return !remoteId() && !hasAnswers();
  }

  async function startNewChat(options: { temporary?: boolean }) {
    if (remoteId() || hasAnswers()) {
      const ok = await trySpaNewChat(2500);
      if (!ok) {
        throw Error('未成功新建对话');
      }
    }
    if (options.temporary && location.hostname === 'chatgpt.com' && !temporary()) {
      const toggle = await until(() => visible(site.temporary), '找不到临时对话开关，未发送', 8000);
      triggerRealClick(toggle);
      await until(temporary, '无法确认临时对话状态，未发送', 6000);
    }
  }

  const editorText = (editor: HTMLElement) => {
    const text = editor instanceof HTMLTextAreaElement ? editor.value : editor.innerText;
    return text
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .trim();
  };

  function draftState(text: string) {
    const editor = visible(site.editor);
    if (!editor) return 'empty';
    const draft = editorText(editor);
    if (!draft) return 'empty';
    return normalizeText(draft) === normalizeText(text) ? 'same' : 'different';
  }

  async function insertTextIntoEditor(editor: HTMLElement, text: string) {
    focusAndPlaceCaret(editor, false);

    if (editor instanceof HTMLTextAreaElement) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(editor, text);
      editor.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          data: text,
          inputType: 'insertText',
        })
      );
      return;
    }

    const isGeminiQuill =
      location.hostname === 'gemini.google.com' || !!editor.closest('rich-textarea');

    if (isGeminiQuill && location.hostname === 'gemini.google.com') {
      focusAndPlaceCaret(editor, true);
      document.execCommand('insertText', false, text);
      editor.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: text,
        })
      );
      await sleep(160);
    }

    if (draftState(text) === 'empty') {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      editor.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data })
      );
      await sleep(180);
    }

    if (draftState(text) === 'empty' && editor.isConnected) {
      focusAndPlaceCaret(editor, true);
      document.execCommand('insertText', false, text);
      await sleep(140);
    }

    if (draftState(text) === 'empty' && editor.isConnected) {
      editor.innerHTML = '';
      for (const line of text.split('\n')) {
        const p = document.createElement('p');
        if (line) p.textContent = line;
        else p.appendChild(document.createElement('br'));
        editor.appendChild(p);
      }
      editor.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: text,
        })
      );
      editor.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(150);
    }
  }

  function findSendButton(field: HTMLElement) {
    const root = field.closest('form') ?? document;
    return [...root.querySelectorAll<HTMLButtonElement>(site.send)].find(
      (button) =>
        button.getClientRects().length > 0 &&
        !button.matches(':disabled,[aria-disabled=true]') &&
        getComputedStyle(button).visibility !== 'hidden'
    );
  }

  async function submitPrompt(
    { text, markdownAttachment, temporary: privateMode, remoteId: expected }: Dispatch,
    beforeSend: () => void
  ) {
    const editor = await until(() => visible(site.editor), '找不到输入框');
    const initialDraft = draftState(text);
    if (initialDraft === 'different') {
      throw Error('网页有其他草稿，已保留。请先处理该草稿或打开空白新对话');
    }

    if (markdownAttachment) {
      const data = new DataTransfer();
      data.items.add(new File([markdownAttachment], 'context.md', { type: 'text/markdown' }));
      const input = document.querySelector<HTMLInputElement>(site.file);
      if (input) {
        input.files = data.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        editor.dispatchEvent(
          new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data })
        );
      }
      await until(
        () =>
          document.body.innerText.includes('context.md') ||
          visible('[title="context.md"],[aria-label*="context.md"]'),
        '未确认 context.md 已附加，未发送',
        30000
      );
    }

    if (draftState(text) === 'empty') {
      await insertTextIntoEditor(editor, text);
    }

    const send = await until(
      () => {
        const field = visible(site.editor);
        return field ? findSendButton(field) : undefined;
      },
      '网页发送按钮不可用，请检查网页输入框和附件状态',
      markdownAttachment ? 30000 : 8000
    );

    if (draftState(text) !== 'same') throw Error('网页输入与问题不符，已停止发送');
    if (expected && expected !== remoteId()) throw Error('会话状态发生变化，未发送');
    if (location.hostname === 'chatgpt.com' && !!privateMode !== temporary())
      throw Error('会话状态发生变化，未发送');
    if (visible(site.stop)) throw Error('网页正在生成回复，未发送');

    beforeSend();
    triggerRealClick(send);

    const isLiveSite = /^(chatgpt\.com|gemini\.google\.com|claude\.ai)$/.test(location.hostname);
    if (isLiveSite) {
      await sleep(420);
      if (draftState(text) === 'same' && !isNetBusy() && !visible(site.stop)) {
        const liveEditor = visible(site.editor);
        const liveBtn = liveEditor ? findSendButton(liveEditor) : undefined;
        const form = liveEditor?.closest('form');
        if (form && typeof form.requestSubmit === 'function') {
          try {
            form.requestSubmit(liveBtn);
          } catch {
            if (liveBtn) triggerRealClick(liveBtn);
          }
        } else if (liveBtn) {
          triggerRealClick(liveBtn);
        }
        await sleep(260);
        if (draftState(text) === 'same' && !isNetBusy() && liveEditor) {
          focusAndPlaceCaret(liveEditor, false);
          liveEditor.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'Enter',
              code: 'Enter',
              keyCode: 13,
              which: 13,
              bubbles: true,
              cancelable: true,
              composed: true,
            })
          );
        }
      }
    }
  }

  function turnIdentity(el: HTMLElement): string | HTMLElement {
    return (
      el.getAttribute('data-turn-id') ||
      el.getAttribute('data-testid') ||
      el.getAttribute('data-turn-key') ||
      el.getAttribute('data-message-id') ||
      el.closest('[data-turn-id]')?.getAttribute('data-turn-id') ||
      el.closest('[data-testid^="conversation-turn-"]')?.getAttribute('data-testid') ||
      el.closest('[data-turn-key]')?.getAttribute('data-turn-key') ||
      el
    );
  }

  function watchNew(selector: string) {
    const initial = document.querySelectorAll<HTMLElement>(selector);
    const previous = new Set([...initial].map(turnIdentity));
    return () => {
      const nodes = document.querySelectorAll<HTMLElement>(selector);
      for (let i = nodes.length - 1; i >= 0; i--) {
        const candidate = nodes[i];
        if (!previous.has(turnIdentity(candidate))) return candidate;
      }
      return undefined;
    };
  }

  function cleanAndTurndown(el: HTMLElement, details?: Map<Element, string>): string {
    const clone = el.cloneNode(true) as HTMLElement;
    const images = el.querySelectorAll<HTMLImageElement>('img');
    clone.querySelectorAll('img').forEach((img, i) => {
      const src = resolveImgSrc(images[i]);
      if (src) img.setAttribute('src', src);
      img.removeAttribute('srcset');
    });
    if (details?.size) {
      const blocks = '[data-d-component=box],[data-d-component=card]';
      const boxes = el.querySelectorAll(blocks);
      clone.querySelectorAll(blocks).forEach((box, i) => {
        const block = details.get(boxes[i]);
        if (block) {
          box.setAttribute('data-chatbase-details', block);
          box.textContent = 'details';
        }
      });
    }

    // CRITICAL FIX: Gemini & ChatGPT wrap clickable diagrams/images inside <button> and/or <a href="...">!
    // Unwrap content <img> elements out of <button> AND <a> BEFORE Turndown strips <button> or nests broken [![](img)](href)!
    Array.from(clone.querySelectorAll('button, a')).forEach((wrapperEl) => {
      if (!clone.contains(wrapperEl)) return;
      const imgs = Array.from(wrapperEl.querySelectorAll<HTMLImageElement>('img')).filter(
        (img) => !isTinyIconOrAvatar(img, resolveImgSrc(img))
      );
      if (imgs.length > 0) {
        const container = document.createElement('div');
        imgs.forEach((img) => container.appendChild(img.cloneNode(true)));
        const captionText = (wrapperEl.textContent || '').trim();
        if (captionText) {
          const cap = document.createElement('p');
          cap.textContent = captionText;
          container.appendChild(cap);
        }
        wrapperEl.replaceWith(container);
      }
    });

    // Remove screen-reader headings ("ChatGPT said:", "Gemini 说"), thinking drawers, and action toolbars
    clone
      .querySelectorAll(
        '.sr-only,[class*="sr-only"],model-thoughts,.thoughts-container,[data-testid*="thought"],[data-message-author-role="user"]'
      )
      .forEach((n) => n.remove());

    let out = md.turndown(clone).trim();
    out = out.replace(
      /^#{1,6}\s*(?:ChatGPT|Gemini|Claude)\s*(?:said|说)\s*[:：]?\s*(?:ChatGPT|Gemini|Claude)?\s*\n*/i,
      ''
    );
    return out.trim();
  }

  function extractFullTurnMarkdown(answer: HTMLElement, details?: Map<Element, string>): string {
    const rawBodies = [...answer.querySelectorAll<HTMLElement>(site.body)].filter(
      (b) => !b.closest('model-thoughts,.thoughts-container,[data-message-author-role="user"]')
    );

    // CRITICAL DEDUPLICATION FIX: On Gemini, <message-content> contains <div class="markdown">,
    // and both match `site.body`! Keep only leaf body containers so responses never duplicate!
    const bodies = rawBodies.filter(
      (b) => !rawBodies.some((other) => other !== b && b.contains(other))
    );

    // Also include standalone content images inside the assistant turn that sit outside `bodies`
    // (including images wrapped inside lightbox <button>s!)
    const standaloneImages = [...answer.querySelectorAll<HTMLImageElement>('img')].filter((img) => {
      if (bodies.some((b) => b.contains(img))) return false;
      if (
        img.closest(
          'a[href*="/profile"],[data-message-author-role="user"],model-thoughts,.thoughts-container'
        )
      ) {
        return false;
      }
      const src = resolveImgSrc(img);
      return !isTinyIconOrAvatar(img, src);
    });

    if (!bodies.length && !standaloneImages.length) {
      return cleanAndTurndown(answer, details);
    }

    type Segment = { node: HTMLElement; kind: 'body' | 'img' };
    const segments: Segment[] = [
      ...bodies.map((node) => ({ node, kind: 'body' as const })),
      ...standaloneImages.map((node) => ({ node, kind: 'img' as const })),
    ];

    segments.sort((a, b) =>
      a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
    );

    return segments
      .map((seg) => {
        if (seg.kind === 'img') {
          const img = seg.node as HTMLImageElement;
          const src = resolveImgSrc(img);
          if (!src) return '';
          const alt = (img.alt || '示意图').replace(/[\[\]\n]/g, ' ').trim();
          return `![${alt}](${src})`;
        }
        return cleanAndTurndown(seg.node, details);
      })
      .filter(Boolean)
      .join('\n\n')
      .trim();
  }

  async function capture(answer: HTMLElement, progress?: (n: number) => void) {
    await prepareTurnImages(answer);
    const { details, figures } = await captureInteractions(answer, cleanAndTurndown, progress);
    const content = extractFullTurnMarkdown(answer, details);
    return { content, figures: figures.filter((f) => content.includes(f.anchor)) };
  }

  async function recapture(expected: string, question: string) {
    const answer = [...document.querySelectorAll<HTMLElement>(site.answer)].at(-1);
    const prompt = answer
      ?.closest('[data-turn-key]')
      ?.querySelector<HTMLElement>('[data-user-message-bubble]');
    if (
      !answer ||
      !prompt ||
      !expected ||
      expected !== remoteId() ||
      !normalizeText(prompt.innerText).endsWith(normalizeText(question)) ||
      isAnswerStillGenerating(answer, checkReadyState())
    ) {
      throw Error('未匹配到已完成的最后一轮问答，请检查原网页');
    }
    const result = await capture(answer);
    if (!answer.isConnected || expected !== remoteId()) throw Error('原网页会话已切换');
    if (
      answer.querySelector('[data-dil-response] [data-d-component=card] [role=slider]') &&
      !result.figures.length
    ) {
      throw Error('交互图未完成加载，请保持原网页可见后再同步');
    }
    return { ...result, remoteId: expected };
  }

  function isAnswerStillGenerating(answer: HTMLElement, state: string): boolean {
    if (state === 'STREAMING' || isNetBusy()) return true;
    if (
      answer.querySelector(
        '.result-streaming,[data-is-streaming="true"],.streaming-animation,[role="progressbar"]'
      )
    ) {
      return true;
    }
    const loadingImg = [...answer.querySelectorAll<HTMLImageElement>('img')].some(
      (img) => !img.complete && !isTinyIconOrAvatar(img, resolveImgSrc(img))
    );
    if (loadingImg) return true;
    return false;
  }

  function observeAssistantResponse(
    onSubmitted: () => void,
    onDelta: (content: string) => void,
    onVisualWidget: (widget: Widget) => void,
    onComplete: (remoteId?: string, figures?: Figure[]) => void,
    onError: (reason: string) => void
  ) {
    const newUser = watchNew(site.user);
    const newAnswer = watchNew(site.answer);
    const isLiveSite = /^(chatgpt\.com|gemini\.google\.com|claude\.ai)$/.test(location.hostname);
    let submitted = false;
    let finishing = false;
    const start = Date.now();
    let last = '',
      changed = start,
      source = '',
      frame: HTMLIFrameElement | null = null;

    function receive(event: MessageEvent) {
      if (
        frame &&
        event.source === frame.contentWindow &&
        (event.origin === 'null' ||
          /^https:\/\/[\w.-]+\.oaiusercontent\.com$/.test(event.origin)) &&
        event.data?.type === 'CHATBASE_FRAME' &&
        typeof event.data.source === 'string'
      )
        source = event.data.source;
    }
    window.addEventListener('message', receive);

    function stop() {
      clearInterval(timer);
      window.removeEventListener('message', receive);
    }

    const timer = setInterval(async () => {
      if (finishing) return;
      const state = checkReadyState();
      if (
        state === 'CAPTCHA_REQUIRED' ||
        state === 'LOGIN_REQUIRED' ||
        Date.now() - start > 270000
      ) {
        stop();
        onError(state.endsWith('REQUIRED') ? state : '等待网页回复超时');
        return;
      }

      const answer = newAnswer();
      const editorNowEmpty = (() => {
        const ed = visible(site.editor);
        return ed ? editorText(ed) === '' : false;
      })();

      if (!submitted) {
        if (answer || state === 'STREAMING' || newUser() || (isLiveSite && editorNowEmpty)) {
          submitted = true;
          changed = Date.now();
          onSubmitted();
        } else if (Date.now() - start > (isLiveSite ? 14000 : 8000)) {
          stop();
          onError('网页未确认发送，请检查网页中的消息或草稿后再试');
          return;
        }
      }

      if (!answer) return;

      const text = extractFullTurnMarkdown(answer);
      const svg = answer.querySelector<SVGSVGElement>(
        'svg[viewBox]:not(button svg,.katex svg,[aria-hidden=true])'
      );
      frame = answer.querySelector('iframe');
      if (frame && !frame.srcdoc && !source) {
        frame.contentWindow?.postMessage({ type: 'CHATBASE_CAPTURE' }, '*');
      }
      const html = frame?.srcdoc || source;

      const stillGenerating = isAnswerStillGenerating(answer, state);
      const lastNetAt = Number(document.documentElement?.dataset.chatbaseLastNetAt || 0);
      if (stillGenerating || lastNetAt > changed) {
        changed = Math.max(changed, lastNetAt || Date.now(), Date.now());
      }

      if (text !== last) {
        last = text;
        changed = Date.now();
        onDelta(text);
      }

      const hasFooterDone = site.turnDone ? !!answer.querySelector(site.turnDone) : false;
      const requiredQuietMs =
        frame && !html ? 6000 : hasFooterDone ? 900 : isLiveSite ? 9500 : 1500;

      if (!(text || html || svg) || stillGenerating || Date.now() - changed < requiredQuietMs) {
        return;
      }

      finishing = true;
      stop();
      let sampling = false;
      const { content: finalText, figures } = await capture(answer, (n) => {
        sampling = true;
        onDelta(text + '\n\n正在保存交互图，已读取 ' + n + ' 个位置…');
      }).catch(() => ({
        content: text,
        figures: [],
      }));
      if (finalText && (sampling || finalText !== last)) {
        last = finalText;
        onDelta(finalText);
      }

      if (html || svg) {
        const svgWidth = svg ? svg.viewBox?.baseVal?.width || svg.clientWidth || 100 : 0;
        if (html || svgWidth >= 64) {
          onVisualWidget({
            id: crypto.randomUUID(),
            kind: html ? 'sandbox_html' : 'svg',
            source: html || svg!.outerHTML,
            heading: frame?.title || svg?.querySelector('title')?.textContent || '交互示意图',
            caption: answer.querySelector('figcaption')?.textContent ?? '',
            sourceLabel: location.hostname,
          });
        }
      }

      onComplete(remoteId(), figures);
    }, 350);

    return stop;
  }

  return {
    draftState,
    hasAnswers,
    trySpaNewChat,
    temporary,
    checkReadyState,
    startNewChat,
    submitPrompt,
    observeAssistantResponse,
    recapture,
    remoteId,
  };
}
