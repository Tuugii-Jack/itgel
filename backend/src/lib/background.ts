import { waitUntil } from '@vercel/functions';

/**
 * Хариуг хүлээлгэхгүй ажил (мэдэгдэл г.м.). Vercel хариу буцсаны дараа функцийг зогсоодог тул
 * энгийн `void promise` дуусалгүй тасарна; `waitUntil` дуустал нь барина (функцийн хугацаанаас
 * хэтрэхгүй). Vercel биш орчинд `waitUntil` юу ч хийхгүй, ажил хэвийн үргэлжилнэ.
 *
 * Мөнгө, үлдэгдэл, захиалгын төлөвт нөлөөлөх ажилд БҮҮ ашигла — тэдгээрийг хариунаас өмнө await хийнэ.
 */
export function runInBackground(name: string, work: () => Promise<unknown>): void {
  const task = Promise.resolve().then(work).catch((error: unknown) => console.error(`[background] ${name}:`, error));
  waitUntil(task);
}
