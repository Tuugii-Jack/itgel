import { useState } from "react";
import { Panel } from "@/components/admin/shared";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";

/** Шинэ хэрэглэгч. Сервер и-мэйл шаарддаг. Алдаа гарвал бичсэн нь хэвээр. */
export function CreateCustomer({ onCreated }: { onCreated: (id: string) => void }) {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    try {
      const created = await adminApi.createCustomer({ email: email.trim(), name: name.trim() || null, phone: phone.trim() || null, emailVerified: true });
      toast.success("Хэрэглэгч үүслээ.");
      onCreated(created.id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Үүсгэж чадсангүй.");
    }
  };
  return (
    <Panel title="Шинэ хэрэглэгч" className="mb-3.5 lg:mb-5">
      <div className="grid gap-4 p-4 md:grid-cols-3 lg:px-6">
        <Field label="И-мэйл"><Input value={email} onChange={setEmail} type="email" autoCapitalize="none" placeholder="user@gmail.com" /></Field>
        <Field label="Нэр"><Input value={name} onChange={setName} maxLength={80} placeholder="Нэр" /></Field>
        <Field label="Утас" hint="Хоосон бол нэвтэрч чадахгүй. Дараа нэмж болно."><Input value={phone} onChange={setPhone} inputMode="tel" placeholder="99112233" /></Field>
        <div className="flex flex-col gap-3 md:col-span-3">
          <Button className="max-lg:w-full lg:w-fit" disabled={!email.trim()} busyText="Үүсгэж байна…" onClick={save}>Үүсгэх</Button>
          {error && <ErrorNote>{error}</ErrorNote>}
        </div>
      </div>
    </Panel>
  );
}
