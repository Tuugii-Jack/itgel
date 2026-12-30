import { adminApi } from "@/lib/api";
import { useKeyed } from "@/lib/useKeyed";
import { useOneAction, useSettlementLists, useSettlementPicks, type SettlementSource } from "../useSettlements";

const SHOP: SettlementSource = {
  summary: (key) => adminApi.leasingSettlementSummary(JSON.parse(key)),
  pending: (key) => adminApi.leasingSettlementPayments({ status: "PENDING", ...JSON.parse(key) }).then((page) => page.rows),
  lines: (key, cursor) => adminApi.leasingSettlements({ ...JSON.parse(key), remaining: "1", cursor }),
  history: (key, cursor) => adminApi.leasingSettlementPayments({ ...JSON.parse(key), cursor }),
  operators: () => adminApi.leasingSettlementOperators(),
};
const fetchOptions = () => adminApi.settlementBankOptions();
/** Хажуугийн мэдээлэл: хариуцагчгүй захиалга, зөрүү, төлөөгүй нөөц. */
const fetchExtras = async () => {
  const [holds, exceptions, missing] = await Promise.all([adminApi.unpaidReadyHolds(), adminApi.moneyExceptions(), adminApi.missingSettlementOwners()]);
  return { holds, missing, exceptions: exceptions.filter((row) => row.kind !== "SETTLEMENT_OWNER_MISSING") };
};

/** Лизингээс авах тооцоо, үндсэн админы талаас. Нэг эзний тооцоог л нэг гүйлгээнд нийлүүлнэ: эхлээд хариуцагчаа сонгоно. */
export function useShopSettlements(canBank: boolean) {
  const lists = useSettlementLists(SHOP);
  const options = useKeyed(canBank ? "options" : null, fetchOptions);
  const extras = useKeyed("extras", fetchExtras);
  const picks = useSettlementPicks(lists.scope, lists.lines, canBank && lists.owner !== "" && options.data?.manualBankAllowed === true);
  const { once } = useOneAction(lists.reload);
  return { ...lists, ...picks, options, extras, once };
}
