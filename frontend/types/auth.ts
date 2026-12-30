export interface Me {
  id: string;
  email: string | null;
  phone: string | null;
  name: string | null;
  emailVerified: boolean;
  /** Төлөөгүй захиалгын ширхэг: «Сагс»-ны тоонд. Зөвхөн `GET /me`-д ирнэ. */
  cartCount?: number;
  /** Ирсэн, аваагүй бараа: «Миний захиалга»-ын улаан тоо. Зөвхөн `GET /me`-д ирнэ. */
  arrivedCount?: number;
  address: {
    district: string | null;
    khoroo: string | null;
    addressText: string | null;
  };
  notifications: { payment: boolean; arrival: boolean; promo: boolean };
  bank: {
    name: string;
    accountNumber: string;
    accountName: string;
    defaultPayout: boolean;
  };
  createdAt: string;
}

export interface AdminCustomer {
  id: string;
  email: string | null;
  phone: string | null;
  name: string | null;
  emailVerified: boolean;
  /** false бол утасны OTP-оор энэ бүртгэлдээ нэвтэрч чадахгүй. */
  phoneVerified: boolean;
  address?: {
    district: string | null;
    khoroo: string | null;
    addressText: string | null;
  };
  /** Туслах админд сервер илгээдэггүй. */
  bank?: {
    name: string;
    accountNumber: string;
    accountName: string;
    defaultPayout: boolean;
  };
  notifications?: {
    payment: boolean;
    arrival: boolean;
    promo: boolean;
  };
  orderCount: number;
  totalSpent: number;
  /** Лизингийн порталд л ирдэг: лизингийн захиалгуудынх нь үлдэгдэл. */
  dueAmount?: number;
  /** Лизингийн порталын жагсаалтад ирдэггүй. */
  lastOrderAt: string | null;
  createdAt: string;
}

export interface AdminCategory {
  id: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  productCount: number;
  createdAt: string;
}

export interface AdminStaffUser {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "STAFF" | "LEASING" | "OWNER";
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  hasLoginPhone?: boolean;
}

export type SmsTally = { sent: number; spent: number; failed: number; unknown: number };
/** verify.mn-ээр явсан SMS, шинэ сар нь эхэнд. Дүн нь НӨАТ-гүй, ойролцоо. */
export type SmsUsage = { priceEach: number; lowBalance: boolean; months: { month: string; total: SmsTally; login: SmsTally; arrival: SmsTally }[] };
