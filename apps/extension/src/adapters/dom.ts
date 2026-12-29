import TurndownService from 'turndown';
import type { Dispatch, Figure, Widget } from '../../../../shared/bridge';
import { captureInteractions } from './interactive';
import { lastChatGPTTurn } from './history';
import { createModelPicker, type ModelPickerConfig } from './modelPicker';

export type { ModelPickerConfig };

const md = new TurndownService({ codeBlockStyle: 'fenced', headingStyle: 'atx', hr: '---' });
md.remove(['script', 'style', 'button', 'iframe', 'nav', 'footer']);
md.addRule('details', {
  filter: (el) => el.hasAttribute('data-chatbase-details'),
  replacement: (_, el) => `\n\n${(el as Element).getAttribute('data-chatbase-details')}\n\n`,
});

const cleanTexDelimiters = (raw: string) => {
  // Some component annotations double every escape, turning \% into a
  // line break and a TeX comment. Preserve real matrix row separators.
  const s = /\\\\%/.test(raw) && !/\\(?:begin|end)\b/.test(raw)
    ? raw.trim().replace(/\\\\(?=[%a-zA-Z])/g, '\\') : raw.trim();
  if ((s.startsWith('$$') && s.endsWith('$$') && s.length > 4) || (s.startsWith('\\(') && s.endsWith('\\)')) || (s.startsWith('\\[') && s.endsWith('\\]')))
    return s.slice(2, -2).trim();
  return s.startsWith('$') && s.endsWith('$') && s.length > 2 ? s.slice(1, -1).trim() : s;
};
const parseEm = (val?: string | null) => {
  const m = val?.match(/(-?\d+(?:\.\d+)?)em/);
  return m ? Number(m[1]) : null;
};
const getMathAttr = (el: Element) => el.getAttribute('data-math') || el.getAttribute('data-latex') || el.getAttribute('data-tex');
const SKIP_KATEX = ['katex-mathml', 'strut', 'pstrut', 'vlist-s', 'nulldelimiter', 'frac-line', 'hide-tail'];
const vlistOf = (el: Element) => el.querySelector(':scope > .vlist-t > .vlist-r > .vlist') ?? el.querySelector('.vlist');

function reconstructKatexNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\u200b/g, '').replace(/\u2212/g, '-');
  if (!(node instanceof Element)) return '';
  const cl = node.classList;
  if (node.tagName.toLowerCase() === 'svg' || SKIP_KATEX.some((c) => cl.contains(c))) return '';
  const textOf = (el: Element) => Array.from(el.childNodes).map(reconstructKatexNode).join('');

  if (cl.contains('mfrac')) {
    const vlist = vlistOf(node);
    const layers = vlist
      ? Array.from(vlist.children)
          .filter((c) => !c.querySelector(':scope > .frac-line'))
          .map((c) => ({ top: parseEm((c as HTMLElement).style?.top) ?? 0, text: textOf(c).trim() }))
          .filter((l) => l.text)
          .sort((a, b) => a.top - b.top)
      : [];
    if (layers.length >= 2) return `\\frac{${layers[0].text}}{${layers[layers.length - 1].text}}`;
  }
  if (cl.contains('msupsub')) {
    const vlist = vlistOf(node);
    if (vlist) {
      let sub = '', sup = '';
      for (const child of Array.from(vlist.children)) {
        const text = textOf(child).trim();
        if (!text) continue;
        const top = parseEm((child as HTMLElement).style?.top);
        const pH = parseEm(child.querySelector<HTMLElement>(':scope > .pstrut')?.style?.height) ?? 2.7;
        if (top !== null && pH + top > 0.02) sub = text;
        else sup = text;
      }
      return (sub ? `_{${sub}}` : '') + (sup ? `^{${sup}}` : '');
    }
  }
  if (cl.contains('sqrt')) {
    const inner = node.querySelector('.svg-align') ? textOf(node.querySelector('.svg-align')!).trim() : '';
    const n = node.querySelector(':scope > .root') ? textOf(node.querySelector(':scope > .root')!).trim() : '';
    if (inner) return n ? `\\sqrt[${n}]{${inner}}` : `\\sqrt{${inner}}`;
  }
  const raw = textOf(node), t = raw.trim();
  if (cl.contains('mop')) return /^[a-zA-Z]+$/.test(t) ? `\\operatorname{${t}} ` : t;
  if (cl.contains('delimcenter') && t) return cl.contains('mopen') ? `\\left${t}` : cl.contains('mclose') ? `\\right${t}` : raw;
  return cl.contains('text') && t ? `\\text{${raw}}` : raw;
}

function extractTexSource(el: Element): string {
  const attr = getMathAttr(el);
  if (attr?.trim()) return cleanTexDelimiters(attr);
  const ann = el.querySelector('annotation[encoding="application/x-tex"]') ?? el.querySelector('annotation');
  if (ann?.textContent?.trim()) return cleanTexDelimiters(ann.textContent);
  return reconstructKatexNode(el.matches('.katex-html') ? el : el.querySelector('.katex-html') ?? el).trim();
}

md.addRule('tex', {
  filter: (n) => n instanceof Element && (!!getMathAttr(n)?.trim() || n.matches('.katex-display,.katex') || (n.matches('math') && !!n.querySelector('annotation'))),
  replacement: (_, n) => {
    const el = n as Element, tex = extractTexSource(el);
    if (!tex) return '';
    const block = el.matches('.katex-display,.math-block,[display=block]') || !!el.querySelector('.katex-display,[display=block]');
    return block ? `\n\n$$${tex}$$\n\n` : `$${tex}$`;
  },
});

md.addRule('gfmTable', {
  filter: (n) => n.nodeName === 'TABLE' || (n instanceof Element && n.getAttribute('role') === 'table'),
  replacement: (_, n) => {
    const table = n as HTMLElement;
    const rows = Array.from(table.querySelectorAll('tr,[role="row"]')).filter((tr) => tr.closest('table,[role="table"]') === table);
    const matrix: string[][] = [];
    let maxCols = 0;
    for (const tr of rows) {
      const cells = Array.from(tr.children).filter(
        (c): c is HTMLElement => c.tagName === 'TH' || c.tagName === 'TD' || ['columnheader', 'cell', 'gridcell'].includes(c.getAttribute('role') ?? '')
      );
      if (!cells.length) continue;
      const row = cells.map((cell) => {
        const wrap = document.createElement('div');
        Array.from(cell.childNodes).forEach((c) => wrap.appendChild(c.cloneNode(true)));
        return (
          md
            .turndown(wrap)
            .replace(/\$\$([\s\S]*?)\$\$/g, (_, tex) => `$${tex.replace(/\r?\n+/g, ' ').trim()}$`)
            .replace(/\r?\n+/g, '<br>')
            .replace(/\|/g, '\\|')
            .trim() || ' '
        );
      });
      maxCols = Math.max(maxCols, row.length);
      matrix.push(row);
    }
    if (!matrix.length || !maxCols) return '';
    const pad = (r: string[]) => `| ${[...r, ...Array(maxCols - r.length).fill(' ')].join(' | ')} |`;
    return `\n\n${[pad(matrix[0]), `| ${Array(maxCols).fill('---').join(' | ')} |`, ...matrix.slice(1).map(pad)].join('\n')}\n\n`;
  },
});

md.addRule('fencedPre', {
  filter: (n) => n.nodeName === 'PRE' && !!n.querySelector('code'),
  replacement: (_, n) => {
    const pre = n as HTMLElement, code = pre.querySelector('code')!;
    const lang = (code.className.match(/language-([\w+-]+)/) || pre.querySelector('[class*="language-"]')?.className.match(/language-([\w+-]+)/))?.[1] ?? '';
    return `\n\n\`\`\`${lang}\n${(code.textContent ?? '').replace(/\n$/, '')}\n\`\`\`\n\n`;
  },
});

const resolveImgSrc = (img: HTMLImageElement) =>
  img.getAttribute('data-chatbase-inlined') ||
  (img.getAttribute('src')?.startsWith('data:') && img.getAttribute('src')) ||
  img.currentSrc ||
  img.getAttribute('src') ||
  img.getAttribute('data-src') ||
  (img.getAttribute('srcset') || '').split(',')[0]?.trim().split(/\s+/)[0] ||
  '';

function isTinyIconOrAvatar(img: HTMLImageElement, src: string): boolean {
  if (!src || src.startsWith('chrome-extension:') || /avatar|favicon|profile_photo|googleusercontent\.com\/a\//i.test(`${img.alt} ${src}`)) return true;
  const aw = Number(img.getAttribute('width') || 0), ah = Number(img.getAttribute('height') || 0);
  if ((aw > 0 && aw < 36) || (ah > 0 && ah < 36)) return true;
  const w = img.naturalWidth || img.width || 0, h = img.naturalHeight || img.height || 0;
  return w > 0 && w < 36 && h > 0 && h < 36;
}

const formatImgMd = (img: HTMLImageElement, src: string) =>
  `![${(img.alt || '示意图').replace(/[\[\]\n]/g, ' ').trim()}](${src})`;

md.addRule('contentImage', {
  filter: (n) => n.nodeName === 'IMG',
  replacement: (_, n) => {
    const img = n as HTMLImageElement, src = resolveImgSrc(img);
    return isTinyIconOrAvatar(img, src) ? '' : `\n\n${formatImgMd(img, src)}\n\n`;
  },
});
md.addRule('svg', { filter: (el) => el.nodeName.toLowerCase() === 'svg', replacement: () => '' });

const isVisible = (el: HTMLElement) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const visible = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].find(isVisible);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const normalizeText = (s: string) => s.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

async function until<T>(check: () => T, error: string, timeout = 12000): Promise<NonNullable<T>> {
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(200)) {
    const res = check();
    if (res) return res;
  }
  throw Error(error);
}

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
  } catch { /* ignore */ }
}

const triggerRealClick = (el: HTMLElement) => {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'] as const)
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window }));
  el.click();
};
const dispatchKey = (target: EventTarget, key: string, keyCode: number) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true }));
const fireInput = (el: HTMLElement, inputType: string, data: string | null = null, withChange = false) => {
  el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data, inputType }));
  if (withChange) el.dispatchEvent(new Event('change', { bubbles: true }));
};
const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => (typeof r.result === 'string' ? resolve(r.result) : reject(Error('empty')));
    r.onerror = reject;
    r.readAsDataURL(blob);
  });

async function prepareTurnImages(root: HTMLElement) {
  await Promise.all(
    Array.from(root.querySelectorAll<HTMLImageElement>('img')).map(async (img) => {
      const src = resolveImgSrc(img);
      if (!src || img.hasAttribute('data-chatbase-inlined') || isTinyIconOrAvatar(img, src)) return;
      // Ordinary URLs are already usable in Markdown. Do not wait for every
      // lazy image, especially on background pages where load may never fire.
      if (!src.startsWith('blob:')) {
        let url: URL;
        try { url = new URL(src, location.href); } catch { return; }
        if (url.protocol !== 'https:' || !/(^|\.)(googleusercontent|ggpht|oaiusercontent)\.com$/i.test(url.hostname)) return;
      }
      try {
        if (img.loading === 'lazy') img.loading = 'eager';
        const resp = await fetch(src, { credentials: 'include', signal: AbortSignal.timeout(5000) });
        if (resp.ok) {
          const blob = await resp.blob();
          if (blob.size > 0 && blob.size < 1_800_000 && blob.type.startsWith('image/')) {
            img.setAttribute('data-chatbase-inlined', await blobToDataUrl(blob));
            return;
          }
        }
      } catch { /* fallback to canvas */ }
      try {
        const { naturalWidth: w, naturalHeight: h } = img;
        if (w >= 36 && h >= 36) {
          const scale = Math.min(1, 1280 / Math.max(w, h));
          const c = document.createElement('canvas');
          c.width = Math.round(w * scale);
          c.height = Math.round(h * scale);
          const ctx = c.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, c.width, c.height);
            const url = c.toDataURL('image/webp', 0.86);
            if (url.length < 1_800_000) img.setAttribute('data-chatbase-inlined', url);
          }
        }
      } catch { /* cross-origin tainted canvas */ }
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
  clearDraftOnConflict?: boolean;
  enterToSend?: boolean;
  repeatedTestIds?: boolean;
  modelPicker?: ModelPickerConfig;
}

const LIVE_HOST_RE = /^(chatgpt\.com|gemini\.google\.com|claude\.ai)$/;
const THOUGHT_OR_USER_RE = 'model-thoughts,.thoughts-container,.ds-think-content,[data-role="thinking"],[data-message-author-role="user"]';

export function adapter(site: Site) {
  const remoteId = () => location.pathname.match(site.session)?.[1];
  const hasAnswers = () => !!document.querySelector(site.answer) ||
    (location.hostname === 'chatgpt.com' && !!document.querySelector('main [data-virtualized-turn] [data-accepted-prompt-id]'));
  const isNetBusy = () => document.documentElement?.dataset.chatbaseNetBusy === '1';
  const temporary = () =>
    !!visible(site.temporaryActive) ||
    (location.hostname === 'chatgpt.com' && new URLSearchParams(location.search).get('temporary-chat') === 'true');

  function checkReadyState(historySwitch = false) {
    if (visible('iframe[src*="challenges.cloudflare.com"],#challenge-running,#challenge-stage,.cf-turnstile') || /Just a moment|请稍候/.test(document.title))
      return 'CAPTCHA_REQUIRED';
    if (visible(site.login) || /\/(?:login|sign_in|signin)\b/.test(location.pathname)) return 'LOGIN_REQUIRED';
    // Selecting a background ChatGPT tab triggers conversation metadata POSTs.
    // Only manual navigation can ignore these, never sending or reading a reply.
    if (visible(site.stop) || (historySwitch
      ? visible('main .result-streaming,main [data-is-streaming=true],main [data-talvt-turn-state=generating]')
      : isNetBusy())) return 'STREAMING';
    return visible(site.editor) || (historySwitch && hasAnswers()) ? 'IDLE' : 'LOADING';
  }

  async function trySpaNewChat(timeoutMs = 2000): Promise<boolean> {
    if (!remoteId() && !hasAnswers()) return true;
    const btn = visible(site.newChat);
    if (!btn) return false;
    triggerRealClick(btn);
    for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(150)) {
      if (!remoteId() && !hasAnswers()) return true;
    }
    return !remoteId() && !hasAnswers();
  }

  async function startNewChat(options: { temporary?: boolean }) {
    if ((remoteId() || hasAnswers()) && !(await trySpaNewChat(2500))) throw Error('未成功新建对话');
    if (options.temporary && location.hostname === 'chatgpt.com' && !temporary()) {
      triggerRealClick(await until(() => visible(site.temporary), '找不到临时对话开关，未发送', 8000));
      await until(temporary, '无法确认临时对话状态，未发送', 6000);
    }
  }

  const editorText = (ed: HTMLElement) =>
    (ed instanceof HTMLTextAreaElement ? ed.value : ed.matches('[data-slate-editor]')
      ? [...ed.querySelectorAll('[data-slate-node=element]')].filter(n => !n.querySelector('[data-slate-node=element]'))
        .map(n => [...n.querySelectorAll('[data-slate-string]')].map(s => s.textContent).join('')).join('\n')
      : ed.innerText).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim();

  const composerOf = (field: HTMLElement) =>
    field.closest<HTMLElement>('form,input-area-v2,fieldset,[data-testid="chat-input-container"]')
      ?? field.parentElement?.parentElement ?? field.parentElement!;
  const pendingFiles = (field: HTMLElement) => [...composerOf(field).querySelectorAll<HTMLElement>(
    '[data-testid*="remove-file"],[aria-label*="remove attachment" i],[aria-label*="remove file" i],[aria-label*="移除文件"],[aria-label*="移除附件"]'
  )].filter(isVisible);
  const hasPendingFiles = (field: HTMLElement) => pendingFiles(field).length > 0;

  function draftState(text: string) {
    const ed = visible(site.editor);
    const draft = ed ? editorText(ed) : '';
    return !draft ? 'empty' : normalizeText(draft) === normalizeText(text) ? 'same' : 'different';
  }

  async function clearEditor(editor: HTMLElement) {
    focusAndPlaceCaret(editor, true);
    if (editor instanceof HTMLTextAreaElement) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, '');
      return fireInput(editor, 'deleteContentBackward', null, true);
    }
    try {
      document.execCommand('selectAll', false);
      document.execCommand('delete', false);
    } catch { /* ignore */ }
    fireInput(editor, 'deleteContentBackward');
    await sleep(120);
    if (editor.isConnected && editorText(editor) !== '') {
      const isQuill = editor.classList.contains('ql-editor') || !!editor.closest('rich-textarea');
      editor.innerHTML = isQuill ? '<p><br></p>' : '';
      if (isQuill) editor.classList.add('ql-blank');
      fireInput(editor, 'deleteContentBackward', null, true);
      await sleep(140);
    }
  }

  // Only a manual ChatGPT history switch may discard the outgoing draft.
  // The ordinary send flow and background sync never call this method.
  async function discardHistoryDraft() {
    const editor = visible(site.editor);
    if (!editor || location.hostname !== 'chatgpt.com') return;
    const composer = composerOf(editor);
    for (const preview of pendingFiles(editor)) {
      const remove = preview.closest<HTMLElement>('button,[role=button]');
      if (!remove || !composer.contains(remove) || remove.matches(site.send)) continue;
      if (remove instanceof HTMLButtonElement && remove.form && remove.type === 'submit') continue;
      remove.click();
    }
    if (editor.isConnected && editorText(editor)) await clearEditor(editor);
  }

  const picker = createModelPicker(site.modelPicker, { isVisible, visible, sleep, until, triggerRealClick, dispatchKey });

  async function insertTextIntoEditor(editor: HTMLElement, text: string) {
    focusAndPlaceCaret(editor, false);
    if (editor instanceof HTMLTextAreaElement) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, text);
      return fireInput(editor, 'insertText', text);
    }
    if (editor.hasAttribute('data-slate-editor')) {
      const start = editor.querySelector('[data-slate-string],[data-slate-zero-width]')?.firstChild;
      if (start) window.getSelection()?.collapse(start, 0);
      await sleep(60);
    }
    if (location.hostname === 'gemini.google.com') {
      focusAndPlaceCaret(editor, true);
      document.execCommand('insertText', false, text);
      fireInput(editor, 'insertText', text);
      await sleep(160);
    }
    if (draftState(text) === 'empty') {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      editor.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
      await sleep(180);
    }
    if (draftState(text) === 'empty' && editor.isConnected) {
      focusAndPlaceCaret(editor, true);
      document.execCommand('insertText', false, text);
      await sleep(140);
    }
    if (draftState(text) === 'empty' && editor.isConnected && !editor.hasAttribute('data-slate-editor')) {
      editor.innerHTML = '';
      for (const line of text.split('\n')) {
        const p = document.createElement('p');
        if (line) p.textContent = line;
        else p.appendChild(document.createElement('br'));
        editor.appendChild(p);
      }
      fireInput(editor, 'insertText', text, true);
      await sleep(150);
    }
  }

  const findSendButton = (field: HTMLElement) =>
    [...(field.closest('form') ?? document).querySelectorAll<HTMLButtonElement>(site.send)].find(
      (b) => isVisible(b) && !b.matches(':disabled,[aria-disabled=true]')
    );

  async function submitPrompt({ text, markdownAttachment, attachments, temporary: privateMode, remoteId: expected }: Dispatch, beforeSend: () => void) {
    const editor = await until(() => visible(site.editor), '找不到输入框');
    if (draftState(text) === 'different') {
      if (!site.clearDraftOnConflict) throw Error('网页有其他草稿，已保留。请先处理该草稿或打开空白新对话');
      await clearEditor(editor);
      if (editorText(visible(site.editor) ?? editor) !== '') throw Error('未能清空网页已有草稿，请检查网页输入框后重试');
    }
    const files = (attachments ?? []).map(({ name, type, base64 }) => {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], name, { type });
    });
    if (markdownAttachment) {
      let name = 'context.md';
      while (files.some((f) => f.name === name)) name = '_' + name;
      files.push(new File([markdownAttachment], name, { type: 'text/markdown' }));
    }
    const composer = () => composerOf(visible(site.editor) ?? editor);
    const previews = () => {
      const root = composer();
      const labels = [...root.querySelectorAll<HTMLElement>('[title],[aria-label],img[alt]')]
        .filter(isVisible)
        .flatMap((el) => [el.title, el.getAttribute('aria-label'), el.getAttribute('alt')]);
      return {
        text: root.innerText,
        labels,
        images: [...root.querySelectorAll<HTMLElement>('img[src^="blob:"],img[src^="data:image/"]')].filter(isVisible).length,
      };
    };
    if (hasPendingFiles(editor)) throw Error('网页输入框已有附件，请先处理后重试');
    let confirmed = () => true;
    if (files.length) {
      const initial = previews();
      const images = files.filter((f) => f.type.startsWith('image/')).length;
      const hasName = (snapshot: typeof initial, name: string) =>
        snapshot.text.includes(name) || snapshot.labels.some((s) => s?.includes(name));
      confirmed = () => {
        const current = previews();
        if ([...composer().querySelectorAll<HTMLElement>('[role="alert"],[data-state="error"]')]
          .some((el) => isVisible(el) && /失败|不支持|错误|过大|failed|unsupported|error|too large/i.test(el.innerText)))
          throw Error('网页提示附件上传失败，未发送。请检查文件格式和大小');
        return files.every((file) =>
          (file.type.startsWith('image/') && current.images - initial.images >= images) ||
          (hasName(current, file.name) && !hasName(initial, file.name))
        ) && ![...composer().querySelectorAll<HTMLElement>('[role="progressbar"],[aria-busy="true"],progress')].some(isVisible);
      };
      const data = new DataTransfer();
      for (const file of files) data.items.add(file);
      const input = composer().querySelector<HTMLInputElement>(site.file) ?? document.querySelector<HTMLInputElement>(site.file);
      if (input && (input.multiple || files.length === 1)) {
        input.files = data.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      } else editor.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
      await until(confirmed, '未确认全部附件上传成功，未发送。请检查网页输入框中的附件', 60000);
    }
    if (draftState(text) === 'empty') await insertTextIntoEditor(visible(site.editor) ?? editor, text);
    const send = await until(
      () => { const f = visible(site.editor); return f && confirmed() ? findSendButton(f) ?? (site.enterToSend ? f : undefined) : undefined; },
      '网页发送按钮不可用，请检查网页输入框和附件状态',
      files.length ? 30000 : 8000
    );
    if (draftState(text) !== 'same') throw Error('网页输入与问题不符，已停止发送');
    if (expected && expected !== remoteId()) throw Error('会话状态发生变化，未发送');
    if (location.hostname === 'chatgpt.com' && !!privateMode !== temporary()) throw Error('会话状态发生变化，未发送');
    if (visible(site.stop)) throw Error('网页正在生成回复，未发送');

    beforeSend();
    if (site.enterToSend && send.matches(site.editor)) dispatchKey(send, 'Enter', 13);
    else triggerRealClick(send);
    if (LIVE_HOST_RE.test(location.hostname)) {
      await sleep(420);
      if (draftState(text) === 'same' && confirmed() && !isNetBusy() && !visible(site.stop)) {
        const liveEd = visible(site.editor);
        const liveBtn = liveEd ? findSendButton(liveEd) : undefined;
        const form = liveEd?.closest('form');
        if (form && typeof form.requestSubmit === 'function') {
          try { form.requestSubmit(liveBtn); } catch { if (liveBtn) triggerRealClick(liveBtn); }
        } else if (liveBtn) triggerRealClick(liveBtn);
        await sleep(260);
        if (draftState(text) === 'same' && confirmed() && !isNetBusy() && liveEd) {
          focusAndPlaceCaret(liveEd, false);
          dispatchKey(liveEd, 'Enter', 13);
        }
      }
    }
  }

  const turnIdentity = (el: HTMLElement): string | HTMLElement =>
    el.getAttribute('data-turn-id') ||
    (!site.repeatedTestIds && el.getAttribute('data-testid')) ||
    el.getAttribute('data-turn-key') ||
    el.getAttribute('data-message-id') ||
    (site.repeatedTestIds && el.closest('[data-message-id]')?.getAttribute('data-message-id')) ||
    el.closest('[data-turn-id]')?.getAttribute('data-turn-id') ||
    el.closest('[data-testid^="conversation-turn-"]')?.getAttribute('data-testid') ||
    el.closest('[data-turn-key]')?.getAttribute('data-turn-key') ||
    el;

  function watchNew(selector: string) {
    const prev = new Set([...document.querySelectorAll<HTMLElement>(selector)].map(turnIdentity));
    return () => {
      const nodes = document.querySelectorAll<HTMLElement>(selector);
      for (let i = nodes.length - 1; i >= 0; i--) {
        const node = nodes[i];
        if (prev.has(turnIdentity(node))) continue;
        // A provider may match both the full turn and each individual Markdown chunk.
        let turn = node;
        for (let parent = node.parentElement?.closest<HTMLElement>(selector); parent && !prev.has(turnIdentity(parent)); parent = parent.parentElement?.closest<HTMLElement>(selector))
          turn = parent;
        return turn;
      }
      return undefined;
    };
  }

  function cleanAndTurndown(el: HTMLElement, details?: Map<Element, string>): string {
    const clone = document.implementation.createHTMLDocument('').importNode(el, true);
    const origImgs = el.querySelectorAll<HTMLImageElement>('img');
    clone.querySelectorAll('img').forEach((img, i) => {
      const src = resolveImgSrc(origImgs[i]);
      if (src) img.setAttribute('src', src);
      img.removeAttribute('srcset');
    });
    if (details?.size) {
      const direct = details.get(el);
      if (direct) return direct;
      const originals = el.querySelectorAll('*');
      clone.querySelectorAll('*').forEach((node, i) => {
        const block = details.get(originals[i]);
        if (!block) return;
        const slot = clone.ownerDocument.createElement('div');
        slot.setAttribute('data-chatbase-details', block);
        slot.textContent = 'details';
        node.replaceWith(slot);
      });
    }
    Array.from(clone.querySelectorAll('button, a')).forEach((w) => {
      if (!clone.contains(w)) return;
      const imgs = Array.from(w.querySelectorAll<HTMLImageElement>('img')).filter((img) => !isTinyIconOrAvatar(img, resolveImgSrc(img)));
      if (!imgs.length) return;
      const box = document.createElement('div');
      imgs.forEach((img) => box.appendChild(img.cloneNode(true)));
      const caption = (w.textContent || '').trim();
      if (caption) {
        const p = document.createElement('p');
        p.textContent = caption;
        box.appendChild(p);
      }
      w.replaceWith(box);
    });
    clone.querySelectorAll(`.sr-only,[class*="sr-only"],[hidden],[data-testid*="thought"],[role=toolbar],${THOUGHT_OR_USER_RE}`).forEach((n) => n.remove());
    clone.querySelectorAll('[data-d-component=divider]').forEach(n => n.replaceWith(clone.ownerDocument.createElement('hr')));
    return md
      .turndown(clone)
      .trim()
      .replace(/^#{1,6}\s*(?:ChatGPT|Gemini|Claude)\s*(?:said|说)\s*[:：]?\s*(?:ChatGPT|Gemini|Claude)?\s*\n*/i, '')
      .trim();
  }

  function responseBodies(answer: HTMLElement, rich = false) {
    const selector = site.body + ',[data-dil-response],[data-message-author-role=assistant]';
    if (answer.matches(selector) || !answer.querySelector(selector)) return [answer];
    const bodies: HTMLElement[] = [];
    const components = selector + ',[data-d-component],figure,canvas,iframe';
    for (const node of answer.querySelectorAll<HTMLElement>(rich ? components + ',aside,table,section,div' : components)) {
      if (node.closest(THOUGHT_OR_USER_RE + ',[hidden],.sr-only,[data-testid*="thought"],nav,footer,[role=toolbar]') ||
          bodies.some(body => body.contains(node)) || getComputedStyle(node).display === 'none') continue;
      if (!node.matches(components)) {
        if (node.querySelector(selector) || node.querySelector('[data-testid*="action-button"],[role=toolbar]')) continue;
        const css = getComputedStyle(node);
        if (css.backgroundColor === 'rgba(0, 0, 0, 0)' && css.backgroundImage === 'none' &&
            !node.matches('table,aside') && !css.display.includes('grid')) continue;
      }
      bodies.push(node);
    }
    return bodies.length ? bodies : [answer];
  }

  function extractFullTurnMarkdown(answer: HTMLElement, details?: Map<Element, string>, bodies = responseBodies(answer)): string {
    const standalone = [...answer.querySelectorAll<HTMLImageElement>('img')].filter(
      (img) => !bodies.some((b) => b.contains(img)) && !img.closest(`a[href*="/profile"],${THOUGHT_OR_USER_RE}`) && !isTinyIconOrAvatar(img, resolveImgSrc(img))
    );
    const segments = [
      ...bodies.map((node) => ({ node, kind: 'body' as const })),
      ...standalone.map((node) => ({ node, kind: 'img' as const })),
    ].sort((a, b) => (a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    return segments
      .map((s) => {
        if (s.kind === 'body') return cleanAndTurndown(s.node, details);
        const img = s.node as HTMLImageElement, src = resolveImgSrc(img);
        return src ? formatImgMd(img, src) : '';
      })
      .filter(Boolean)
      .join('\n\n')
      .trim();
  }

  async function userContent(node: HTMLElement, imagesReady = false) {
    const bubble = node.querySelector<HTMLElement>('[data-user-message-bubble], [data-message-author-role=user] .whitespace-pre-wrap, .query-text, [data-testid="message_text_content"]') ?? node;
    const copy = bubble.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('button,.sr-only,script,style').forEach((n) => n.remove());
    if (historySelectors) {
      copy.querySelectorAll('br').forEach(n => n.replaceWith('\n'));
      copy.querySelectorAll('p, .query-text-line').forEach(n => n.append('\n'));
    }
    const text = copy.innerText || copy.textContent || '';
    if (!imagesReady) await prepareTurnImages(node);
    const images = [...node.querySelectorAll('img')].flatMap((img) => {
      const src = resolveImgSrc(img);
      return isTinyIconOrAvatar(img, src) ? [] : [formatImgMd(img, src)];
    });
    return [text.trim(), ...images].filter(Boolean).join('\n\n');
  }

  async function capture(answer: HTMLElement, widgetFrame?: HTMLIFrameElement, imagesReady = false) {
    if (!imagesReady) await prepareTurnImages(answer);
    const bodies = responseBodies(answer, !site.repeatedTestIds);
    const { details, finish } = await captureInteractions(bodies, cleanAndTurndown, extractTexSource, widgetFrame);
    // Opening an explanation can briefly mark the conversation busy, even in an old turn.
    for (let i = 0; i < 12 && isNetBusy() && !visible(site.stop); i++) await sleep(150);
    return finish(extractFullTurnMarkdown(answer, details, bodies));
  }

  const isAnswerStillGenerating = (answer: HTMLElement, state: string) =>
    state === 'STREAMING' ||
    isNetBusy() ||
    !!answer.querySelector('.result-streaming,[data-is-streaming="true"],.streaming-animation,[role="progressbar"]:not([aria-valuenow])') ||
    [...answer.querySelectorAll<HTMLImageElement>('img')].some((img) => img.loading !== 'lazy' && !img.complete && !isTinyIconOrAvatar(img, resolveImgSrc(img)));

  async function recapture(expected: string, question: string) {
    function inspect() {
      if (!expected || expected !== remoteId() || temporary()) throw Error('原网页会话已切换或为临时对话');
      const state = checkReadyState();
      if (state === 'LOGIN_REQUIRED' || state === 'CAPTCHA_REQUIRED') throw Error(state);
      if (state === 'STREAMING') throw Error('网页正在生成回复，请完成后再同步');
      const turn = lastChatGPTTurn();
      if (!turn) return { pending: '原网页尚未显示同一轮的提问和回答' };
      const { prompt, answer } = turn;
      if (answer.querySelector('[data-d-component=loading-block]')) return { pending: '原网页的图文卡片尚未加载完成' };
      if (isAnswerStillGenerating(answer, state)) return { pending: '原网页的回复或图片仍在加载' };
      if (!answer.textContent?.trim() && !answer.querySelector('img,svg,iframe,canvas,[data-d-component]')) return { pending: '原网页的回答尚为空' };
      const signature = JSON.stringify([
        answer.closest('[data-turn-key]')?.getAttribute('data-turn-key'), prompt.textContent,
        answer.textContent, answer.querySelectorAll('table,[data-d-component]').length,
        [...answer.querySelectorAll('img')].map(img => img.getAttribute('src')),
      ]);
      return { prompt, answer, signature };
    }
    // Retry incomplete pages in the worker, where background tab timer throttling cannot
    // consume the entire retry window. Equivalent React remounts keep the same signature.
    const first = inspect();
    if (!first.answer) return { pending: first.pending };
    await sleep(500);
    const turn = inspect();
    if (!turn.answer) return { pending: turn.pending };
    if (turn.signature !== first.signature) return { pending: '原网页的问答内容仍在变化' };
    const original = normalizeText(await userContent(turn.prompt));
    const local = normalizeText(question);
    if (!local || !(original === local || original.endsWith(' ' + local) || original.startsWith(local + ' ![')))
      throw Error('未匹配到最后一轮提问，已保留本地记录');
    const result = await capture(turn.answer);
    const latest = inspect();
    if (!latest.answer || latest.answer !== turn.answer || latest.prompt !== turn.prompt)
      throw Error('读取时网页问答发生变化，已保留本地记录');
    return { ...result, remoteId: expected };
  }

  function observeAssistantResponse(
    onSubmitted: () => void,
    onDelta: (content: string) => void,
    onVisualWidget: (widget: Widget) => void,
    onComplete: (remoteId?: string, figures?: Figure[]) => void,
    onError: (reason: string) => void
  ) {
    const newUser = watchNew(site.user), newAnswer = watchNew(site.answer), isLive = LIVE_HOST_RE.test(location.hostname);
    let submitted = false, finishing = false, last = '', lastFp = '', source = '', frame: HTMLIFrameElement | null = null;
    const start = Date.now();
    let changed = start;

    const receive = (e: MessageEvent) => {
      if (frame && e.source === frame.contentWindow && (e.origin === 'null' || /^https:\/\/[\w.-]+\.oaiusercontent\.com$/.test(e.origin)) && e.data?.type === 'CHATBASE_FRAME' && typeof e.data.source === 'string')
        source = e.data.source;
    };
    window.addEventListener('message', receive);
    const stop = () => { clearInterval(timer); window.removeEventListener('message', receive); };

    const timer = setInterval(async () => {
      if (finishing) return;
      const state = checkReadyState();
      if (state === 'CAPTCHA_REQUIRED' || state === 'LOGIN_REQUIRED' || Date.now() - start > 270000) {
        stop();
        return onError(state.endsWith('REQUIRED') ? state : '等待网页回复超时');
      }
      const answer = newAnswer();
      if (!submitted) {
        const ed = visible(site.editor);
        if (answer || state === 'STREAMING' || newUser() || (isLive && ed && editorText(ed) === '')) {
          submitted = true;
          changed = Date.now();
          onSubmitted();
        } else if (Date.now() - start > (isLive ? 14000 : 8000)) {
          stop();
          return onError('网页未确认发送，请检查网页中的消息或草稿后再试');
        }
      }
      if (!answer) return;

      const rawText = answer.textContent ?? '';
      const fp = `${rawText.length}:${rawText.slice(-32)}:${answer.querySelectorAll('img,table,svg,iframe').length}`;
      const text = fp === lastFp && last ? last : extractFullTurnMarkdown(answer);
      lastFp = fp;

      const svg = answer.querySelector<SVGSVGElement>('svg[viewBox]:not(button svg,.katex svg,[aria-hidden=true])');
      frame = answer.querySelector('iframe');
      if (frame && !frame.srcdoc && !source) frame.contentWindow?.postMessage({ type: 'CHATBASE_CAPTURE' }, '*');
      const markup = frame?.srcdoc || source;
      const html = markup.length <= 2_000_000 && !/<script\b[^>]*\bsrc\s*=/i.test(markup) ? markup : '';

      const stillGenerating = isAnswerStillGenerating(answer, state);
      const lastNetAt = Number(document.documentElement?.dataset.chatbaseLastNetAt || 0);
      if (stillGenerating || lastNetAt > changed) changed = Math.max(changed, lastNetAt || Date.now(), Date.now());
      if (text !== last) {
        last = text;
        changed = Date.now();
        onDelta(text);
      }

      const hasFooterDone = site.turnDone ? !!answer.querySelector(site.turnDone) : false;
      const requiredQuietMs = frame && !html ? 6000 : hasFooterDone ? 900 : isLive ? 9500 : site.repeatedTestIds ? 3500 : 1500;
      if (!(text || html || svg || frame || answer.querySelector('canvas,[data-d-component=card]')) || stillGenerating || Date.now() - changed < requiredQuietMs) return;

      finishing = true;
      stop();
      const { content: finalText, figures } = await capture(answer, html && frame ? frame : undefined).catch(() => ({ content: text, figures: [] }));
      if (finalText && finalText !== last) onDelta((last = finalText));

      if (html || (svg && !svg.closest('[data-dil-response]') && !figures.length)) {
        const svgW = svg ? svg.viewBox?.baseVal?.width || svg.clientWidth || 100 : 0;
        if (html || svgW >= 64) {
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

  function composerState(text: string) {
    const field = visible(site.editor);
    return field && (location.hostname === 'chatgpt.com' || site.repeatedTestIds) && hasPendingFiles(field) ? 'different' : draftState(text);
  }

  const historySelectors = location.hostname === 'chatgpt.com' ? undefined : { user: site.user, assistant: site.answer, done: site.turnDone };
  return { historySelectors, discardHistoryDraft, prepareImages: prepareTurnImages, draftState: composerState, hasAnswers, trySpaNewChat, temporary, checkReadyState, startNewChat, submitPrompt, observeAssistantResponse, recapture, remoteId, capture, userContent, ...picker };
}
