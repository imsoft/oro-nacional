"use client";

import { useEffect, useState } from "react";
import { useRouter, Link } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { AlertCircle, Loader2 } from "lucide-react";
import { AccountHead, AccountPage, Notice, PasswordField } from "@/components/account/account-parts";
import { supabase } from "@/lib/supabase/client";

type RecoveryStatus = "checking" | "ready" | "invalid";

const UpdatePasswordPage = () => {
  const t = useTranslations("auth.updatePassword");
  const tAuth = useTranslations("auth");
  const router = useRouter();

  const [status, setStatus] = useState<RecoveryStatus>("checking");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    let active = true;

    // supabase-js (detectSessionInUrl) procesa automáticamente el hash / `code`
    // del enlace de recuperación y emite PASSWORD_RECOVERY al crear la sesión.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || !session) return;
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") {
        setStatus("ready");
      }
    });

    // El evento pudo emitirse antes de montar este componente, así que también
    // se revisa la sesión ya establecida. getSession() espera a que termine el
    // procesamiento de la URL, por lo que "sin sesión" significa enlace
    // inválido o expirado.
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (!active) return;
        setStatus((current) =>
          current === "ready" ? current : session ? "ready" : "invalid"
        );
      })
      .catch(() => {
        if (active) setStatus((current) => (current === "ready" ? current : "invalid"));
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // Mismas reglas que la página de registro
    if (!password || !confirmPassword) {
      setError(t("allFieldsRequired"));
      return;
    }

    if (password.length < 6) {
      setError(t("passwordMinLength"));
      return;
    }

    if (password !== confirmPassword) {
      setError(t("passwordsDontMatch"));
      return;
    }

    setIsLoading(true);

    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });

      if (updateError) {
        console.error("Error updating password:", updateError);
        if (updateError.code === "same_password") {
          setError(t("samePassword"));
        } else if (updateError.code === "weak_password") {
          setError(t("weakPassword"));
        } else if (updateError.name === "AuthSessionMissingError") {
          setStatus("invalid");
        } else {
          setError(t("genericError"));
        }
        setIsLoading(false);
        return;
      }

      // Cerrar la sesión de recuperación para que el usuario inicie sesión
      // con su nueva contraseña.
      try {
        await supabase.auth.signOut();
      } catch (signOutError) {
        console.error("Error signing out after password update:", signOutError);
      }

      router.replace("/login?passwordUpdated=1");
    } catch (err) {
      console.error("Error updating password:", err);
      setError(t("genericError"));
      setIsLoading(false);
    }
  };

  return (
    <AccountPage>
      {status === "checking" && (
        <div className="acc-loading" role="status">
          <Loader2 size={36} className="animate-spin" aria-hidden="true" />
          <p>{t("verifying")}</p>
        </div>
      )}

      {status === "invalid" && (
        <>
          <div className="acc-icon bad">
            <AlertCircle size={28} aria-hidden="true" />
          </div>
          <AccountHead eyebrow={tAuth("eyebrow")} title={t("invalidLinkTitle")} lead={t("invalidLinkMessage")} />
          <div className="acc-stack">
            <Link href="/reset-password" className="btn btn-gold acc-block">
              {t("requestNewLink")}
            </Link>
            <Link href="/login" className="btn btn-ghost acc-block">
              {t("backToLogin")}
            </Link>
          </div>
        </>
      )}

      {status === "ready" && (
        <>
          <AccountHead
            back={{ href: "/login", label: t("backToLogin") }}
            eyebrow={tAuth("eyebrow")}
            title={t("title")}
            lead={t("subtitle")}
          />

          <div className="acc-card">
            <form onSubmit={handleSubmit} className="acc-form" noValidate>
              <PasswordField
                id="password"
                label={t("newPassword")}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isLoading}
                autoFocus
                hint={t("minChars")}
                visible={showPassword}
                onToggle={() => setShowPassword(!showPassword)}
              />

              {/* El mismo botón muestra u oculta las dos contraseñas */}
              <PasswordField
                id="confirmPassword"
                label={t("confirmPassword")}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={isLoading}
                visible={showPassword}
              />

              {error && (
                <Notice tone="bad">
                  <p>{error}</p>
                </Notice>
              )}

              <button type="submit" className="btn btn-gold acc-block" disabled={isLoading} aria-busy={isLoading || undefined}>
                {isLoading ? (
                  <>
                    <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                    {t("updating")}
                  </>
                ) : (
                  t("submit")
                )}
              </button>
            </form>
          </div>
        </>
      )}
    </AccountPage>
  );
};

export default UpdatePasswordPage;
