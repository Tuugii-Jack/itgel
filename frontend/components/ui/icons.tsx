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
