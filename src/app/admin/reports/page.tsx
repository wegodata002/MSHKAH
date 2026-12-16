"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ReportsAdmin } from "@/features/admin/reports/reports-admin";
import type { ExceptionKind, ReportType } from "@/lib/reports/types";

const STATUSES: ExceptionKind[] = ["out", "below-min", "near-min", "no-supplier", "no-price", "negative", "count-gap", "stale", "bad-unit"];

const TYPES: ReportType[] = [
  "inventory",
  "exceptions",
  "blank-count",
  "count-consumption",
  "purchases",
  "supplier-compare",
  "breakeven",
];

function ReportsPageInner() {
  const params = useSearchParams();
  const raw = params.get("type");
  const initialType = TYPES.includes(raw as ReportType) ? (raw as ReportType) : undefined;
  const status = params.get("status");
  const initialStatus = STATUSES.includes(status as ExceptionKind) ? (status as ExceptionKind) : undefined;
  return <ReportsAdmin initialType={initialType} initialStatus={initialStatus} />;
}

export default function AdminReportsPage() {
  return (
    <Suspense>
      <ReportsPageInner />
    </Suspense>
  );
}
