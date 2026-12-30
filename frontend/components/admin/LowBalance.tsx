import { buttonClass, Notice } from "@/components/ui";
import { VERIFY_CONSOLE } from "@/lib/verifyOrigin";

/** Сүүлийн SMS үлдэгдэл дууссанаас унасан. Манай систем үлдэгдлийг уншиж чадахгүй тул тоо бичихгүй. */
export function LowBalance() {
  return (
    <Notice tone="danger" title="verify.mn-ийн үлдэгдэл дууссан байна" action={<a href={VERIFY_CONSOLE} target="_blank" rel="noopener noreferrer" className={buttonClass({ variant: "outline", size: "sm" })}>verify.mn нээх</a>}>
      Сүүлийн SMS үүнээс болж явсангүй. Цэнэглэх хүртэл нэвтрэх код, бараа ирсэн SMS явахгүй. Цэнэглэсний дараа эхний SMS явмагц энэ анхааруулга арилна.
    </Notice>
  );
}
