"use client";

import { useState } from "react";
import { LocationFields } from "@/components/LocationFields";
import { Button, ErrorNote, Field, Input, Textarea } from "@/components/ui";
import { UB_DISTRICTS } from "@/lib/locations";
import type { Store } from "@/types";
import { useProfileDetailsForm } from "../hooks/useProfileDetailsForm";
import { EmailChangeForm } from "./EmailChangeForm";
import { FormBlock } from "./FormBlock";
import { PhoneChangeForm } from "./PhoneChangeForm";

/** Нэр, нэвтрэх утас, и-мэйл. */
export function InfoForms() {
  const details = useProfileDetailsForm();
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <FormBlock>
        <Field label="Нэр"><Input value={details.name} onChange={details.setName} autoComplete="name" /></Field>
        {details.error && <ErrorNote>{details.error}</ErrorNote>}
        <Button size="bar" onClick={details.save} className="w-full sm:w-fit sm:min-w-44">Хадгалах</Button>
      </FormBlock>
      <PhoneChangeForm busy={busy} setBusy={setBusy} />
      <EmailChangeForm busy={busy} setBusy={setBusy} />
    </div>
  );
}

export function AddressForm({ store }: { store: Store | null }) {
  const details = useProfileDetailsForm();
  const districts = store?.deliveryDistricts?.length ? store.deliveryDistricts : UB_DISTRICTS;
  return (
    <FormBlock hint="Хүргэлт сонгоход автоматаар орно.">
      <LocationFields
        cityDistricts={districts}
        district={details.district || null}
        onDistrictChange={(value) => details.setDistrict(value ?? "")}
        khoroo={details.khoroo}
        onKhorooChange={details.setKhoroo}
      />
      <Field label="Байр, орц, тоот">
        <Textarea value={details.addressText} onChange={details.setAddressText} placeholder="Жишээ: 12-р байр, 2 орц, 40 тоот" rows={2} />
      </Field>
      {details.error && <ErrorNote>{details.error}</ErrorNote>}
      <Button size="bar" onClick={details.save} className="w-full sm:w-fit sm:min-w-44">Хадгалах</Button>
    </FormBlock>
  );
}
