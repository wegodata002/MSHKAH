"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { LOCALES, LOCALE_META, type Locale } from "@/lib/i18n/types";
import { adminInput } from "@/features/admin/components/admin-styles";
import { cn } from "@/lib/utils";

/**
 * One text in Hebrew, Arabic and English (Settings → Business): a box per language, each in its own
 * direction (Hebrew / Arabic right-to-left, English left-to-right) with the language's own name.
 * `hint` explains the fallback (an empty language shows the Hebrew).
 */
export function LocalizedFields({
  label,
  values,
  onChange,
  multiline = false,
  hint,
  field,
}: {
  label: string;
  values: Partial<Record<Locale, string>>;
  onChange: (locale: Locale, value: string) => void;
  multiline?: boolean;
  hint?: string;
  /** For tests / screenshots: data-localized-field="<field>". */
  field: string;
}) {
  return (
    <fieldset className="space-y-2" data-localized-field={field}>
      <legend className="text-sm font-medium">{label}</legend>
      {hint ? <p className="text-xs text-coffee/60">{hint}</p> : null}
      <div className="grid gap-2">
        {LOCALES.map((locale) => {
          const id = `${field}-${locale}`;
          const common = {
            id,
            value: values[locale] ?? "",
            dir: LOCALE_META[locale].dir,
            lang: locale,
            onChange: (event: { target: { value: string } }) => onChange(locale, event.target.value),
            "data-locale": locale,
          };
          return (
            <div key={locale} className="grid grid-cols-[5.5rem_1fr] items-start gap-2">
              <Label htmlFor={id} className="pt-2.5 text-xs text-coffee/70">
                {LOCALE_META[locale].nativeLabel}
              </Label>
              {multiline ? (
                <Textarea {...common} rows={2} className={cn(adminInput, "min-h-[4.5rem]")} />
              ) : (
                <Input {...common} className={adminInput} />
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
