/**
 * Нэг маягтын ижил агуулгад нэг түлхүүр: дахин дарахад сервер шинэ захиалга үүсгэхгүй, анхных нь буцаана.
 * Маягт өөрчлөгдвөл шинэ түлхүүр; буцаагаад анхных шигээ болговол анхны түлхүүрээ авна. Хоёр tab нь хоёр маягт.
 */
export function orderAttempts(newKey: () => string = () => crypto.randomUUID()): { keyFor: (body: unknown) => string } {
  const keys = new Map<string, string>();
  return {
    keyFor(body) {
      const form = JSON.stringify(body);
      const key = keys.get(form) ?? newKey();
      keys.set(form, key);
      return key;
    },
  };
}

/** Хариу ирээгүй: захиалга үүссэн эсэх нь тодорхойгүй. Дахин дарж болно, харин маягтыг өөрчлөхөөс өмнө шалгана. */
export const orderReplyLost = (error: unknown): boolean => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && (status === 0 || status >= 500);
};
export const ORDER_REPLY_LOST = "Хариу ирсэнгүй, захиалга үүссэн байж магадгүй. Дахин дарахад давхардахгүй. Маягтаа өөрчлөх бол эхлээд захиалгын жагсаалтаа шалгана уу.";
