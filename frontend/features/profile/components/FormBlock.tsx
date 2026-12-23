import type { ReactNode } from "react";

/** Тохиргооны нэг маягт. Дараалсан маягтуудыг зураас тусгаарлана. */
export const FormBlock = ({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) => (
  <section className="flex flex-col gap-4 border-t border-line py-6 first:border-t-0 first:pt-1">
    {(title || hint) && (
      <div>
        {title && <h3 className="m-0 text-[18px] font-bold">{title}</h3>}
        {hint && <p className="mt-1 mb-0 text-[15px] leading-[1.5] text-ink-2">{hint}</p>}
      </div>
    )}
    {children}
  </section>
);
