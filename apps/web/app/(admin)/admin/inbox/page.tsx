import { InboxScreen, type InboxSearch } from "./inbox-screen";

/** `/admin/inbox`: the inbox with the newest conversation open (see `InboxScreen`). */
export default async function InboxPage({ searchParams }: { searchParams: Promise<InboxSearch> }) {
  return <InboxScreen search={await searchParams} />;
}
