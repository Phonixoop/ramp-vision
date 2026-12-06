import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { LinearShell } from "~/components/linear-shell";
import { getServerAuthSession } from "~/server/auth";

/**
 * Chrome + auth gate for /dashboard/sync-users.
 *
 * Uses the same `LinearShell` as the v2 dashboard pages, and — like `/v2` —
 * hides the global site header and footer (`features/header`,
 * `features/footer`). This is a full-height workspace with its own top bar, so
 * the shell takes the whole viewport and the document never scrolls; the sheet
 * owns the only scroll region.
 */
export default async function SyncUsersLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await getServerAuthSession();
  if (!session?.user) {
    redirect("/login");
  }

  return <LinearShell>{children}</LinearShell>;
}
