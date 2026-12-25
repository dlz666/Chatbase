import type { Figure } from '../../../../shared/bridge';

const component = (el: Element) => el.getAttribute('data-d-component');
const text = (el: Element) => el.textContent?.trim() ?? '';
const expand =
  /^(?:(?:自己做完后|点击|点此)?(?:展开|查看|显示)(?:参考|详细|完整)?(?:解析|解答|答案|步骤|提示|推导)|(?:show|reveal|view) (?:the )?(?:answer|solution|hint|explanation))$/i;
const collapse =
  /^(?:(?:收起|隐藏)(?:参考|详细|完整)?(?:解析|解答|答案|步骤|提示|推导)?|(?:hide|collapse)(?: (?:the )?(?:answer|solution|hint|explanation))?)$/i;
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

// Only expand recognized local disclosures. Presets are read as numbers, never clicked.
async function captureBlock(el: HTMLElement, markdown: Markdown, progress?: (n: number) => void) {
  const isCard = component(el) === 'card';
  const button = () => el.querySelector<HTMLButtonElement>(toggleSelector);
  const first = button();
  if (isCard && !first && !el.querySelector('[role=slider]')) return;
  const label = first ? text(first) : '';
  const open = collapse.test(label);
  const toggle =
    first &&
    !first.disabled &&
    !first.form &&
    ((expand.test(label) && !first.nextElementSibling) || (open && first.nextElementSibling));
  if (!isCard && (!toggle || first.previousElementSibling)) return;
  const split = toggle ? [...el.children].indexOf(first) : el.children.length;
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
  let details = '',
    show = label;
  try {
    if (toggle && (open || (await setOpen(true)))) {
      // The disclosure opens before React has filled the new SVG images.
      // Allow its render to settle, then wait for actual inline sources.
      await new Promise((resolve) => setTimeout(resolve, 120));
      const ready = () =>
        !el.querySelector(
          '[data-d-component=loading-block],img[data-d-component=svg]:not([src^="data:image/svg+xml"])'
        );
      if (!ready()) await change(el, () => {}, ready);
      const content = section([...el.children].slice(split + 1));
      if (content) details = content;
    }
    const figure =
      isCard && el.querySelector('[role=slider]') ? await sample(el, split, progress) : undefined;
    if (open && toggle && (await setOpen(false))) show = text(button()!);
    const block =
      details && expand.test(show)
        ? '<details><summary>' + show + '</summary>\n\n' + details + '\n\n</details>'
        : '';
    const anchor = [main, block].filter(Boolean).join('\n\n');
    if (!anchor || (!block && !figure)) return;
    return { anchor, figure };
  } finally {
    const current = button();
    if (toggle && el.isConnected && current && (open ? expand : collapse).test(text(current))) {
      await setOpen(open);
    }
  }
}

function rowType(el: HTMLElement) {
  switch (component(el)) {
    case 'svg':
      return 'svg';
    case 'slider':
      return 'slider';
    case 'grid':
      return 'grid';
    case 'row':
      return el.querySelector('button') ? 'presets' : 'row';
    case 'divider':
      return 'divider';
    case 'title':
      return el.hasAttribute('data-d-tabular-nums') ? 'result' : 'title';
    case 'box':
      if (el.querySelector('[style*="width:"]')) return 'bar';
  }
  return el.querySelector('annotation') ? 'math' : 'caption';
}

function inline(el: Element) {
  if (!el.querySelector('annotation')) return text(el);
  const clone = el.cloneNode(true) as Element;
  for (const math of clone.querySelectorAll('.katex')) {
    const tex = math.querySelector('annotation');
    if (tex) math.replaceWith('$' + text(tex) + '$');
  }
  return text(clone);
}

function cell(el: HTMLElement, type: string) {
  switch (type) {
    case 'svg':
    case 'detail-svg':
      return el.getAttribute('src') ?? '';
    case 'slider':
      return [...el.querySelectorAll('[data-mark]')].map(text).join('\n');
    case 'row':
    case 'presets':
      return [...el.children].map(inline).filter(Boolean).join('\n');
    case 'grid':
      return [...el.children].map((item) => [...item.children].map(inline).join('\t')).join('\n');
    case 'bar':
      return el.querySelector<HTMLElement>('[style*="width:"]')?.style.width ?? '';
    default:
      return inline(el);
  }
}

// A large path often stays identical across the entire range. Store its common
// prefix only once, leaving each original image exactly recoverable.
function compact(rows: string[], frames: Figure['frames']) {
  return rows.map((type, i) => {
    if (!type.endsWith('svg')) return '';
    const base = frames[0].cells[i];
    let n = base.length;
    for (const frame of frames) {
      const value = frame.cells[i];
      let j = 0;
      while (j < n && value[j] === base[j]) j++;
      n = j;
    }
    for (const frame of frames) frame.cells[i] = frame.cells[i].slice(n);
    return base.slice(0, n);
  });
}

async function sample(card: HTMLElement, split: number, progress?: (n: number) => void) {
  const sliders = card.querySelectorAll<HTMLElement>('[role=slider]');
  if (sliders.length !== 1 || card.querySelector('input,textarea,form')) return;
  const thumb = sliders[0];
  const num = (key: string) => Number(thumb.getAttribute('aria-value' + key) ?? NaN);
  const min = num('min'),
    max = num('max'),
    initial = num('now');
  if (!(min < max && initial >= min && initial <= max)) return;
  const elements = () =>
    [...card.children].filter((e, i) => i < split || component(e) === 'svg') as HTMLElement[];
  const rows = elements().map((el, i) => (i < split ? rowType(el) : 'detail-svg'));
  if (!rows.includes('slider') || !rows.includes('svg')) return;
  const frames: Figure['frames'] = [];
  const image = () => card.querySelector('img[data-d-component=svg]')?.getAttribute('src');
  const key = (key: string, waitImage = true) => {
    const src = image(),
      before = num('now');
    return change(
      card,
      () =>
        thumb.dispatchEvent(
          new KeyboardEvent('keydown', {
            key,
            code: key,
            bubbles: true,
            cancelable: true,
          })
        ),
      () => num('now') !== before && (!waitImage || image() !== src)
    );
  };
  // The thumb updates before the SVG and labels. Do not store stale readings.
  const until = performance.now() + 165000;
  let budget = 24_000_000;
  try {
    do {
      const cells = elements().map((el, i) => cell(el, rows[i]));
      budget -= cells.join('').length;
      if (
        budget < 0 ||
        cells.length !== rows.length ||
        frames.length >= 512 ||
        rows.some((r, i) => r.endsWith('svg') && !cells[i].startsWith('data:image/svg+xml'))
      )
        return;
      const value = num('now');
      frames.push({ value, cells });
      if (frames.length === 1 || frames.length % 30 === 0) progress?.(frames.length);
      if (frames.length === 2 && value > initial && (max - min) / (value - initial) > 511) return;
      if (
        !thumb.isConnected ||
        performance.now() > until ||
        !(await key(value === max ? 'Home' : 'ArrowRight'))
      )
        return;
      if (value === max && num('now') !== min) return;
    } while (num('now') !== initial);
  } finally {
    for (let i = 0; i < 64 && thumb.isConnected && num('now') !== initial; i++) {
      const distance = initial - num('now');
      const step = Math.abs(frames[1]?.value - initial);
      const jump = step > 0 && Math.abs(distance) >= 10 * step;
      if (
        !(await key(
          distance > 0 ? (jump ? 'PageUp' : 'ArrowRight') : jump ? 'PageDown' : 'ArrowLeft',
          false
        ))
      )
        break;
    }
  }
  if (frames.length < 2) return;
  frames.sort((a, b) => a.value - b.value);
  const prefixes = compact(rows, frames);
  return { rows, initial, frames, prefixes };
}

export async function captureInteractions(
  root: HTMLElement,
  markdown: Markdown,
  progress?: (n: number) => void
) {
  const details = new Map<Element, string>();
  const figures: Figure[] = [];
  let budget = 4_000_000;
  for (const el of root.querySelectorAll<HTMLElement>(
    '[data-dil-response] > :is([data-d-component=box],[data-d-component=card])'
  )) {
    const result = await captureBlock(el, markdown, progress);
    if (!result) continue;
    const { anchor, figure } = result;
    details.set(el, anchor);
    if (figure && (budget -= JSON.stringify(figure).length) >= 0)
      figures.push({ ...figure, anchor });
  }
  return { details, figures };
}
