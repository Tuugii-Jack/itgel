"use client";

import { Toggle } from "@/components/ui";
import { useNotificationToggles } from "@/features/profile/hooks/useNotificationToggles";
import { FormBlock } from "./FormBlock";

export function NotificationToggles() {
  const { notif, toggle } = useNotificationToggles();

  return (
    <FormBlock hint='И-мэйлээр ирэх мэдэгдэл.'>
      <Toggle
        label='Төлбөр баталгаажсан'
        checked={notif.payment}
        onChange={(v) => toggle("notifyPayment", "payment", v)}
      />
      <Toggle
        label='Бараа ирсэн'
        checked={notif.arrival}
        onChange={(v) => toggle("notifyArrival", "arrival", v)}
      />
    </FormBlock>
  );
}
