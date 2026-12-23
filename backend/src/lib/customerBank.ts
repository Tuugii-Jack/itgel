import { canAccessShopAdmin } from './adminRoles.js';

export type CustomerBankColumns = {
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
};

/**
 * Хэрэглэгчийн банк, дансны дугаар, эзэмшигчийн нэрийг зөвхөн ADMIN, OWNER харна.
 * Админы хариунд хэрэглэгчийн данс орох газар бүр энэ функцээр дамжина: бусад эрхэд талбарыг
 * хоосолж биш, огт илгээхгүй.
 */
export function withVisibleBank<T extends CustomerBankColumns>(
  role: string | undefined,
  row: T,
): T | Omit<T, keyof CustomerBankColumns> {
  if (canAccessShopAdmin(role)) return row;
  const { bankName: _bank, bankAccountNumber: _account, bankAccountName: _holder, ...rest } = row;
  return rest;
}
