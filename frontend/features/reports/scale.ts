/** Графикийн босоо тэнхлэг: 5 орчим шат, дугуй тоо. Дүнгээ дагаж ₮, мянган ₮, сая ₮-өөр. */
export function chartScale(max: number): { unit: number; name: string; ticks: number[]; top: number } {
  const [unit, name] = max >= 1_000_000 ? [1_000_000, "сая ₮"] : max >= 10_000 ? [1_000, "мянган ₮"] : [1, "₮"];
  const raw = Math.max(max / unit, 1) / 5;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= raw - 1e-9)!;
  const count = Math.max(1, Math.ceil(max / unit / step - 1e-9));
  const ticks = Array.from({ length: count + 1 }, (_, i) => Number((i * step).toFixed(6)));
  return { unit, name, ticks, top: ticks.at(-1)! * unit };
}

/** 46200000 → «46.2» (сая). */
export const inUnit = (amount: number, unit: number): string => (amount / unit).toLocaleString("en-US", { maximumFractionDigits: unit === 1 ? 0 : 1 });
