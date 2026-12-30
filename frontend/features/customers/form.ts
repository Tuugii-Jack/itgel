import type { AdminCustomer, LeasingPayPlan, OrderItem, OrderStatus } from "@/types";

export type CustomerOrder = {
  statusLabel?: string;
  id: string;
  title: string;
  status: OrderStatus;
  isLeasing?: boolean;
  subtotal: number;
  dueAmount: number;
  /** Лизингийн порталд л ирдэг. */
  payPlan?: LeasingPayPlan | null;
  items: OrderItem[];
  createdAt: string;
};
export type CustomerDetail = AdminCustomer & {
  stats: { orderCount: number; totalSpent: number; handedOver: number; cancelled: number; lastOrderAt: string | null };
  orders: CustomerOrder[];
};

export type CustomerForm = {
  name: string;
  phone: string;
  email: string;
  emailVerified: boolean;
  district: string;
  khoroo: string;
  addressText: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
};

export const formOf = (row: AdminCustomer): CustomerForm => ({
  name: row.name ?? "",
  phone: row.phone ?? "",
  email: row.email ?? "",
  emailVerified: row.emailVerified,
  district: row.address?.district ?? "",
  khoroo: row.address?.khoroo ?? "",
  addressText: row.address?.addressText ?? "",
  bankName: row.bank?.name ?? "",
  bankAccountNumber: row.bank?.accountNumber ?? "",
  bankAccountName: row.bank?.accountName ?? "",
});

/** Сервер утсыг цэвэр тоогоор хадгалдаг: «9911-2233», «+976 99112233» хоёр ижил дугаар. */
export const phoneDigits = (raw: string): string => {
  const digits = raw.replace(/\D/g, "");
  return digits.startsWith("976") && digits.length === 11 ? digits.slice(3) : digits;
};

const ADDRESS = ["district", "khoroo", "addressText"] as const;
const BANK = ["bankName", "bankAccountNumber", "bankAccountName"] as const;
const orNull = (value: string) => value.trim() || null;

/**
 * Зөвхөн өөрчилсөн зүйл явна: өөр ажилтан, хэрэглэгч өөрөө энэ хооронд зассаныг хуучнаар нь дарахгүй. Хаяг, данс нь
 * хэсгээрээ бүтнээрээ явна: нэгнийх нь банк, нөгөөгийнх нь дансны дугаар холилдохгүй.
 */
export function changesOf(row: AdminCustomer, form: CustomerForm, canBank: boolean) {
  const saved = formOf(row);
  const changed = (keys: readonly (keyof CustomerForm)[]) => keys.some((key) => (typeof form[key] === "string" ? form[key].trim() !== String(saved[key]).trim() : form[key] !== saved[key]));
  // Тоогүй бичвэрийг «утсыг хасах» гэж ойлгохгүй: сервер алдаагаа хэлнэ.
  const phone = phoneDigits(form.phone) || form.phone.trim();
  const email = form.email.trim();
  return {
    ...(changed(["name"]) ? { name: orNull(form.name) } : {}),
    // Баталгаажаагүй утсыг хадгалах нь баталгаажуулж байгаа хэрэг: өөрчлөөгүй байсан ч явна.
    ...(phone !== phoneDigits(saved.phone) || (phone && !row.phoneVerified) ? { phone: phone || null } : {}),
    ...(email && changed(["email", "emailVerified"]) ? { email, emailVerified: form.emailVerified } : {}),
    ...(changed(ADDRESS) ? { district: orNull(form.district), khoroo: orNull(form.khoroo), addressText: orNull(form.addressText) } : {}),
    ...(canBank && changed(BANK) ? { bankName: orNull(form.bankName), bankAccountNumber: orNull(form.bankAccountNumber), bankAccountName: orNull(form.bankAccountName) } : {}),
  };
}
