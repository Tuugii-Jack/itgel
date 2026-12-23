import { PrismaClient } from '@prisma/client';
import { isProd } from './env.js';
import { addDbQuery } from './lib/requestTiming.js';

/**
 * Promise.all нэг instance дээр зэрэг явна.
 * URL дээрх connection_limit 5-аас бага бол 5 болгоно. Тоог энд нэмэхгүй.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
const queryTiming = process.env.PRISMA_QUERY_TIMING === '1';

/**
 * Serverless-д нэг ч хүлээлт хязгааргүй байж болохгүй. Утгууд секундээр:
 *  connect_timeout — холболт; pool_timeout — чөлөөт холболт хүлээх;
 *  socket_timeout — нэг query. Transaction timeout нь түгжээ хүлээж буй query-г тасалдаггүй, чимээгүй
 *  тасарсан холболтыг ч мэдэхгүй тул гацахаас ҮҮГЭЭР л хамгаална. Production-ийн `pgbouncer=true`
 *  горимд хэмжсэн: үхсэн холболтод 1 дахин, түгжээтэй мөрөнд 2 дахин хугацаанд тасардаг (≤14 секунд).
 */
const LIMITS = { connect_timeout: '5', pool_timeout: '10', socket_timeout: '7' };

export function datasourceUrl(url = process.env.DATABASE_URL): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    const current = Number(u.searchParams.get('connection_limit') ?? '0');
    if (!Number.isFinite(current) || current < 5) {
      u.searchParams.set('connection_limit', '5');
    }
    for (const [name, seconds] of Object.entries(LIMITS)) {
      if (!u.searchParams.has(name)) u.searchParams.set(name, seconds);
    }
    return u.toString();
  } catch {
    return url;
  }
}

const resolvedDatasourceUrl = datasourceUrl();

function connectionLimitOf(url: string | undefined): number | null {
  if (!url) return null;
  try {
    const value = Number(new URL(url).searchParams.get('connection_limit'));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function withQueryTiming(client: PrismaClient): PrismaClient {
  const timed = client.$extends({
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          const started = Date.now();
          try {
            return await query(args);
          } finally {
            addDbQuery(Date.now() - started);
          }
        },
      },
    },
  });
  return timed as unknown as PrismaClient;
}

const createdPrisma = !globalForPrisma.prisma;

export const prisma =
  globalForPrisma.prisma ??
  withQueryTiming(
    new PrismaClient({
      log: queryTiming
        ? [
            { emit: 'event', level: 'query' },
            { emit: 'stdout', level: 'warn' },
            { emit: 'stdout', level: 'error' },
          ]
        : ['warn', 'error'],
      datasources: { db: { url: resolvedDatasourceUrl } },
    }),
  );

if (createdPrisma) {
  if (queryTiming) {
    (
      prisma as unknown as {
        $on: (event: 'query', cb: (e: { duration: number }) => void) => void;
      }
    ).$on('query', (event) => {
      console.info(`[prisma] ${event.duration}ms`);
    });
  }
  console.info(`[prisma] connection_limit=${connectionLimitOf(resolvedDatasourceUrl) ?? 'default'}`);
}

if (!isProd) globalForPrisma.prisma = prisma;
globalForPrisma.prisma = prisma;

export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
