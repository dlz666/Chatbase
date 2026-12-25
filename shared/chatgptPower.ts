import type { ModelOption } from "./bridge";

export const isDefaultModel = (model: string) =>
  /^(default|默认|默认模型)$/i.test(model);

// Default can switch models along the slider, with repeated effort names.
// Keep those stops distinct by position. Explicit models expose an effort code.
export function powerOptions(model: string, count?: number): ModelOption[] {
  if (isDefaultModel(model)) {
    const size = count ?? 5;
    if (!size || size > 16) return [];
    return Array.from({ length: size }, (_, i) => ({
      id: `Power ${i + 1}/${size}`,
      label: `${i + 1} / ${size}`,
    }));
  }
  const first = /\bSol\b/i.test(model) ? "Instant" : "Light";
  return [first, "Medium", "High", "Extra High"].map((label) => ({
    id: label,
    label,
  }));
}

const efforts: Record<string, string> = {
  none: "Instant",
  low: "Light",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
};

export const effortLabel = (code?: string) => efforts[code ?? ""];
