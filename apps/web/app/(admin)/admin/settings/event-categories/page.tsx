import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessions } from "@beam/db/schema";
import { LOCALES } from "@beam/core/i18n";
import { NavIcon } from "@beam/ui";
import { requireStaff } from "@/lib/auth";
import { getAppDb, sql } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { getSetting, getSettingWithVersion } from "@/lib/settings";
import { addEventCategory, saveEventCategories } from "@/modules/booking/actions/event-categories";
import { PageHeader, Surface } from "@/modules/platform/ui/admin-kit";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";

const HERE = "/admin/settings/event-categories";
const BUILT_IN = ["lecture", "concert", "member_event", "experience", "webinar", "special_activity", "partner_event"] as const;
/** A text field of a submitted form ("" when absent). */
const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");
const input = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * `/admin/settings/event-categories` (`bookings.override`, owner review December 2026: "add new
 * categories by typing, and edit them somewhere"): the built-in categories (they decide how an
 * event works) and the ones staff added, which can be renamed per language or removed here.
 * A removed category leaves its events with their built-in category.
 */
export default async function EventCategoriesPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  await requireStaff({ permission: "bookings.override" });
  const locale = await adminLocale();
  const tr = translator(locale);
  const c = (k: string, p?: Record<string, string | number>) => tr(`booking.categories.${k}`, p);
  const sp = await searchParams;
  const done = ["saved", "removed", "added", "error"].includes(sp.done ?? "") ? sp.done : null;
  const db = await getAppDb();
  const list = await getSetting(db, "event_categories");
  const used = new Map(
    (await db.select({ key: sessions.categoryKey, n: sql<number>`count(*)::int` }).from(sessions).where(sql`${sessions.categoryKey} is not null`).groupBy(sessions.categoryKey)).map((r) => [r.key, r.n]),
  );
  const localeName = { "nl-BE": tr("platform.shell.locale_nl"), "fr-BE": tr("platform.shell.locale_fr"), en: tr("platform.shell.locale_en") };

  async function save(formData: FormData) {
    "use server";
    const key = text(formData.get("key"));
    const remove = formData.get("intent") === "remove";
    const fresh = await getSettingWithVersion(await getAppDb(), "event_categories");
    const next = remove
      ? fresh.value.filter((x) => x.key !== key)
      : fresh.value.map((x) => {
          if (x.key !== key) return x;
          const typed = Object.fromEntries(LOCALES.map((l) => [l, text(formData.get(l)).trim()]));
          const base = typed["nl-BE"] || Object.values(typed).find(Boolean) || x.label["nl-BE"] || key;
          return { key, label: Object.fromEntries(LOCALES.map((l) => [l, typed[l] || base])) };
        });
    const res = await saveEventCategories({ categories: next, expectedVersion: fresh.version });
    revalidatePath(HERE);
    redirect(`${HERE}?done=${res.ok ? (remove ? "removed" : "saved") : "error"}` as Route);
  }

  async function add(formData: FormData) {
    "use server";
    const res = await addEventCategory({ name: text(formData.get("name")) });
    revalidatePath(HERE);
    redirect(`${HERE}?done=${res.ok ? "added" : "error"}` as Route);
  }

  return (
    <div className="grid max-w-3xl gap-4">
      <BackLink href="/admin/settings">{tr("platform.settings.title")}</BackLink>
      <PageHeader title={c("title")} description={c("intro")} />
      {done ? (
        <p role="status" className={done === "error" ? "rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm" : "rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"}>
          {done === "error" ? tr("platform.errors.validation") : c(done)}
        </p>
      ) : null}
      <Surface className="grid gap-3">
        <h2 className="text-sm font-semibold">{c("built_in")}</h2>
        <p className="text-[0.8125rem] text-muted-foreground">{c("built_in_hint")}</p>
        <div className="flex flex-wrap gap-2">
          {BUILT_IN.map((k) => (
            <span key={k} className="inline-flex items-center rounded-full border border-border bg-muted/40 px-3 py-1 text-[0.8125rem]">
              {tr(`booking.eventCategory.${k}`)}
            </span>
          ))}
        </div>
      </Surface>
      <Surface className="grid gap-4" data-testid="custom-categories">
        <h2 className="text-sm font-semibold">{c("custom")}</h2>
        {list.length === 0 ? <p className="text-[0.8125rem] text-muted-foreground">{c("empty")}</p> : null}
        {list.map((cat) => (
          <form key={cat.key} action={save} className="grid gap-3 rounded-xl border border-border p-3" data-category={cat.key}>
            <input type="hidden" name="key" value={cat.key} />
            <div className="flex items-center gap-2 text-[0.8125rem] font-semibold">
              <NavIcon icon="tag" className="size-4 text-[#a0621e]" />
              {cat.label[locale] || cat.label["nl-BE"]}
              <span className="font-normal text-muted-foreground">· {c("in_use", { n: used.get(cat.key) ?? 0 })}</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {LOCALES.map((l) => (
                <label key={l} className="grid gap-1 text-xs text-muted-foreground">
                  {localeName[l]}
                  <input name={l} defaultValue={cat.label[l] ?? ""} maxLength={60} className={input} />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" name="intent" value="save" className="h-8 rounded-md bg-primary px-3 text-[0.8125rem] font-medium text-primary-foreground">
                {c("save")}
              </button>
              <button type="submit" name="intent" value="remove" className="h-8 rounded-md px-3 text-[0.8125rem] font-medium text-destructive hover:bg-destructive/5">
                {c("remove")}
              </button>
              <span className="text-xs text-muted-foreground">{c("remove_hint")}</span>
            </div>
          </form>
        ))}
        <form action={add} className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <input name="name" required maxLength={60} placeholder={c("add_placeholder")} aria-label={c("add")} className={`${input} max-w-xs`} />
          <button type="submit" className="h-9 rounded-md border border-input px-3 text-[0.8125rem] font-medium hover:bg-muted">
            + {c("add")}
          </button>
        </form>
      </Surface>
    </div>
  );
}
