"use client";

import { Suspense, useState } from "react";
import { useRouter, Link } from "@/i18n/routing";
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { AccountHead, AccountPage, Field, Notice, PasswordField } from "@/components/account/account-parts";
import { useAuthStore } from "@/stores/auth-store";

const LoginForm = () => {
  const t = useTranslations('auth.login');
  const tAuth = useTranslations('auth');
  const tVerification = useTranslations('auth.verification');
  const tUpdatePassword = useTranslations('auth.updatePassword');
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  // Mensaje de éxito al volver de /update-password
  const passwordUpdated = searchParams.get("passwordUpdated") === "1";
  const login = useAuthStore((state) => state.login);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [emailNotConfirmed, setEmailNotConfirmed] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendMessage, setResendMessage] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    // Validaciones básicas
    if (!email || !password) {
      setError(t('allFieldsRequired'));
      setIsLoading(false);
      return;
    }

    if (!/\S+@\S+\.\S+/.test(email)) {
      setError(t('invalidEmail'));
      setIsLoading(false);
      return;
    }

    const result = await login(email, password);

    if (result.success) {
      router.push("/");
    } else {
      if (result.emailNotConfirmed) {
        setEmailNotConfirmed(true);
      }
      setError(result.error || t('loginError'));
    }

    setIsLoading(false);
  };

  const handleResend = async () => {
    setIsResending(true);
    setResendMessage("");
    try {
      const res = await fetch("/api/email/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, locale }),
      });
      if (res.ok) {
        setResendMessage(tVerification('resent'));
      } else if (res.status === 429) {
        setResendMessage(tVerification('tooManyRequests'));
      } else {
        setResendMessage(tVerification('resendFailed'));
      }
    } catch {
      setResendMessage(tVerification('resendFailed'));
    } finally {
      setIsResending(false);
    }
  };

  return (
    <AccountPage>
      <AccountHead eyebrow={tAuth("eyebrow")} title={t("title")} lead={t("subtitle")} />

      <div className="acc-card">
        <form onSubmit={handleSubmit} className="acc-form" noValidate>
          <Field
            id="email"
            label={t("email")}
            type="email"
            autoComplete="email"
            placeholder={t("emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isLoading}
            aria-invalid={!!error && !email ? true : undefined}
          />

          <PasswordField
            id="password"
            label={t("password")}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isLoading}
            visible={showPassword}
            onToggle={() => setShowPassword(!showPassword)}
            aria-invalid={!!error && !password ? true : undefined}
          />

          <div className="acc-end">
            <Link href="/reset-password" className="acc-link">
              {t("forgotPassword")}
            </Link>
          </div>

          {/* Contraseña actualizada al volver de /update-password */}
          {passwordUpdated && !error && (
            <Notice tone="ok">
              <p>{tUpdatePassword("success")}</p>
            </Notice>
          )}

          {error && (
            <Notice tone="bad">
              <p>{error}</p>
              {emailNotConfirmed &&
                (resendMessage ? (
                  <p role="status">{resendMessage}</p>
                ) : (
                  <button type="button" className="acc-inline" onClick={handleResend} disabled={isResending}>
                    {isResending ? (
                      <>
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                        {tVerification("resending")}
                      </>
                    ) : (
                      <>
                        <Send size={14} aria-hidden="true" />
                        {tVerification("resendButton")}
                      </>
                    )}
                  </button>
                ))}
            </Notice>
          )}

          <button type="submit" className="btn btn-gold acc-block" disabled={isLoading} aria-busy={isLoading || undefined}>
            {isLoading ? (
              <>
                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                {t("loggingIn")}
              </>
            ) : (
              t("loginButton")
            )}
          </button>
        </form>

        <p className="acc-sep">{t("noAccount")}</p>
        <Link href="/register" className="btn btn-ghost acc-block">
          {t("signUp")}
        </Link>
      </div>

      <section className="acc-perks" aria-labelledby="acc-perks-t">
        <h2 id="acc-perks-t">{t("accountBenefits")}</h2>
        <ul>
          <li>{t("benefit1")}</li>
          <li>{t("benefit2")}</li>
          <li>{t("benefit3")}</li>
          <li>{t("benefit4")}</li>
        </ul>
      </section>
    </AccountPage>
  );
};

// useSearchParams requiere un límite de Suspense
const LoginPage = () => (
  <Suspense fallback={null}>
    <LoginForm />
  </Suspense>
);

export default LoginPage;
