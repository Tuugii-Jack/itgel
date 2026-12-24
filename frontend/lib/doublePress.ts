/** Удаан утсан дээр хариу хараагүй хүн товчийг дахин дардаг: тэр нь дахиад нэг ширхэг авах гэсэн үг биш. */
const DOUBLE_PRESS_MS = 700;

/** Яг ижил дарлт дараалан ирсэн бол `true`. */
export function doublePress() {
  let last = { same: "", at: 0 };
  return (same: string): boolean => {
    const now = Date.now();
    if (same === last.same && now - last.at < DOUBLE_PRESS_MS) return true;
    last = { same, at: now };
    return false;
  };
}
