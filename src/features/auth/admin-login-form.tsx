"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeAdminReturnPath } from "@/lib/domains/host-routing";
import { useAdminPath } from "@/hooks/useAdminPath";
import { motion } from "framer-motion";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { Logo } from "@/components/brand/logo";
import { BRAND } from "@/lib/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StoreImage } from "@/components/brand/store-image";
import { useT } from "@/components/providers/locale-provider";
import { useSettings } from "@/hooks/useSettings";
import { InstallAppLink } from "@/components/pwa/install-app-link";

export function AdminLoginForm() {
  const t = useT();
  const { login, resetPassword, user, loading: authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const adminPath = useAdminPath();
  // The picture: Settings → "Admin login picture", else the store image, else the built-in one.
  const { settings } = useSettings();
  const loginImage = settings?.adminLoginImageUrl?.trim() || settings?.storeImageUrl?.trim() || undefined;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  const afterLoginPath = safeAdminReturnPath(
    searchParams.get("returnTo"),
    adminPath("")
  );

  if (!authLoading && user) {
    router.replace(afterLoginPath);
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await login(email, password, remember);
      router.replace(afterLoginPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("error.generic"));
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async () => {
    if (!email) {
      setError(t("validation.email"));
      return;
    }
    try {
      await resetPassword(email);
      setResetSent(true);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("error.generic"));
    }
  };

  return (
    <div className="flex min-h-screen">
      <div className="relative hidden w-1/2 lg:block">
        <StoreImage priority imageClassName="object-cover" src={loginImage} />
        <div className="absolute inset-0 bg-gradient-to-br from-dark-brown/80 via-dark-brown/50 to-turquoise/30" />
        <div className="absolute inset-0 flex flex-col justify-end p-12">
          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="font-display text-4xl font-bold text-warm-white"
          >
            {BRAND.name}
          </motion.h1>
          <p className="mt-2 text-warm-white/80">{t("admin.signInHint")}</p>
        </div>
      </div>

      {/* Below lg the body already keeps ~76px of bottom room (taller than the floating accessibility
          button), so the form can always scroll clear of it; short screens start at the top. */}
      <div className="flex flex-1 items-center justify-center bg-cream px-6 py-6 sm:py-12 max-lg:[@media(max-height:700px)]:items-start">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md"
        >
          {/* Phones / tablets: the store photo, smaller, above the form (the desktop shows it as the side panel).
              Height follows the screen (112–200px) so the form stays on screen. */}
          <div className="relative mb-5 h-[clamp(7rem,20vh,12.5rem)] overflow-hidden rounded-2xl shadow-soft lg:hidden">
            <StoreImage priority imageClassName="object-cover" sizes="(max-width: 1024px) 100vw, 1px" src={loginImage} />
          </div>
          <div className="mb-6 flex flex-col items-center sm:mb-8 lg:items-start">
            {/* Short phone screens: the store photo above already carries the brand; hiding the
                logo keeps the whole form on screen and clear of the accessibility button. */}
            <Logo size="lg" href={null} className="h-14 w-auto max-lg:[@media(max-height:700px)]:hidden" />
            <h2 className="mt-4 font-display text-2xl font-bold text-dark-brown">
              {t("admin.welcome")}
            </h2>
            <p className="text-sm text-coffee/60">{t("admin.signInHint")}</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5 rounded-2xl bg-warm-white p-6 shadow-elevated">
            <div>
              <Label htmlFor="email">{t("admin.email")}</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                autoComplete="email"
                className="mt-1.5"
                required
              />
            </div>

            <div>
              <Label htmlFor="password">{t("admin.password")}</Label>
              <div className="relative mt-1.5">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  // Room for the show/hide icon on the end side (right in English, left in he/ar).
                  // Edge adds its own eye inside password fields while typing: hidden here (we have
                  // ours), it sat next to the text and to our eye — two eyes, colliding with the text.
                  className="pe-11 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"
                  data-own-reveal=""
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? t("admin.hidePassword", "Hide password") : t("admin.showPassword", "Show password")}
                  aria-pressed={showPassword}
                  // 36px tap area (was ~20px), inside the field's 44px end padding.
                  className="absolute end-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-coffee/40 hover:text-coffee/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/40 dark:text-ivory/50 dark:hover:text-ivory/80"
                  data-password-toggle=""
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-sm text-coffee/70">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="rounded"
                />
                {t("admin.rememberMe")}
              </label>
              <button
                type="button"
                onClick={handleForgot}
                className="text-sm font-medium text-turquoise hover:underline"
              >
                {t("admin.forgotPassword")}
              </button>
            </div>

            {resetSent && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                {t("common.success")}
              </p>
            )}
            {error && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>
            )}

            <Button type="submit" variant="turquoise" size="lg" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t("admin.signIn")}
            </Button>
          </form>
          {/* A small link under the form: installs "MISHKAT Admin" (hidden inside the installed app). */}
          <div className="mt-4 flex justify-center">
            <InstallAppLink
              variant="login"
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-coffee/60 hover:text-turquoise dark:text-ivory/60"
              iconClassName="h-4 w-4 shrink-0"
              labelClassName=""
            />
          </div>
        </motion.div>
      </div>
    </div>
  );
}
