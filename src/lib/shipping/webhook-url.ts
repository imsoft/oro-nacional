// URL pública del webhook de Envia (se registra desde Configuración).
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.oronacional.com").replace(/\/+$/, "");

export function webhookUrl(site = SITE): string {
  return `${site}/api/envia/webhook`;
}
