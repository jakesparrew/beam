import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { Alert, AlertDescription, type NavSection } from "@beam/ui";
import { RECOVERY_CODES_LOW } from "@beam/core/platform";
import { LOCALES, URL_SEGMENT } from "@beam/core/i18n";
import { getSession, hasPermission, readMfaSecrets, requireStaff, unusedCodeCount } from "@/lib/auth";
import { devSkipMfa } from "@/lib/auth-config";
import { getAppDb, type Actor, type DbOrTx } from "@/lib/ctx";
import { flag } from "@/lib/flags";
import { messageTemplate, reportProblemLabels, softTranslator, translator } from "@/lib/i18n";
import { appEnv } from "@/lib/integrations";
import { getSetting } from "@/lib/settings";
import { loadBookingCard, loadDayCard, loadSeriesCard } from "@/modules/booking/actions/card";
import { BookingCardHost, type CardLoaders } from "@/modules/booking/ui/booking-card-dialog";
import { BookingDialogHost } from "@/modules/booking/ui/booking-dialog";
import { bookingFlowLabels } from "@/modules/booking/ui/booking-flow-labels";
import { searchBackOffice } from "@/modules/crm/persons/actions";
import { loadPersonCard } from "@/modules/crm/persons/card";
import { MailDialogHost, type MailDialogLabels } from "@/modules/crm/ui/mail-dialog";
import { loadMessageCard } from "@/modules/email/card";
import { isGoLiveGateComplete } from "@/modules/platform/api";
import { getRoleLabel } from "@/modules/platform/queries";
import { AutoFilter } from "@/modules/platform/ui/auto-filter";
import { AdminLocaleSwitch } from "@/modules/platform/ui/locale-switch";
import { NavProgress } from "@/modules/platform/ui/nav-progress";
import { AdminFrame } from "@/modules/platform/ui/support-form";
import { TopSearch } from "@/modules/platform/ui/top-search";
import { NAV } from "@/registry/nav.generated";
import type { FlagKey, Permission } from "@/registry/types.generated";
import { QuickActions, type QuickAction } from "./quick-actions";

type StaffActor = Extract<Actor, { kind: "staff" }>;

// The entry contract of `modules/<m>/nav.ts` (see `modules/platform/nav.ts`).
type AdminNavEntry = {
  key: string;
  section: string;
  labelKey: string;
  href: string;
  permission?: string;
  /** A second permission that also opens the entry (the dashboard: `reports.read` or `tasks.all`). */
  orPermission?: string;
  flag?: string;
  icon: string;
  order: number;
  badge?: (input: { db: DbOrTx; actor: StaffActor }) => Promise<number>;
};

/**
 * The sidebar (owner review, November 2026): eight groups in the order the team works, each a
 * curated, ordered list of entry keys (the first visible one is where the row links). An entry
 * shows when its permission and flag allow it. Entries listed in no group are left out of the
 * menu on purpose (rare, technical or partner-only pages): their pages stay reachable from the
 * page they belong to (for example the session page, the till, Technisch). `labels` renames an
 * entry inside the menu where the module's own label is too generic ("Overzicht", "Exports").
 * `heading` is the small uppercase label above a run of groups; Settings sits at the bottom of
 * the sidebar, under Help (back-office design, docs/design/back-office.md).
 */
const GROUPS: ReadonlyArray<{ key: string; label: string; icon: string; keys: string[]; labels?: Record<string, string>; heading?: string; bottom?: boolean }> = [
  {
    key: "dashboard",
    label: "ops.nav.dashboard",
    icon: "layout-dashboard",
    heading: "platform.nav.section_daily",
    // One page, no sub-menu (owner): reports get their own place later.
    keys: ["ops.dashboard"],
  },
  { key: "reception", label: "platform.nav.section_reception", icon: "clipboard-list", heading: "platform.nav.section_daily", keys: ["booking.checkin"] },
  {
    key: "agenda",
    label: "platform.nav.section_agenda",
    icon: "calendar-days",
    heading: "platform.nav.section_daily",
    // Waitlists are left out for now (owner): the page stays reachable from the session page.
    keys: ["booking.sessions", "booking.bookings", "booking.events", "booking.templates"],
  },
  { key: "inbox", label: "crm.nav.inbox", icon: "inbox", heading: "platform.nav.section_daily", keys: ["crm.inbox"] },
  {
    key: "customers",
    label: "platform.nav.section_customers",
    icon: "users",
    heading: "platform.nav.group_business",
    keys: ["crm.persons", "credits.packages", "credits.memberships", "crm.companies", "crm.tasks", "crm.pipeline"],
  },
  {
    key: "sales",
    label: "platform.nav.section_pos",
    icon: "shopping-cart",
    heading: "platform.nav.group_business",
    keys: ["commerce.pos", "commerce.orders", "commerce.products", "commerce.promotions"],
    labels: { "commerce.orders": "platform.nav.orders" },
  },
  {
    key: "finance",
    label: "platform.nav.section_finance",
    icon: "receipt",
    heading: "platform.nav.group_business",
    keys: ["finance.invoices", "finance.exports"],
    labels: { "finance.exports": "platform.nav.accountant_export" },
  },
  {
    key: "marketing",
    label: "platform.nav.section_marketing",
    icon: "megaphone",
    heading: "platform.nav.group_growth",
    keys: ["email.campaigns", "crm.segments", "automation.automations", "forms.forms", "email.templates", "site.website", "site.booking_links", "assistant.overview"],
    labels: { "email.templates": "platform.nav.email_templates", "assistant.overview": "platform.nav.assistant" },
  },
  {
    key: "settings",
    label: "platform.nav.section_settings",
    icon: "settings",
    bottom: true,
    keys: ["platform.settings", "booking.rules", "platform.connect", "platform.users", "platform.roles", "finance.settings", "ops.privacy", "platform.system"],
    labels: { "platform.settings": "platform.nav.general", "finance.settings": "platform.nav.billing", "ops.privacy": "platform.nav.privacy", "platform.system": "platform.nav.technical" },
  },
];

const CARD_LOADERS: CardLoaders = { booking: loadBookingCard, day: loadDayCard, series: loadSeriesCard, message: loadMessageCard, person: loadPersonCard };

/** Greyed out in the menu for now (owner, December 2026): shown but not clickable, without its count. */
const GREYED: ReadonlySet<string> = new Set(["crm.tasks"]);

/** A badge that throws or takes longer than this is left out; the shell never waits on it. */
const BADGE_TIMEOUT_MS = 800;

async function badgeCount(entry: AdminNavEntry, db: DbOrTx, actor: StaffActor): Promise<number | null> {
  if (!entry.badge) return null;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), BADGE_TIMEOUT_MS));
  const count = entry.badge({ db, actor }).catch(() => null);
  const n = await Promise.race([count, timeout]);
  return typeof n === "number" && n > 0 ? n : null;
}

/** Entries the actor may open: permission (PL-19) and flag (PL-43, off unless on for the actor). */
async function visibleEntries(actor: StaffActor): Promise<AdminNavEntry[]> {
  const entries = (NAV.admin as readonly AdminNavEntry[]).filter((e) => !e.permission || hasPermission(actor, e.permission as Permission) || (!!e.orPermission && hasPermission(actor, e.orPermission as Permission)));
  const flagged = await Promise.all(entries.map(async (e) => (!e.flag ? true : await flag(e.flag as FlagKey, actor).catch(() => false))));
  return entries.filter((_, i) => flagged[i]).sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
}

/**
 * The staff shell (platform spec 5): `requireStaff()`, then `AdminShell` with the sidebar from
 * the generated nav, filtered by the same `hasPermission()` that `action()` uses (PL-19) and by
 * each entry's flag, section labels from the platform catalogue, entry badges, the user menu
 * with "Report a problem" and "Sign out", the tester badge, the low-recovery-codes banner (PL-5)
 * and the red go-live banner while the gate is incomplete in production (PL-77).
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const actor = await requireStaff();
  const session = (await getSession())!;
  const locale = session.user.locale;
  const tr = translator(locale);
  const soft = softTranslator(locale);
  const db = await getAppDb();

  const entries = await visibleEntries(actor);
  const badges = await Promise.all(entries.map((e) => badgeCount(e, db, actor)));
  const byKey = new Map(entries.map((e, i) => [e.key, { e, n: badges[i] }]));
  const nav: NavSection[] = GROUPS.flatMap((g) => {
    const items = g.keys.flatMap((key) => {
      const hit = byKey.get(key);
      if (!hit) return [];
      return [{ key, href: hit.e.href, label: soft(g.labels?.[key] ?? hit.e.labelKey), icon: hit.e.icon, ...(GREYED.has(key) ? { disabled: tr("platform.shell.soon") } : hit.n ? { badge: hit.n } : {}) }];
    });
    if (!items.length) return [];
    // Duplicate hrefs (one page listed by two modules) show once; a one-page group has no sub-rows.
    const unique = items.filter((it, idx) => items.findIndex((o) => o.href === it.href) === idx);
    return [
      {
        key: g.key,
        label: soft(g.label),
        href: unique[0]!.href,
        icon: g.icon,
        items: unique.length > 1 ? unique : [],
        ...(unique.length === 1 && "badge" in unique[0]! ? { badge: unique[0].badge } : {}),
        ...(g.heading ? { group: soft(g.heading) } : {}),
        ...(g.bottom ? { placement: "bottom" as const } : {}),
      },
    ];
  });

  const secrets = await readMfaSecrets(db, actor.userId).catch(() => null);
  const codesLeft = secrets ? unusedCodeCount(secrets.codes) : null;
  const support = (await getSetting(db, "support")) as { emergency_phone: string };
  const roleLabel = await getRoleLabel(db, actor.roleKey, locale).catch(() => soft(`platform.roles.${actor.roleKey}`));
  const gateOpen = appEnv() === "production" && !(await isGoLiveGateComplete(db).catch(() => false));

  const banners: ReactNode[] = [];
  if (gateOpen) {
    banners.push(
      <Alert key="gate" variant="destructive" role="status">
        <AlertDescription>
          {tr("platform.shell.go_live_incomplete")} <Link href="/admin/system/go-live">{tr("platform.shell.open_go_live")}</Link>
        </AlertDescription>
      </Alert>,
    );
  }
  // With DEV_SKIP_MFA (local only) staff never use an authenticator, so recovery codes are moot.
  if (codesLeft !== null && codesLeft <= RECOVERY_CODES_LOW && !devSkipMfa()) {
    banners.push(
      <Alert key="codes" role="status">
        <AlertDescription>
          {tr("platform.shell.recovery_codes_low", { count: codesLeft })} <Link href="/admin/account">{tr("platform.shell.open_account")}</Link>
        </AlertDescription>
      </Alert>,
    );
  }

  const can = (p: Permission) => hasPermission(actor, p);
  const quick: QuickAction[] = [
    ...(can("bookings.write") ? [{ key: "booking", href: "/admin/bookings/new", label: tr("platform.shell.quick_booking"), icon: "calendar-check" }] : []),
    ...(can("persons.write")
      ? [
          { key: "client", href: "/admin/persons/new", label: tr("platform.shell.quick_client"), icon: "contact" },
          { key: "mail", href: "/admin/inbox?mail=new", label: tr("platform.shell.quick_mail"), icon: "mail" },
        ]
      : []),
    ...(can("commerce.sell") ? [{ key: "sale", href: "/admin/pos", label: tr("platform.shell.quick_sale"), icon: "shopping-cart" }] : []),
    ...(can("bookings.override") ? [{ key: "session", href: "/admin/sessions/new", label: tr("platform.shell.quick_session"), icon: "calendar-days" }] : []),
    ...(can("email.write") ? [{ key: "newsletter", href: "/admin/campaigns/new", label: tr("platform.shell.quick_newsletter"), icon: "send" }] : []),
  ];
  const mailKeys = ["title", "to", "search", "no_results", "change", "no_email", "subject", "body", "hint", "send", "sending", "sent", "error", "close"] as const;
  const mailLabels = Object.fromEntries(mailKeys.map((k) => [k, messageTemplate(locale, `crm.mail.${k}`)])) as MailDialogLabels;

  return (
    <AdminFrame
      nav={nav}
      user={{ name: session.user.name ?? session.user.email, email: session.user.email, isTester: session.user.isTester, ...(roleLabel.startsWith("platform.") ? {} : { roleLabel }) }}
      banner={banners.length ? <div className="grid gap-2">{banners}</div> : undefined}
      headerSlot={
        <Fragment key="actions">
          <QuickActions label={tr("platform.shell.quick")} items={quick} />
          <AdminLocaleSwitch
            name={session.user.name ?? session.user.email}
            locale={locale}
            label={tr("platform.shell.language")}
            locales={LOCALES.map((l) => ({ value: l, short: URL_SEGMENT[l].toUpperCase(), label: tr(`platform.shell.locale_${URL_SEGMENT[l]}`) }))}
          />
        </Fragment>
      }
      logoSrc="/brand/beam-logo-dark.png"
      {...(can("persons.read")
        ? {
            search: (
              <TopSearch
                key="search"
                search={searchBackOffice}
                pages={nav.flatMap((s) => (s.items.length ? s.items.filter((i) => !i.disabled).map((i) => ({ href: i.href, label: i.label, section: s.label })) : [{ href: s.href!, label: s.label }]))}
                labels={{
                  label: tr("platform.shell.search_label"),
                  placeholder: tr("platform.shell.search_placeholder"),
                  open: tr("platform.shell.search_open"),
                  close: tr("platform.shell.search_close"),
                  persons: tr("platform.shell.search_persons"),
                  companies: tr("platform.shell.search_companies"),
                  pages: tr("platform.shell.search_pages"),
                  inList: messageTemplate(locale, "platform.shell.search_in_list"),
                  allClients: messageTemplate(locale, "platform.shell.search_all"),
                  none: messageTemplate(locale, "platform.shell.search_none"),
                  searching: tr("platform.shell.search_busy"),
                }}
              />
            ),
          }
        : {})}
      helpHref="/admin/support"
      labels={{
        help: tr("platform.nav.section_help"),
        skipToContent: tr("platform.shell.skip_to_content"),
        navigation: tr("platform.shell.navigation"),
        openNavigation: tr("platform.shell.open_navigation"),
        closeNavigation: tr("platform.shell.close_navigation"),
        userMenu: tr("platform.shell.user_menu"),
        reportProblem: tr("platform.shell.report_problem"),
        signOut: tr("platform.shell.sign_out"),
        tester: tr("platform.shell.tester"),
        brand: tr("platform.shell.brand"),
      }}
      reportLabels={reportProblemLabels(tr, locale)}
      emergencyPhone={support.emergency_phone}
    >
      <AutoFilter />
      <NavProgress />
      {can("bookings.read") || can("email.write") || can("persons.read") ? (
        <BookingCardHost loaders={CARD_LOADERS} labels={{ title: tr("booking.card.title"), close: tr("booking.common.close"), back: tr("booking.common.back"), error: tr("booking.card.error") }} />
      ) : null}
      {can("persons.write") ? <MailDialogHost labels={mailLabels} /> : null}
      {hasPermission(actor, "bookings.write") ? (
        <BookingDialogHost canOverride={hasPermission(actor, "bookings.override")} canAddClient={hasPermission(actor, "persons.write")} locale={locale} labels={bookingFlowLabels(tr)} />
      ) : null}
      {children}
    </AdminFrame>
  );
}
