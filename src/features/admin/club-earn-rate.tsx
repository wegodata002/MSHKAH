"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { useT } from "@/components/providers/locale-provider";
import type { LoyaltySettings } from "@/lib/loyalty/types";
import { isValidEarnPoints, isValidEarnSpendMinor } from "@/lib/loyalty/settings";
import { fromMinor, pointsForAmount, spendPerSinglePointMinor, toMinor } from "@/lib/loyalty/points-math";
import { formatIlsShort } from "@/features/club/club-ui";

type EarnDraft = Pick<LoyaltySettings, "earnSpendMinor" | "earnPoints" | "pointValueMinor" | "roundingMode">;

/** True when "every ₪S = N points" can be saved (the server refuses anything else). */
export function earnRateInvalid(draft: Pick<LoyaltySettings, "earnSpendMinor" | "earnPoints">): boolean {
  return !isValidEarnSpendMinor(draft.earnSpendMinor) || !isValidEarnPoints(draft.earnPoints);
}

/** A sample order for the preview: one and a half steps, so the rounding shows (₪100 → ₪150). */
export function earnPreviewAmountMinor(spendMinor: number): number {
  return Math.round((spendMinor * 1.5) / 100) * 100;
}

/**
 * Admin → Club → Settings: "Every ₪[100] spent = [5] points" — two fields inside one sentence
 * (the sentence order comes from the translation, so ₪ sits where each language puts it), and a preview
 * worked out with the same function the server uses to award points.
 */
export function EarnRateField({ draft, patch }: { draft: EarnDraft; patch: (update: Partial<LoyaltySettings>) => void }) {
  const t = useT();
  // The fields keep what is typed (an empty field stays empty) and patch the draft with the parsed value.
  const [spendText, setSpendText] = useState(() => String(fromMinor(draft.earnSpendMinor)));
  const [pointsText, setPointsText] = useState(() => String(draft.earnPoints));
  useEffect(() => {
    setSpendText((text) => (toMinor(Number(text)) === draft.earnSpendMinor ? text : String(fromMinor(draft.earnSpendMinor))));
  }, [draft.earnSpendMinor]);
  useEffect(() => {
    setPointsText((text) => (Number(text) === draft.earnPoints ? text : String(draft.earnPoints)));
  }, [draft.earnPoints]);

  const invalid = earnRateInvalid(draft);
  const fields: Record<string, ReactNode> = {
    "{spend}": (
      <Input
        id="earnSpend"
        type="number"
        inputMode="decimal"
        min="1"
        max="10000"
        step="1"
        dir="ltr"
        aria-label={t("admin.club.values.earnSpendLabel")}
        aria-invalid={!isValidEarnSpendMinor(draft.earnSpendMinor)}
        className="inline-block h-10 w-24 text-center tabular-nums"
        value={spendText}
        onChange={(event) => {
          setSpendText(event.target.value);
          patch({ earnSpendMinor: event.target.value.trim() === "" ? Number.NaN : toMinor(Number(event.target.value)) });
        }}
        data-earn-spend
      />
    ),
    "{points}": (
      <Input
        id="earnPoints"
        type="number"
        inputMode="numeric"
        min="1"
        max="1000"
        step="1"
        dir="ltr"
        aria-label={t("admin.club.values.earnPointsLabel")}
        aria-invalid={!isValidEarnPoints(draft.earnPoints)}
        className="inline-block h-10 w-20 text-center tabular-nums"
        value={pointsText}
        onChange={(event) => {
          setPointsText(event.target.value);
          patch({ earnPoints: event.target.value.trim() === "" ? Number.NaN : Number(event.target.value) });
        }}
        data-earn-points
      />
    ),
  };
  const sentence = t("admin.club.values.earnSentence").split(/(\{spend\}|\{points\})/);

  let preview: ReactNode = null;
  if (!invalid) {
    const amount = earnPreviewAmountMinor(draft.earnSpendMinor);
    const sample = pointsForAmount({
      qualifyingAmountMinor: amount,
      spendPerPointMinor: draft.earnSpendMinor,
      pointsPerSpend: draft.earnPoints,
      roundingMode: draft.roundingMode,
    }).points;
    const onePoint = spendPerSinglePointMinor(draft.earnSpendMinor, draft.earnPoints);
    // Share of the spend that comes back as points, at the point value (only when a value is set).
    const backPercent = draft.pointValueMinor > 0 ? (draft.pointValueMinor * draft.earnPoints * 100) / draft.earnSpendMinor : 0;
    preview = (
      <div className="mt-2 space-y-0.5 rounded-xl bg-turquoise/10 px-3 py-2 text-xs text-dark-brown" data-earn-preview>
        <p className="font-semibold">
          {t(sample === 1 ? "admin.club.values.earnPreviewOne" : sample >= 2 && sample <= 10 ? "admin.club.values.earnPreview" : "admin.club.values.earnPreviewMany")
            .replace("{amount}", formatIlsShort(amount))
            .replace("{points}", String(sample))}
        </p>
        {draft.earnPoints > 1 ? (
          <p>{t("admin.club.values.earnPerPoint").replace("{ils}", formatIlsShort(Math.round(onePoint)))}</p>
        ) : null}
        {backPercent > 0 ? (
          <p data-earn-back>{t("admin.club.values.earnBack").replace("{percent}", String(Math.round(backPercent * 10) / 10))}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="md:col-span-2" data-earn-rate>
      <p className="text-sm font-medium text-dark-brown">{t("admin.club.values.earnTitle")}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-dark-brown">
        {sentence.map((part, index) =>
          fields[part] ? <Fragment key={index}>{fields[part]}</Fragment> : part.trim() ? <span key={index}>{part.trim()}</span> : null
        )}
      </div>
      {invalid ? (
        <p className="mt-1 text-xs font-semibold text-red-700" role="alert" data-earn-invalid>
          {t("admin.club.values.earnInvalid")}
        </p>
      ) : (
        preview
      )}
      <p className="mt-1 text-xs text-coffee/60">{t("admin.club.values.earnHint")}</p>
    </div>
  );
}
