/**
 * Дарсан товчны яг оронд «Батлах» товч гарах газарт: давхар даралтын хоёр дахь нь уншаагүй зүйлийг батлахгүй. `arm` —
 * шинэ агуулга гарлаа, `ready` — унших хугацаа өнгөрсөн.
 */
export function createReadGuard(ms: number, now: () => number = Date.now) {
  let until = 0;
  return { arm: () => { until = now() + ms; }, ready: () => now() >= until };
}
