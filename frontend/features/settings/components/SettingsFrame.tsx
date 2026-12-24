import { Panel } from "@/components/admin/shared";
import { Button, ErrorNote, Pressable, Tabs } from "@/components/ui";
import { useWide } from "@/lib/useWide";
import type { useSavedForm } from "../useSavedForm";

type Item<T extends string> = { readonly id: T; readonly label: string };

/** Тохиргооны хэсгүүд: компьютерт хажуудаа жагсаалт, утсанд гүйдэг товч. Хадгалаагүй хэсэг цэгтэй. */
export function SettingsNav<T extends string>({ items, value, onChange, unsaved }: { items: readonly Item<T>[]; value: T; onChange: (id: T) => void; unsaved: (id: T) => boolean }) {
  const wide = useWide();
  if (!wide) return <Tabs chips label="Тохиргооны хэсэг" className="-mx-4 px-4 md:-mx-6 md:px-6" items={items} value={value} onChange={onChange} />;
  return (
    <Panel className="sticky top-[95px] p-2">
      <nav aria-label="Тохиргооны хэсэг">
        {items.map(({ id, label }) => (
          <Pressable key={id} aria-pressed={id === value} onClick={() => onChange(id)} className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-[10px] px-4 text-left text-[16px] font-semibold ${id === value ? "bg-secondary-soft" : "hover:bg-surface-2"}`}>
            {label}{unsaved(id) && <span title="Хадгалаагүй" className="size-2.5 shrink-0 rounded-full bg-warn" />}
          </Pressable>
        ))}
      </nav>
    </Panel>
  );
}

/** Доод самбар: юу хадгалаагүйг хэлж, өөрчлөлттэй үед дэлгэцэнд тогтоно. */
export function SaveBar({ form, names }: { form: Pick<ReturnType<typeof useSavedForm>, "dirty" | "error" | "saving" | "save" | "revert">; names: string }) {
  const { dirty, error, saving, save, revert } = form;
  return (
    <div data-bottom-bar className={`z-10 flex flex-wrap items-center gap-x-2 gap-y-2.5 rounded-[14px] border border-line bg-bg px-4 py-3.5 lg:px-6 ${dirty ? "sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-3" : ""}`}>
      {error && <div className="w-full"><ErrorNote>{error}</ErrorNote></div>}
      <span className="min-w-0 flex-1 basis-[104px] text-[15px] text-ink-2 lg:text-[16px]">{dirty ? `Хадгалаагүй: ${names}` : "Өөрчлөлт алга"}</span>
      <div className="flex gap-2">
        <Button variant="ghost" disabled={saving || !dirty} onClick={revert}>Буцаах</Button>
        <Button disabled={!dirty} onClick={save}>Хадгалах</Button>
      </div>
    </div>
  );
}
