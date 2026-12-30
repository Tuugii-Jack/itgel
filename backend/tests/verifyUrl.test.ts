import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Түлхүүр зөвхөн verify.mn-ийн жинхэнэ хаяг руу явна. Vercel-д өөр (жишээ нь хуучин `/v1/verify`) хаяг тавигдсан ч
 * нэвтрэлт ажиллана: өөр хаягийг зөвхөн локал тестийн серверт зөвшөөрнө.
 */
const load = async (value: string | undefined) => {
  vi.resetModules();
  vi.stubEnv('VERIFY_API_URL', value ?? '');
  vi.stubEnv('DATABASE_URL', 'postgresql://x@127.0.0.1/x');
  vi.stubEnv('JWT_SECRET', 'test-secret-value');
  return (await import('../src/env.js')).env.VERIFY_API_URL;
};

describe('VERIFY_API_URL', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.resetModules(); });

  it('локал тестийн серверийг хэвээр хэрэглэнэ', async () => {
    expect(await load('http://127.0.0.1:4550')).toBe('http://127.0.0.1:4550');
    expect(await load('http://localhost:4550/')).toBe('http://localhost:4550');
  });

  it('гаднын хаягийг үл тооно, хаягийг нь хэлж анхааруулна', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const url of ['https://api.verify.mn/v1/verify', 'https://verify.mn', 'https://localhost.example.com', 'https://127.0.0.1.example.com/x']) {
      expect(await load(url), url).toBeUndefined();
    }
    expect(warn).toHaveBeenCalledTimes(4);
    expect(String(warn.mock.calls[0])).toContain('VERIFY_API_URL');
  });

  it('хоосон, байхгүй бол анхааруулахгүй; баримтын яг хаяг ч зөв', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await load(undefined)).toBeUndefined();
    expect(await load('https://api.verify.mn')).toBeUndefined();
    expect(await load('https://api.verify.mn/')).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });
});
