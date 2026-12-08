import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { NotFoundError, getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { MessageCard } from "@/modules/email/ui/message-card";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";
import { Surface } from "@/modules/platform/ui/admin-kit";

/** `/admin/email/messages/[id]` (`email.write`, email spec section 5): the email card of the pop-up as a page. */
export default async function EmailMessagePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff({ permission: "email.write" });
  const { id } = await params;
  const tr = translator(await adminLocale());
  const card = await MessageCard({ db: await getAppDb(), actor, messageId: id }).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  return (
    <div className="grid max-w-3xl gap-4">
      <h1 className="sr-only">{tr("email.messages.detail_title")}</h1>
      <BackLink href="/admin/email/messages">{tr("email.messages.title")}</BackLink>
      <Surface>{card}</Surface>
    </div>
  );
}
