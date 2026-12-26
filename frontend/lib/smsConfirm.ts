type Recipient = { orderId: string; text: string };

/** Асуулт дээр харсан хүмүүс, бичвэр сервер дээр хэвээр эсэх. Нэг хүн нэмэгдсэн ч асуугаагүй хүнд мөнгөтэй SMS явна. */
export function sameRecipients(shown: readonly Recipient[], live: readonly Recipient[]): boolean {
  const mark = (rows: readonly Recipient[]) => rows.map((row) => `${row.orderId}\n${row.text}`).sort().join("\n--\n");
  return shown.length === live.length && mark(shown) === mark(live);
}
