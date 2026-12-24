const LOOKALIKE: Record<string, string> = { А: "A", В: "B", С: "C", Е: "E", Н: "H", К: "K", М: "M", О: "O", Р: "P", Т: "T", Х: "X", У: "Y" };

export const isOrderCode = (code: string): boolean => /^PH-[A-Z0-9]{6}$/.test(code);

/** Бичиж, хуулж тавьсан зүйлээс захиалгын код гаргана: зураас, зай, жижиг үсэг, кирилл «РН» саад болохгүй. */
export function cleanOrderCode(typed: string): string {
  const text = [...typed.toUpperCase()].map((letter) => LOOKALIKE[letter] ?? letter).join("");
  // Талбарт бэлэн байгаа «PH-»-ийг хаана нь ч бичсэн бай салгана.
  const prefix = text.indexOf("PH-");
  let body = (prefix < 0 ? text : text.slice(0, prefix) + text.slice(prefix + 3)).replace(/[^A-Z0-9]/g, "");
  if (prefix < 0) body = body.replace(/^PH/, "");
  // «PH-» бичигдсэн талбарт бүтэн кодоо тавьсан.
  while (body.length > 6 && body.startsWith("PH")) body = body.slice(2);
  return `PH-${body.slice(0, 6)}`;
}
