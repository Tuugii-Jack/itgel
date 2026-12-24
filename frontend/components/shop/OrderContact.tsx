import { buttonClass } from "@/components/ui";
import { PhoneIcon } from "@/components/ui/icons";
import { phoneLabel } from "@/lib/format";
import type { PublicOrder } from "@/types";

/** Захиалгын талаар хэн рүү залгах вэ: дэлгүүр, эсвэл лизинг. */
export function OrderContact({ order, hours }: { order: Pick<PublicOrder, "contact">; hours?: string }) {
  const { contact } = order;
  if (!contact || (!contact.phone && !contact.chatUrl)) return null;
  const leasing = contact.kind === "LEASING";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2.5">
        {contact.phone && (
          <a href={`tel:${contact.phone.replace(/\D/g, "")}`} className={`${buttonClass({ variant: "outline", size: "bar" })} tnum flex-[1_1_200px]`}>
            <PhoneIcon />{leasing ? "Лизингийн талаар асуух" : "Дэлгүүр рүү залгах"}
          </a>
        )}
        {contact.chatUrl && <a href={contact.chatUrl} target="_blank" rel="noreferrer" className={`${buttonClass({ variant: "outline", size: "bar" })} flex-[1_1_120px]`}>Чат бичих</a>}
      </div>
      <p className="tnum m-0 text-center text-[14px] text-ink-2">{[contact.title, contact.phone && phoneLabel(contact.phone), !leasing && hours].filter(Boolean).join(" · ")}</p>
    </div>
  );
}
