/**
 * Бүх өгөгдлийг устгадаг seed-ийн хамгаалалт. Алсын сан дээр ямар ч сонголтоор ажиллахгүй:
 * production-ийн захиалга, төлбөрийн бүртгэл устана.
 * Хостыг URL-аас задалж шалгана — нэр, нууц үгэнд "localhost" орсон нь хангалтгүй.
 */
export function assertLocalDatabase(): void {
  const hosts = [process.env.DATABASE_URL, process.env.DIRECT_URL].filter(Boolean).map((value) => {
    try {
      return new URL(value!).hostname;
    } catch {
      return '';
    }
  });
  const local = hosts.length > 0 && hosts.every((host) => ['localhost', '127.0.0.1', '[::1]'].includes(host));
  if (local && process.env.NODE_ENV !== 'production') return;
  console.error(
    '\nSeed зогслоо — энэ нь захиалга, төлбөрийг оролцуулаад БҮХ өгөгдлийг устгана.\n' +
      'Тиймээс зөвхөн локал сан дээр (localhost, 127.0.0.1), NODE_ENV=production биш үед ажиллана.\n',
  );
  process.exit(1);
}
