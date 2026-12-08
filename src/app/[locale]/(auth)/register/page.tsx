"use client";

import { useState } from "react";
import { useRouter, Link } from "@/i18n/routing";
import { useLocale, useTranslations } from 'next-intl';
import { Mail, Loader2, CheckCircle2, Send } from "lucide-react";
import { AccountHead, AccountPage, Field, Notice, PasswordField } from "@/components/account/account-parts";
import { useAuthStore } from "@/stores/auth-store";

const RegisterPage = () => {
  const t = useTranslations('auth.register');
  const tAuth = useTranslations('auth');
  const tVerification = useTranslations('auth.verification');
  const locale = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const register = useAuthStore((state) => state.register);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [isResending, setIsResending] = useState(false);
  const [resendMessage, setResendMessage] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    // Validaciones
    if (!name || !email || !password || !confirmPassword) {
      setError(t('allFieldsRequired'));
      setIsLoading(false);
      return;
    }

    if (name.length < 3) {
      setError(t('nameMinLength'));
      setIsLoading(false);
      return;
    }

    if (!/\S+@\S+\.\S+/.test(email)) {
      setError(t('invalidEmail'));
      setIsLoading(false);
      return;
    }

    if (password.length < 6) {
      setError(t('passwordMinLength'));
      setIsLoading(false);
      return;
    }

    if (password !== confirmPassword) {
      setError(t('passwordsDontMatch'));
      setIsLoading(false);
      return;
    }

    const result = await register(name, email, password, locale);

    if (result.success) {
      if (result.requiresEmailConfirmation) {
        setRegisteredEmail(email);
        setEmailSent(true);
      } else {
        router.push("/");
      }
    } else {
      setError(result.error || t('registerError'));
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
        body: JSON.stringify({ email: registeredEmail, locale }),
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

  // Validación de fortaleza de contraseña
  const getPasswordStrength = () => {
    if (!password) return { strength: 0, text: "" };

    let strength = 0;
    if (password.length >= 6) strength++;
    if (password.length >= 8) strength++;
    if (/[a-z]/.test(password) && /[A-Z]/.test(password)) strength++;
    if (/\d/.test(password)) strength++;
    if (/[^a-zA-Z0-9]/.test(password)) strength++;

    if (strength <= 2) return { strength, text: t('passwordWeak') };
    if (strength <= 3) return { strength, text: t('passwordMedium') };
    return { strength, text: t('passwordStrong') };
  };

  const passwordStrength = getPasswordStrength();

  if (emailSent) {
    return (
      <AccountPage>
        <div className="acc-icon">
          <Mail size={28} aria-hidden="true" />
        </div>
        <AccountHead
          eyebrow={tAuth("eyebrow")}
          title={tVerification("checkEmailTitle")}
          lead={
            <>
              {tVerification("sentTo")}
              <strong className="acc-email">{registeredEmail}</strong>
            </>
          }
        />

        <div className="acc-card">
          <ul className="acc-checks">
            <li>
              <CheckCircle2 size={18} aria-hidden="true" />
              {tVerification("clickLink")}
            </li>
            <li>
              <CheckCircle2 size={18} aria-hidden="true" />
              {tVerification("checkSpam")}
            </li>
            <li>
              <CheckCircle2 size={18} aria-hidden="true" />
              {tVerification("linkExpires")}
            </li>
          </ul>

          <div className="acc-stack">
            {resendMessage && (
              <Notice tone="ok">
                <p>{resendMessage}</p>
              </Notice>
            )}
            <button type="button" onClick={handleResend} disabled={isResending} className="btn btn-gold acc-block">
              {isResending ? (
                <>
                  <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                  {tVerification("resending")}
                </>
              ) : (
                <>
                  <Send size={18} aria-hidden="true" />
                  {tVerification("resendButton")}
                </>
              )}
            </button>
            <Link href="/login" className="btn btn-ghost acc-block">
              {tVerification("goToLogin")}
            </Link>
          </div>
        </div>
      </AccountPage>
    );
  }

  const strengthClass =
    passwordStrength.strength <= 2 ? "weak" : passwordStrength.strength <= 3 ? "medium" : "strong";

  return (
    <AccountPage>
      <AccountHead eyebrow={tAuth("eyebrow")} title={t("title")} lead={t("subtitle")} />

      <div className="acc-card">
        <form onSubmit={handleSubmit} className="acc-form" noValidate>
          <Field
            id="name"
            label={t("name")}
            type="text"
            autoComplete="name"
            placeholder={t("namePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={isLoading}
          />

          <Field
            id="email"
            label={t("email")}
            type="email"
            autoComplete="email"
            placeholder={t("emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isLoading}
          />

          <PasswordField
            id="password"
            label={t("password")}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isLoading}
            visible={showPassword}
            onToggle={() => setShowPassword(!showPassword)}
          >
            {password && (
              <div className="acc-strength" aria-live="polite">
                <span>
                  {t("passwordLabel")}: <span className={strengthClass}>{passwordStrength.text}</span>
                </span>
                <span>
                  {password.length}/8+ {t("characters")}
                </span>
              </div>
            )}
          </PasswordField>

          <PasswordField
            id="confirmPassword"
            label={t("confirmPassword")}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={isLoading}
            visible={showConfirmPassword}
            onToggle={() => setShowConfirmPassword(!showConfirmPassword)}
            toggleIcon={
              !showConfirmPassword && confirmPassword && password === confirmPassword ? (
                <CheckCircle2 size={20} color="#2F5A2F" aria-hidden="true" />
              ) : undefined
            }
          />

          {error && (
            <Notice tone="bad">
              <p>{error}</p>
            </Notice>
          )}

          <p className="acc-legal">
            {t("termsText")}{" "}
            <Link href="/terms" className="acc-a">
              {t("termsAndConditions")}
            </Link>{" "}
            {t("and")}{" "}
            <Link href="/privacy" className="acc-a">
              {t("privacyPolicy")}
            </Link>
            .
          </p>

          <button type="submit" className="btn btn-gold acc-block" disabled={isLoading} aria-busy={isLoading || undefined}>
            {isLoading ? (
              <>
                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                {t("creatingAccount")}
              </>
            ) : (
              t("registerButton")
            )}
          </button>
        </form>

        <p className="acc-sep">{t("alreadyHaveAccount")}</p>
        <Link href="/login" className="btn btn-ghost acc-block">
          {t("login")}
        </Link>
      </div>

      <section className="acc-perks" aria-labelledby="acc-perks-t">
        <h2 id="acc-perks-t">{t("whyCreateAccount")}</h2>
        <ul>
          <li>
            <strong>{t("benefit1Title")}</strong>
            {t("benefit1Desc")}
          </li>
          <li>
            <strong>{t("benefit2Title")}</strong>
            {t("benefit2Desc")}
          </li>
          <li>
            <strong>{t("benefit3Title")}</strong>
            {t("benefit3Desc")}
          </li>
        </ul>
      </section>
    </AccountPage>
  );
};

export default RegisterPage;
