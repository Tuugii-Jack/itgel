"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { OrderThumb } from "@/components/shop/OrderThumb";
import { LocationFields } from "@/components/LocationFields";
import { Button, ChoiceCard, Empty, ErrorNote, IconButton, LinkButton, Notice, Skeleton, Textarea } from "@/components/ui";
import { BackIcon, BoxIcon, StoreIcon, TruckIcon } from "@/components/ui/icons";
import { api, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { DELIVERY_BUSY, DELIVERY_TERMS } from "@/lib/delivery";
import { money } from "@/lib/format";
import { ITEM_FULFILMENT_LABEL } from "@/lib/fulfilment";
import { UB_DISTRICTS } from "@/lib/locations";
import { selectionValues } from "@/lib/options";
import { useSession } from "@/lib/session";
import { useToast } from "@/lib/toast";
import { useBarHeight } from "@/lib/useBarHeight";
import { useNavigate } from "@/lib/useNavigate";
import type { ArrivedGoods, ArrivedLine, Fulfilment, Store } from "@/types";
import { collectPayHref, collectSum, keepPicked, movedAlong, orderedDays, startingPick, type CollectMode } from "../lib/collect";

const WRAP = "mx-auto w-full max-w-[1200px] px-4 lg:px-6";
const TITLE = "m-0 text-[20px] leading-tight font-bold tracking-[-0.02em] text-secondary lg:text-[24px]";
type PayWhen = "QPAY" | "STORE";

type Props = {
  /** Нэг захиалгын хуудаснаас: зөвхөн тэр захиалгын бараа. */
  code?: string;
  /** `change` — сонгосон аргаа солихоор орсон. */
  mode?: CollectMode;
  onBack: () => void;
  onDone: () => unknown;
};

/** Ирсэн бүх бараагаа нэг дор авах: авах арга, хаяг, төлбөр нэг удаа. Сонголт бүх захиалгад нэг дор хадгалагдана. */
export function CollectPage(props: Props) {
  const { code } = props;
  const [loaded, setLoaded] = useState<{ goods: ArrivedGoods; store: Store } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const [goods, store] = await Promise.all([api.arrivedGoods(code), api.store()]);
      setLoaded({ goods, store });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    }
  }, [code]);
  useEffect(() => deferEffect(() => void load()), [load]);

  return (
    <>
      <div className="flex items-center gap-1 py-2.5 pr-4 pl-2 text-[17px] font-bold text-secondary md:hidden">
        <IconButton label="Буцах" onClick={props.onBack} className="rounded-full! text-secondary!"><BackIcon /></IconButton>
        Бараагаа авах
      </div>
      <div className={`${WRAP} pt-1 pb-[calc(var(--page-bar,0rem)+1.5rem)] lg:pt-11 lg:pb-20`}>
        <LinkButton onClick={props.onBack} className="mb-4 hidden text-[16px] md:inline-block">{code ? "Захиалга руу буцах" : "Жагсаалт руу буцах"}</LinkButton>
        {error ? <ErrorNote onRetry={load}>{error}</ErrorNote>
          : !loaded ? <CollectSkeleton />
            : loaded.goods.orders.length === 0 ? <Empty icon={<BoxIcon />}>Авах аргаа сонгох бараа алга.</Empty>
              : <Collect {...props} goods={loaded.goods} store={loaded.store} refresh={(goods) => setLoaded({ ...loaded, goods })} />}
      </div>
    </>
  );
}

function Collect({ code, mode = "new", onDone, goods, store, refresh }: Props & { goods: ArrivedGoods; store: Store; refresh: (goods: ArrivedGoods) => void }) {
  const { orders, place: saved } = goods, lines = orders.flatMap((order) => order.lines);
  const session = useSession(), toast = useToast(), navigate = useNavigate();
  const [picked, setPicked] = useState(() => startingPick(orders, mode));
  const [type, setType] = useState<Fulfilment>(() => lines.find((line) => picked.has(line.id))?.method ?? "PICKUP");
  const [when, setWhen] = useState<PayWhen>(() => (orders.some((order) => order.payAtStore) ? "STORE" : "QPAY"));
  const [district, setDistrict] = useState<string | null>(saved?.district ?? null);
  const [khoroo, setKhoroo] = useState(saved?.khoroo ?? "");
  const [address, setAddress] = useState(saved?.addressText ?? "");
  const [editing, setEditing] = useState(!saved?.khoroo || !saved.addressText || saved.addressText.length < 5);
  const [error, setError] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  useBarHeight(bar);

  const chosen = lines.filter((line) => picked.has(line.id)), sum = collectSum(orders, picked, type), days = orderedDays(orders);
  const fresh = lines.filter((line) => !line.method), again = lines.filter((line) => line.method);
  const changingMode = again.length > 0 && (mode === "change" || fresh.length === 0), [main, others] = changingMode ? [again, fresh] : [fresh, again];
  const payNow = sum.total > 0 && (type === "DELIVERY" || when === "QPAY");
  const moved = type === "DELIVERY" ? movedAlong(orders, picked, { district, khoroo, address }) : [];
  const districts = store.deliveryDistricts?.length ? store.deliveryDistricts : store.deliveryFees.length > 0 ? store.deliveryFees.map((row) => row.district) : UB_DISTRICTS;
  const dayOf = (line: ArrivedLine) => days.get(orders.find((order) => order.lines.includes(line))!.code);

  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
    setError(null);
  };

  const submit = async () => {
    setError(null);
    if (type === "DELIVERY" && (!district || !khoroo.trim() || address.trim().length < 5)) {
      setEditing(true);
      setError(address.trim() && address.trim().length < 5 ? "Байр, орц, тоотоо дэлгэрэнгүй бичнэ үү." : "Дүүрэг эсвэл аймаг, хороо, хаягаа бүгдийг бөглөнө үү.");
      return;
    }
    const changing = chosen.filter((line) => line.method).map((line) => line.id);
    try {
      const result = await api.chooseGoods({
        type, itemIds: chosen.map((line) => line.id),
        ...(changing.length > 0 && { changing }),
        ...(type === "DELIVERY" ? { payMethod: "QPAY", district: district!, khoroo: khoroo.trim(), address: address.trim() } : sum.total > 0 ? { payMethod: when } : {}),
      });
      if (type === "DELIVERY" && session.me && (saved?.district !== district || saved?.khoroo !== khoroo.trim() || saved?.addressText !== address.trim())) {
        await api.updateMe({ district, khoroo: khoroo.trim(), addressText: address.trim() }).catch(() => undefined);
      }
      const owed = type === "DELIVERY" || when === "QPAY" ? result.filter((row) => row.toPay > 0).map((row) => row.code) : [];
      if (owed.length > 0) return void (await navigate(collectPayHref(owed)));
      toast.success(type === "DELIVERY" ? "Хүргэлт сонгогдлоо." : "Авах арга хадгалагдлаа.");
      await onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Хадгалж чадсангүй. Сонгосон зүйл хэвээр байна.");
      if (!(e instanceof ApiError && e.status === 409)) return;
      // Өөр төхөөрөмж, ажилтан түрүүлсэн: одоогийн байдлаар нь харуулна. Хаяг, арга нь хэвээр.
      const now = await api.arrivedGoods(code).catch(() => null);
      if (!now) return;
      setPicked(keepPicked(orders, now.orders, picked));
      refresh(now);
    }
  };

  const row = (line: ArrivedLine) => (
    <label key={line.id} className="press grid min-h-16 grid-cols-[28px_auto_minmax(0,1fr)] items-center gap-3.5 border-t border-line py-3.5">
      <input type="checkbox" className="m-0 size-7 accent-secondary" checked={picked.has(line.id)} onChange={() => toggle(line.id)} />
      <OrderThumb src={line.image} />
      <LineText line={line} day={dayOf(line)} type={picked.has(line.id) ? type : (line.method ?? type)} />
    </label>
  );
  const all = chosen.length === lines.length;

  return (
    <>
      <h1 className="m-0 text-[30px] leading-[1.12] font-extrabold tracking-[-0.035em] text-secondary lg:text-[44px]">{changingMode ? "Авах аргаа солих" : lines.length > 1 ? "Бүгдийг нэг дор авах" : "Бараагаа авах"}</h1>
      <p className="tnum mt-2 mb-0 text-[17px] leading-[1.5] text-ink-2">{changingMode ? "Жолоочид өгөөгүй байгаа тул сольж болно." : fresh.length > 1 ? `${fresh.length} бараа тань ирлээ.` : "Бараа тань ирлээ."}</p>

      <div className="mt-7 lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start lg:gap-14">
        <div className="flex flex-col gap-8">
          <section>
            <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-3">
              <h2 className={TITLE}>Аль барааг авах вэ</h2>
              {lines.length > 1 && <LinkButton className="text-[15px]" onClick={() => setPicked(new Set(all ? [] : lines.map((line) => line.id)))}>{all ? "Бүгдийг болих" : "Бүгдийг сонгох"}</LinkButton>}
            </div>
            <div className="border-b border-line">{main.map(row)}</div>
            {others.length > 0 && (
              <>
                <h3 className="mt-6 mb-2 text-[17px] font-bold">{others === fresh ? "Арга сонгоогүй бараа" : "Өмнө сонгосон бараа"}</h3>
                <div className="border-b border-line">{others.map(row)}</div>
              </>
            )}
          </section>

          <section>
            <h2 className={`${TITLE} mb-3`}>Яаж авах вэ</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <ChoiceCard selected={type === "DELIVERY"} onSelect={() => { setType("DELIVERY"); setError(null); }} icon={<TruckIcon />} title="Хүргүүлнэ">Хүргэлтийн мөнгийг хүргэлтийн компани авна.</ChoiceCard>
              <ChoiceCard selected={type === "PICKUP"} onSelect={() => { setType("PICKUP"); setError(null); }} icon={<StoreIcon />} title="Очиж авна">
                <span className="block">{store.address}</span>
                <span className="block">{store.workHours}</span>
              </ChoiceCard>
            </div>
            {type === "DELIVERY" && (
              <div className="mt-5 flex flex-col gap-4">
                {!editing ? (
                  <div className="flex items-start justify-between gap-3 rounded-[14px] border border-line p-4">
                    <div className="tnum min-w-0"><div className="text-[15px] text-ink-2">Хүргүүлэх хаяг</div><div className="text-[17px] leading-[1.4] font-semibold wrap-anywhere">{[district, khoroo, address].filter(Boolean).join(", ")}</div></div>
                    <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Солих</Button>
                  </div>
                ) : (
                  <>
                    <LocationFields cityDistricts={districts} district={district} onDistrictChange={setDistrict} khoroo={khoroo} onKhorooChange={setKhoroo} />
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[16px] font-semibold">Байр, орц, тоот</span>
                      <Textarea value={address} onChange={setAddress} placeholder="Жишээ: 12-р байр, 2 орц, 40 тоот" rows={2} />
                    </label>
                  </>
                )}
                {moved.length > 0 && <Notice tone="warn" title="Бэлдэж байгаа бараа ч энэ хаягаар очно">{moved.join(", ")}</Notice>}
              </div>
            )}
            {/* Нөхцөлийг сонгохоосоо өмнө уншина. */}
            <div className="mt-3 flex flex-col gap-3">
              {store.deliveryBusy && <Notice tone="warn" title="Ачаалал ихтэй">{DELIVERY_BUSY}</Notice>}
              <Notice title="Хүргэлтийн хугацаа">{DELIVERY_TERMS}</Notice>
            </div>
          </section>

          {type === "PICKUP" && sum.total > 0 && (
            <section>
              <h2 className={`${TITLE} mb-3`}>Хэзээ төлөх вэ</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <ChoiceCard selected={when === "QPAY"} onSelect={() => setWhen("QPAY")} title="Одоо төлөх">QPay-ээр төлнө.</ChoiceCard>
                <ChoiceCard selected={when === "STORE"} onSelect={() => setWhen("STORE")} title="Дэлгүүрт төлөх">Бараагаа авахдаа карт, бэлнээр төлнө.</ChoiceCard>
              </div>
            </section>
          )}
        </div>

        <section className="mt-8 border-t-8 border-surface-2 pt-6 max-lg:-mx-4 max-lg:px-4 lg:sticky lg:top-6 lg:mt-0 lg:rounded-[22px] lg:border-0 lg:bg-surface lg:p-[26px]">
          <dl className="tnum m-0 flex flex-col gap-2.5 text-[16px]">
            <Sum label="Авах" value={`${chosen.length} бараа`} />
            {sum.goods > 0 && <Sum label="Барааны үлдэгдэл" value={money(sum.goods)} />}
            <Sum label="Карго" value={sum.cargo > 0 ? money(sum.cargo) : "Төлсөн"} ok={sum.cargo <= 0} />
            {sum.storage > 0 ? <Sum label="Агуулахын хураамж" value={money(sum.storage)} /> : type === "PICKUP" && goods.freeDaysLeft != null && <Sum label="Хадгалалт" value={`${goods.freeDaysLeft} хоног үнэгүй`} />}
          </dl>
          {(sum.whole || (payNow && sum.leasing > 0)) && (
            <p className="tnum mt-2 mb-0 text-[15px] leading-[1.5] text-ink-2">
              {sum.whole && "Карго захиалгаараа бүтэн төлөгдөнө: хамт захиалсан барааных ч орсон. "}
              {payNow && sum.leasing > 0 && sum.leasing < sum.total && `Үүнээс ${money(sum.leasing)} нь лизингийн дансанд, тусдаа QR-аар төлөгдөнө.`}
            </p>
          )}
          {/* Утсанд дүн, товч үргэлж харагдана. */}
          <div ref={bar} data-bottom-bar className="page-bar fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2.5 border-t border-line bg-bg px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:static lg:mt-4 lg:gap-4 lg:bg-transparent lg:p-0 lg:pt-4">
            {error && <ErrorNote>{error}</ErrorNote>}
            <div className="tnum flex items-baseline justify-between gap-3">
              <span className="text-[16px] font-bold lg:text-[17px]">{sum.total > 0 && !payNow ? "Дэлгүүрт төлөх" : "Одоо төлөх"}</span>
              <strong className="text-[27px] leading-tight font-extrabold tracking-[-0.03em] text-secondary lg:text-[32px]">{money(sum.total)}</strong>
            </div>
            <Button full size="bar" onClick={submit} disabled={chosen.length === 0} busyText="Хадгалж байна…">{payNow ? `${money(sum.total)} төлөх` : type === "PICKUP" ? "Дэлгүүрээс авна" : "Хүргүүлнэ"}</Button>
          </div>
        </section>
      </div>
    </>
  );
}

function LineText({ line, day, type }: { line: ArrivedLine; day?: string; type: Fulfilment }) {
  const qty = line.arrivedQty < line.qty ? `${line.qty}-аас ${line.arrivedQty} нь ирсэн` : `${line.qty} ширхэг`;
  return (
    <span className="min-w-0">
      <span className="block text-[17px] leading-[1.3] font-semibold wrap-break-word">{line.name}</span>
      <span className="tnum block text-[15px] text-ink-2">{[selectionValues(line.selections, line.size, line.color), qty, day].filter(Boolean).join(", ")}</span>
      <span className="tnum flex flex-wrap gap-x-3 text-[15px]">
        {line.cargo > 0 && <span className="font-semibold">Карго {money(line.cargo)}</span>}
        {type === "PICKUP" && line.storage > 0 && <span className="font-semibold text-warn">Хураамж {money(line.storage)}</span>}
        {line.method && <span className="text-secondary">{ITEM_FULFILMENT_LABEL[line.method]} сонгосон</span>}
      </span>
    </span>
  );
}

const Sum = ({ label, value, ok }: { label: string; value: string; ok?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3"><dt className="text-ink-2">{label}</dt><dd className={`m-0 text-right font-semibold ${ok ? "text-ok" : ""}`}>{value}</dd></div>
);

const CollectSkeleton = () => (
  <div role="status" aria-label="Ачаалж байна" className="flex flex-col gap-4">
    <Skeleton className="h-10 w-72 lg:h-14" />
    <Skeleton className="mt-4 h-20 w-full" /><Skeleton className="h-20 w-full" />
    <div className="grid gap-3 sm:grid-cols-2"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
    <Skeleton className="h-40 w-full" />
  </div>
);
