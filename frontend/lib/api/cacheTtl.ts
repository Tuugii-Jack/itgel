/** Админ GET кэш — зөвхөн лавлах. Өр/төлбөр/захиалга энд орохгүй. */
export function catalogCacheTtlMs(path: string, auth?: string): number {
  if (auth !== "admin") return 0;
  if (path === "/leasing/products/categories" || path === "/admin/categories") return 30_000;
  if (path === "/leasing/products" || path === "/admin/products") return 8_000;
  return 0;
}

export function adminMemoGetKey(session: string, path: string, query = ""): string {
  return `GET:admin:${session}:${path}${query}`;
}
