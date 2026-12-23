const LOOKALIKE: Record<string, string> = { А: "A", В: "B", С: "C", Е: "E", Н: "H", К: "K", М: "M", О: "O", Р: "P", Т: "T", Х: "X", У: "Y" };

export const isOrderCode = (code: string): boolean => /^PH-[A-Z0-9]{6}$/.test(code);

/** Бичиж, хуулж тавьсан зүйлээс захиалгын код гаргана: зураас, зай, жижиг үсэг, кирилл «РН» саад болохгүй. */
export function cleanOrderCode(typed: string): string {
  let body = [...typed.toUpperCase()].map((letter) => LOOKALIKE[letter] ?? letter).join("").replace(/[^A-Z0-9]/g, "").replace(/^PH/, "");
  // «PH-» бичигдсэн талбарт бүтэн кодоо тавьсан.
  while (body.length > 6 && body.startsWith("PH")) body = body.slice(2);
  return `PH-${body.slice(0, 6)}`;
}
