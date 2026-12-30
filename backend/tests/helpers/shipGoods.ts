/**
 * «Ачаа» цэсийн «Замд болгох»: дэлгэц шиг, хэвлэх хэсэгт харагдсан тоогоор. `call` — тестийн өөрийнх нь ADMIN хүсэлт, зам нь `/admin`-аас хойш.
 * Захиалгагүй бараа тэр хэсэгт гардаггүй тул тоо нь 0.
 */
type Reply = { status: number; data?: any; message: string };
export async function shipGoods(call: (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<Reply>, roundIds: string[]): Promise<Reply> {
  const shown = (await call('GET', `/cargo/goods?stage=print&ids=${roundIds.join(',')}`)).data as { roundId: string; qty: number; byVariant: { selections: Record<string, string>; qty: number }[] }[];
  return call('POST', '/cargo/ship', { rounds: roundIds.map((roundId) => {
    const row = shown.find((one) => one.roundId === roundId);
    return { roundId, qty: row?.qty ?? 0, variants: (row?.byVariant ?? []).map(({ selections, qty }) => ({ selections, qty })) };
  }) });
}
