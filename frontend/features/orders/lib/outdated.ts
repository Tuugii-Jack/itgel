import { ApiError } from "@/lib/api";

/** Цуцлах, төлбөр бүртгэх гэтэл мөнгө орсон, эсвэл төлөв нь аль хэдийн өөр болсон: дэлгэц дээрх нь хуучин тул дахин ачаална. */
export function outdated(error: unknown): boolean {
  const code = error instanceof ApiError ? (error.details as { code?: string } | undefined)?.code : undefined;
  return code !== undefined && ["CANCEL_ORDER_PAID", "STATUS_CHANGED", "DUE_CHANGED", "QPAY_PAID"].includes(code);
}

/** Хариу нь ирээгүй бол бүртгэгдсэн байж магадгүй. */
export const CHECK_AGAIN = "Захиалгыг дахин уншлаа: бүртгэгдсэн эсэхийг хараад, болоогүй бол дахин дарна уу.";
