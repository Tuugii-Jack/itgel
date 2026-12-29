import { prisma } from '../prisma.js';

/** Түүхийн `admin:<id>` → ажилтны нэр. Дотоод дугаар дэлгэцэд гарахгүй. */
export async function adminNames(actors: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const ids = [...new Set(actors.filter((actor) => actor.startsWith('admin:')).map((actor) => actor.slice(6)))];
  if (ids.length === 0) return new Map();
  const admins = await prisma.adminUser.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  return new Map(admins.map((admin) => [`admin:${admin.id}`, admin.name]));
}
