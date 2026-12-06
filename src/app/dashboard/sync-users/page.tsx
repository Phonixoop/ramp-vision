import { Suspense } from "react";

import { SyncUsersMount } from "./sync-users-client";
import { SyncUsersPageSkeleton } from "./sync-users-sections";

export const metadata = {
  title: "کاربران همگام | رمپ",
  description:
    "نمای زنده ادغام پرسنل HRS و قرارداد، با نمودار و جدول — فقط خواندنی",
};

/**
 * `/dashboard/sync-users` — read-only merged HRS + Contract view.
 *
 * The auth gate and `LinearShell` chrome live in `layout.tsx`; this page only
 * needs the Suspense boundary `SyncUsersMount` requires for `useSearchParams`.
 * The fallback is the same skullet skeleton the live sections use, so the first
 * paint already has the sheet's geometry and nothing jumps when it hydrates.
 */
export default function SyncUsersPage() {
  return (
    <Suspense fallback={<SyncUsersPageSkeleton />}>
      <SyncUsersMount />
    </Suspense>
  );
}
