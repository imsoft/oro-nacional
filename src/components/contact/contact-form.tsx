"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { createContactMessage } from "@/lib/supabase/contact";

/** Temas del selector (el texto elegido se guarda como asunto del mensaje). */
const TOPICS = ["topicPairs", "topicUpcoming", "topicShipping", "topicOther"] as const;

type Field = "name" | "email" | "message";
type Errors = Partial<Record<Field, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Formulario «Escríbenos» de Contacto.dc.html. Guarda el mensaje en
 * contact_messages y pide a /api/email/contact los correos de aviso (al
 * equipo) y de confirmación (al cliente), igual que el formulario anterior.
 */
export function ContactForm() {
  const t = useTranslations("contactPage.form");
  const locale = useLocale() === "en" ? "en" : "es";
  const [values, setValues] = useState({ name: "", phone: "", email: "", topic: TOPICS[0] as string, message: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<"success" | "error" | null>(null);

  const set = (key: keyof typeof values) => (e: { target: { value: string } }) => {
    setValues((v) => ({ ...v, [key]: e.target.value }));
    if (key in errors) setErrors((er) => ({ ...er, [key]: undefined }));
  };

  const validate = (): Errors => {
    const er: Errors = {};
    if (!values.name.trim()) er.name = t("nameRequired");
    const email = values.email.trim();
    if (!email) er.email = t("emailRequired");
    else if (!EMAIL_RE.test(email)) er.email = t("emailInvalid");
    if (!values.message.trim()) er.message = t("messageRequired");
    return er;
  };

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending) return;
    setStatus(null);
    const er = validate();
    setErrors(er);
    const first = (["name", "email", "message"] as const).find((k) => er[k]);
    if (first) {
      document.getElementById(`ct-${first}`)?.focus();
      return;
    }

    setSending(true);
    const result = await createContactMessage({
      name: values.name.trim(),
      email: values.email.trim(),
      phone: values.phone.trim() || undefined,
      subject: t(values.topic as (typeof TOPICS)[number]),
      message: values.message.trim(),
    });

    if (result.success && result.id) {
      // Los correos no deben impedir que el mensaje quede registrado
      try {
        const res = await fetch("/api/email/contact", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId: result.id, locale }),
        });
        if (!res.ok) console.error("Error sending contact emails:", await res.text());
      } catch (err) {
        console.error("Error sending contact emails:", err);
      }
      setStatus("success");
      setValues({ name: "", phone: "", email: "", topic: TOPICS[0], message: "" });
    } else {
      setStatus("error");
    }
    setSending(false);
  };

  const describedBy = (k: Field) => (errors[k] ? `ct-${k}-err` : undefined);
  const req = <span className="ct-req" aria-hidden="true">*</span>;

  return (
    <form className="ct-form" onSubmit={onSubmit} noValidate aria-labelledby="ct-form-t">
      <h2 id="ct-form-t">{t("title")}</h2>
      <div className="ct-row">
        <div className="fld">
          <label htmlFor="ct-name">{t("name")} {req}</label>
          <input
            id="ct-name"
            maxLength={120}
            type="text"
            autoComplete="name"
            required
            value={values.name}
            onChange={set("name")}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describedBy("name")}
          />
          {errors.name && <span id="ct-name-err" className="ct-err" role="alert">{errors.name}</span>}
        </div>
        <div className="fld">
          <label htmlFor="ct-phone">{t("phone")}</label>
          <input id="ct-phone" type="tel" maxLength={30} autoComplete="tel" value={values.phone} onChange={set("phone")} />
        </div>
      </div>
      <div className="fld">
        <label htmlFor="ct-email">{t("email")} {req}</label>
        <input
          id="ct-email"
          maxLength={254}
          type="email"
          autoComplete="email"
          required
          value={values.email}
          onChange={set("email")}
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={describedBy("email")}
        />
        {errors.email && <span id="ct-email-err" className="ct-err" role="alert">{errors.email}</span>}
      </div>
      <div className="fld">
        <label htmlFor="ct-topic">{t("topic")}</label>
        <select id="ct-topic" value={values.topic} onChange={set("topic")}>
          {TOPICS.map((k) => (
            <option key={k} value={k}>{t(k)}</option>
          ))}
        </select>
      </div>
      <div className="fld">
        <label htmlFor="ct-message">{t("message")} {req}</label>
        <textarea
          id="ct-message"
          maxLength={5000}
          rows={5}
          required
          value={values.message}
          onChange={set("message")}
          aria-invalid={errors.message ? true : undefined}
          aria-describedby={describedBy("message")}
        />
        {errors.message && <span id="ct-message-err" className="ct-err" role="alert">{errors.message}</span>}
      </div>
      {status === "success" && <p className="ct-status ok" role="status">{t("success")}</p>}
      {status === "error" && <p className="ct-status bad" role="alert">{t("error")}</p>}
      <button className="btn btn-gold" type="submit" disabled={sending} aria-busy={sending || undefined}>
        {sending ? t("sending") : t("send")}
      </button>
    </form>
  );
}
