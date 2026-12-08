// Validación del formulario de contacto (servidor). Los largos son los mismos
// que la política de la migración 072 sobre contact_messages.
import esMessages from "../../../messages/es.json";
import enMessages from "../../../messages/en.json";

export const CONTACT_LIMITS = {
  name: { min: 1, max: 120 },
  email: { min: 3, max: 254 },
  phone: { max: 30 },
  subject: { min: 1, max: 200 },
  message: { min: 1, max: 5000 },
} as const;

/** Temas del selector; el asunto guardado sale de aquí, nunca de texto libre. */
export const CONTACT_TOPICS = ["topicPairs", "topicUpcoming", "topicShipping", "topicOther"] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];

/** Tiempo mínimo para llenar el formulario: menos que esto es un bot. */
export const MIN_FILL_MS = 3000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type ContactField = "name" | "email" | "phone" | "subject" | "message";

export interface ContactInput {
  name: string;
  email: string;
  phone: string | null;
  topic: ContactTopic;
  subject: string;
  message: string;
  locale: "es" | "en";
}

export type ContactValidation =
  | { ok: true; value: ContactInput }
  | { ok: false; bot: true }
  | { ok: false; bot: false; fields: ContactField[] };

const oneLine = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

function topicSubject(topic: ContactTopic, locale: "es" | "en"): string {
  const messages = (locale === "en" ? enMessages : esMessages) as {
    contactPage?: { form?: Partial<Record<ContactTopic, string>> };
  };
  return messages.contactPage?.form?.[topic] ?? topic;
}

/** Valida el cuerpo que manda el navegador. */
export function validateContactBody(body: Record<string, unknown>): ContactValidation {
  // Trampa para bots: campo oculto lleno o formulario enviado demasiado rápido
  if (typeof body.website === "string" && body.website.trim() !== "") return { ok: false, bot: true };
  const elapsed = Number(body.elapsedMs);
  if (!Number.isFinite(elapsed) || elapsed < MIN_FILL_MS) return { ok: false, bot: true };

  const locale = body.locale === "en" ? "en" : "es";
  const name = oneLine(body.name);
  const email = oneLine(body.email).toLowerCase();
  const phone = oneLine(body.phone);
  const message = typeof body.message === "string" ? body.message.replace(/\r\n?/g, "\n").trim() : "";
  const topic = (CONTACT_TOPICS as readonly string[]).includes(body.topic as string)
    ? (body.topic as ContactTopic)
    : "topicOther";
  const subject = topicSubject(topic, locale);

  const fields: ContactField[] = [];
  if (name.length < CONTACT_LIMITS.name.min || name.length > CONTACT_LIMITS.name.max) fields.push("name");
  if (email.length < CONTACT_LIMITS.email.min || email.length > CONTACT_LIMITS.email.max || !EMAIL_RE.test(email)) {
    fields.push("email");
  }
  if (phone.length > CONTACT_LIMITS.phone.max) fields.push("phone");
  if (subject.length < CONTACT_LIMITS.subject.min || subject.length > CONTACT_LIMITS.subject.max) fields.push("subject");
  if (message.length < CONTACT_LIMITS.message.min || message.length > CONTACT_LIMITS.message.max) fields.push("message");
  if (fields.length > 0) return { ok: false, bot: false, fields };

  return { ok: true, value: { name, email, phone: phone || null, topic, subject, message, locale } };
}

/**
 * Nombre para el saludo del correo de confirmación. El correo llega a la
 * dirección que escribió quien llenó el formulario (puede ser de otra
 * persona): si el nombre parece un enlace o un correo, se omite para que el
 * formulario no sirva para mandar enlaces desde el dominio de la tienda.
 */
export function greetingName(name: string): string {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 60);
  if (/(https?:|www\.|:\/\/|@|<|>|\.[a-z]{2,}(\/|\b))/i.test(clean)) return "";
  return clean;
}
