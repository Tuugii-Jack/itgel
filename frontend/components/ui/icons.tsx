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
