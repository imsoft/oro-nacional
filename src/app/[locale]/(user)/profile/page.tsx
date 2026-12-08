"use client";

import { useEffect, useState } from "react";
import { useRouter } from "@/i18n/routing";
import { useTranslations } from 'next-intl';
import { useAuthStore } from "@/stores/auth-store";
import * as Tabs from "@radix-ui/react-tabs";
import { User, Lock, MapPin, Loader2 } from "lucide-react";
import { AccountHead, AccountPage, Field, Notice, PasswordField } from "@/components/account/account-parts";
import {
  getUserProfile,
  getDefaultAddress,
  updateUserProfile,
  createAddress,
  updateAddress,
  updateUserPassword,
} from "@/lib/supabase/profiles";
import type { UserProfile, UserAddress } from "@/types/profile";

const ProfilePage = () => {
  const t = useTranslations('profile');
  const tAuth = useTranslations('auth.updatePassword');
  const router = useRouter();
  const { user, isAuthenticated, hasCheckedSession } = useAuthStore();
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Data from database
  const [, setUserProfile] = useState<UserProfile | null>(null);
  const [userAddress, setUserAddress] = useState<UserAddress | null>(null);

  // Formulario de información personal
  const [personalInfo, setPersonalInfo] = useState({
    name: "",
    email: "",
    phone: "",
  });

  // Formulario de dirección
  const [address, setAddress] = useState({
    street: "",
    city: "",
    state: "",
    zipCode: "",
    country: "México",
  });

  // Formulario de cambio de contraseña
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  useEffect(() => {
    // Esperar a que termine la verificación de sesión antes de decidir
    if (!hasCheckedSession) return;

    // Load user data from database
    const loadUserData = async () => {
      setIsLoadingData(true);
      const [profile, defaultAddress] = await Promise.all([
        getUserProfile(),
        getDefaultAddress(),
      ]);

      setUserProfile(profile);
      setUserAddress(defaultAddress);

      // Populate forms with data
      if (profile) {
        setPersonalInfo({
          name: profile.full_name || "",
          email: user?.email || "",
          phone: profile.phone || "",
        });
      } else if (user) {
        setPersonalInfo({
          name: user.name || "",
          email: user.email,
          phone: "",
        });
      }

      if (defaultAddress) {
        setAddress({
          street: defaultAddress.street,
          city: defaultAddress.city,
          state: defaultAddress.state,
          zipCode: defaultAddress.zip_code,
          country: defaultAddress.country,
        });
      }

      setIsLoadingData(false);
    };

    if (!isAuthenticated) {
      router.replace("/login");
    } else {
      loadUserData();
    }
  }, [hasCheckedSession, isAuthenticated, router, user]);

  const showMessage = (type: "success" | "error", text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 5000);
  };

  const handleSavePersonalInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    const result = await updateUserProfile({
      full_name: personalInfo.name,
      phone: personalInfo.phone || undefined,
    });

    setIsLoading(false);

    if (result.success) {
      setUserProfile(result.profile || null);
      showMessage("success", t('personalInfoUpdated'));
    } else {
      showMessage("error", result.error || t('errorUpdatingInfo'));
    }
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    const addressData = {
      street: address.street,
      city: address.city,
      state: address.state,
      zip_code: address.zipCode,
      country: address.country,
      is_default: true,
      address_type: "shipping" as const,
    };

    let result;
    if (userAddress) {
      // Update existing address
      result = await updateAddress(userAddress.id, addressData);
    } else {
      // Create new address
      result = await createAddress(addressData);
    }

    setIsLoading(false);

    if (result.success) {
      setUserAddress(result.address || null);
      showMessage("success", t('addressSaved'));
    } else {
      showMessage("error", result.error || t('errorSavingAddress'));
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!passwordForm.currentPassword) {
      showMessage("error", tAuth('currentPasswordRequired'));
      return;
    }

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      showMessage("error", t('passwordsDontMatch'));
      return;
    }

    if (passwordForm.newPassword.length < 6) {
      showMessage("error", t('passwordMinLength'));
      return;
    }

    setIsLoading(true);

    // Se verifica la contraseña actual antes de cambiarla
    const result = await updateUserPassword(
      passwordForm.currentPassword,
      passwordForm.newPassword
    );

    setIsLoading(false);

    if (result.success) {
      setPasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
      showMessage("success", t('passwordUpdated'));
    } else {
      const passwordErrors: Record<string, string> = {
        wrong_current_password: tAuth('currentPasswordIncorrect'),
        same_password: tAuth('samePassword'),
        weak_password: tAuth('weakPassword'),
        not_authenticated: tAuth('sessionExpired'),
      };
      showMessage(
        "error",
        (result.errorCode && passwordErrors[result.errorCode]) || t('errorUpdatingPassword')
      );
    }
  };

  // Tras verificar la sesión, si no hay usuario se redirige al login
  if (hasCheckedSession && (!isAuthenticated || !user)) {
    return null;
  }

  if (!hasCheckedSession || isLoadingData) {
    return (
      <AccountPage width="mid">
        <div className="acc-loading" role="status">
          <Loader2 size={40} className="animate-spin" aria-hidden="true" />
          <p>{t("loading")}</p>
        </div>
      </AccountPage>
    );
  }

  const saveLabel = (label: string, busy: string) =>
    isLoading ? (
      <>
        <Loader2 size={18} className="animate-spin" aria-hidden="true" />
        {busy}
      </>
    ) : (
      label
    );

  return (
    <AccountPage width="mid">
      <AccountHead eyebrow={t("eyebrow")} title={t("title")} lead={t("subtitle")} />

      {message && (
        <div className="acc-msg">
          <Notice tone={message.type === "error" ? "bad" : "ok"}>
            <p>{message.text}</p>
          </Notice>
        </div>
      )}

      <Tabs.Root defaultValue="personal">
        <Tabs.List className="acc-tabs" aria-label={t("sections")}>
          <Tabs.Trigger value="personal" className="acc-tab">
            <User size={16} aria-hidden="true" />
            {t("personalInfo")}
          </Tabs.Trigger>
          <Tabs.Trigger value="address" className="acc-tab">
            <MapPin size={16} aria-hidden="true" />
            {t("shippingAddress")}
          </Tabs.Trigger>
          <Tabs.Trigger value="password" className="acc-tab">
            <Lock size={16} aria-hidden="true" />
            {t("changePassword")}
          </Tabs.Trigger>
        </Tabs.List>

        {/* Información personal */}
        <Tabs.Content value="personal" className="acc-card">
          <h2>{t("personalInfo")}</h2>
          <p className="acc-desc">{t("updateContactInfo")}</p>
          <form onSubmit={handleSavePersonalInfo} className="acc-form">
            <Field
              id="name"
              label={t("name")}
              type="text"
              autoComplete="name"
              value={personalInfo.name}
              onChange={(e) => setPersonalInfo({ ...personalInfo, name: e.target.value })}
              required
            />
            <Field
              id="email"
              label={t("email")}
              type="email"
              value={personalInfo.email}
              disabled
              hint={t("emailCannotBeChanged")}
            />
            <Field
              id="phone"
              label={t("phone")}
              type="tel"
              autoComplete="tel"
              placeholder={t("phonePlaceholder")}
              value={personalInfo.phone}
              onChange={(e) => setPersonalInfo({ ...personalInfo, phone: e.target.value })}
            />
            <button type="submit" className="btn btn-gold acc-block" disabled={isLoading} aria-busy={isLoading || undefined}>
              {saveLabel(t("saveChanges"), t("saving"))}
            </button>
          </form>
        </Tabs.Content>

        {/* Dirección de envío */}
        <Tabs.Content value="address" className="acc-card">
          <h2>{t("shippingAddress")}</h2>
          <p className="acc-desc">{t("saveAddressForFasterShipping")}</p>
          <form onSubmit={handleSaveAddress} className="acc-form">
            <Field
              id="street"
              label={t("street")}
              type="text"
              autoComplete="street-address"
              placeholder={t("streetPlaceholder")}
              value={address.street}
              onChange={(e) => setAddress({ ...address, street: e.target.value })}
              required
            />
            <div className="acc-row2">
              <Field
                id="city"
                label={t("city")}
                type="text"
                autoComplete="address-level2"
                placeholder={t("cityPlaceholder")}
                value={address.city}
                onChange={(e) => setAddress({ ...address, city: e.target.value })}
                required
              />
              <Field
                id="state"
                label={t("state")}
                type="text"
                autoComplete="address-level1"
                placeholder={t("statePlaceholder")}
                value={address.state}
                onChange={(e) => setAddress({ ...address, state: e.target.value })}
                required
              />
            </div>
            <div className="acc-row2">
              <Field
                id="zipCode"
                label={t("zipCode")}
                type="text"
                inputMode="numeric"
                autoComplete="postal-code"
                placeholder={t("zipCodePlaceholder")}
                value={address.zipCode}
                onChange={(e) => setAddress({ ...address, zipCode: e.target.value })}
                required
              />
              <Field
                id="country"
                label={t("country")}
                type="text"
                autoComplete="country-name"
                value={address.country}
                onChange={(e) => setAddress({ ...address, country: e.target.value })}
                required
              />
            </div>
            <button type="submit" className="btn btn-gold acc-block" disabled={isLoading} aria-busy={isLoading || undefined}>
              {saveLabel(t("saveAddress"), t("saving"))}
            </button>
          </form>
        </Tabs.Content>

        {/* Cambiar contraseña */}
        <Tabs.Content value="password" className="acc-card">
          <h2>{t("changePassword")}</h2>
          <p className="acc-desc">{t("updatePasswordSecurely")}</p>
          <form onSubmit={handleChangePassword} className="acc-form">
            <PasswordField
              id="currentPassword"
              label={t("currentPassword")}
              autoComplete="current-password"
              visible={false}
              value={passwordForm.currentPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
              hint={t("currentPasswordHelp")}
              required
            />
            <PasswordField
              id="newPassword"
              label={t("newPassword")}
              autoComplete="new-password"
              visible={false}
              value={passwordForm.newPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
              hint={t("passwordMinChars")}
              required
            />
            <PasswordField
              id="confirmPassword"
              label={t("confirmPassword")}
              autoComplete="new-password"
              visible={false}
              value={passwordForm.confirmPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
              required
            />
            <button type="submit" className="btn btn-gold acc-block" disabled={isLoading} aria-busy={isLoading || undefined}>
              {saveLabel(t("changePasswordButton"), t("updating"))}
            </button>
          </form>
        </Tabs.Content>
      </Tabs.Root>
    </AccountPage>
  );
};

export default ProfilePage;
