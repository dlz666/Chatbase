import type { ModelOption } from '../../../../shared/bridge';

export interface ModelPickerConfig {
  triggers: string[];
  fallbackTriggers?: string[];
  triggerTextRegex: RegExp;
  menu: string;
  item: string;
  subMenuTriggers?: RegExp;
  thinkingTrigger?: RegExp;
}

interface PickerHelpers {
  isVisible: (el: HTMLElement) => boolean;
  visible: (selector: string) => HTMLElement | undefined;
  sleep: (ms: number) => Promise<unknown>;
  until: <T>(check: () => T, error: string, timeout?: number) => Promise<NonNullable<T>>;
  triggerRealClick: (el: HTMLElement) => void;
  dispatchKey: (target: EventTarget, key: string, keyCode: number) => void;
}

const ICON_LIGATURES =
  /^(keyboard_arrow_(down|up|right)|expand_(more|less)|arrow_drop_(down|up)|chevron_(right|left|down)|check(_circle)?|done|radio_button_(un)?checked|auto_awesome|sparkles?|bolt|psychology|diamond|lock|star|verified|new_releases|info|help|more_(vert|horiz)|close)$/i;
const IGNORED_UI_TEXT =
  'svg,mat-icon,.mat-icon,.material-icons,.material-symbols-outlined,.material-symbols-rounded,.google-symbols,.sr-only,[class*="sr-only"],script,style';
const SKIP_ITEM_RE =
  /^(upgrade|get\s+(plus|pro)|subscribe|temporary|new\s+chat|settings|manage|customize|learn\s+more|升级|订阅|临时对话|新对话|设置|管理|了解更多)/i;
const BADGE_ONLY_RE = /^(新|new|beta|preview)$/i;
const GENERIC_BRAND_RE = /^(chatgpt|gemini|claude)$/i;

const ALIAS_GROUPS: string[][] = [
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

const normKey = (s: string) => s.toLowerCase().replace(/[\u00a0\-_/]+/g, ' ').replace(/\s+/g, ' ').trim();
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasWord = (text: string, word: string) => new RegExp(`(?:^|\\s)${escRe(word)}(?:$|\\s)`).test(text);
const detectThinking = (label?: string) => label?.match(/(?:^|\s)(低|中|高|low|medium|high|light|standard|extended|heavy)$/i)?.[1];
const isChecked = (el: HTMLElement) =>
  el.getAttribute('aria-checked') === 'true' ||
  el.getAttribute('aria-selected') === 'true' ||
  el.getAttribute('data-state') === 'checked' ||
  el.classList.contains('selected') ||
  el.classList.contains('is-selected') ||
  /\b(check|check_circle|done)\b/i.test(el.textContent ?? '');

function extractVisualLines(root: HTMLElement): string[] {
  const lines: string[] = [];
  let current: string[] = [];
  const flush = () => {
    const joined = current.join(' ').replace(/\s+/g, ' ').trim();
    if (joined && !ICON_LIGATURES.test(joined)) lines.push(joined);
    current = [];
  };
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      (node.textContent ?? '').replace(/\u00a0/g, ' ').split(/\r?\n/).forEach((part, idx) => {
        if (idx > 0) flush();
        const clean = part.replace(/\s+/g, ' ').trim();
        if (clean && !ICON_LIGATURES.test(clean)) current.push(clean);
      });
      return;
    }
    if (!(node instanceof HTMLElement) || node.matches(IGNORED_UI_TEXT)) return;
    if (node.tagName === 'BR') return flush();
    const s = getComputedStyle(node);
    if (s.display === 'none' || s.visibility === 'hidden') return;
    const vertical = s.display === 'block' || s.display === 'list-item' || s.display === 'table-row' || (s.display === 'flex' && s.flexDirection.startsWith('column')) || (s.display === 'grid' && node.children.length > 1);
    if (vertical) flush();
    for (const child of Array.from(node.childNodes)) walk(child);
    if (vertical) flush();
  };
  walk(root);
  flush();
  return lines.filter((line, i) => line !== lines[i - 1]);
}

function scoreModelMatch(requested: string, label: string, description = ''): number {
  const req = normKey(requested), cand = normKey(label), desc = normKey(description);
  if (!req || !cand) return 0;
  if (req === cand) return 100;
  const group = ALIAS_GROUPS.find((g) => g.includes(req));
  if (group?.includes(cand)) return 95;
  const conflict = ['mini', 'nano'].some((v) => hasWord(req, v) !== hasWord(cand, v));
  if (hasWord(cand, req)) return conflict ? 70 : 88;
  if (group?.some((a) => (/[\u4e00-\u9fff]/.test(a) ? cand.includes(a) : hasWord(cand, a)))) return conflict ? 65 : 80;
  if (cand.includes(req) || (req.length >= 4 && req.includes(cand) && !GENERIC_BRAND_RE.test(cand))) return conflict ? 50 : 62;
  if (desc) {
    if (desc === req) return 84;
    if (hasWord(desc, req)) return 78;
    if (req.length >= 3 && desc.includes(req)) return 52;
    if (group?.some((a) => a.length >= 2 && desc.includes(a))) return 45;
  }
  return 0;
}

interface ParsedItem {
  el: HTMLElement;
  label: string;
  description?: string;
  isSubMenu: boolean;
  isThinkingMenu: boolean;
  checked: boolean;
}

const hoverEl = (el: HTMLElement) => {
  for (const type of ['pointerenter', 'mouseenter', 'pointermove'] as const)
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, view: window }));
};

function dedupOptions(items: ParsedItem[]): { options: ModelOption[]; checked?: string } {
  const seen = new Set<string>();
  const options: ModelOption[] = [];
  let checked: string | undefined;
  for (const item of items) {
    if (item.isSubMenu || item.isThinkingMenu) continue;
    const k = normKey(item.label);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    options.push({ id: item.label, label: item.label, description: item.description });
    if (item.checked) checked = item.label;
  }
  return { options, checked };
}

export function createModelPicker(picker: ModelPickerConfig | undefined, h: PickerHelpers) {
  function findTrigger(): HTMLElement | undefined {
    if (!picker) return undefined;
    for (const sel of picker.triggers) {
      const el = h.visible(sel);
      if (el) return el;
    }
    for (const sel of picker.fallbackTriggers ?? []) {
      for (const el of document.querySelectorAll<HTMLElement>(sel)) {
        if (!h.isVisible(el)) continue;
        if (picker.triggerTextRegex.test(extractVisualLines(el).join(' ')) || picker.triggerTextRegex.test(el.getAttribute('aria-label') ?? ''))
          return el;
      }
    }
    return undefined;
  }

  function currentModel(): string | undefined {
    const trigger = findTrigger();
    const label = trigger ? extractVisualLines(trigger).join(' ').replace(/\s+/g, ' ').trim() : '';
    return label ? label.slice(0, 100) : undefined;
  }

  function findOpenMenus(trigger?: HTMLElement): HTMLElement[] {
    if (!picker) return [];
    const results: HTMLElement[] = [];
    const ctrlId = trigger?.getAttribute('aria-controls');
    const controlled = ctrlId ? document.getElementById(ctrlId) : null;
    if (controlled && h.isVisible(controlled)) results.push(controlled);
    for (const el of document.querySelectorAll<HTMLElement>(picker.menu))
      if (h.isVisible(el) && !results.includes(el)) results.push(el);
    return results;
  }

  function readItems(menus: HTMLElement[]): ParsedItem[] {
    if (!picker) return [];
    const seen = new Set<HTMLElement>(), items: ParsedItem[] = [];
    for (const menu of menus) {
      for (const el of menu.querySelectorAll<HTMLElement>(picker.item)) {
        if (seen.has(el) || !h.isVisible(el) || el.matches(':disabled,[aria-disabled="true"]')) continue;
        seen.add(el);
        const raw = extractVisualLines(el);
        const filtered = raw.length > 1 ? raw.filter((l) => !BADGE_ONLY_RE.test(l)) : raw;
        const lines = filtered.length ? filtered : raw;
        if (!lines.length) continue;
        const label = lines[0].slice(0, 100);
        const description = lines.length > 1 ? lines.slice(1).join(' · ').slice(0, 160) : undefined;
        const isThinkingMenu = !!picker.thinkingTrigger?.test(label);
        const isSubMenu = !isThinkingMenu && !!(picker.subMenuTriggers && (picker.subMenuTriggers.test(label) || el.getAttribute('aria-haspopup') === 'menu'));
        if (!isSubMenu && !isThinkingMenu && SKIP_ITEM_RE.test(label)) continue;
        items.push({ el, label, description, isSubMenu, isThinkingMenu, checked: isChecked(el) });
      }
    }
    return items;
  }

  async function closeMenu(trigger?: HTMLElement) {
    const sendEsc = () => {
      h.dispatchKey((document.activeElement as HTMLElement | null) ?? document.body, 'Escape', 27);
      h.dispatchKey(document, 'Escape', 27);
    };
    for (let i = 0; i < 2; i++) {
      sendEsc();
      await h.sleep(120);
      if (!findOpenMenus(trigger).length) return;
    }
    if (trigger?.getAttribute('aria-expanded') === 'true') {
      h.triggerRealClick(trigger);
      await h.sleep(120);
    }
  }

  async function openMenu(trigger: HTMLElement): Promise<ParsedItem[]> {
    let items = readItems(findOpenMenus(trigger));
    if (!items.length) {
      h.triggerRealClick(trigger);
      for (const end = Date.now() + 2200; Date.now() < end && !items.length; await h.sleep(120))
        items = readItems(findOpenMenus(trigger));
    }
    return items;
  }

  async function expandSubMenus(trigger: HTMLElement, base: ParsedItem[]): Promise<ParsedItem[]> {
    const subs = base.filter((i) => i.isSubMenu);
    if (!subs.length) return base;
    const merged = [...base];
    const seen = new Set(merged.map((m) => normKey(m.label)));
    for (const sub of subs) {
      hoverEl(sub.el);
      h.triggerRealClick(sub.el);
      await h.sleep(320);
      for (const cand of readItems(findOpenMenus(trigger))) {
        if (cand.isSubMenu || cand.isThinkingMenu) continue;
        const k = normKey(cand.label);
        if (!seen.has(k)) {
          seen.add(k);
          merged.push(cand);
        }
      }
    }
    return merged;
  }

  async function openThinkingSubMenu(trigger: HTMLElement, base: ParsedItem[]): Promise<ParsedItem[]> {
    const row = base.find((i) => i.isThinkingMenu);
    if (!row) return [];
    const existing = new Set(base.map((i) => i.el));
    const readNew = () => readItems(findOpenMenus(trigger)).filter((i) => !existing.has(i.el) && !i.isThinkingMenu && !i.isSubMenu);
    hoverEl(row.el);
    await h.sleep(220);
    let subItems = readNew();
    if (!subItems.length) {
      h.triggerRealClick(row.el);
      for (const end = Date.now() + 1400; Date.now() < end && !subItems.length; await h.sleep(120))
        subItems = readNew();
    }
    return subItems;
  }

  async function listModels(): Promise<{ current?: string; currentThinkingLevel?: string; models: ModelOption[]; thinkingLevels?: ModelOption[] }> {
    const trigger = findTrigger(), active = currentModel();
    if (!trigger) return { current: active, currentThinkingLevel: detectThinking(active), models: active ? [{ id: active, label: active }] : [] };
    let models: ModelOption[] = [], thinkingLevels: ModelOption[] | undefined;
    let currentThinkingLevel = detectThinking(active);
    try {
      const allItems = await expandSubMenus(trigger, await openMenu(trigger));
      models = dedupOptions(allItems).options;
      const levelItems = await openThinkingSubMenu(trigger, allItems);
      if (levelItems.length) {
        const res = dedupOptions(levelItems);
        thinkingLevels = res.options;
        if (res.checked) currentThinkingLevel = res.checked;
      }
    } finally {
      await closeMenu(trigger);
    }
    return { current: active, currentThinkingLevel, models, thinkingLevels };
  }

  async function selectModel(requested?: string, requestedThinking?: string): Promise<string> {
    const wanted = requested?.trim() ?? '', wantedThinking = requestedThinking?.trim() ?? '';
    if (!wanted && !wantedThinking) return currentModel() ?? '';
    const active = currentModel(), activeThinking = detectThinking(active);
    const modelOk = !wanted || (!!active && scoreModelMatch(wanted, active) >= 85);
    const thinkingOk = !wantedThinking || (!!activeThinking && scoreModelMatch(wantedThinking, activeThinking) >= 90);
    if (modelOk && thinkingOk) return active ?? [wanted, wantedThinking].filter(Boolean).join(' ');

    const trigger = await h.until(() => findTrigger(), `未在网页中找到模型切换按钮，无法切换到「${wanted || wantedThinking}」`, 5000);
    const pickBest = (items: ParsedItem[], q: string) =>
      items.reduce<{ item?: ParsedItem; score: number }>(
        (best, item) => {
          if (item.isSubMenu || item.isThinkingMenu) return best;
          const s = scoreModelMatch(q, item.label, item.description);
          return s > best.score ? { item, score: s } : best;
        },
        { score: 39 }
      ).item;

    let chosenModel = '', chosenThinking = '';
    if (wanted && !modelOk) {
      let items = await openMenu(trigger);
      let target = pickBest(items, wanted);
      if (!target) {
        items = await expandSubMenus(trigger, items);
        target = pickBest(items, wanted);
      }
      if (!target) {
        const avail = items.filter((i) => !i.isSubMenu && !i.isThinkingMenu).map((i) => i.label).slice(0, 6);
        await closeMenu(trigger);
        throw Error(avail.length ? `网页模型菜单中未找到「${wanted}」（当前可选：${avail.join(' / ')}），请点击模型选择器的「从网页同步」刷新` : `未能打开网页模型菜单以切换到「${wanted}」`);
      }
      chosenModel = target.label;
      if (!target.checked) {
        h.triggerRealClick(target.el);
        await h.sleep(320);
        for (const end = Date.now() + 1200; Date.now() < end && findOpenMenus(trigger).length; await h.sleep(120));
      }
      if (findOpenMenus(trigger).length && !wantedThinking) await closeMenu(trigger);
      await h.sleep(160);
    }

    if (wantedThinking) {
      const nowThinking = detectThinking(currentModel());
      if (!nowThinking || scoreModelMatch(wantedThinking, nowThinking) < 90) {
        const levelItems = await openThinkingSubMenu(trigger, await openMenu(trigger));
        const targetLvl = pickBest(levelItems, wantedThinking);
        if (targetLvl) {
          chosenThinking = targetLvl.label;
          if (!targetLvl.checked) {
            h.triggerRealClick(targetLvl.el);
            await h.sleep(280);
          }
        }
        if (findOpenMenus(trigger).length) await closeMenu(trigger);
        await h.sleep(160);
      } else chosenThinking = nowThinking;
    }

    const updated = currentModel();
    return updated && !GENERIC_BRAND_RE.test(updated) ? updated : [chosenModel || wanted, chosenThinking || wantedThinking].filter(Boolean).join(' ');
  }

  return { currentModel, listModels, selectModel };
}
