"use client";

import { useState, useEffect, useRef } from "react";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ImageUpload } from "@/features/admin/image-upload";
import {
  subscribeToSettings,
  updateSettings,
  type AppSettings,
} from "@/services/settingsService";
import {
  uploadSettingsImage,
  deleteImageByUrl,
} from "@/services/storageService";
import { SystemStatusCard } from "@/features/admin/system-status-card";
import { MeasureUnitsSettings } from "@/features/admin/measure-units-settings";
import { OpeningHoursEditor } from "@/features/admin/opening-hours-editor";
import { FulfillmentSettingsCard } from "@/features/admin/fulfillment-settings-card";
import { fulfillmentIssues } from "@/lib/fulfillment/settings";
import { DEFAULT_OPENING_HOURS, legacyHoursText } from "@/lib/settings/opening-hours";
import { useT } from "@/components/providers/locale-provider";
import { AdminPageHeader } from "./components/admin-page-header";
import { AdminCard } from "./components/admin-card";
import { adminInput } from "./components/admin-styles";
import { LocalizedFields } from "./localized-fields";
import { UnsavedChangesBar, useUnsavedChangesGuard } from "./components/unsaved-changes-bar";

/** JSON with sorted object keys, so field order from the database never counts as a change. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, val: unknown) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([x], [y]) => x.localeCompare(y)))
      : val
  );
}

export function SettingsAdmin() {
  const t = useT();
  /** Draft being edited. */
  const [settings, setSettings] = useState<AppSettings | null>(null);
  /** Last version known to be stored in the database. */
  const [baseline, setBaseline] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** Mark invalid order-option fields once a save was attempted with problems. */
  const [showFulfillmentIssues, setShowFulfillmentIssues] = useState(false);
  const dirty = Boolean(settings && baseline && stableJson(settings) !== stableJson(baseline));
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  useEffect(() => {
    return subscribeToSettings(
      (data) => {
        setBaseline(data);
        // A live update must not overwrite edits that were not saved yet.
        if (!dirtyRef.current) setSettings(data);
      },
      (message) => setSaveError(message)
    );
  }, []);

  useUnsavedChangesGuard(dirty);

  if (!settings) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-turquoise" />
      </div>
    );
  }

  const issues = fulfillmentIssues(settings.fulfillment);

  const handleSave = async () => {
    if (saving) return;
    if (issues.length > 0) {
      setShowFulfillmentIssues(true);
      setSaveError(null);
      return;
    }
    setShowFulfillmentIssues(false);
    setSaving(true);
    setSaveError(null);
    const result = await updateSettings(settings);
    setSaving(false);
    if (!result.success) {
      setSaveError(t("admin.unsaved.saveFailed"));
      return;
    }
    setBaseline(settings);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const discardChanges = () => {
    if (baseline) setSettings(baseline);
    setSaveError(null);
    setShowFulfillmentIssues(false);
  };

  /**
   * Images are uploaded (and the previous file deleted) right away, so the new URL is stored
   * immediately too; otherwise leaving or discarding would point at a deleted file.
   */
  const saveImageField = (field: "logoUrl" | "storeImageUrl" | "adminLoginImageUrl", url: string) => {
    setSettings((current) => (current ? { ...current, [field]: url } : current));
    setBaseline((current) => (current ? { ...current, [field]: url } : current));
    void updateSettings({ [field]: url }).then((result) => {
      if (!result.success) setSaveError(t("admin.unsaved.saveFailed"));
    });
  };

  const themeLabels = {
    primary: t("admin.settings.themePrimary"),
    accent: t("admin.settings.themeAccent"),
    background: t("admin.settings.themeBackground"),
  } as const;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("admin.settings.title")}
        subtitle={t("admin.settings.subtitle")}
        actions={
          <Button onClick={handleSave} disabled={saving || !dirty} className="h-10 rounded-xl">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saved ? t("admin.action.saved") : t("admin.settings.saveChanges")}
          </Button>
        }
      />

      {/* The "fix the marked fields" message follows the fields live: it goes away as soon as nothing is left to fix. */}
      {saveError || (showFulfillmentIssues && issues.length > 0) ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {saveError ?? t("admin.fulfillment.fixBeforeSave")}
        </p>
      ) : null}

      {/* items-start: each card is as tall as its own content (no stretched empty space). */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <AdminCard title={t("admin.settings.businessInfo")}>
          <div className="space-y-4">
            {/* Hebrew = the field saved until now; Arabic / English next to it (empty → the Hebrew). */}
            <LocalizedFields
              field="storeName"
              label={t("admin.settings.storeName")}
              hint={t("admin.settings.localizedHint")}
              values={{ he: settings.storeName, ...settings.storeNameI18n }}
              onChange={(locale, value) =>
                setSettings(
                  locale === "he"
                    ? { ...settings, storeName: value }
                    : { ...settings, storeNameI18n: { ...settings.storeNameI18n, [locale]: value } }
                )
              }
            />
            <div>
              <Label>{t("admin.settings.phone")}</Label>
              <Input
                value={settings.phone}
                onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                className={`mt-1 ${adminInput}`}
              />
            </div>
            <LocalizedFields
              field="address"
              label={t("admin.settings.address")}
              values={{ he: settings.address, ...settings.addressI18n }}
              onChange={(locale, value) =>
                setSettings(
                  locale === "he"
                    ? { ...settings, address: value }
                    : { ...settings, addressI18n: { ...settings.addressI18n, [locale]: value } }
                )
              }
            />
            <LocalizedFields
              field="about"
              multiline
              label={t("admin.settings.about")}
              hint={t("admin.settings.aboutHint")}
              values={settings.about}
              onChange={(locale, value) => setSettings({ ...settings, about: { ...settings.about, [locale]: value } })}
            />
            <div>
              <Label className="mb-1 block">{t("admin.settings.hours")}</Label>
              <OpeningHoursEditor
                value={settings.openingHours ?? DEFAULT_OPENING_HOURS}
                legacyText={settings.openingHours ? undefined : settings.hours}
                onChange={(openingHours) =>
                  // Keep the legacy free-text field in sync for older readers.
                  setSettings({ ...settings, openingHours, hours: legacyHoursText(openingHours) })
                }
              />
            </div>
            <LocalizedFields
              field="hoursNote"
              label={t("admin.settings.hoursNote")}
              hint={t("admin.settings.hoursNoteHint")}
              values={settings.hoursNote}
              onChange={(locale, value) => setSettings({ ...settings, hoursNote: { ...settings.hoursNote, [locale]: value } })}
            />
          </div>
        </AdminCard>

        <AdminCard title={t("admin.settings.branding")}>
          <div className="flex flex-wrap items-start gap-3">
            <ImageUpload
              label={t("admin.settings.logo")}
              value={settings.logoUrl}
              onChange={(url) => saveImageField("logoUrl", url)}
              onUpload={(file, onProgress) => uploadSettingsImage(file, "logo", onProgress)}
              onDelete={deleteImageByUrl}
              fit="contain"
              className="w-full max-w-[22rem] rounded-xl border border-beige-dark/15 p-3 dark:border-white/10"
            />
            <ImageUpload
              label={t("admin.settings.storeImage")}
              value={settings.storeImageUrl}
              onChange={(url) => saveImageField("storeImageUrl", url)}
              onUpload={(file, onProgress) => uploadSettingsImage(file, "store", onProgress)}
              onDelete={deleteImageByUrl}
              fit="contain"
              className="w-full max-w-[22rem] rounded-xl border border-beige-dark/15 p-3 dark:border-white/10"
            />
            <div className="w-full max-w-[22rem] space-y-1" data-admin-login-image>
              <ImageUpload
                label={t("admin.settings.adminLoginImage")}
                value={settings.adminLoginImageUrl}
                onChange={(url) => saveImageField("adminLoginImageUrl", url)}
                onUpload={(file, onProgress) => uploadSettingsImage(file, "admin-login", onProgress)}
                onDelete={deleteImageByUrl}
                fit="contain"
                className="w-full rounded-xl border border-beige-dark/15 p-3 dark:border-white/10"
              />
              <p className="px-1 text-xs text-coffee/60">{t("admin.settings.adminLoginImageHint")}</p>
            </div>
            <label className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-beige-dark/15 px-3 py-2 dark:border-white/10">
              <input
                type="checkbox"
                checked={settings.showProductThumbnails}
                onChange={(e) =>
                  setSettings({ ...settings, showProductThumbnails: e.target.checked })
                }
                className="h-4 w-4 rounded border-beige-dark text-turquoise focus:ring-turquoise"
              />
              <span className="text-sm text-coffee">
                {t("admin.settings.showProductThumbnails")}
              </span>
            </label>
          </div>
        </AdminCard>

        <AdminCard title={t("admin.settings.seoSocial")} className="dark:bg-[#1a1412]/80">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>{t("admin.settings.seoTitle")}</Label>
              <Input
                value={settings.seo.title}
                onChange={(e) => setSettings({ ...settings, seo: { ...settings.seo, title: e.target.value } })}
                className={`mt-1 ${adminInput}`}
              />
            </div>
            <div>
              <Label>{t("admin.settings.whatsapp")}</Label>
              <Input
                value={settings.social.whatsapp}
                onChange={(e) => setSettings({ ...settings, social: { ...settings.social, whatsapp: e.target.value } })}
                className={`mt-1 ${adminInput}`}
              />
            </div>
            <div className="sm:col-span-2">
              <Label>{t("admin.settings.seoDescription")}</Label>
              <Textarea
                value={settings.seo.description}
                onChange={(e) => setSettings({ ...settings, seo: { ...settings.seo, description: e.target.value } })}
                className={`mt-1 rounded-xl ${adminInput}`}
              />
            </div>
            <div>
              <Label>{t("admin.settings.instagram")}</Label>
              <Input
                value={settings.social.instagram}
                onChange={(e) => setSettings({ ...settings, social: { ...settings.social, instagram: e.target.value } })}
                className={`mt-1 ${adminInput}`}
              />
            </div>
            <div>
              <Label>{t("admin.settings.mapsUrl")}</Label>
              <Input
                value={settings.mapsUrl}
                onChange={(e) => setSettings({ ...settings, mapsUrl: e.target.value })}
                className={`mt-1 ${adminInput}`}
              />
            </div>
          </div>
        </AdminCard>

        <FulfillmentSettingsCard
          value={settings.fulfillment}
          onChange={(fulfillment) => setSettings({ ...settings, fulfillment })}
          issues={issues}
          showIssues={showFulfillmentIssues}
          storePhone={settings.phone}
        />

        <MeasureUnitsSettings />

        <AdminCard title={t("admin.settings.printAlerts")} className="dark:bg-[#1a1412]/80">
          <label className="flex w-full cursor-pointer items-start gap-3 rounded-xl border border-beige-dark/15 px-3 py-2 dark:border-white/10" data-print-failure-email>
            <input
              type="checkbox"
              checked={settings.printFailureEmail}
              onChange={(e) => setSettings({ ...settings, printFailureEmail: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-beige-dark text-turquoise focus:ring-turquoise"
            />
            <span>
              <span className="block text-sm text-coffee">{t("admin.settings.printFailureEmail")}</span>
              <span className="mt-0.5 block text-xs text-coffee/60">{t("admin.settings.printFailureEmailHint")}</span>
            </span>
          </label>
        </AdminCard>

        <SystemStatusCard />

        <AdminCard title={t("admin.settings.themeColors")} className="lg:col-span-2">
          <div className="grid gap-4 sm:grid-cols-3">
            {(["primary", "accent", "background"] as const).map((key) => (
              <div key={key}>
                <Label>{themeLabels[key]}</Label>
                <div className="mt-1 flex gap-2">
                  <input
                    type="color"
                    value={settings.theme[key]}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        theme: { ...settings.theme, [key]: e.target.value },
                      })
                    }
                    className="h-10 w-12 cursor-pointer rounded-lg border"
                  />
                  <Input
                    value={settings.theme[key]}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        theme: { ...settings.theme, [key]: e.target.value },
                      })
                    }
                    className={adminInput}
                  />
                </div>
              </div>
            ))}
          </div>
        </AdminCard>
      </div>

      <UnsavedChangesBar
        visible={dirty}
        saving={saving}
        onSave={() => void handleSave()}
        onDiscard={discardChanges}
      />
    </div>
  );
}
