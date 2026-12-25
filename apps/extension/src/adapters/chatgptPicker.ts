import type { adapter } from "./dom";
import {
  effortLabel,
  isDefaultModel,
  powerOptions,
} from "../../../../shared/chatgptPower";

const triggerSelector =
  'button[data-composer-navigation-target="reasoning"],button[aria-label="Select ChatGPT model" i],button[aria-haspopup="menu"]:has([data-model-selection-label])';
const listSelector = "[data-model-picker-list]";
const toggleSelector = "[data-model-picker-view-toggle]";
const sliderSelector = "[data-reasoning-slider]";
const checked = '[aria-checked="true"],[data-model-selected="true"]';

function composerButton() {
  return [...document.querySelectorAll<HTMLElement>(triggerSelector)].find(
    (el) =>
      el.getClientRects().length &&
      getComputedStyle(el).visibility !== "hidden",
  );
}

function controlledMenu(button: HTMLElement) {
  const menu = document.getElementById(
    button.getAttribute("aria-controls") ?? "",
  );
  return menu?.matches('[role="menu"]:not([data-state="closed"])')
    ? menu
    : undefined;
}

// A background tab can throttle timers to one tick per second. Watch the actual
// Radix/React transitions, including when a menu is replaced in a portal.
async function waitFor<T>(
  read: () => T,
  message: string,
  timeout = 3000,
): Promise<NonNullable<T>> {
  const initial = read();
  if (initial) return initial;
  return new Promise((resolve, reject) => {
    const observer = new MutationObserver(() => {
      const value = read();
      if (!value) return;
      observer.disconnect();
      clearTimeout(timer);
      resolve(value);
    });
    const timer = setTimeout(() => {
      observer.disconnect();
      reject(Error(message));
    }, timeout);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
  });
}

function key(el: HTMLElement, key: string) {
  const event = () =>
    new KeyboardEvent("keydown", {
      key,
      code: key,
      keyCode: key === "Escape" ? 27 : 0,
      bubbles: true,
      cancelable: true,
    });
  el.dispatchEvent(event());
  if (key === "Escape") document.dispatchEvent(event());
}

function modelRows(list: HTMLElement) {
  return [...list.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
    .filter((el) => {
      if (
        el.matches(
          "[aria-disabled=true],[data-disabled],[data-locked=true],:disabled",
        )
      )
        return false;
      const hint = (el.getAttribute("aria-describedby") ?? "")
        .split(/\s+/)
        .map((id) => id && document.getElementById(id)?.textContent)
        .join(" ");
      return !/locked|usage limit reached|已锁定|达到.{0,4}上限/i.test(hint);
    })
    .map((el) => ({ el, label: el.innerText.trim().split("\n")[0].trim() }))
    .filter(({ label }) => label);
}

function sameModel(label: string, wanted: string) {
  const normalize = (name: string) =>
    name
      .replace(/^gpt[- ](?=\d)/i, "")
      .trim()
      .toLowerCase();
  return (
    normalize(label) === normalize(wanted) ||
    (isDefaultModel(label) && isDefaultModel(wanted))
  );
}

function readPower(menu: HTMLElement, model: string) {
  const control = menu.querySelector<HTMLElement>(sliderSelector);
  const thumb = control?.querySelector<HTMLElement>(
    '[role="slider"][aria-valuenow][aria-valuemax]',
  );
  if (!control || !thumb) return;
  const min = Number(thumb.getAttribute("aria-valuemin"));
  const index = Number(thumb.getAttribute("aria-valuenow")) - min;
  const options = powerOptions(
    model,
    Number(thumb.getAttribute("aria-valuemax")) - min + 1,
  );
  if (options[index]) return { control, index, options };
}

async function openPicker(button: HTMLElement) {
  if (!controlledMenu(button)) button.click();
  return waitFor(() => {
    const menu = controlledMenu(button);
    return menu?.querySelector(listSelector) ? menu : undefined;
  }, "无法打开 ChatGPT 模型菜单，请确认网页已加载");
}

async function closePicker(button: HTMLElement) {
  const menu = controlledMenu(button);
  if (!menu) return;
  key(menu, "Escape");
  for (let i = 0; i < 12 && controlledMenu(button); i++)
    await new Promise((resolve) => setTimeout(resolve, 50));
  if (controlledMenu(button)) button.click();
}

async function listView(menu: HTMLElement) {
  // Both views stay mounted. Size/visibility alone cannot identify the active one.
  const list = menu.querySelector<HTMLElement>(listSelector)!;
  if (list.closest("[data-active=false]"))
    menu.querySelector<HTMLElement>(toggleSelector)?.click();
  return waitFor(() => {
    const active = menu.querySelector<HTMLElement>(listSelector);
    return active &&
      !active.closest("[data-active=false]") &&
      modelRows(active).length
      ? active
      : undefined;
  }, "无法展开 ChatGPT 模型列表");
}

async function olderRows(list: HTMLElement) {
  const older = list.querySelector<HTMLElement>(
    "[role=menuitem][aria-haspopup=menu]:not([aria-disabled=true])",
  );
  if (!older) return [];
  if (!controlledMenu(older)) older.click();
  return waitFor(() => {
    const submenu = controlledMenu(older);
    const rows = submenu && modelRows(submenu);
    return rows?.length ? rows : undefined;
  }, "无法展开 ChatGPT 旧版模型");
}

async function syncPicker(button: HTMLElement) {
  try {
    const menu = await openPicker(button);
    const list = await listView(menu);
    const main = modelRows(list);
    const older = await olderRows(list);
    const rows = [...main, ...older];
    const current = rows.find(({ el }) => el.matches(checked))?.label;
    const power = current && readPower(menu, current);
    return {
      current,
      currentThinkingLevel: power ? power.options[power.index].id : undefined,
      thinkingLevels: power ? power.options : [],
      models: rows.map(({ label }, i) => ({
        id: label,
        label,
        description: i >= main.length ? "旧版模型" : undefined,
      })),
    };
  } finally {
    await closePicker(button);
  }
}

async function applyPower(menu: HTMLElement, model: string, level: string) {
  const read = () => readPower(menu, model);
  const power = await waitFor(() => {
    const state = read();
    return state &&
      !state.control.matches("[aria-disabled=true],[data-disabled]")
      ? state
      : undefined;
  }, "此模型没有可调整的 Power 滑块，未发送");
  const target = power.options.findIndex((o) => o.id === level);
  if (target < 0)
    throw Error("当前模型不支持所选 Power 档位，请重新同步模型，未发送");
  let index = power.index;
  while (index !== target) {
    const step = Math.sign(target - index);
    key(read()!.control, step > 0 ? "ArrowRight" : "ArrowLeft");
    await waitFor(
      () => read()?.index === index + step,
      "ChatGPT 未切换到指定 Power，未发送",
    );
    index += step;
  }
  if (!level.startsWith("Power ")) {
    await waitFor(
      () =>
        effortLabel(composerButton()?.dataset.selectedReasoningEffort) ===
        level,
      "ChatGPT 思考强度与所选档位不符，未发送",
    );
  }
}

async function applyPicker(button: HTMLElement, model: string, level?: string) {
  try {
    let menu = await openPicker(button);
    const list = await listView(menu);
    const match = (row: { label: string }) => sameModel(row.label, model);
    const target =
      modelRows(list).find(match) ?? (await olderRows(list)).find(match);
    if (!target)
      throw Error(
        "ChatGPT 无可用模型「" + model + "」，请从网页同步后重新选择，未发送",
      );
    if (!target.el.matches(checked)) {
      target.el.click();
      await waitFor(
        () =>
          target.el.matches(checked) ||
          !controlledMenu(button) ||
          menu.querySelector(listSelector)?.closest("[data-active=false]"),
        "ChatGPT 未响应模型切换，未发送",
      );
    }
    // A selected row can be in a portal that unmounts on click. Re-read the
    // checked radio rather than trusting the click or a partial name match.
    if (
      !controlledMenu(button) ||
      !target.el.isConnected ||
      !target.el.matches(checked)
    ) {
      menu = await openPicker(button);
      const activeList = await listView(menu);
      const selected =
        modelRows(activeList).find(match) ??
        (await olderRows(activeList)).find(match);
      if (!selected?.el.matches(checked))
        throw Error("无法确认 ChatGPT 已选中「" + model + "」，未发送");
    }
    if (level) {
      if (!menu.querySelector(listSelector)?.closest("[data-active=false]")) {
        await closePicker(button);
        menu = await openPicker(button);
      }
      await applyPower(menu, target.label, level);
    }
  } finally {
    await closePicker(button);
  }
}

// Retain the older header picker for accounts without the composer control.
export function withChatGPTPicker(base: ReturnType<typeof adapter>) {
  const findButton = () =>
    waitFor(
      () => composerButton() ?? (base.currentModel() && "header"),
      "未在 ChatGPT 网页找到模型按钮，请确认网页已加载并登录",
      5000,
    );
  function currentModel() {
    const button = composerButton();
    if (!button) return base.currentModel();
    const label = (
      controlledMenu(button)?.querySelector(toggleSelector) ?? button
    )
      .querySelector("[data-model-selection-label]")
      ?.textContent?.trim();
    if (!label) return button.innerText.trim() || undefined;
    const model = /^\d/.test(label) ? "GPT-" + label : label;
    return [model, effortLabel(button.dataset.selectedReasoningEffort)]
      .filter(Boolean)
      .join(" ");
  }
  return {
    ...base,
    currentModel,
    async listModels() {
      const button = await findButton();
      return button instanceof HTMLElement
        ? syncPicker(button)
        : base.listModels();
    },
    async selectModel(model?: string, level?: string) {
      if (!model && !level) return currentModel() ?? "";
      const button = await findButton();
      if (!(button instanceof HTMLElement))
        return base.selectModel(model, level);
      if (!model) throw Error("请先选择 ChatGPT 模型再指定 Power，未发送");
      await applyPicker(button, model, level);
      return currentModel() ?? model;
    },
  };
}
