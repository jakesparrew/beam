import type { Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cn } from "@beam/ui";
import { formatDate, formatDateTime, formatMoney, formatTime, LOCALES, type Locale } from "@beam/core/i18n";
import { INBOX_CHANNELS, type InboxChannel } from "@beam/db/schema";
import { appUrl, hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb, NotFoundError } from "@/lib/ctx";
import { flag } from "@/lib/flags";
import { adminLocale, translator } from "@/lib/i18n";
import { getSetting } from "@/lib/settings";
import { countThreads, getPersonSidebar, getThread, lastMailReceivedAt, listInboxAssignees, listReplyTemplates, listThreads } from "@/modules/crm/inbox/queries";
import { ConnectMailbox } from "@/modules/crm/ui/inbox/connect-mailbox";
import { ReplyBox } from "@/modules/crm/ui/inbox/reply-box";
import { ThreadList, type ThreadListItem } from "@/modules/crm/ui/inbox/thread-list";
import { ThreadPerson } from "@/modules/crm/ui/inbox/thread-person";
import { ThreadView, type MessageView } from "@/modules/crm/ui/inbox/thread-view";
import { listMessages } from "@/modules/email/queries";
import { MessageCard } from "@/modules/email/ui/message-card";
import { MoreMenu, PrimaryAction, Surface } from "@/modules/platform/ui/admin-kit";
import { Field, fieldClass, ListToolbar, listToolbarLabels, type AppliedFilter } from "@/modules/platform/ui/admin-list-kit";

export type InboxSearch = { message?: string; page?: string; status?: string; assignee?: string; channel?: string; escalated?: string; q?: string };

const LOCALE_KEY: Record<Locale, string> = { "nl-BE": "nl_BE", "fr-BE": "fr_BE", en: "en" };
const DELIVERY_REASONS = new Set(["window_closed", "permission", "meta_disabled"]);
const VIEWS = ["open", "received", "sent", "pending", "resolved"] as const;

/**
 * The inbox (`persons.read`, writes `persons.write`, flag `ff_crm_inbox`; crm spec 5.1; owner,
 * December 2026): conversations on the left, the opened one with its reply field on the right. On a
 * computer the newest conversation is open right away; on a phone the list and the conversation are
 * two screens. `/admin/inbox/<id>` is the same screen with that conversation open. "Sent" lists
 * every mail BEAM sent to a client, replies and automatic ones (`email.write`; newsletters have
 * their own page), with the opened mail (`?status=sent&message=<id>`) on the right.
 */
export async function InboxScreen({ threadId, search: sp }: { threadId?: string; search: InboxSearch }) {
  const actor = await requireStaff({ permission: "persons.read" });
  if (!(await flag("ff_crm_inbox", actor))) notFound();
  const showMeta = await flag("ff_crm_inbox_meta", actor);
  const locale = await adminLocale();
  const tr = translator(locale);
  const p = (k: string, params?: Record<string, string | number>) => tr(`crm.inbox.${k}`, params);
  const db = await getAppDb();
  const now = new Date();
  const canWrite = hasPermission(actor, "persons.write");
  const canSettings = hasPermission(actor, "settings.write");

  const views = VIEWS.filter((v) => v !== "sent" || hasPermission(actor, "email.write"));
  const status = views.find((v) => v === sp.status) ?? "open";
  const isSent = status === "sent" && !threadId;
  const page = Math.max(1, Math.min(10_000, Math.trunc(Number(sp.page)) || 1));
  const channels = INBOX_CHANNELS.filter((c) => showMeta || (c !== "instagram" && c !== "messenger"));
  const channel = (channels as readonly string[]).includes(sp.channel ?? "") ? (sp.channel as InboxChannel) : undefined;
  const q = sp.q?.trim().slice(0, 100) || undefined;
  const escalated = sp.escalated === "1";
  const [assignees, counts, inbox, email, lastMail] = await Promise.all([listInboxAssignees(db), countThreads(db, { hideMeta: !showMeta }), getSetting(db, "inbox"), getSetting(db, "email_config"), lastMailReceivedAt(db)]);
  const assignee = sp.assignee === "me" || sp.assignee === "unassigned" || assignees.some((a) => a.userId === sp.assignee) ? sp.assignee : undefined;

  const sent = isSent ? await listMessages(db, { withoutCampaigns: true, page, ...(q ? { q } : {}) }, { unmasked: true }) : null;
  const rows = sent
    ? []
    : await listThreads(db, { status: status === "received" || status === "sent" ? "all" : status, receivedOnly: status === "received", channel: channel ?? "all", assignee: assignee ?? "all", userId: actor.userId, escalatedOnly: escalated, hideMeta: !showMeta, ...(q ? { q } : {}), limit: 100 });

  const href = (patch: Partial<InboxSearch>, id?: string): Route => {
    const next = { status: status === "open" ? undefined : status, channel, assignee, escalated: escalated ? "1" : undefined, q, ...patch };
    const query = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => !!e[1])).toString();
    return `/admin/inbox${id ? `/${id}` : ""}${query ? `?${query}` : ""}` as Route;
  };
  const today = formatDate(now, locale, "short");
  const when = (d: Date) => (formatDate(d, locale, "short") === today ? formatTime(d, locale) : formatDate(d, locale, "short"));
  const sentItems = sent?.items.map(
    (m): ThreadListItem => ({
      id: m.id,
      href: href({ message: m.id, page: page > 1 ? String(page) : undefined }),
      sender: m.personName ?? m.email ?? "–",
      subject: m.subject ?? p("no_subject"),
      preview: [tr(`email.messages.status_${m.status}`), tr(`email.messages.kind_${m.kind}`)].join(" · "),
      open: false,
      channel: null,
      lastMessageAt: when(m.sentAt ?? m.createdAt),
      escalated: false,
    }),
  );
  const items: ThreadListItem[] = sentItems ?? rows.map((r) => ({
    id: r.id,
    href: href({}, r.id),
    sender: r.sender,
    subject: r.subject ?? p("no_subject"),
    preview: r.lastMessagePreview,
    open: r.status === "open",
    channel: r.channel === "email" ? null : tr(`crm.enums.inbox_channel.${r.channel}`),
    lastMessageAt: when(r.lastMessageAt),
    escalated: r.escalated,
  }));

  const picked = isSent && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(sp.message ?? "") ? sp.message : undefined;
  // On a phone: one mail or conversation has the screen to itself.
  const isOpened = !!threadId || !!picked;
  const openId = threadId ?? picked ?? items[0]?.id;
  const mail = isSent && openId ? await MessageCard({ db, actor, messageId: openId }).catch((e: unknown) => (e instanceof NotFoundError ? notFound() : Promise.reject(e as Error))) : null;
  const thread = openId && !isSent ? await getThread(db, openId, now) : null;
  const meta = thread?.channel === "instagram" || thread?.channel === "messenger";
  if (threadId && (!thread || (meta && !showMeta))) notFound();
  const [templates, person] = await Promise.all([thread && canWrite ? listReplyTemplates(db) : [], thread?.personId ? getPersonSidebar(db, thread.personId) : null]);

  const assigneeName = assignee === "me" ? p("me") : assignee === "unassigned" ? p("unassigned") : assignees.find((a) => a.userId === assignee)?.name;
  const applied: AppliedFilter[] = isSent ? [] : [
    ...(assignee ? [{ key: "assignee", label: p("filter_assignee"), value: assigneeName, href: href({ assignee: undefined }) }] : []),
    ...(channel ? [{ key: "channel", label: p("filter_channel"), value: tr(`crm.enums.inbox_channel.${channel}`), href: href({ channel: undefined }) }] : []),
    ...(escalated ? [{ key: "escalated", label: p("filter_escalated"), href: href({ escalated: undefined }) }] : []),
  ];
  const connect = (primary: boolean) => (
    <ConnectMailbox
      address={inbox.address}
      canEdit={canSettings}
      ready={!!process.env.RESEND_WEBHOOK_SECRET}
      primary={primary}
      lastReceived={lastMail ? p("connect.last_received", { time: formatDateTime(lastMail, locale, "short") }) : p("connect.never_received")}
      labels={{
        ...(Object.fromEntries(
          (["button", "title", "intro", "close", "step_address", "address_hint", "address_missing", "save", "saved", "error", "copy", "copied", "change", "step_forward", "step_test", "test", "not_ready"] as const).map((k) => [k, p(`connect.${k}`)]),
        ) as Record<"button" | "title" | "intro" | "close" | "step_address" | "address_hint" | "address_missing" | "save" | "saved" | "error" | "copy" | "copied" | "change" | "step_forward" | "step_test" | "test" | "not_ready", string>),
        not_ready_steps: p("connect.not_ready_steps", { url: appUrl("/api/webhooks/resend") }),
        answers: p("connect.answers", { address: email.senders.reply_to }),
        providers: {
          gmail: { name: p("connect.gmail.name"), steps: [1, 2, 3, 4].map((n) => p(`connect.gmail.step_${n}`)) },
          outlook: { name: p("connect.outlook.name"), steps: [1, 2, 3].map((n) => p(`connect.outlook.step_${n}`)) },
          other: { name: p("connect.other.name"), steps: [1, 2].map((n) => p(`connect.other.step_${n}`)) },
        },
      }}
    />
  );

  return (
    <div className="grid gap-4">
      {/* On a phone an opened conversation has the screen to itself. */}
      <ListToolbar
        className={isOpened ? "max-lg:hidden" : ""}
        title={p("title")}
        labels={listToolbarLabels(tr)}
        search={{ placeholder: p("search_placeholder"), defaultValue: q, label: tr("crm.common.search") }}
        hidden={{ status: status === "open" ? undefined : status }}
        chips={{ label: p("filter_status"), items: views.map((v) => ({ key: v, label: p(`view_${v}`), href: href({ status: v === "open" ? undefined : v }), active: status === v, ...(v === "received" || v === "sent" ? {} : { count: counts[v] }) })) }}
        applied={applied}
        clearAll={href({ assignee: undefined, channel: undefined, escalated: undefined })}
        {...(isSent ? {} : { filters: {
          count: applied.length,
          children: (
            <>
              <Field label={p("filter_assignee")}>
                <select name="assignee" defaultValue={assignee ?? ""} className={fieldClass}>
                  <option value="">{p("anyone")}</option>
                  <option value="me">{p("me")}</option>
                  <option value="unassigned">{p("unassigned")}</option>
                  {assignees.map((a) => (
                    <option key={a.userId} value={a.userId}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={p("filter_channel")}>
                <select name="channel" defaultValue={channel ?? ""} className={fieldClass}>
                  <option value="">{p("all_channels")}</option>
                  {channels.map((c) => (
                    <option key={c} value={c}>
                      {tr(`crm.enums.inbox_channel.${c}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <label className="flex items-center gap-2 text-[0.8125rem]">
                <input type="checkbox" name="escalated" value="1" defaultChecked={escalated} className="size-4" />
                {p("filter_escalated")}
              </label>
            </>
          ),
        } })}
        actions={
          <>
            <MoreMenu label={tr("platform.table.more_actions")} items={[{ key: "knowledge", href: "/admin/inbox/knowledge" as Route, label: p("knowledge.title") }]} />
            {connect(false)}
            {canWrite ? <PrimaryAction href={"/admin/inbox?mail=new" as Route}>+ {p("new_mail")}</PrimaryAction> : null}
          </>
        }
      />
      <Surface flush className="grid lg:h-[calc(100dvh-10.5rem)] lg:min-h-[34rem] lg:grid-cols-[21rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
        <div className={cn("min-h-0 overflow-y-auto overscroll-contain border-border [scrollbar-width:none] lg:border-r", isOpened && "max-lg:hidden")}>
          {items.length ? (
            <>
              <ThreadList items={items} selectedId={openId} labels={{ list: p("list_label"), escalated: p("escalated"), open: p("view_open") }} />
              {sent && (page > 1 || sent.hasMore) ? (
                <nav aria-label={tr("platform.table.pagination")} className="flex justify-between gap-3 border-t border-border px-4 py-3 text-[0.8125rem] font-semibold">
                  {page > 1 ? <Link href={href({ page: page > 2 ? String(page - 1) : undefined })}>← {tr("platform.table.previous")}</Link> : <span />}
                  {sent.hasMore ? <Link href={href({ page: String(page + 1) })}>{tr("platform.table.next")} →</Link> : null}
                </nav>
              ) : null}
            </>
          ) : (
            <p className="px-5 py-10 text-center text-[0.8125rem] text-muted-foreground">{q || applied.length || status !== "open" ? p("empty_filtered") : p("empty")}</p>
          )}
        </div>
        <div className={cn("min-h-0 lg:grid", mail ? (picked ? "" : "max-lg:hidden") : threadId ? "grid max-lg:h-[calc(100dvh-7rem)]" : "max-lg:hidden")}>
          {mail ? (
            <div className="min-h-0 overflow-y-auto overscroll-contain p-4 [scrollbar-width:none] sm:p-6">
              <Link href={href({ page: page > 1 ? String(page) : undefined })} aria-label={p("back")} className="mb-3 grid size-8 place-items-center rounded-lg hover:bg-muted lg:hidden">
                <span aria-hidden="true">←</span>
              </Link>
              <div className="mx-auto max-w-3xl">{mail}</div>
            </div>
          ) : thread ? (
            <ThreadView
              key={thread.id}
              backHref={href({})}
              canWrite={canWrite}
              header={{
                id: thread.id,
                subject: thread.subject ?? p("no_subject"),
                sender: person?.name ?? thread.fromName ?? thread.fromAddress ?? "–",
                address: person?.email ?? thread.fromAddress,
                resolved: thread.status === "resolved",
                assigneeUserId: thread.assigneeUserId,
                isSensitive: thread.isSensitive,
              }}
              person={
                <ThreadPerson
                  threadId={thread.id}
                  canWrite={canWrite}
                  canBook={hasPermission(actor, "bookings.write")}
                  person={
                    person && {
                      id: person.id,
                      facts: [
                        { label: p("person.status"), value: tr(`crm.enums.person_status.${person.status}`) },
                        { label: p("person.credits"), value: person.credits.length ? person.credits.map((c) => `${c.kind === "euro" ? formatMoney(c.remainingUnits, locale) : c.remainingUnits} ${tr(`credits.enum.kind.${c.kind}`).toLowerCase()}`).join(", ") : p("person.no_credits") },
                        { label: p("person.next_booking"), value: person.nextBookingAt ? formatDateTime(person.nextBookingAt, locale, "short") : p("person.no_booking") },
                      ],
                    }
                  }
                  labels={{
                    open: p("person.open"),
                    book: p("person.book"),
                    unlinked: p("person.unlinked"),
                    link: p("person.link_or_create"),
                    linkTitle: p("person.link_title"),
                    searchPlaceholder: p("person.search_placeholder"),
                    noResults: p("person.no_results"),
                    or: p("person.or"),
                    create: p("person.create"),
                    linked: p("person.linked"),
                    error: p("person.error"),
                    close: p("connect.close"),
                    locales: LOCALES.map((l) => ({ value: l, label: tr(`crm.enums.locale.${LOCALE_KEY[l]}`) })),
                  }}
                />
              }
              messages={thread.messages.map((m): MessageView => {
                const reason = m.deliveryError ? p(`delivery.${DELIVERY_REASONS.has(m.deliveryError) ? m.deliveryError : "other"}`) : null;
                return {
                  id: m.id,
                  direction: m.direction,
                  author: m.direction === "in" ? (person?.name ?? thread.fromName ?? thread.fromAddress ?? "–") : m.direction === "note" ? [p("reply.note"), m.sentByName].filter(Boolean).join(" · ") : (m.sentByName ?? "BEAM"),
                  body: m.body.trim() || p("thread.no_text"),
                  occurredAt: formatDateTime(m.occurredAt, locale, "short"),
                  meta: [
                    ...(m.attachmentCount > 0 ? [p("thread.attachments", { count: m.attachmentCount })] : []),
                    ...(m.emailStatus ? [tr(`email.messages.status_${m.emailStatus}`)] : []),
                    ...(m.delivered === false && !reason ? [p("thread.delivering")] : []),
                  ],
                  problem: reason ? p("thread.not_delivered", { reason }) : null,
                };
              })}
              assignees={assignees.map((a) => ({ value: a.userId, label: a.name }))}
              labels={{
                back: p("back"),
                assignee: p("thread.assignee"),
                nobody: p("nobody"),
                resolve: p("thread.resolve"),
                reopen: p("thread.reopen"),
                sensitive: p("thread.sensitive"),
                sensitiveHint: p("thread.sensitive_hint"),
                more: tr("platform.table.more_actions"),
                error: p("thread.error"),
                conflict: p("thread.conflict"),
                messages: p("thread.messages"),
              }}
            >
              {canWrite ? (
                <ReplyBox
                  threadId={thread.id}
                  templates={templates.map((t) => ({ key: t.key, name: t.name[locale] ?? t.key, body: t.body[person?.locale ?? "nl-BE"] ?? "" }))}
                  blockedReason={
                    thread.replyBlockedReason === "meta_window_closed" ? p("reply.window_closed") : thread.replyBlockedReason === "no_recipient" ? p("reply.no_recipient") : meta && !inbox.meta_enabled ? p("reply.meta_disabled") : null
                  }
                  hint={meta && thread.metaWindowClosesAt ? p("reply.window_closes", { time: formatDateTime(thread.metaWindowClosesAt, locale, "short") }) : null}
                  labels={{
                    reply: p("reply.reply"),
                    note: p("reply.note"),
                    placeholderReply: p("reply.placeholder_reply"),
                    placeholderNote: p("reply.placeholder_note"),
                    send: p("reply.send"),
                    addNote: p("reply.add_note"),
                    sending: p("reply.sending"),
                    template: p("reply.template"),
                    error: p("reply.error"),
                    sent: p("reply.sent"),
                    noteSaved: p("reply.note_saved"),
                  }}
                />
              ) : null}
            </ThreadView>
          ) : (
            <div className="grid place-content-center justify-items-center gap-3 px-6 py-16 text-center">
              <p className="text-[0.9375rem] font-semibold">{lastMail ? p("none_open") : p("connect.title")}</p>
              <p className="max-w-sm text-[0.8125rem] text-muted-foreground">{lastMail ? p("none_open_hint") : p("connect.intro")}</p>
              {lastMail ? null : connect(true)}
            </div>
          )}
        </div>
      </Surface>
    </div>
  );
}
