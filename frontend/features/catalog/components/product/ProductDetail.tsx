"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BackLink } from "@/components/layout/BackBar";
import { Button, buttonClass, ChoiceGroup, ErrorNote, LinkButton, LinkPending, Notice, Skeleton, Stepper } from "@/components/ui";
import { BagIcon, BoxIcon, ClockIcon, TruckIcon } from "@/components/ui/icons";
import { useCartCount } from "@/lib/cartCount";
import { closingClock } from "@/lib/closing";
import { money, rangeLabel } from "@/lib/format";
import { comboOf, optionValueMissing, optionValueSoldOut, priceLabel, selectedSkuStock, selectionImage, selectionValues } from "@/lib/options";
import { LEAD_TIME, REFUND_DAYS } from "@/lib/shopFacts";
import { serverNow } from "@/lib/serverTime";
import { startClock } from "@/lib/starting";
import { useClosing } from "@/lib/useClosing";
import { useStartsText } from "@/lib/useStarting";
import type { Product } from "@/types";
import { useProductDetail } from "../../hooks/useProductDetail";
import { ShopError, ShopNotFound } from "../ShopStates";
import { ImageChoices } from "./ImageChoices";
import { ProductGallery } from "./ProductGallery";

const WRAP = "mx-auto w-full max-w-[1200px] lg:px-6";
const COLUMNS = "lg:grid lg:grid-cols-[1.1fr_1fr] lg:items-start lg:gap-14";

export function ProductDetail({ id, initial }: { id: string; initial: Product | null }) {
  const {
    product, selections, setSelections, resetSelections, qty, setQty, error, retry, notice, setNotice, addToCart,
    isOrder, soldOut, waiting, closed, blocked, options, missingOpt, unitPrice, cannotBuy, qtyMax, total, lineStock,
  } = useProductDetail(id, initial);
  /** Сүүлд дарсан утгын зураг. Дарах бүрд шинэ объект: гүйлгэж явсны дараа дахин дарахад ч буцаж гарна. */
  const [wanted, setWanted] = useState<{ url: string } | null>(null);

  /** Энэ утгыг одоогийн сонголттой хамт авч болох уу: хослол нь огт байхгүй, эсвэл үлдэгдэл нь дууссан. */
  const goneOf = (kind: string, value: string, picked: Record<string, string>) => {
    if (!product) return null;
    if (optionValueMissing(product, picked, kind, value)) return "Байхгүй" as const;
    return !isOrder && optionValueSoldOut(product.skuStocks, picked, kind, value) ? "Дууссан" as const : null;
  };

  if (error === "missing") return <ShopNotFound />;
  if (error) return <ShopError detail={error} onRetry={retry} />;
  if (!product) return <ProductSkeleton />;

  /** Өмнөх сонголтоос л болж дарагдахгүй байгаа утга бий: болиулах арга заавал байна, эс тэгвэл хэрэглэгч гацна. */
  const stuck = options.some((option) => option.values.some((value) => goneOf(option.name, value, selections) !== null && goneOf(option.name, value, {}) === null));

  const starts = waiting && !blocked && product.startAt;
  const buy = starts ? <StartsAt startAt={starts} /> : cannotBuy ? (
    <Link href={isOrder ? "/order" : "/"} className={`${buttonClass({ variant: "outline", size: "bar" })} flex-1`}>
      Бусад бараа үзэх
      <LinkPending />
    </Link>
  ) : (
    <Button size="bar" onClick={addToCart} className="flex-1 lg:min-w-[200px]">Сагсанд хийх</Button>
  );
  const sum = (
    <div>
      <div className="text-[14px] text-ink-2">Нийт</div>
      <div className="tnum text-[20px] leading-[1.2] font-extrabold lg:text-[24px]">{money(total)}</div>
    </div>
  );

  return (
    <article className="pb-24 lg:pb-0">
      <nav aria-label="Байршил" className={`${WRAP} hidden gap-2.5 pt-[22px] text-[15px] text-ink-2 lg:flex`}>
        <Link href="/" className="text-ink-2 underline underline-offset-3">Нүүр</Link>
        <span aria-hidden>/</span>
        {isOrder && product.category ? (
          <Link href={`/order?category=${encodeURIComponent(product.category.id)}`} prefetch={false} className="text-ink-2 underline underline-offset-3">{product.category.name}</Link>
        ) : <span>{isOrder ? "Захиалгын бараа" : "Бэлэн бараа"}</span>}
        <span aria-hidden>/</span>
        <span className="truncate text-ink">{product.name}</span>
      </nav>

      <div className={`${WRAP} ${COLUMNS} lg:pt-[22px] lg:pb-14`}>
        <div className="relative">
          <ProductGallery images={product.images} alt={product.name} wanted={wanted} />
          <BackLink href={isOrder ? "/order" : "/"} className="absolute! top-3 left-3 border border-line bg-bg md:hidden" />
          <CartLink />
        </div>

        <div className="flex min-w-0 flex-col">
          <div className="px-4 pt-[22px] lg:px-0 lg:pt-0">
            <h1 className="m-0 text-[26px] leading-[1.2] font-bold tracking-[-0.02em] lg:text-[38px] lg:leading-[1.15] lg:tracking-[-0.03em]">{product.name}</h1>
            <div className="mt-3 flex flex-wrap items-baseline gap-x-2 lg:mt-4">
              <span className="tnum text-[34px] leading-[1.1] font-extrabold tracking-[-0.03em] text-secondary lg:text-[46px] lg:leading-none">
                {missingOpt ? priceLabel(product.price, product.priceMax) : money(unitPrice)}
              </span>
              <span className="text-[17px] font-medium text-ink-2 lg:text-[20px]">+ карго</span>
            </div>
            <p className="mt-1 mb-0 text-[15px] text-ink-2 lg:mt-2.5 lg:text-[16px]">Карго үнэ бараа ирсний дараа бодогдоно.</p>
          </div>

          {/* Утсанд хугацаа нь зургийн яг доор, компьютерт үнийн доор. */}
          {starts ? (
            <div className="order-first flex min-h-[54px] flex-wrap items-center justify-between gap-x-4 bg-secondary px-4 py-3 text-white lg:order-none lg:mt-6 lg:rounded-t-[18px] lg:px-5">
              <span className="flex items-center gap-2.5 text-[15px] font-semibold lg:text-[16px]"><ClockIcon />Захиалга эхлэхэд</span>
              <StartClock startAt={starts} />
            </div>
          ) : isOrder && !closed && product.closeAt && (
            <div className="order-first flex min-h-[54px] flex-wrap items-center justify-between gap-x-4 bg-warn-bg px-4 py-3 text-warn lg:order-none lg:mt-6 lg:rounded-t-[18px] lg:px-5">
              <span className="flex items-center gap-2.5 text-[15px] font-semibold lg:text-[16px]"><ClockIcon />Захиалга хаагдахад</span>
              <CloseClock closeAt={product.closeAt} />
            </div>
          )}
          {blocked ? (
            <div className="px-4 pt-5 lg:px-0">
              <Notice tone={closed ? "warn" : "danger"} title={closed ? "Энэ барааны захиалга хаагдсан" : "Энэ бараа дууссан"}>
                {closed ? "Дараагийн багцад орохоор нээгдэх үед сайт дээр дахин гарна." : "Дахин нөхөгдөх үед сайт дээр дахин гарна."}
              </Notice>
            </div>
          ) : (
            <div className={`mx-4 mt-[22px] flex gap-3 rounded-[16px] p-4 lg:mx-0 lg:px-5 lg:py-[18px] ${isOrder ? "bg-primary-soft text-secondary lg:mt-0 lg:rounded-t-none lg:rounded-b-[18px]" : "bg-ok-bg text-ok lg:mt-6 lg:rounded-[18px]"} [&>svg]:size-[30px]`}>
              {isOrder ? <TruckIcon /> : <BoxIcon />}
              <div>
                <div className="text-[15px] text-ink-2 lg:text-[16px]">{isOrder ? "Танд ирэх хугацаа" : "Бэлэн бараа"}</div>
                <div className="tnum mt-0.5 text-[20px] leading-[1.25] font-bold lg:text-[23px]">
                  {isOrder ? (product.arriveFrom ? rangeLabel(product.arriveFrom, product.arriveTo) : `${LEAD_TIME} ирнэ`) : `${lineStock} ширхэг үлдсэн`}
                </div>
                <div className="mt-1 text-[14px] text-ink-2">{isOrder ? "Ирмэгц утсанд тань мэдэгдэнэ" : "Төлсний дараа шууд авч болно"}</div>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-[22px] px-4 pt-[26px] lg:px-0 lg:pt-7">
            {!closed && options.map((option) => {
              const selected = selections[option.name] ?? null;
              const missing = notice?.option === option.name;
              const gone = (value: string) => goneOf(option.name, value, selections);
              const choose = (value: string) => {
                const next = { ...selections, [option.name]: value };
                setSelections(next);
                setNotice(null);
                // Хослолын зураг, эс бөгөөс дарсан утгынх. Хослолын зурагтай бараанд өмнөх хослолын зураг үлдэхгүй.
                const url = comboOf(product, next)?.image ?? option.images?.[value] ?? (product.combos?.some((combo) => combo.image) ? selectionImage(product, next) : null);
                if (url) setWanted({ url });
                const cap = selectedSkuStock(product.skuStocks, next, options);
                if (cap != null && qty > cap) setQty(Math.max(1, cap));
              };
              return (
                <OptionGroup key={option.name} name={option.name} selected={selected} error={missing ? notice.message : null}>
                  {option.images ? (
                    <ImageChoices options={option.values.map((value) => ({ value, image: option.images?.[value] ?? null, gone: gone(value) }))} value={selected} onChange={choose} />
                  ) : (
                    <ChoiceGroup
                      options={option.values.map((value) => { const note = gone(value); return note ? { value, label: value, disabled: true, note, quiet: note === "Байхгүй" } : { value, label: value }; })}
                      value={selected}
                      onChange={choose}
                    />
                  )}
                </OptionGroup>
              );
            })}

            {!closed && !soldOut && stuck && (
              <p className="m-0 text-[15px] leading-[1.45] text-ink-2">Саарал нь «{selectionValues(selections)}» сонголттой хамт байхгүй{isOrder ? "" : " эсвэл дууссан"}. <LinkButton className="text-[15px]" onClick={() => { resetSelections(); setNotice(null); }}>Дахин сонгох</LinkButton></p>
            )}

            {!cannotBuy && !starts && (
              <div className="flex items-center justify-between gap-4 lg:hidden">
                <span className="text-[16px] font-bold">Тоо ширхэг</span>
                <Stepper qty={qty} max={qtyMax || 1} onChange={setQty} />
              </div>
            )}
            {notice && !notice.option && <ErrorNote>{notice.message}</ErrorNote>}
            {cannotBuy && !blocked && <ErrorNote>Энэ сонголт дууссан эсвэл өөр захиалгад түр нөөцлөгдсөн.</ErrorNote>}

            <div className="hidden flex-wrap items-center gap-5 border-t border-line pt-6 lg:flex">
              {!cannotBuy && !starts && <Stepper qty={qty} max={qtyMax || 1} onChange={setQty} />}
              {!cannotBuy && !starts && <div className="min-w-[120px] flex-1">{sum}</div>}
              {buy}
            </div>
          </div>
        </div>
      </div>

      <section className="mt-8 border-t-8 border-surface-2 lg:mt-0 lg:border-t lg:border-line">
        <div className={`${WRAP} ${COLUMNS} px-4 pt-[26px] pb-[30px] lg:pt-11 lg:pb-[60px]`}>
          <div>
            {product.description && (
              <>
                <SectionTitle>Тайлбар</SectionTitle>
                <p className="m-0 mt-2.5 max-w-[60ch] text-[16px] leading-[1.6] whitespace-pre-line lg:mt-3.5 lg:text-[18px]">{product.description}</p>
              </>
            )}
            {product.sizeChart.length > 0 && <SizeChart rows={product.sizeChart} first={!product.description} />}
          </div>
          <dl className="m-0 mt-[18px] grid grid-cols-2 gap-x-3 gap-y-3.5 lg:mt-0 lg:grid-cols-1 lg:text-[17px]">
            <Fact label="Төлбөр" value={product.ownerKind === "LEASING" ? "QPay" : "QPay, лизинг"} />
            <Fact label="Авах" value="Өөрөө эсвэл хүргэлт" />
            <Fact label="Буцаалт" value={REFUND_DAYS} />
          </dl>
        </div>
      </section>

      <div
        data-bottom-bar
        className="page-bar fixed inset-x-0 bottom-0 z-20 flex items-center gap-4 border-t border-line bg-bg px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:hidden"
      >
        {!cannotBuy && !starts && sum}
        {buy}
      </div>
    </article>
  );
}

/** Тусдаа хэсэг: секунд өөрчлөгдөхөд хуудас бүтнээрээ дахин зурагдахгүй. */
function CloseClock({ closeAt }: { closeAt: string }) {
  return <span className="tnum text-[19px] font-extrabold lg:text-[22px]">{useClosing(closeAt, closingClock, "")}</span>;
}

const clock = (startAt: string): string => { const now = serverNow(); return now === null ? "" : startClock(startAt, now); };
const StartClock = ({ startAt }: { startAt: string }) => <span className="tnum text-[19px] font-extrabold lg:text-[22px]">{useClosing(startAt, clock, "")}</span>;

/** «Сагсанд хийх» товчны оронд. Цаг нь болоход товч өөрөө гарна. */
const StartsAt = ({ startAt }: { startAt: string }) => (
  <div role="status" className="flex min-h-[54px] flex-1 flex-col justify-center">
    <span className="tnum text-[18px] leading-[1.3] font-bold text-secondary lg:text-[22px]">{useStartsText(startAt)}</span>
    <span className="text-[14px] leading-[1.4] text-ink-2 lg:text-[15px]">Цаг болоход «Сагсанд хийх» товч өөрөө гарна.</span>
  </div>
);

function CartLink() {
  const count = useCartCount();
  return (
    <Link href="/cart" prefetch={false} aria-label={count > 0 ? `Сагс, ${count} бараа` : "Сагс"} className="press absolute top-3 right-3 grid size-11 place-items-center rounded-full border border-line bg-bg text-secondary md:hidden">
      <BagIcon />
      {count > 0 && (
        <span key={count} className="cart-bump tnum absolute -top-1 -right-1 h-5 min-w-5 rounded-full bg-secondary px-1 text-center text-[12px] leading-5 font-bold text-white">{count}</span>
      )}
      <LinkPending />
    </Link>
  );
}

function OptionGroup({ name, selected, error, children }: { name: string; selected: string | null; error: string | null; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // «Сагсанд хийх» доод самбарт байдаг: юу дутууг нь хайлгахгүй, өөрөө гүйлгэж харуулна.
  useEffect(() => {
    if (error) box.current?.scrollIntoView({ block: "center" });
  }, [error]);
  return (
    <div ref={box}>
      <div className="mb-2.5 text-[16px] font-bold lg:text-[17px]">
        {name} {selected && <span className="font-medium text-ink-2">{selected}</span>}
      </div>
      {children}
      {error && <p role="alert" className="m-0 mt-2 text-[15px] font-medium text-danger">{error}</p>}
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="m-0 text-[20px] font-bold text-secondary lg:text-[26px] lg:font-extrabold lg:tracking-[-0.02em]">{children}</h2>;
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="lg:flex lg:justify-between lg:gap-4">
      <dt className="text-[14px] text-ink-2 lg:text-[17px]">{label}</dt>
      <dd className="m-0 mt-0.5 text-[16px] font-semibold lg:mt-0 lg:text-right lg:text-[17px]">{value}</dd>
    </div>
  );
}

function SizeChart({ rows, first }: { rows: Product["sizeChart"]; first: boolean }) {
  return (
    <div className={first ? "" : "mt-8"}>
      <SectionTitle>Хэмжээсийн хүснэгт</SectionTitle>
      <table className="mt-3 w-full max-w-[560px] border-collapse text-[16px]">
        <thead>
          <tr className="border-b border-line text-left text-[14px] text-ink-2">
            <th className="py-2.5 font-medium">Хэмжээ</th>
            <th className="py-2.5 font-medium">Өндөр, см</th>
            <th className="py-2.5 font-medium">Цээж, см</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={`${row.size}-${i}`} className="border-b border-line">
              <td className="py-2.5 font-semibold">{row.size}</td>
              <td className="tnum py-2.5">{row.heightRange}</td>
              <td className="tnum py-2.5">{row.chestCm}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Доод самбарынхаа байрыг эзэлнэ: бараа ирэхэд цэс, товч солигдож үсрэхгүй. */
function ProductSkeleton() {
  return (
    <div className="pb-24 lg:pb-14" aria-label="Ачаалж байна" aria-busy>
      <div className={`${WRAP} ${COLUMNS} lg:pt-[67px]`}>
        <Skeleton className="aspect-square w-full rounded-none lg:rounded-[22px]" />
        <div className="px-4 pt-[22px] lg:px-0 lg:pt-0">
          <Skeleton className="h-8 w-4/5 lg:h-11" />
          <Skeleton className="mt-3 h-[38px] w-48 lg:mt-4 lg:h-[46px]" />
          <Skeleton className="mt-2 h-5 w-64" />
          <Skeleton className="mt-6 h-[104px] w-full rounded-[16px] lg:h-[150px]" />
          <Skeleton className="mt-7 h-5 w-24" />
          <Skeleton className="mt-2.5 h-12 w-64" />
        </div>
      </div>
      <div data-bottom-bar className="page-bar fixed inset-x-0 bottom-0 z-20 flex gap-4 border-t border-line bg-bg px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:hidden">
        <Skeleton className="h-[54px] w-24" />
        <Skeleton className="h-[54px] flex-1 rounded-[14px]" />
      </div>
    </div>
  );
}
