"use client";

import { AlertTriangle, ArrowLeftRight } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { detectTextLang } from "@/lib/i18n/text-script";

/**
 * Under the Hebrew name / description: the text looks like Arabic. Offers to move it to the Arabic
 * field when that one is empty (or holds the same text); otherwise asks for the Hebrew here.
 */
export function WrongLanguageHint({ value, arabicValue, onMove }: { value: string; arabicValue: string; onMove: () => void }) {
  const t = useT();
  if (!value.trim() || detectTextLang(value) !== "ar") return null;
  const canMove = !arabicValue.trim() || arabicValue.trim() === value.trim();
  return (
    <div
      role="alert"
      className="mt-1 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:bg-amber-500/15 dark:text-amber-100"
      data-wrong-language
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="flex-1">{t(canMove ? "admin.fixNames.formHint" : "admin.fixNames.formHintFilled")}</span>
      {canMove && (
        <button
          type="button"
          onClick={onMove}
          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-amber-500 px-2 font-semibold hover:bg-amber-100 dark:border-amber-300/60 dark:hover:bg-amber-500/20"
          data-wrong-language-move
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          {t("admin.fixNames.formMove")}
        </button>
      )}
    </div>
  );
}
