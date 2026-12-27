import { assertOutsideRetry } from './retryDeadlock.js';

/** Хариуны бие дуустал хугацаа үргэлжилнэ: header ирсэн нь бүтэн хариу биш. */
export async function fetchJson(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ res: Response; body: Record<string, unknown> }> {
  assertOutsideRetry('SMS');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    return { res, body: await readJson(res) };
  } finally {
    clearTimeout(timer);
  }
}

export function fetchErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === 'AbortError') return 'SMS хүсэлт timeout.';
  return String(error);
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { error: text.slice(0, 200) };
  }
}
