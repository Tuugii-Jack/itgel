/**
 * Transaction амжилттай хаагдсаны ДАРАА хийх ажил: QPay руу хийх дуудлага transaction дотор байж болохгүй. Буцсан transaction-ых мартагдана.
 * `lockedTransaction` хаагдмагц ажиллуулж, дуустал нь хүлээнэ. Алдаа нь аль хэдийн хадгалагдсан өөрчлөлтийг буцаахгүй: цаг тутмын cron дахин оролдоно.
 */
type Work = (keys: string[]) => Promise<unknown>;
const queued = new WeakMap<object, Map<Work, Set<string>>>();

export function afterCommit(tx: object, work: Work, key: string): void {
  const own = queued.get(tx) ?? new Map<Work, Set<string>>();
  queued.set(tx, own.set(work, (own.get(work) ?? new Set<string>()).add(key)));
}

export async function runAfterCommit(tx: object): Promise<void> {
  const own = queued.get(tx);
  if (!own) return;
  queued.delete(tx);
  for (const [work, keys] of own) {
    await work([...keys]).catch((error: unknown) => console.error('[after-commit]', error));
  }
}
