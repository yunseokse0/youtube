"use client";

import React from "react";
import AdminPopupShell from "@/components/admin/popup/AdminPopupShell";
import { NansaDayAdminPanel } from "@/components/admin/NansaDayAdminPanel";
import { useAdminPopupBroadcastState } from "@/hooks/useAdminPopupBroadcastState";

export default function AdminNansaDayPopupPanel() {
  const {
    user,
    scopedUserId,
    urlUserId,
    authReady,
    state,
    setState,
    accountMismatch,
  } = useAdminPopupBroadcastState();

  const loading = !authReady || !state;

  return (
    <AdminPopupShell
      title="난사데이 엑셀표"
      subtitle="이름 · 총알갯수 · 상금 · 벌금 · 멤버별 발사 링크 · TTS 제어"
      userId={scopedUserId}
      accountMismatch={accountMismatch}
      sessionUserId={user?.id}
      urlUserId={urlUserId}
      loading={loading}
    >
      {!state ? null : (
        <div className="p-2 sm:p-4 md:h-full md:overflow-y-auto">
          <NansaDayAdminPanel
            state={state}
            userId={scopedUserId}
            onSyncState={(next) => setState(next)}
          />
        </div>
      )}
    </AdminPopupShell>
  );
}
