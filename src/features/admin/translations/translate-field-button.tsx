"use client";

import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { translateOne } from "@/lib/admin/translate-text";

interface TranslateFieldButtonProps {
  /** The Hebrew text to translate from. */
  source: string;
  side: "ar" | "en";
  /** What the field holds now: asked before it is replaced. */
  current: string;
  onResult: (value: string) => void;
  onError?: (message: string) => void;
}

/** 🔄 next to an Arabic / English field: translates the Hebrew into that field (Gemini, MyMemory as backup). */
export function TranslateFieldButton({ source, side, current, onResult, onError }: TranslateFieldButtonProps) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (busy) return;
    if (!source.trim()) {
      onError?.(t("admin.bulkTranslate.needHebrew"));
      return;
    }
    if (current.trim() && !confirm(t("admin.productForm.retranslateConfirm"))) return;
    setBusy(true);
    const result = await translateOne(source);
    setBusy(false);
    const value = result[side];
    if (value) onResult(value);
    else onError?.(t("admin.productForm.translateFailed"));
  };

  return (
    <button
      type="button"
      onClick={() => void run()}
      disabled={busy}
      className="rounded-lg p-1 text-coffee/50 hover:bg-beige/40 disabled:opacity-50 dark:hover:bg-white/10"
      title={t("admin.productForm.retranslate")}
      aria-label={`${t("admin.productForm.retranslate")} (${side === "ar" ? t("admin.bulkTranslate.colAr") : t("admin.bulkTranslate.colEn")})`}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
    </button>
  );
}
