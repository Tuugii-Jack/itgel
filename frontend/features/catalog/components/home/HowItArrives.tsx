import { Slant } from "@/components/ui";
import { LEAD_TIME } from "@/lib/shopFacts";

const STEPS = [
  { title: "Захиална", text: "Хугацаа дуусахаас өмнө сонгоод QPay-ээр төлнө.", color: "bg-primary" },
  { title: "Замд гарна", text: `${LEAD_TIME} ирнэ. Карго үнэ ирсний дараа бодогдоно.`, color: "bg-primary" },
  { title: "Гарт очно", text: "Дэлгүүрээс авах эсвэл хүргүүлэхээ сонгоно.", color: "bg-secondary" },
];

export function HowItArrives() {
  return (
    <section className="mt-12 bg-surface text-secondary lg:mt-20">
      <div className="mx-auto max-w-[1200px] px-5 py-8 md:px-6 lg:pt-[60px] lg:pb-16">
        <h2 className="m-0 text-[25px] leading-[1.15] font-extrabold tracking-[-0.02em] lg:text-[36px] lg:tracking-[-0.03em]">Захиалга хэрхэн ирдэг вэ</h2>
        <ol className="m-0 mt-[18px] grid list-none gap-4 p-0 md:grid-cols-3 md:gap-9 lg:mt-8">
          {STEPS.map((step) => (
            <li key={step.title} className="flex gap-3.5 lg:gap-[18px]">
              <Slant className={`min-h-11 w-[46px] self-stretch! lg:min-h-[92px] lg:w-[62px] ${step.color}`} />
              <div className="text-[15px] leading-[1.45] text-ink-2 lg:text-[16px]">
                <strong className="block text-[17px] font-bold text-secondary lg:text-[21px]">{step.title}</strong>
                {step.text}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
