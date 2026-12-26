import type { StaticFigure } from '../../../../shared/bridge';
import { layout, safeStyle, snapshotControls, snapshotImage, snapshotLink, snapshotTags, typography } from '../../../../shared/snapshot';

const hidden = 'script,style,link,meta,object,embed,template,noscript,textarea,[hidden],.sr-only,.katex-mathml,' +
  'model-thoughts,.thoughts-container,[data-testid*="thought"],[data-message-author-role=user]';
const computed = (el: Element, pseudo?: string) => el.ownerDocument.defaultView!.getComputedStyle(el, pseudo);
const transparent = 'rgba(0, 0, 0, 0)';
const defaults: Record<string, string> = {
  'background-color': transparent, 'background-clip': 'border-box', 'object-fit': 'fill',
  'object-position': '50% 50%', 'text-overflow': 'clip', 'vertical-align': 'baseline',
  'grid-auto-flow': 'row', 'flex-direction': 'row', 'flex-wrap': 'nowrap', 'flex-shrink': '1',
  'flex-grow': '0', 'border-collapse': 'separate', 'caption-side': 'top', opacity: '1', order: '0',
};

function copyStyles(css: CSSStyleDeclaration, out: HTMLElement, parent?: CSSStyleDeclaration) {
  const style = out.style;
  const control = out.matches(snapshotControls + ',option,optgroup');
  for (const prop of typography) {
    const value = css.getPropertyValue(prop);
    if (!control && parent && parent.getPropertyValue(prop) === value) continue;
    if (safeStyle(prop, value)) style.setProperty(prop, value);
  }
  for (const prop of layout) {
    const value = css.getPropertyValue(prop);
    if (!value || value === 'none' || value === 'normal' || value === 'static' || value === 'visible' ||
        (value === 'auto' && !prop.startsWith('overflow-')) || value === defaults[prop] ||
        (value === '0px' && /^(padding|margin|border-)/.test(prop)) ||
        (prop.startsWith('text-decoration-') && css.textDecorationLine === 'none') ||
        (prop === 'transform-origin' && css.transform === 'none' && css.rotate === 'none' && css.scale === 'none') ||
        (prop === 'border-spacing' && !css.display.includes('table')) ||
        (prop === '-webkit-box-orient' && css.display !== '-webkit-box') ||
        (prop.startsWith('background-') && prop !== 'background-color' && prop !== 'background-clip' && css.backgroundImage === 'none') ||
        (/^border-.*-(color|style)$/.test(prop) && css.getPropertyValue(prop.replace(/(color|style)$/, 'width')) === '0px')) continue;
    if (safeStyle(prop, value)) style.setProperty(prop, value);
  }
  if (!parent) {
    style.margin = '0';
    style.position = 'relative';
    style.inset = 'auto';
    style.transform = 'none';
    style.translate = 'none';
  }
}

// Generated swatches and labels often have no corresponding DOM node.
function pseudoElement(el: Element, pseudo: string, parent: CSSStyleDeclaration, doc: Document) {
  const css = computed(el, pseudo);
  if (css.display === 'none' || css.visibility === 'hidden' || !/^".*"$/s.test(css.content)) return;
  const out = doc.createElement('span');
  copyStyles(css, out, parent);
  out.textContent = css.content.slice(1, -1).replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi,
    (_, hex, char) => hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : char);
  return out;
}

// SVGs stay in an image context. Copy presentation values inherited from site
// stylesheets, but never embed an active SVG document in the Chatbase page.
function svgImage(source: SVGSVGElement) {
  const copy = source.cloneNode(true) as SVGSVGElement;
  const original = [source, ...source.querySelectorAll('*')];
  [copy, ...copy.querySelectorAll('*')].forEach((node, i) => {
    if (node.matches('script,style,foreignObject,animate,animateTransform,set,animateMotion')) {
      node.remove();
      return;
    }
    for (const { name, value } of [...node.attributes]) {
      if (/^(on|style$)/i.test(name) || (/href$/i.test(name) && !value.startsWith('#')) ||
          /url\(\s*[^#]|javascript:/i.test(value)) node.removeAttribute(name);
    }
    const css = computed(original[i]);
    const parent = i ? computed(original[i].parentElement!) : undefined;
    for (const prop of ['fill','fill-opacity','stroke','stroke-width','stroke-dasharray','stroke-linejoin',
      'stroke-linecap','stroke-opacity','stop-color','stop-opacity','opacity','color','font-family','font-size',
      'font-weight','text-anchor','dominant-baseline','visibility']) {
      const value = css.getPropertyValue(prop);
      const local = value.match(/^url\(["']?(#[\w.-]+)["']?\)$/);
      if (local) node.setAttribute(prop, 'url(' + local[1] + ')');
      else if (value && !value.includes('url(') && value !== 'normal' && value !== 'visible' && value !== 'auto' &&
        (prop === 'fill' || prop === 'stroke' || value !== 'none') &&
        (node.hasAttribute(prop) || parent?.getPropertyValue(prop) !== value)) node.setAttribute(prop, value);
    }
  });
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(copy.outerHTML);
}

function picture(el: Element) {
  // Constructors differ across same-origin frame boundaries.
  if (el.localName === 'svg') return svgImage(el as SVGSVGElement);
  if (el.localName === 'canvas') return (el as HTMLCanvasElement).toDataURL();
  const img = el as HTMLImageElement;
  const src = img.getAttribute('data-chatbase-inlined') || img.currentSrc || img.src;
  if (snapshotImage.test(src)) return src;
  if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 8_000_000) return '';
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext('2d')!.drawImage(img, 0, 0);
  return canvas.toDataURL('image/webp', .92);
}

export interface Reveal {
  button: Element;
  label: string;
}

export function captureDiagram(el: Element, anchor: string, tex: (node: Element) => string,
  reveal?: Reveal, maxBytes = 2_500_000): StaticFigure | undefined {
  const rect = el.getBoundingClientRect();
  if (!anchor || !rect.width || !rect.height || rect.width > 65536 || rect.height > 65536) return;
  const doc = document.implementation.createHTMLDocument('');
  let count = 0;
  let mediaBudget = Math.min(2_000_000, Math.floor(maxBytes * .8));
  function copy(node: Element, depth: number, parent?: CSSStyleDeclaration): HTMLElement | undefined {
    if (node.matches(hidden)) return;
    const css = computed(node);
    if (css.display === 'none' || css.visibility !== 'visible' || css.contentVisibility === 'hidden') return;
    if (++count > 4096 || depth > 64) throw Error('组件过大');
    const tag = node.localName;
    if (tag === 'input' && !node.matches('[type=range],[type=radio],[type=checkbox],[type=button]')) return;
    const image = node.matches('svg,img,canvas');
    const frame = tag === 'iframe';
    const math = node.matches('.katex-display,.katex,math,[data-math],[data-latex],[data-tex]') ? tex(node) : '';
    let src = '';
    if (image) {
      try {
        const data = picture(node);
        if (snapshotImage.test(data) && data.length <= Math.min(mediaBudget, 1_800_000)) {
          src = data;
          mediaBudget -= data.length;
        }
      } catch { /* A tainted image must not discard the surrounding text and colors. */ }
    }
    const out = doc.createElement(src ? 'img' : snapshotTags.has(tag) && !image ? tag : 'span');
    copyStyles(css, out, parent);
    // Fractional font metrics can differ across windows / display scales.
    // Preserve measured single-line labels inside fixed-height grids.
    if (parent && parseFloat(css.height) <= parseFloat(css.lineHeight) + 1 &&
        /^(normal|pre-line)$/.test(css.whiteSpace) && [...node.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))
      out.style.whiteSpace = 'nowrap';
    for (const attr of ['role','aria-label','aria-checked','aria-pressed','aria-selected','aria-valuemin','aria-valuemax',
      'aria-valuenow','aria-valuetext','colspan','rowspan','min','max','step','multiple','start','reversed','open']) {
      const val = node.getAttribute(attr);
      if (val !== null) out.setAttribute(attr, val.slice(0, 512));
    }
    if (tag === 'a' && snapshotLink((node as HTMLAnchorElement).href)) out.setAttribute('href', (node as HTMLAnchorElement).href);
    if (tag === 'input') {
      const input = node as HTMLInputElement;
      out.setAttribute('type', input.type);
      out.setAttribute('value', input.value.slice(0, 512));
      if (input.checked) out.setAttribute('checked', '');
    }
    if (tag === 'option' && (node as HTMLOptionElement).selected) out.setAttribute('selected', '');
    if (tag === 'progress' || tag === 'meter') out.setAttribute('value', String((node as HTMLProgressElement).value));
    if (node.matches(snapshotControls)) {
      out.setAttribute('aria-disabled', 'true');
      if (node.matches('input,select,button')) out.setAttribute('disabled', '');
    }

    if (math) {
      out.setAttribute('data-tex', math);
      if (node.matches('.katex-display,[display=block]')) out.setAttribute('data-display', '');
      out.textContent = math;
      out.style.height = 'auto';
      return out;
    }
    const label = node.getAttribute('alt') || node.getAttribute('aria-label') || node.getAttribute('title');
    if (image) {
      if (src) {
        out.setAttribute('src', src);
        out.setAttribute('alt', label ?? '');
      } else {
        out.setAttribute('role', 'img');
        out.style.display = 'inline-grid';
        out.style.placeItems = 'center';
        out.style.overflow = 'hidden';
        out.textContent = label || (rect.width > 36 && node.getBoundingClientRect().width > 36 ? '图片' : '');
      }
      return out;
    }
    if (frame) {
      const body = (node as HTMLIFrameElement).contentDocument?.body;
      const contents = body && copy(body, depth + 1);
      out.style.display = 'block';
      out.style.overflow = 'auto';
      if (contents?.hasChildNodes()) out.append(contents);
      else {
        out.setAttribute('aria-disabled', 'true');
        out.textContent = label || '交互内容';
        out.style.height = 'auto';
        out.style.padding = '16px';
        out.style.border = '1px solid currentColor';
      }
      return out;
    }
    if (tag === 'details' || node.querySelector('details') || (reveal && node.contains(reveal.button))) {
      out.style.height = 'auto';
      out.style.gridTemplateRows = 'none';
    }
    const before = pseudoElement(node, '::before', css, doc);
    if (before) out.append(before);
    let container = out;
    const children = tag === 'slot' ? (node as HTMLSlotElement).assignedNodes({ flatten: true }) :
      (node.shadowRoot ?? node).childNodes;
    for (const child of children) {
      if (child === reveal?.button) {
        const details = doc.createElement('details');
        const summary = doc.createElement('summary');
        summary.textContent = reveal.label;
        summary.style.paddingBlock = '8px';
        details.append(summary);
        out.append(details);
        container = details;
      } else if (child.nodeType === Node.TEXT_NODE) container.append(child.textContent ?? '');
      else if (child.nodeType === Node.ELEMENT_NODE) {
        const item = copy(child as Element, depth + 1, css);
        if (item) container.append(item);
      }
    }
    const after = pseudoElement(node, '::after', css, doc);
    if (after) out.append(after);
    return out;
  }
  const result = copy(el, 0);
  if (!result) return;
  // Match the canvas color even when the local theme differs from the source.
  let background = computed(el).colorScheme === 'dark' ? '#121212' : '#fff';
  for (let p = el.parentElement; p; p = p.parentElement) {
    const bg = computed(p).backgroundColor;
    if (bg !== transparent) { background = bg; break; }
  }
  doc.body.style.backgroundColor = background;
  doc.body.append(result);
  const html = doc.body.outerHTML;
  if (html.length > maxBytes) return;
  return {
    anchor, html, width: Math.ceil(rect.width), height: Math.ceil(rect.height),
    staticControls: !!result.querySelector('[aria-disabled]') || result.hasAttribute('aria-disabled'),
  };
}
