import type { StaticFigure } from '../../../../shared/bridge';
import { MAX_SNAPSHOTS } from '../../../../shared/snapshot';
import { captureDiagram, type Reveal } from './diagram';

const component = (el: Element) => el.getAttribute('data-d-component');
const text = (el: Element) => el.textContent?.trim() ?? '';
const expand =
  /^(?:(?:自己做完后|点击|点此)?(?:展开|查看|显示)(?:参考|详细|完整)?(?:解析|解答|答案(?:[与和及]解析)?|步骤|提示|推导)|(?:show|reveal|view) (?:the )?(?:answer|solution|hint|explanation))$/i;
const collapse =
  /^(?:(?:收起|隐藏)(?:参考|详细|完整)?(?:解析|解答|答案(?:[与和及]解析)?|步骤|提示|推导)?|(?:hide|collapse)(?: (?:the )?(?:answer|solution|hint|explanation))?)$/i;
const toggleSelector =
  ':scope > button[type=button]:is([data-d-component=pressable],[data-d-component=button])';
type Markdown = (el: HTMLElement) => string;

function change(root: Element, act: () => void, ready: () => boolean) {
  return new Promise<boolean>((resolve) => {
    const finish = (ok: boolean) => {
      observer.disconnect();
      clearTimeout(timer);
      resolve(ok);
    };
    const observer = new MutationObserver(() => {
      if (ready()) finish(true);
    });
    const timer = setTimeout(() => finish(ready()), 2000);
    observer.observe(root, {
      subtree: true,
      attributes: true,
      childList: true,
      characterData: true,
    });
    act();
    if (ready()) finish(true);
  });
}

// Retain searchable answers to known disclosures. Never sample sliders or press presets.
async function disclosure(el: Element, markdown: Markdown, save: (anchor: string, reveal: Reveal) => string) {
  const isCard = component(el) === 'card';
  const button = () => el.querySelector<HTMLButtonElement>(toggleSelector);
  const first = button();
  const label = first ? text(first) : '';
  const open = collapse.test(label);
  const toggle =
    first &&
    !first.disabled &&
    !first.form &&
    ((expand.test(label) && !first.nextElementSibling) || (open && first.nextElementSibling));
  if (!toggle || (!isCard && first.previousElementSibling)) return;
  const split = [...el.children].indexOf(first);
  const section = (nodes: Element[]) => {
    const wrap = document.createElement('div');
    for (const node of nodes) wrap.append(node.cloneNode(true));
    return markdown(wrap);
  };
  const main = section([...el.children].slice(0, split));
  const setOpen = (want: boolean) =>
    change(
      el,
      () => button()?.click(),
      () => {
        const current = button();
        return (
          !!current &&
          !!current.nextElementSibling === want &&
          (want ? collapse : expand).test(text(current))
        );
      }
    );
  try {
    if (open || (await setOpen(true))) {
      // The disclosure opens before React has filled the new SVG images.
      // Allow its render to settle, then wait for actual inline sources.
      await new Promise((resolve) => setTimeout(resolve, 120));
      const ready = () =>
        !el.querySelector(
          '[data-d-component=loading-block],img[data-d-component=svg]:not([src^="data:image/svg+xml"])'
        );
      if (!ready()) await change(el, () => {}, ready);
      const details = section([...el.children].slice(split + 1));
      const current = button();
      if (details && current) {
        const show = open ? (/^[a-z]/i.test(label) ? 'Show explanation' : '查看解析') : label;
        const block = '<details><summary>' + show + '</summary>\n\n' + details + '\n\n</details>';
        return save([main, block].filter(Boolean).join('\n\n'), { button: current, label: show });
      }
    }
  } finally {
    const current = button();
    if (el.isConnected && current && (open ? expand : collapse).test(text(current))) {
      await setOpen(open);
    }
  }
}

const copyActions = 'copy-button,button[aria-label*="复制"],button[aria-label*="Copy" i],[data-testid*="copy_message"],[data-testid="copy-turn-action-button"]';
const skip = copyActions + ',' + 'pre,code,.katex,.katex-display,math,.sr-only,[hidden],[data-testid*="thought"],model-thoughts,' +
  '.thoughts-container,[data-message-author-role=user],nav,footer,[role=toolbar],script,style,template';
const visual = '[data-d-component=card],[data-d-component=grid],[data-d-component=row],' +
  '[data-d-component=slider],[data-d-component=select],[data-d-component=segmented-control],' +
  'canvas,iframe,figure,details,select,input[type=range],input[type=checkbox],input[type=radio],progress,meter,' +
  '[role=slider],[role=radiogroup],[role=listbox],[role=tablist],[role=switch]';

function painted(css: CSSStyleDeclaration) {
  return css.backgroundColor !== 'rgba(0, 0, 0, 0)' || css.backgroundImage !== 'none' || css.boxShadow !== 'none' ||
    [css.borderTopWidth, css.borderBottomWidth, css.borderLeftWidth, css.borderRightWidth].some(v => parseFloat(v) > 0);
}

function isVisual(el: Element, css: CSSStyleDeclaration, boundary: boolean) {
  if (el.matches(visual) || el.shadowRoot) return true;
  if (el.matches('button,[role=button]')) return !!text(el) && !el.matches('[data-testid*="action-button"]');
  if (el.matches('svg')) return !el.closest('button') && el.getBoundingClientRect().width >= 36;
  if (el.matches('hr,[data-d-component=divider],br')) return false;
  if (painted(css)) return true;
  // A single grid track around each list item or formula is a layout wrapper.
  if (el.children.length > 1 && ((css.display.includes('grid') && css.gridTemplateColumns.includes(' ')) ||
      (css.display.includes('flex') && !css.flexDirection.startsWith('column')))) return true;
  if (boundary) return false;
  if (el.parentElement && !el.matches('a,img') && css.color !== getComputedStyle(el.parentElement).color &&
      text(el) && !el.querySelector('.markdown,[data-dil-response]')) return true;
  return ['::before', '::after'].some(which => {
    const pseudo = getComputedStyle(el, which);
    return pseudo.content.startsWith('"') && (pseudo.content !== '""' || painted(pseudo));
  });
}

// Promote inline runs, cells and list items as a unit. Replacing an individual
// colored word with a block token breaks its sentence and Markdown numbering.
function containerFor(el: Element, body: HTMLElement) {
  const group = el.closest('table,[role=table],ul,ol,dl,blockquote,p,h1,h2,h3,h4,h5,h6,label');
  if (group && body.contains(group)) el = group;
  for (let p = el.parentElement; el !== body && p; p = p.parentElement) {
    if (p.matches('table,[role=table],ul,ol,dl,blockquote')) el = p;
    if (p === body) break;
  }
  while (el !== body && el.parentElement && getComputedStyle(el).display.startsWith('inline')) {
    const parent = el.parentElement;
    if (parent === body && ![...parent.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
        && ![...parent.children].every(c => getComputedStyle(c).display.startsWith('inline'))) break;
    el = parent;
  }
  return el;
}

function panels(bodies: HTMLElement[], disclosures: Map<Element, string>) {
  const blocks = new Set<Element>();
  const ancestors = new Set<Element>();
  for (const el of disclosures.keys()) {
    for (let p = el.parentElement; p; p = p.parentElement) ancestors.add(p);
  }
  function visit(el: Element, body: HTMLElement) {
    if (disclosures.has(el) || el.matches(skip)) return;
    const css = getComputedStyle(el);
    if (css.display === 'none' || css.visibility !== 'visible' || css.contentVisibility === 'hidden') return;
    if (!ancestors.has(el) && css.display !== 'contents' && isVisual(el, css, el === body)) {
      const block = containerFor(el, body);
      if (!ancestors.has(block) && block.getBoundingClientRect().width) {
        blocks.add(block);
        return;
      }
    }
    for (const child of el.children) {
      visit(child, body);
      if (blocks.has(el)) return;
    }
  }
  for (const body of bodies) visit(body, body);
  return blocks;
}

function panelMarkdown(el: Element, markdown: Markdown) {
  const wrap = document.implementation.createHTMLDocument('').createElement('div');
  const clone = wrap.ownerDocument.importNode(el, true);
  wrap.append(clone);
  // Keep control labels in searchable text even though ordinary turn actions
  // are stripped by the Markdown converter.
  const originals = [el, ...el.querySelectorAll('*')];
  [clone, ...clone.querySelectorAll('*')].forEach((item, i) => {
    const node = originals[i];
    if (node.matches('iframe')) {
      const frame = node as HTMLIFrameElement;
      item.replaceWith(frame.contentDocument?.body?.innerText?.trim() || frame.title || '交互内容');
    } else if (node.shadowRoot) {
      const shadow = wrap.ownerDocument.createDocumentFragment();
      for (const child of node.shadowRoot.childNodes) shadow.appendChild(wrap.ownerDocument.importNode(child, true));
      const slots = node.shadowRoot.querySelectorAll('slot');
      shadow.querySelectorAll('slot').forEach((slot, index) => {
        slot.replaceWith(...slots[index].assignedNodes({flatten: true}).map(n => wrap.ownerDocument.importNode(n, true)));
      });
      item.replaceChildren(shadow);
    }
  });
  wrap.querySelectorAll(copyActions).forEach(button => button.remove());
  for (const button of wrap.querySelectorAll('button')) button.replaceWith(...button.childNodes, ' ');
  return markdown(wrap) || (el as HTMLElement).innerText?.trim() || el.getAttribute('aria-label') || '［图示］';
}

export async function captureInteractions(bodies: HTMLElement[], markdown: Markdown, tex: (node: Element) => string,
  widgetFrame?: HTMLIFrameElement) {
  const details = new Map<Element, string>();
  // The original self-contained widget is rendered in its own sandbox.
  if (widgetFrame) details.set(widgetFrame, '');
  const pending = new Map<string, StaticFigure>();
  const prefix = 'cb' + crypto.randomUUID().replaceAll('-', '') + 'fig';
  let budget = 4_000_000;
  function save(el: Element, anchor: string, reveal?: Reveal) {
    if (pending.size >= MAX_SNAPSHOTS || anchor.length > 1_800_000 || anchor.length >= budget) return anchor;
    try {
      const figure = captureDiagram(el, anchor, tex, reveal, Math.min(2_500_000, budget - anchor.length));
      if (!figure) return anchor;
      const size = JSON.stringify(figure).length;
      if (size > budget) return anchor;
      budget -= size;
      const token = prefix + pending.size + 'end';
      pending.set(token, figure);
      return token;
    } catch {
      return anchor;
    }
  }

  for (const body of bodies) {
    for (const el of [body, ...body.querySelectorAll('[data-d-component=card],[data-d-component=box],[data-d-component=row]')]) {
      if (el.closest(skip) || !el.querySelector(toggleSelector) || !el.getClientRects().length) continue;
      const result = await disclosure(el, markdown, (anchor, reveal) => save(el, anchor, reveal)).catch(() => undefined);
      if (result) details.set(el, result);
    }
  }
  for (const el of panels(bodies, details)) {
    const anchor = panelMarkdown(el, markdown);
    details.set(el, save(el, anchor));
  }

  // Locate blocks during Markdown conversion, including repeated text and
  // captions which also appear in the prose. Never persist internal tokens.
  function finish(raw: string) {
    const figures: StaticFigure[] = [];
    let delta = 0;
    const content = raw.replace(new RegExp(prefix + '[0-9]+end', 'g'), (token, index) => {
      const figure = pending.get(token)!;
      figures.push({ ...figure, offset: index + delta });
      delta += figure.anchor.length - token.length;
      return figure.anchor;
    });
    return { content, figures, staticCards: figures.filter(f => f.staticControls).length };
  }
  return { details, finish };
}
