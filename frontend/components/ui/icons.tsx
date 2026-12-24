import type { ReactNode, SVGProps } from "react";

function Icon({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      width={22}
      height={22}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0"
      {...props}
    >
      {children}
    </svg>
  );
}

export const CheckIcon = () => <Icon strokeWidth={2.5}><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon>;
export const RetryIcon = () => <Icon><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4h-4" /></Icon>;
export const WarnIcon = () => <Icon><path d="M12 4 2.8 20h18.4zM12 10v5M12 17.3v.2" /></Icon>;
export const InfoIcon = () => <Icon><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 7.8v.2" /></Icon>;
export const CloseIcon = () => <Icon><path d="M6 6l12 12M18 6L6 18" /></Icon>;

/* Дэлгүүрийн тэмдэгүүд. Цэсэнд идэвхтэй үед нь дүүргэгдэнэ. */
export const HomeIcon = () => <Icon><path d="M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z" /></Icon>;
export const TruckIcon = () => <Icon><path d="M2.5 6h11v10h-11zM13.5 9.5h4l3.5 3.4V16h-7.5z" /><circle cx="7" cy="17.6" r="1.9" /><circle cx="17" cy="17.6" r="1.9" /></Icon>;
export const BoxIcon = () => <Icon><path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4zM3.5 7.5 12 11.5l8.5-4M12 11.5v9" /></Icon>;
export const BagIcon = () => <Icon><path d="M5 8h14l-1.2 12H6.2zM8.5 8a3.5 3.5 0 0 1 7 0" /></Icon>;
export const UserIcon = () => <Icon><circle cx="12" cy="8" r="4" /><path d="M4.5 20c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5" /></Icon>;
export const PhoneIcon = () => <Icon viewBox="0 0 20 20"><path d="M6.5 3H4a1.5 1.5 0 0 0-1.5 1.6A14.5 14.5 0 0 0 15.4 17.5 1.5 1.5 0 0 0 17 16v-2.5l-3.6-1.4-1.6 1.6a11 11 0 0 1-5-5l1.6-1.6z" /></Icon>;
export const BackIcon = () => <Icon width={26} height={26} strokeWidth={2}><path d="M14.5 5.5 8 12l6.5 6.5" /></Icon>;
export const ClockIcon = () => <Icon><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5.2l3.4 2" /></Icon>;
export const TrashIcon = () => <Icon><path d="M5 7h14M9.5 7V4.5h5V7M7 7l.8 13h8.4L17 7" /></Icon>;
export const CopyIcon = () => <Icon width={20} height={20}><path d="M9 9h10v11H9zM15 9V4H5v11h4" /></Icon>;
export const StoreIcon = () => <Icon><path d="M4.5 10v10h15V10M3 9.5 5 4h14l2 5.5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5" /></Icon>;
export const NextIcon = () => <Icon width={22} height={22} strokeWidth={2}><path d="M9 5l7 7-7 7" /></Icon>;
export const PinIcon = () => <Icon><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></Icon>;
export const CardIcon = () => <Icon><path d="M3 6.5h18v11H3zM3 10h18" /></Icon>;
export const BellIcon = () => <Icon><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5h4" /></Icon>;
export const DevicesIcon = () => <Icon><path d="M3 5h13v9H3zM6.5 18h6M17 9h4v10h-4z" /></Icon>;
export const ExitIcon = () => <Icon><path d="M14 5H5v14h9M10 12h10M16.5 8.5 20 12l-3.5 3.5" /></Icon>;
export const MessageIcon = () => <Icon><path d="M4 5h16v11H9.5L5.5 20v-4H4zM8 9.2h8M8 12.2h5" /></Icon>;
export const WalletIcon = () => <Icon><path d="M4 8h16v11H4zM4 8l11-3.5V8M15.5 13.5h.2" /></Icon>;
