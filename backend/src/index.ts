import app from './app.js';
import { env } from './env.js';
import { prisma } from './prisma.js';
import { startCron, stopCron } from './cron/index.js';
import { qpayPublicStatus, leasingQpayPublicStatus } from './services/qpay.js';
import { leasingSms, shopSms, smsProviderOf } from './services/sms.js';
import { activeStorageProvider } from './services/storage.js';
import { ensureStorageBucket, supabaseConfigured } from './services/supabase.js';

/** Vercel дээр listen хийхгүй — platform өөрөө handler авна. */
const onVercel = Boolean(process.env.VERCEL);

if (!onVercel) {
  const server = app.listen(env.PORT, () => {
    console.info(`itgel backend → http://localhost:${env.PORT} (${env.NODE_ENV})`);
    if (env.CRON_ENABLED) startCron();
    const provider = activeStorageProvider();
    console.info(`[storage] provider: ${provider}`);
    const qpay = qpayPublicStatus();
    const leasingQpay = leasingQpayPublicStatus();
    console.info(`[qpay] enabled=${qpay.enabled} ready=${qpay.ready}`);
    console.info(`[leasing-qpay] enabled=${leasingQpay.enabled} ready=${leasingQpay.ready}`);
    console.info(`[sms] leasing=${leasingSms.name} shop=${shopSms.name} otp=${smsProviderOf('shop', 'otp_login').name} arrival=${smsProviderOf('shop', 'arrival').name}`);
    if (supabaseConfigured) console.info(`[supabase] ${env.SUPABASE_URL}`);
    if (provider === 'supabase') void ensureStorageBucket();
  });

  async function shutdown(signal: string) {
    console.info(`\n${signal} — зогсоож байна…`);
    stopCron();
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
} else {
  // Serverless cold start — bucket/cron-ыг энд хүчээр эхлүүлэхгүй.
  console.info(`[vercel] itgel backend ready (${env.NODE_ENV})`);
}
