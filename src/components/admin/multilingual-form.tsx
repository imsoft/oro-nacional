"use client";

// Campos en español e inglés del panel (categorías del blog y de productos,
// formulario de producto). Estilos del panel: .in, .lbl, .tabs/.tb y Pill.
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Globe } from "lucide-react";
import { Pill } from "@/components/admin/panel/ui";
import type { MultilingualFormData, Locale } from "@/types/multilingual";

interface MultilingualInputProps {
  label: string;
  value: MultilingualFormData;
  onChange: (value: MultilingualFormData) => void;
  placeholder?: MultilingualFormData;
  type?: "text" | "textarea";
  required?: boolean;
  className?: string;
}

export function MultilingualInput({
  label,
  value,
  onChange,
  placeholder = { es: "", en: "" },
  type = "text",
  required = false,
  className = ""
}: MultilingualInputProps) {
  const t = useTranslations("admin");
  const [activeTab, setActiveTab] = useState<Locale>("es");
  const baseId = useId();

  const handleChange = (locale: Locale, newValue: string) => {
    onChange({
      ...value,
      [locale]: newValue
    });
  };

  const isComplete = value.es.trim() !== "" && value.en.trim() !== "";
  const isPartial = value.es.trim() !== "" || value.en.trim() !== "";
  const langName = (l: Locale) => (l === "es" ? t('multilingual.spanish') : t('multilingual.english'));
  const inputId = `${baseId}-${activeTab}`;

  return (
    <div className={`fld pn-ml ${className}`}>
      <div className="pn-ml-h">
        <label className="lbl" htmlFor={inputId} style={{ margin: 0 }}>
          {label}
          {required && <span className="pn-req" aria-hidden="true"> *</span>}
          <span className="pn-sr"> ({langName(activeTab)})</span>
        </label>
        {isComplete && <Pill tone="ok">{t('multilingual.complete')}</Pill>}
        {isPartial && !isComplete && <Pill tone="warn">{t('multilingual.partial')}</Pill>}
      </div>

      <div className="pn-ml-tabs" role="tablist" aria-label={`${label}: idioma`}>
        {(["es", "en"] as Locale[]).map((l) => (
          <button
            key={l}
            type="button"
            role="tab"
            id={`${baseId}-${l}-tab`}
            aria-selected={activeTab === l}
            aria-controls={`${baseId}-${l}-panel`}
            className={`tb${activeTab === l ? " on" : ""}`}
            onClick={() => setActiveTab(l)}
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            {langName(l)}
            {value[l].trim() !== "" && <Check className="h-3.5 w-3.5" aria-label="con texto" />}
          </button>
        ))}
      </div>

      {(["es", "en"] as Locale[]).map((l) =>
        activeTab === l ? (
          <div key={l} role="tabpanel" id={`${baseId}-${l}-panel`} aria-labelledby={`${baseId}-${l}-tab`}>
            {type === "textarea" ? (
              <textarea
                id={`${baseId}-${l}`}
                className="in"
                value={value[l]}
                onChange={(e) => handleChange(l, e.target.value)}
                placeholder={placeholder[l]}
                rows={4}
                lang={l}
                aria-required={required && l === "es" ? true : undefined}
              />
            ) : (
              <input
                id={`${baseId}-${l}`}
                className="in"
                type="text"
                value={value[l]}
                onChange={(e) => handleChange(l, e.target.value)}
                placeholder={placeholder[l]}
                lang={l}
                aria-required={required && l === "es" ? true : undefined}
              />
            )}
          </div>
        ) : null
      )}
    </div>
  );
}

interface MultilingualFormProps {
  children: React.ReactNode;
  onSubmit: (e: React.FormEvent) => void;
  className?: string;
}

export function MultilingualForm({ children, onSubmit, className = "" }: MultilingualFormProps) {
  return (
    <form onSubmit={onSubmit} className={`pn-stack ${className}`}>
      {children}
    </form>
  );
}

interface MultilingualCardProps {
  title: string;
  children: React.ReactNode;
  className?: string;
}

export function MultilingualCard({ title, children, className = "" }: MultilingualCardProps) {
  return (
    <section className={`card ${className}`}>
      <div className="pn-card-h">
        <h2 className="pn-ml-title">
          <Globe className="h-4 w-4" aria-hidden="true" />
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

interface LanguageToggleProps {
  currentLocale: Locale;
  onLocaleChange: (locale: Locale) => void;
  className?: string;
}

export function LanguageToggle({ currentLocale, onLocaleChange, className = "" }: LanguageToggleProps) {
  const t = useTranslations("admin");
  return (
    <div className={`pn-ml-toggle ${className}`} role="group" aria-label={t('multilingual.preview')}>
      <span className="pn-muted">{t('multilingual.preview')}:</span>
      {(["es", "en"] as Locale[]).map((l) => (
        <button
          key={l}
          type="button"
          className="chipk"
          aria-pressed={currentLocale === l}
          onClick={() => onLocaleChange(l)}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

interface MultilingualPreviewProps {
  locale: Locale;
  children: React.ReactNode;
  className?: string;
}

export function MultilingualPreview({ locale, children, className = "" }: MultilingualPreviewProps) {
  const t = useTranslations("admin");
  return (
    <div className={`pn-box ${className}`}>
      <div className="eyebrow" style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
        <Globe className="h-3.5 w-3.5" aria-hidden="true" />
        {t('multilingual.preview')} · {locale === "es" ? t('multilingual.spanish') : t('multilingual.english')}
      </div>
      {children}
    </div>
  );
}

// Hook para manejar formularios multilingües
export function useMultilingualForm<T>(
  initialData: T
) {
  const t = useTranslations("admin");
  const [formData, setFormData] = useState<T>(initialData);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const updateField = <K extends keyof T>(field: K, value: T[K]) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));

    // Limpiar error del campo
    if (errors[field as string]) {
      setErrors(prev => ({
        ...prev,
        [field]: ""
      }));
    }
  };

  const validateForm = (requiredFields: (keyof T)[]): boolean => {
    const newErrors: Record<string, string> = {};
    let isValid = true;

    requiredFields.forEach(field => {
      const value = formData[field] as MultilingualFormData;
      if (value && typeof value === 'object' && 'es' in value && 'en' in value) {
        // Solo requerir español, inglés es opcional
        if (!value.es.trim()) {
          newErrors[field as string] = t('multilingual.required');
          isValid = false;
        }
      }
    });

    setErrors(newErrors);
    return isValid;
  };

  const resetForm = () => {
    setFormData(initialData);
    setErrors({});
  };

  return {
    formData,
    errors,
    updateField,
    validateForm,
    resetForm,
    setFormData
  };
}
