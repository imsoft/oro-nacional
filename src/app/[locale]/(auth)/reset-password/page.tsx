"use client";

import { useState } from "react";
import { Link } from "@/i18n/routing";
import { useLocale, useTranslations } from "next-intl";
import { CheckCircle2 } from "lucide-react";
import { AccountHead, AccountPage, Field, Notice } from "@/components/account/account-parts";
import { supabase } from "@/lib/supabase/client";

const ResetPasswordPage = () => {
  const t = useTranslations('auth.resetPassword');
  const tAuth = useTranslations('auth');
  const locale = useLocale();
  const [email, setEmail] = useState("");
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    // Validación básica
    if (!email) {
      setError(t('emailRequired'));
      setIsLoading(false);
      return;
    }

    if (!/\S+@\S+\.\S+/.test(email)) {
      setError(t('invalidEmail'));
      setIsLoading(false);
      return;
    }

    try {
      // URL absoluta de la página para definir la nueva contraseña, en el
      // idioma actual ('es' sin prefijo, 'en' con /en). Debe estar en la lista
      // de Redirect URLs permitidas en el panel de Supabase.
      const redirectTo = `${window.location.origin}${locale === "en" ? "/en" : ""}/update-password`;

      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        { redirectTo }
      );

      if (resetError) {
        console.error("Error requesting password reset:", resetError);
        if (resetError.status === 429) {
          setError(t('tooManyRequests'));
          return;
        }
        if (resetError.name === "AuthRetryableFetchError") {
          setError(t('genericError'));
          return;
        }
        // Cualquier otro error se trata igual que el éxito para no revelar
        // si el correo está registrado o no.
      }

      setIsSubmitted(true);
    } catch (err) {
      console.error("Error requesting password reset:", err);
      setError(t('genericError'));
    } finally {
      setIsLoading(false);
    }
  };

  if (isSubmitted) {
    return (
      <AccountPage>
        <div className="acc-icon">
          <CheckCircle2 size={28} aria-hidden="true" />
        </div>
        <AccountHead eyebrow={tAuth("eyebrow")} title={t("sentTitle")} lead={t("sentSubtitle")} />

        <div className="acc-card">
          <div className="acc-stack">
            <p className="acc-lead">
              {t.rich("sentMessage", {
                email,
                highlight: (chunks) => <strong>{chunks}</strong>,
              })}
            </p>
            <Notice tone="info">
              <p>
                <strong>{t("noteLabel")}</strong> {t("noteExpiry")}
              </p>
              <p>{t("noteSpam")}</p>
            </Notice>
            <Link href="/login" className="btn btn-gold acc-block">
              {t("backToLoginButton")}
            </Link>
            <button
              type="button"
              className="btn btn-ghost acc-block"
              onClick={() => {
                setIsSubmitted(false);
                setEmail("");
              }}
            >
              {t("sendAgain")}
            </button>
          </div>
        </div>
      </AccountPage>
    );
  }

  return (
    <AccountPage>
      <AccountHead
        back={{ href: "/login", label: t("backToLogin") }}
        eyebrow={tAuth("eyebrow")}
        title={t("title")}
        lead={t("subtitle")}
      />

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
            autoFocus
            hint={t("info")}
          />

          {error && (
            <Notice tone="bad">
              <p>{error}</p>
            </Notice>
          )}

          <button type="submit" className="btn btn-gold acc-block" disabled={isLoading} aria-busy={isLoading || undefined}>
            {isLoading ? t("sending") : t("submit")}
          </button>
        </form>

        <p className="acc-sep">{t("noAccount")}</p>
        <Link href="/register" className="btn btn-ghost acc-block">
          {t("createAccount")}
        </Link>
      </div>

      <div className="acc-help">
        <p>{t("needHelp")}</p>
        <Link href="/contact" className="acc-link">
          {t("contactUs")}
        </Link>
      </div>
    </AccountPage>
  );
};

export default ResetPasswordPage;
