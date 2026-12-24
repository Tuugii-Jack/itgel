"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, Suspense, useContext, useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, Plus, Search } from "lucide-react";
import { BottomNav, buttonClass, IconButton, LinkPending, Pressable, Spinner } from "@/components/ui";
import { canAccessWorkspacePage, isFullAdmin, ROLE_LABEL } from "@/lib/admin-role";
import { AdminSessionProvider, useAdminSession } from "@/lib/admin-session";
import { trimTrailingSlash } from "@/lib/pathname";
import { workspaceHome } from "@/lib/safeNext";
import { useToast } from "@/lib/toast";
import { forgetCounts, refreshCounts, useWorkspaceCounts } from "@/lib/workspaceCounts";
import { activeWorkspaceLink, workspaceLinksFor, type WorkspaceLink, type WorkspacePortal } from "@/lib/workspaceNavigation";
import { WorkspaceIcon } from "./WorkspaceIcon";
import { WorkspaceSearch } from "./WorkspaceSearch";

const Loading = () => <div className="flex min-h-dvh items-center justify-center"><Spinner className="text-ink-2" /></div>;
export const PORTAL_LABEL: Record<WorkspacePortal, string> = { shop: "Үндсэн админ", leasing: "Лизингийн админ" };

/** Утсанд толгой байхгүй: хуудас өөрөө хайлтыг нээнэ. */
const SearchContext = createContext<(open: boolean) => void>(() => undefined);
export const useSearchDialog = () => useContext(SearchContext);

/** Эрх бүрийн гол үйлдэл: толгойд, утасны цэсэнд ижил. */
export function mainAction(portal: WorkspacePortal, role: string): { href: string; label: string; icon: ReactNode } {
  if (portal === "leasing") return { href: "/workspace/leasing/ready?new=1", label: "Бэлэн бараа гаргах", icon: <Plus className="size-5" aria-hidden /> };
  if (isFullAdmin(role)) return { href: "/workspace/shop/orders/new", label: "Захиалга оруулах", icon: <Plus className="size-5" aria-hidden /> };
  return { href: "/workspace/shop/handover", label: "Хүлээлгэн өгөх", icon: <WorkspaceIcon name="handover" /> };
}

export function WorkspaceShell({ portal, children }: { portal: WorkspacePortal; children: ReactNode }) {
  return <AdminSessionProvider portal={portal}><Suspense fallback={<Loading />}><Frame portal={portal}>{children}</Frame></Suspense></AdminSessionProvider>;
}

function Frame({ portal, children }: { portal: WorkspacePortal; children: ReactNode }) {
  const { user, loading } = useAdminSession();
  const pathname = trimTrailingSlash(usePathname());
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);
  // Захиалга, багц, таб бүр URL-аараа ялгардаг: нэгнийх нь алдаа нөгөө дээр үлдэхгүй.
  const { clearErrors } = useToast();
  const view = useSearchParams().toString();
  useEffect(() => clearErrors(), [view, clearErrors]);
  useEffect(() => refreshCounts(), [pathname]);
  useEffect(() => forgetCounts, [user?.id]);
  const allowed = canAccessWorkspacePage(portal, user?.role, pathname);
  useEffect(() => { if (user && !allowed) router.replace(workspaceHome(user.role)); }, [user, allowed, router]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setSearchOpen((value) => !value); }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);
  if (loading || !user || !allowed) return <Loading />;

  const links = workspaceLinksFor(portal, user.role);
  const current = activeWorkspaceLink(pathname, links);
  const action = mainAction(portal, user.role);
  return (
    <div className="workspace-ui min-h-dvh bg-surface lg:flex">
      <a href="#workspace-content" className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-bg focus:p-3">Агуулга руу очих</a>
      <Sidebar portal={portal} links={links} current={current} />
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 hidden min-h-[75px] items-center gap-3 border-b border-line bg-bg px-8 py-3.5 lg:flex">
          <Pressable onClick={() => setSearchOpen(true)} aria-label="Хурдан хайлт" className="flex h-12 w-full max-w-[560px] items-center gap-3 rounded-[12px] border border-[#d6d3d1] px-4 text-left text-[16px] text-ink-2 hover:border-secondary">
            <Search className="size-5" aria-hidden /><span className="flex-1">Захиалгын код, нэр эсвэл утас</span><kbd className="font-sans text-[14px]">⌘ K</kbd>
          </Pressable>
          <a href="/" target="_blank" rel="noopener noreferrer" className="ml-auto flex min-h-11 items-center gap-2 px-3 text-[15px] font-semibold whitespace-nowrap text-ink no-underline"><ArrowUpRight className="size-5" aria-hidden />Дэлгүүр нээх</a>
          <Link href={action.href} prefetch={false} className="press relative flex min-h-12 items-center gap-2 rounded-[12px] bg-secondary px-[18px] text-[15px] font-semibold whitespace-nowrap text-white no-underline hover:bg-[#35356f]">{action.icon}{action.label}<LinkPending /></Link>
        </header>
        <main id="workspace-content" tabIndex={-1} className="min-w-0 px-4 pt-4 pb-28 outline-none md:px-6 lg:px-8 lg:pt-7 lg:pb-12"><SearchContext.Provider value={setSearchOpen}>{children}</SearchContext.Provider></main>
      </div>
      <Tabs portal={portal} links={links} current={current} pathname={pathname} />
      <WorkspaceSearch portal={portal} links={links} open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}

/** Утасны доод цэс: байнгын 4 хэсэг ба «Цэс». */
function Tabs({ portal, links, current, pathname }: { portal: WorkspacePortal; links: WorkspaceLink[]; current?: WorkspaceLink; pathname: string }) {
  const counts = useWorkspaceCounts();
  const menu = `/workspace/${portal}/menu`;
  const tabs = links.filter((link) => link.tab);
  const today = tabs[0]?.href;
  // «Шалгах төлбөр» утсанд «Өнөөдөр»-өөс нээгддэг: тоо нь ч тэнд гарна. Лизингт өнөөдөр төлөх захиалгын тоо.
  const home = current?.count === "alerts" ? today : current?.href;
  return (
    <BottomNav
      tablet
      items={[
        ...tabs.map((link) => ({
          href: link.href,
          label: link.tab!,
          icon: <WorkspaceIcon name={link.icon} className="size-[22px]" />,
          current: link.href === home,
          count: link.href === today ? counts[portal === "shop" ? "alerts" : "dueToday"] : link.count === "newOrders" || link.count === "dueToday" ? undefined : link.count && counts[link.count],
          urgent: link.href === today && portal === "shop",
        })),
        { href: menu, label: "Цэс", icon: <WorkspaceIcon name="menu" className="size-[22px]" />, current: pathname === menu || !tabs.some((link) => link.href === home) },
      ]}
    />
  );
}

const FOLDED = "Удирдлага";

function Sidebar({ portal, links, current }: { portal: WorkspacePortal; links: WorkspaceLink[]; current?: WorkspaceLink }) {
  const { user, signOut } = useAdminSession();
  const counts = useWorkspaceCounts();
  const [compact, setCompact] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const shown = links.filter((link) => !link.button);
  const groups = [...new Set(shown.map((link) => link.group))];
  const row = (link: WorkspaceLink) => {
    const active = link.href === current?.href;
    const count = link.count && counts[link.count];
    return (
      <Link key={link.href} href={link.href} prefetch={false} aria-current={active ? "page" : undefined} title={compact ? link.label : undefined}
        className={`press relative flex min-h-11 items-center gap-3 rounded-[10px] px-3 text-[15px] no-underline ${active ? "bg-secondary-soft font-bold text-secondary" : "font-medium text-ink hover:bg-surface-2"} ${compact ? "justify-center" : ""}`}>
        <span className={active ? "" : "text-ink-2"}><WorkspaceIcon name={link.icon} /></span>
        <span className={compact ? "sr-only" : ""}>{link.label}</span>
        {Boolean(count) && <span className={`tnum h-6 min-w-[26px] rounded-full px-2 text-center text-[14px] leading-6 font-bold ${compact ? "absolute -top-1 right-0" : "ml-auto"} ${link.count === "alerts" ? "bg-danger text-white" : active ? "bg-bg text-secondary" : "bg-surface-2 text-ink-2"}`}>{count}</span>}
        <LinkPending />
      </Link>
    );
  };
  return (
    <aside className={`sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-bg px-3 py-[18px] lg:flex ${compact ? "w-[76px]" : "w-[252px]"}`}>
      <Link href={`/workspace/${portal}/today`} prefetch={false} className="mx-2 mb-[18px] flex items-center gap-3 text-secondary no-underline">
        <Image src="/logo.webp" alt="Итгэл" width={50} height={34} priority unoptimized className="h-[34px] w-auto" />
        {!compact && <span><span className="block text-[20px] leading-[1.1] font-extrabold tracking-[-0.02em]">Итгэл</span><span className="block text-[14px] text-ink-2">{user?.role === "STAFF" ? ROLE_LABEL.STAFF : PORTAL_LABEL[portal]}</span></span>}
      </Link>
      <nav aria-label="Ажлын хэсгүүд" className="-mx-1 flex flex-1 flex-col gap-px overflow-y-auto px-1">
        {groups.map((group, i) => {
          const items = shown.filter((link) => link.group === group);
          // Ховор ордог хэсэг хураастай. Дотор нь байгаа бол нээлттэй.
          const folded = group === FOLDED && portal === "shop" && items.length > 3 && !compact;
          const open = !folded || unfolded || items.some((link) => link.href === current?.href);
          return (
            <div key={group} className="flex flex-col gap-px">
              {i > 0 && !compact && (folded ? (
                <Pressable aria-expanded={open} onClick={() => setUnfolded(!open)} className="mt-3 flex min-h-11 w-full items-center justify-between rounded-[10px] px-3 text-left text-[14px] font-medium text-ink-2">
                  {group}<ChevronDown className={`size-[18px] transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
                </Pressable>
              ) : <div className="mx-3 mt-[18px] mb-1.5 text-[14px] text-ink-2">{group}</div>)}
              {open && items.map(row)}
            </div>
          );
        })}
      </nav>
      <div className={`mt-3 flex shrink-0 items-center gap-1 border-t border-line pt-3 ${compact ? "flex-col" : "pl-3"}`}>
        {!compact && <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{user?.name}</span><span className="block truncate text-[14px] text-ink-2">{ROLE_LABEL[user?.role ?? ""]}</span></span>}
        <IconButton onClick={() => setCompact((value) => !value)} label={compact ? "Цэсийг дэлгэх" : "Цэсийг хураах"}>
          {compact ? <PanelLeftOpen className="size-5" /> : <PanelLeftClose className="size-5" />}
        </IconButton>
        <IconButton onClick={signOut} label="Гарах"><LogOut className="size-5" /></IconButton>
      </div>
    </aside>
  );
}

/** Утасны «Цэс». Хүсэлт гаргахгүй. */
export function WorkspaceMenu({ portal }: { portal: WorkspacePortal }) {
  const { user, signOut } = useAdminSession();
  const counts = useWorkspaceCounts();
  if (!user) return null;
  const links = workspaceLinksFor(portal, user.role).filter((link) => !link.button && !link.tab);
  const groups = [...new Set(links.map((link) => link.group))];
  const action = mainAction(portal, user.role);
  return (
    <div className="mx-auto max-w-[640px]">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-[27px] leading-[1.15] font-extrabold tracking-[-0.03em] text-secondary">Цэс</h1>
          <p className="mt-1 mb-0 text-[15px] text-ink-2">{user.name}, {(ROLE_LABEL[user.role] ?? "").toLowerCase()}</p>
        </div>
        <Pressable onClick={signOut} className={`${buttonClass({ variant: "outline", size: "sm" })} shrink-0`}><LogOut className="size-5" aria-hidden />Гарах</Pressable>
      </header>
      <Link href={action.href} prefetch={false} className={`${buttonClass({ size: "bar", full: true })} mt-4`}>{action.icon}{action.label}<LinkPending /></Link>
      {groups.map((group) => (
        <section key={group} className="mt-5">
          <h2 className="mt-0 mb-2 text-[15px] font-medium text-ink-2">{group}</h2>
          <div className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-bg">
            {links.filter((link) => link.group === group).map((link) => {
              const count = link.count && counts[link.count];
              return (
                <Link key={link.href} href={link.href} prefetch={false} className="press relative flex min-h-[54px] items-center gap-[18px] px-4 text-[16px] font-semibold text-ink no-underline active:bg-primary-soft">
                  <span className="text-secondary"><WorkspaceIcon name={link.icon} className="size-5" /></span>
                  <span className="flex-1">{link.label}</span>
                  {count ? <span className="tnum h-[26px] min-w-[26px] rounded-full bg-danger px-2 text-center text-[14px] leading-[26px] font-bold text-white">{count}</span> : <ChevronDown className="size-5 -rotate-90 text-ink-2" aria-hidden />}
                  <LinkPending />
                </Link>
              );
            })}
          </div>
        </section>
      ))}
      <a href="/" target="_blank" rel="noopener noreferrer" className={`${buttonClass({ variant: "outline", size: "bar", full: true })} mt-5`}><ArrowUpRight className="size-5" aria-hidden />Дэлгүүр нээх</a>
    </div>
  );
}
