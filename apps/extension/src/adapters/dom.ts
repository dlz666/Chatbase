import { captureInteractions } from './interactive';
import TurndownService from 'turndown';
import type { Dispatch, Widget, Figure, ModelOption } from '../../../../shared/bridge';

const md = new TurndownService({ codeBlockStyle: 'fenced', headingStyle: 'atx' });
md.remove(['script', 'style', 'button', 'iframe', 'nav', 'footer']);

md.addRule('details', {
  filter: (el) => el.hasAttribute('data-chatbase-details'),
  replacement: (_, el) => '\n\n' + (el as Element).getAttribute('data-chatbase-details') + '\n\n',
});

function cleanTexDelimiters(raw: string): string {
  let s = raw.trim();
  if (s.startsWith('$$') && s.endsWith('$$') && s.length > 4) s = s.slice(2, -2).trim();
  else if (s.startsWith('$') && s.endsWith('$') && s.length > 2) s = s.slice(1, -1).trim();
  else if (s.startsWith('\\(') && s.endsWith('\\)')) s = s.slice(2, -2).trim();
  else if (s.startsWith('\\[') && s.endsWith('\\]')) s = s.slice(2, -2).trim();
  return s;
}

function parseEm(val?: string | null): number | null {
  if (!val) return null;
  const m = val.match(/(-?\d+(?:\.\d+)?)em/);
  return m ? Number(m[1]) : null;
}

function reconstructKatexNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\u200b/g, '').replace(/\u2212/g, '-');
  }
  if (!(node instanceof Element)) return '';

  const cl = node.classList;
  if (
    cl.contains('katex-mathml') ||
    cl.contains('strut') ||
    cl.contains('pstrut') ||
    cl.contains('vlist-s') ||
    cl.contains('nulldelimiter') ||
    cl.contains('frac-line') ||
    cl.contains('hide-tail') ||
    node.tagName.toLowerCase() === 'svg'
  ) {
    return '';
  }

  if (cl.contains('mfrac')) {
    const vlist =
      node.querySelector(':scope > .vlist-t > .vlist-r > .vlist') ?? node.querySelector('.vlist');
    if (vlist) {
      const layers = Array.from(vlist.children)
        .filter((child) => !child.querySelector(':scope > .frac-line'))
        .map((child) => ({
          top: parseEm((child as HTMLElement).style?.top) ?? 0,
          text: Array.from(child.childNodes).map(reconstructKatexNode).join('').trim(),
        }))
        .filter((l) => l.text.length > 0)
        .sort((a, b) => a.top - b.top);
      if (layers.length >= 2) {
        return `\\frac{${layers[0].text}}{${layers[layers.length - 1].text}}`;
      }
    }
  }

  if (cl.contains('msupsub')) {
    const vlist =
      node.querySelector(':scope > .vlist-t > .vlist-r > .vlist') ?? node.querySelector('.vlist');
    if (vlist) {
      let sub = '';
      let sup = '';
      for (const child of Array.from(vlist.children)) {
        const text = Array.from(child.childNodes).map(reconstructKatexNode).join('').trim();
        if (!text) continue;
        const top = parseEm((child as HTMLElement).style?.top);
        const pstrut = child.querySelector<HTMLElement>(':scope > .pstrut');
        const pHeight = parseEm(pstrut?.style?.height) ?? 2.7;
        const shift = top !== null ? pHeight + top : 0;
        if (shift > 0.02) sub = text;
        else sup = text;
      }
      return (sub ? `_{${sub}}` : '') + (sup ? `^{${sup}}` : '');
    }
  }

  if (cl.contains('sqrt')) {
    const rootIdx = node.querySelector(':scope > .root');
    const body = node.querySelector('.svg-align');
    const inner = body
      ? Array.from(body.childNodes).map(reconstructKatexNode).join('').trim()
      : '';
    const n = rootIdx
      ? Array.from(rootIdx.childNodes).map(reconstructKatexNode).join('').trim()
      : '';
    if (inner) return n ? `\\sqrt[${n}]{${inner}}` : `\\sqrt{${inner}}`;
  }

  if (cl.contains('mop')) {
    const raw = Array.from(node.childNodes).map(reconstructKatexNode).join('').trim();
    if (/^[a-zA-Z]+$/.test(raw)) return `\\operatorname{${raw}} `;
    return raw;
  }

  if (cl.contains('mopen') && cl.contains('delimcenter')) {
    const raw = Array.from(node.childNodes).map(reconstructKatexNode).join('').trim();
    if (raw) return `\\left${raw}`;
  }
  if (cl.contains('mclose') && cl.contains('delimcenter')) {
    const raw = Array.from(node.childNodes).map(reconstructKatexNode).join('').trim();
    if (raw) return `\\right${raw}`;
  }

  if (cl.contains('text')) {
    const raw = Array.from(node.childNodes).map(reconstructKatexNode).join('');
    if (raw.trim()) return `\\text{${raw}}`;
  }

  return Array.from(node.childNodes).map(reconstructKatexNode).join('');
}

function extractTexSource(el: Element): string {
  // Tier 1: Explicit source attributes (Gemini .math-inline[data-math] / .math-block[data-math], etc.)
  const attr =
    el.getAttribute('data-math') ||
    el.getAttribute('data-latex') ||
    el.getAttribute('data-tex');
  if (attr && attr.trim()) return cleanTexDelimiters(attr);

  // Tier 2: KaTeX / MathML <annotation>
  const ann =
    el.querySelector('annotation[encoding="application/x-tex"]') ?? el.querySelector('annotation');
  if (ann?.textContent?.trim()) return cleanTexDelimiters(ann.textContent);

  // Tier 3: Structural fallback for output:"html"-only KaTeX (e.g. inside Gemini <table-block>)
  const htmlRoot = el.matches('.katex-html') ? el : el.querySelector('.katex-html') ?? el;
  return reconstructKatexNode(htmlRoot).trim();
}

function isMathElement(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  if (
    (node.hasAttribute('data-math') && !!(node.getAttribute('data-math') || '').trim()) ||
    (node.hasAttribute('data-latex') && !!(node.getAttribute('data-latex') || '').trim()) ||
    (node.hasAttribute('data-tex') && !!(node.getAttribute('data-tex') || '').trim())
  ) {
    return true;
  }
  if (node.matches('.katex-display,.katex')) return true;
  if (node.matches('math') && !!node.querySelector('annotation')) return true;
  return false;
}

// Extract raw LaTeX from data-math, KaTeX/MathML annotations, or structural .katex-html fallback
md.addRule('tex', {
  filter: isMathElement,
  replacement: (_, node) => {
    const el = node as Element;
    const tex = extractTexSource(el);
    if (!tex) return '';
    const isDisplay =
      el.matches('.katex-display,.math-block,[display=block]') ||
      !!el.querySelector('.katex-display,[display=block]');
    return isDisplay ? '\n\n$$' + tex + '$$\n\n' : '$' + tex + '$';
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
          .replace(/\$\$([\s\S]*?)\$\$/g, (_, tex) => '$' + tex.replace(/\r?\n+/g, ' ').trim() + '$')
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

export interface ModelPickerConfig {
  triggers: string[];
  fallbackTriggers?: string[];
  triggerTextRegex: RegExp;
  menu: string;
  item: string;
  subMenuTriggers?: RegExp;
  thinkingTrigger?: RegExp;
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
  modelPicker?: ModelPickerConfig;
}

const ICON_LIGATURES =
  /^(keyboard_arrow_down|keyboard_arrow_up|keyboard_arrow_right|expand_more|expand_less|arrow_drop_down|arrow_drop_up|chevron_right|chevron_left|chevron_down|check|check_circle|done|radio_button_checked|radio_button_unchecked|auto_awesome|sparkles?|bolt|psychology|diamond|lock|star|verified|new_releases|info|help|more_vert|more_horiz|close)$/i;

const IGNORED_UI_TEXT_SELECTOR =
  'svg,mat-icon,.mat-icon,.material-icons,.material-symbols-outlined,.material-symbols-rounded,.google-symbols,.sr-only,[class*="sr-only"],script,style';

const SKIP_MODEL_ITEM_RE =
  /^(upgrade|get\s+plus|get\s+pro|subscribe|temporary|new\s+chat|settings|manage|customize|learn\s+more|升级|订阅|临时对话|新对话|设置|管理|了解更多)/i;

const BADGE_ONLY_RE = /^(新|new|beta|preview)$/i;

const GENERIC_BRAND_RE = /^(chatgpt|gemini|claude)$/i;

const MODEL_ALIAS_GROUPS: string[][] = [
  ['auto', '自动'],
  ['instant', '即时', '快速回答'],
  ['fast', 'flash', '快速', '极速'],
  ['thinking', 'think', 'reasoning', '思考', '思考型', '推理', '深度思考'],
  ['pro', '专业', '专业版', '进阶'],
  ['deep research', '深度研究'],
  ['低', 'low', 'light', 'minimal'],
  ['中', 'medium', 'standard', 'balanced', '适中'],
  ['高', 'high', 'extended', 'heavy', 'max'],
  ['sonnet'],
  ['opus'],
  ['haiku'],
];

function extractVisualLines(root: HTMLElement): string[] {
  const lines: string[] = [];
  let current: string[] = [];

  const flush = () => {
    const joined = current.join(' ').replace(/\s+/g, ' ').trim();
    if (joined && !ICON_LIGATURES.test(joined)) {
      lines.push(joined);
    }
    current = [];
  };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const raw = (node.textContent ?? '').replace(/\u00a0/g, ' ');
      const parts = raw.split(/\r?\n/);
      parts.forEach((part, idx) => {
        if (idx > 0) flush();
        const clean = part.replace(/\s+/g, ' ').trim();
        if (clean && !ICON_LIGATURES.test(clean)) current.push(clean);
      });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.matches(IGNORED_UI_TEXT_SELECTOR)) return;
    if (node.tagName === 'BR') {
      flush();
      return;
    }
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return;

    const isVerticalBlock =
      style.display === 'block' ||
      style.display === 'list-item' ||
      style.display === 'table-row' ||
      (style.display === 'flex' && style.flexDirection.startsWith('column')) ||
      (style.display === 'grid' && node.children.length > 1);

    if (isVerticalBlock) flush();
    for (const child of Array.from(node.childNodes)) {
      walk(child);
    }
    if (isVerticalBlock) flush();
  };

  walk(root);
  flush();

  const deduped: string[] = [];
  for (const line of lines) {
    if (deduped[deduped.length - 1] !== line) deduped.push(line);
  }
  return deduped;
}

function normModelKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u00a0\-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function aliasGroupFor(key: string): string[] | undefined {
  return MODEL_ALIAS_GROUPS.find((group) => group.includes(key));
}

function scoreModelMatch(requested: string, label: string, description = ''): number {
  const req = normModelKey(requested);
  const cand = normModelKey(label);
  const desc = normModelKey(description);
  if (!req || !cand) return 0;

  if (req === cand) return 100;

  const reqGroup = aliasGroupFor(req);
  if (reqGroup && reqGroup.includes(cand)) return 95;

  // Guard against confusing mini/nano/flash variants with base models
  const variants = ['mini', 'nano', 'flash', 'pro', 'thinking', 'instant', 'ultra'];
  let variantConflict = false;
  for (const v of variants) {
    const reqHas = new RegExp(`(?:^|\\s)${v}(?:$|\\s)`).test(req);
    const candHas = new RegExp(`(?:^|\\s)${v}(?:$|\\s)`).test(cand);
    if (reqHas !== candHas && (v === 'mini' || v === 'nano')) {
      variantConflict = true;
    }
  }

  const escaped = req.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRe = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`);
  if (wordRe.test(cand)) {
    return variantConflict ? 70 : 88;
  }

  if (reqGroup) {
    for (const alias of reqGroup) {
      const aEsc = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const isCjk = /[\u4e00-\u9fff]/.test(alias);
      const matched = isCjk ? cand.includes(alias) : new RegExp(`(?:^|\\s)${aEsc}(?:$|\\s)`).test(cand);
      if (matched) return variantConflict ? 65 : 80;
    }
  }

  if (cand.includes(req) || (req.length >= 4 && req.includes(cand) && !GENERIC_BRAND_RE.test(cand))) {
    return variantConflict ? 50 : 62;
  }

  if (desc) {
    if (desc === req) return 84;
    if (wordRe.test(desc)) return 78;
    if (req.length >= 3 && desc.includes(req)) return 52;
    if (reqGroup && reqGroup.some((a) => a.length >= 2 && desc.includes(a))) return 45;
  }

  return 0;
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

  async function clearEditor(editor: HTMLElement) {
    focusAndPlaceCaret(editor, true);

    if (editor instanceof HTMLTextAreaElement) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(editor, '');
      editor.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          data: null,
          inputType: 'deleteContentBackward',
        })
      );
      editor.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    try {
      document.execCommand('selectAll', false);
      document.execCommand('delete', false);
    } catch {
      // ignore
    }
    editor.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        composed: true,
        data: null,
        inputType: 'deleteContentBackward',
      })
    );
    await sleep(120);

    if (editor.isConnected && editorText(editor) !== '') {
      const isQuill = editor.classList.contains('ql-editor') || !!editor.closest('rich-textarea');
      editor.innerHTML = isQuill ? '<p><br></p>' : '';
      if (isQuill) editor.classList.add('ql-blank');
      editor.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          data: null,
          inputType: 'deleteContentBackward',
        })
      );
      editor.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(140);
    }
  }

  function findModelTrigger(): HTMLElement | undefined {
    const picker = site.modelPicker;
    if (!picker) return undefined;

    for (const sel of picker.triggers) {
      const el = visible(sel);
      if (el) return el;
    }

    for (const sel of picker.fallbackTriggers ?? []) {
      const candidates = [...document.querySelectorAll<HTMLElement>(sel)].filter(
        (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
      );
      for (const el of candidates) {
        const text = extractVisualLines(el).join(' ');
        const aria = el.getAttribute('aria-label') ?? '';
        if (picker.triggerTextRegex.test(text) || picker.triggerTextRegex.test(aria)) {
          return el;
        }
      }
    }
    return undefined;
  }

  function currentModel(): string | undefined {
    const trigger = findModelTrigger();
    if (!trigger) return undefined;
    const lines = extractVisualLines(trigger);
    const label = lines.join(' ').replace(/\s+/g, ' ').trim();
    if (!label) return undefined;
    return label.slice(0, 100);
  }

  function findOpenMenus(trigger?: HTMLElement): HTMLElement[] {
    const picker = site.modelPicker;
    if (!picker) return [];
    const results: HTMLElement[] = [];

    const controlledId = trigger?.getAttribute('aria-controls');
    if (controlledId) {
      const controlled = document.getElementById(controlledId);
      if (
        controlled &&
        controlled.getClientRects().length > 0 &&
        getComputedStyle(controlled).visibility !== 'hidden'
      ) {
        results.push(controlled);
      }
    }

    for (const el of document.querySelectorAll<HTMLElement>(picker.menu)) {
      if (
        el.getClientRects().length > 0 &&
        getComputedStyle(el).visibility !== 'hidden' &&
        !results.includes(el)
      ) {
        results.push(el);
      }
    }
    return results;
  }

  interface ParsedMenuItem {
    el: HTMLElement;
    label: string;
    description?: string;
    isSubMenu: boolean;
    isThinkingMenu: boolean;
    checked: boolean;
  }

  function isItemChecked(el: HTMLElement): boolean {
    if (
      el.getAttribute('aria-checked') === 'true' ||
      el.getAttribute('aria-selected') === 'true' ||
      el.getAttribute('data-state') === 'checked' ||
      el.classList.contains('selected') ||
      el.classList.contains('is-selected')
    ) {
      return true;
    }
    const text = el.textContent ?? '';
    return /\b(check|check_circle|done)\b/i.test(text);
  }

  function readMenuItems(menus: HTMLElement[]): ParsedMenuItem[] {
    const picker = site.modelPicker;
    if (!picker) return [];
    const seenEl = new Set<HTMLElement>();
    const items: ParsedMenuItem[] = [];

    for (const menu of menus) {
      for (const el of menu.querySelectorAll<HTMLElement>(picker.item)) {
        if (seenEl.has(el)) continue;
        if (el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden') {
          continue;
        }
        if (el.matches(':disabled,[aria-disabled="true"]')) continue;
        seenEl.add(el);

        const rawLines = extractVisualLines(el);
        const filtered =
          rawLines.length > 1 ? rawLines.filter((l) => !BADGE_ONLY_RE.test(l)) : rawLines;
        const lines = filtered.length ? filtered : rawLines;
        if (!lines.length) continue;
        const label = lines[0].slice(0, 100);
        const description =
          lines.length > 1 ? lines.slice(1).join(' · ').slice(0, 160) : undefined;

        const isThinkingMenu = !!(picker.thinkingTrigger && picker.thinkingTrigger.test(label));
        const isSubMenu =
          !isThinkingMenu &&
          !!(
            picker.subMenuTriggers &&
            (picker.subMenuTriggers.test(label) || el.getAttribute('aria-haspopup') === 'menu')
          );

        if (!isSubMenu && !isThinkingMenu && SKIP_MODEL_ITEM_RE.test(label)) continue;
        items.push({
          el,
          label,
          description,
          isSubMenu,
          isThinkingMenu,
          checked: isItemChecked(el),
        });
      }
    }
    return items;
  }

  async function closeModelMenu(trigger?: HTMLElement) {
    const sendEsc = () => {
      const target = (document.activeElement as HTMLElement | null) ?? document.body;
      target.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true,
        })
      );
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true,
        })
      );
    };

    sendEsc();
    await sleep(120);
    if (findOpenMenus(trigger).length) {
      sendEsc();
      await sleep(120);
    }
    if (findOpenMenus(trigger).length && trigger?.getAttribute('aria-expanded') === 'true') {
      triggerRealClick(trigger);
      await sleep(120);
    }
  }

  async function openModelMenu(trigger: HTMLElement): Promise<ParsedMenuItem[]> {
    let menus = findOpenMenus(trigger);
    let items = readMenuItems(menus);
    if (!items.length) {
      triggerRealClick(trigger);
      for (const end = Date.now() + 2200; Date.now() < end; await sleep(120)) {
        menus = findOpenMenus(trigger);
        items = readMenuItems(menus);
        if (items.length) break;
      }
    }
    return items;
  }

  async function expandSubMenus(
    trigger: HTMLElement,
    initialItems: ParsedMenuItem[]
  ): Promise<ParsedMenuItem[]> {
    const subTriggers = initialItems.filter((item) => item.isSubMenu);
    if (!subTriggers.length) return initialItems;

    const merged = [...initialItems];
    const seenLabels = new Set(merged.map((m) => normModelKey(m.label)));

    for (const sub of subTriggers) {
      for (const type of ['pointerenter', 'mouseenter', 'pointermove'] as const) {
        sub.el.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, view: window }));
      }
      triggerRealClick(sub.el);
      await sleep(320);
      const latest = readMenuItems(findOpenMenus(trigger));
      for (const cand of latest) {
        if (cand.isSubMenu || cand.isThinkingMenu) continue;
        const key = normModelKey(cand.label);
        if (!seenLabels.has(key)) {
          seenLabels.add(key);
          merged.push(cand);
        }
      }
    }
    return merged;
  }

  async function openThinkingSubMenu(
    trigger: HTMLElement,
    baseItems: ParsedMenuItem[]
  ): Promise<ParsedMenuItem[]> {
    const thinkingRow = baseItems.find((i) => i.isThinkingMenu);
    if (!thinkingRow) return [];

    const existingEls = new Set(baseItems.map((i) => i.el));
    for (const type of ['pointerenter', 'mouseenter', 'pointermove'] as const) {
      thinkingRow.el.dispatchEvent(
        new MouseEvent(type, { bubbles: true, composed: true, view: window })
      );
    }
    await sleep(220);

    let subItems = readMenuItems(findOpenMenus(trigger)).filter(
      (i) => !existingEls.has(i.el) && !i.isThinkingMenu && !i.isSubMenu
    );
    if (!subItems.length) {
      triggerRealClick(thinkingRow.el);
      for (const end = Date.now() + 1400; Date.now() < end; await sleep(120)) {
        subItems = readMenuItems(findOpenMenus(trigger)).filter(
          (i) => !existingEls.has(i.el) && !i.isThinkingMenu && !i.isSubMenu
        );
        if (subItems.length) break;
      }
    }
    return subItems;
  }

  function detectThinkingFromTrigger(label?: string): string | undefined {
    if (!label) return undefined;
    const m = label.match(/(?:^|\s)(低|中|高|low|medium|high|light|standard|extended|heavy)$/i);
    return m?.[1];
  }

  async function listModels(): Promise<{
    current?: string;
    currentThinkingLevel?: string;
    models: ModelOption[];
    thinkingLevels?: ModelOption[];
  }> {
    const trigger = findModelTrigger();
    const active = currentModel();
    if (!trigger) {
      return {
        current: active,
        currentThinkingLevel: detectThinkingFromTrigger(active),
        models: active ? [{ id: active, label: active }] : [],
      };
    }

    const models: ModelOption[] = [];
    let thinkingLevels: ModelOption[] | undefined;
    let currentThinkingLevel = detectThinkingFromTrigger(active);
    const seen = new Set<string>();
    try {
      const topItems = await openModelMenu(trigger);
      const allItems = await expandSubMenus(trigger, topItems);
      for (const item of allItems) {
        if (item.isSubMenu || item.isThinkingMenu) continue;
        const key = normModelKey(item.label);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        models.push({
          id: item.label,
          label: item.label,
          description: item.description,
        });
      }

      const levelItems = await openThinkingSubMenu(trigger, allItems);
      if (levelItems.length) {
        const seenLvl = new Set<string>();
        thinkingLevels = [];
        for (const lvl of levelItems) {
          const k = normModelKey(lvl.label);
          if (!k || seenLvl.has(k)) continue;
          seenLvl.add(k);
          thinkingLevels.push({
            id: lvl.label,
            label: lvl.label,
            description: lvl.description,
          });
          if (lvl.checked) currentThinkingLevel = lvl.label;
        }
      }
    } finally {
      await closeModelMenu(trigger);
    }

    return { current: active, currentThinkingLevel, models, thinkingLevels };
  }

  async function selectModel(requested?: string, requestedThinking?: string): Promise<string> {
    const wanted = requested?.trim() ?? '';
    const wantedThinking = requestedThinking?.trim() ?? '';
    if (!wanted && !wantedThinking) return currentModel() ?? '';

    const active = currentModel();
    const modelAlreadyActive = !wanted || (!!active && scoreModelMatch(wanted, active) >= 85);
    const activeThinking = detectThinkingFromTrigger(active);
    const thinkingAlreadyActive =
      !wantedThinking ||
      (!!activeThinking && scoreModelMatch(wantedThinking, activeThinking) >= 90);

    if (modelAlreadyActive && thinkingAlreadyActive) {
      return active ?? [wanted, wantedThinking].filter(Boolean).join(' ');
    }

    const trigger = await until(
      () => findModelTrigger(),
      `未在网页中找到模型切换按钮，无法切换到「${wanted || wantedThinking}」`,
      5000
    );

    const pickBest = (items: ParsedMenuItem[], query: string) => {
      let best: ParsedMenuItem | undefined;
      let bestScore = 0;
      for (const item of items) {
        if (item.isSubMenu || item.isThinkingMenu) continue;
        const s = scoreModelMatch(query, item.label, item.description);
        if (s > bestScore) {
          bestScore = s;
          best = item;
        }
      }
      return bestScore >= 40 ? best : undefined;
    };

    let chosenModelLabel = '';
    if (wanted && !modelAlreadyActive) {
      let items = await openModelMenu(trigger);
      let target = pickBest(items, wanted);

      if (!target) {
        items = await expandSubMenus(trigger, items);
        target = pickBest(items, wanted);
      }

      if (!target) {
        const available = items
          .filter((i) => !i.isSubMenu && !i.isThinkingMenu)
          .map((i) => i.label)
          .slice(0, 6);
        await closeModelMenu(trigger);
        throw Error(
          available.length
            ? `网页模型菜单中未找到「${wanted}」（当前可选：${available.join(' / ')}），请点击模型选择器的「从网页同步」刷新`
            : `未能打开网页模型菜单以切换到「${wanted}」`
        );
      }

      chosenModelLabel = target.label;
      if (!target.checked) {
        triggerRealClick(target.el);
        await sleep(320);
        for (const end = Date.now() + 1200; Date.now() < end; await sleep(120)) {
          if (!findOpenMenus(trigger).length) break;
        }
      }
      if (findOpenMenus(trigger).length && !wantedThinking) {
        await closeModelMenu(trigger);
      }
      await sleep(160);
    }

    let chosenThinkingLabel = '';
    if (wantedThinking) {
      const nowThinking = detectThinkingFromTrigger(currentModel());
      if (!nowThinking || scoreModelMatch(wantedThinking, nowThinking) < 90) {
        const items = await openModelMenu(trigger);
        const levelItems = await openThinkingSubMenu(trigger, items);
        if (levelItems.length) {
          const targetLvl = pickBest(levelItems, wantedThinking);
          if (targetLvl) {
            chosenThinkingLabel = targetLvl.label;
            if (!targetLvl.checked) {
              triggerRealClick(targetLvl.el);
              await sleep(280);
            }
          }
        }
        if (findOpenMenus(trigger).length) {
          await closeModelMenu(trigger);
        }
        await sleep(160);
      } else {
        chosenThinkingLabel = nowThinking;
      }
    }

    const updated = currentModel();
    if (updated && !GENERIC_BRAND_RE.test(updated)) return updated;
    return [chosenModelLabel || wanted, chosenThinkingLabel || wantedThinking]
      .filter(Boolean)
      .join(' ');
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
      if (site.clearDraftOnConflict) {
        await clearEditor(editor);
        const freshEditor = visible(site.editor) ?? editor;
        if (editorText(freshEditor) !== '') {
          throw Error('未能清空网页已有草稿，请检查网页输入框后重试');
        }
      } else {
        throw Error('网页有其他草稿，已保留。请先处理该草稿或打开空白新对话');
      }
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
      const activeEditor = visible(site.editor) ?? editor;
      await insertTextIntoEditor(activeEditor, text);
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
    currentModel,
    listModels,
    selectModel,
  };
}
