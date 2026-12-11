export const dynamic = "force-dynamic";

import { Suspense } from "react";
import AdminNansaDayPopupPanel from "@/components/admin/popup/AdminNansaDayPopupPanel";

export default function AdminNansaDayPopupPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-neutral-950 text-neutral-400">
          로딩…
        </div>
      }
    >
      <AdminNansaDayPopupPanel />
    </Suspense>
  );
}
