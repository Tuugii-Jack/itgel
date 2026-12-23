/** `/cart/` ба `/cart` хоёулаа нээгддэг тул замыг харьцуулахаас өмнө төгсгөлийн `/`-г авна. */
export function trimTrailingSlash(pathname: string): string {
  return pathname.replace(/\/+$/, "") || "/";
}
