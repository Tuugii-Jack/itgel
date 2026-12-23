"use client";

import { BankAccountFields } from "@/components/BankAccountFields";
import { Button } from "@/components/ui";
import { useBankAccountForm } from "../hooks/useBankAccountForm";
import { FormBlock } from "./FormBlock";

export function BankAccountForm() {
  const form = useBankAccountForm();
  return (
    <FormBlock hint="Захиалга цуцлагдвал мөнгө тань энэ данс руу буцна.">
      <BankAccountFields
        bankName={form.bankName}
        accountNumber={form.bankAccountNumber}
        accountName={form.bankAccountName}
        onBankName={form.setBankName}
        onAccountNumber={form.setBankAccountNumber}
        onAccountName={form.setBankAccountName}
      />
      <Button size="bar" onClick={form.saveBank} disabled={!form.complete} className="w-full sm:w-fit sm:min-w-44">Хадгалах</Button>
    </FormBlock>
  );
}
