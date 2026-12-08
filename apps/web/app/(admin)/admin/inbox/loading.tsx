import { Skeleton } from "@beam/ui";

/** The inbox while it loads: the toolbar, the list and the conversation. */
export default function InboxLoading() {
  return (
    <div className="grid gap-4" aria-busy="true">
      <Skeleton className="h-9 w-full" />
      <div className="grid gap-4 rounded-xl border border-border bg-card p-4 lg:h-[calc(100dvh-10.5rem)] lg:grid-cols-[19rem_minmax(0,1fr)]">
        <div className="grid content-start gap-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
        <Skeleton className="hidden h-full w-full lg:block" />
      </div>
    </div>
  );
}
