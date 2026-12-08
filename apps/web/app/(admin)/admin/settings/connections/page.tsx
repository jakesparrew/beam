import { redirect } from "next/navigation";

/** The connections moved to `/admin/connect`; old links keep working. */
export default function ConnectionsPage() {
  redirect("/admin/connect");
}
