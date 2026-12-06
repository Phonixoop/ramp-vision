"use client";

import { usePathname } from "next/navigation";
import React from "react";

export default function Footer() {
  const pathname = usePathname() ?? "";

  // v2 pages and the full-height sync-users sheet own the whole viewport; a
  // footer there would push the shell past 100dvh and make the document scroll.
  // Other /dashboard/* pages are normal full-page layouts and keep the footer.
  if (
    pathname.startsWith("/v2") ||
    pathname.startsWith("/dashboard/sync-users")
  ) {
    return null;
  }

  return (
    <footer
      dir="rtl"
      className="w-full border-t border-primary/10 py-5 text-center text-primary"
    >
      کلیه حقوق این پایگاه متعلق به آتیه سازان می باشد.
    </footer>
  );
}
