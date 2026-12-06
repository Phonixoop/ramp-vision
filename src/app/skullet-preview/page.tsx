/**
 * TEMPORARY skullet verification page — deleted after the visual check.
 * Renders the sync-users skeleton inside the real Linear shell, at the real
 * viewport height, exactly as `/dashboard/sync-users` does while loading.
 */
import { LinearShell } from "~/components/linear-shell";
import { SyncUsersPageSkeleton } from "~/app/dashboard/sync-users/sync-users-sections";

export default function SkulletPreviewPage() {
  return (
    <LinearShell heightClassName="h-svh">
      <SyncUsersPageSkeleton />
    </LinearShell>
  );
}
