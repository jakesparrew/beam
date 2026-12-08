import { notFound } from "next/navigation";
import { InboxScreen, type InboxSearch } from "../inbox-screen";

/** `/admin/inbox/[threadId]`: the inbox with this conversation open (see `InboxScreen`). */
export default async function InboxThreadPage({ params, searchParams }: { params: Promise<{ threadId: string }>; searchParams: Promise<InboxSearch> }) {
  const { threadId } = await params;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(threadId)) notFound();
  return <InboxScreen threadId={threadId} search={await searchParams} />;
}
