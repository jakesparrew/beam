import { Skeleton } from "@beam/ui";

/** Skeleton of the website screens while they load (site spec section 5). */
export default function SiteAdminLoading() {
  return (
    <div className="grid gap-4" aria-busy="true">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-[60dvh] w-full rounded-xl" />
    </div>
  );
}
