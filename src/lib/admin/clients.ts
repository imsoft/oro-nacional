// Clientes del panel (Panel.dc.html › Clientes) — SOLO servidor.
// No son cuentas: son los datos que cada persona dejó en un formulario, con el
// propósito según dónde los dejó:
//   nuevos    «Próximos modelos» del catálogo (catalog_leads, migración 061)
//   pedido    después de comprar (orders: un registro por correo, el más reciente)
//   pregunta  Contacto (contact_messages)
// Cada fuente falla por separado: si falta una migración, las demás se ven.
import type { SupabaseClient } from "@supabase/supabase-js";

export type ClientPurpose = "nuevos" | "pedido" | "pregunta";

export interface AdminClient {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  purpose: ClientPurpose;
  /** Última vez que dejó sus datos */
  date: string;
}

export interface AdminClientsResponse {
  clients: AdminClient[];
  /** Fuentes que no se pudieron leer (p. ej. falta la migración 061) */
  missing: ClientPurpose[];
}

const LIMIT = 2000;
/** Valores provisionales de los links de pago sin datos del cliente */
const PLACEHOLDER = "Por confirmar";

const text = (v: unknown) => (typeof v === "string" && v.trim() && v.trim() !== PLACEHOLDER ? v.trim() : null);

/** Une las tres fuentes, del más reciente al más antiguo. */
export async function listAdminClients(admin: SupabaseClient, placeholderEmail: string): Promise<AdminClientsResponse> {
  const [leads, orders, messages] = await Promise.all([
    admin.from("catalog_leads").select("id, name, phone, created_at, updated_at").order("updated_at", { ascending: false }).limit(LIMIT),
    admin
      .from("orders")
      .select("id, customer_name, customer_email, customer_phone, customer_whatsapp, shipping_city, created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(LIMIT),
    admin.from("contact_messages").select("id, name, email, phone, created_at").order("created_at", { ascending: false }).limit(LIMIT),
  ]);

  const clients: AdminClient[] = [];
  const missing: ClientPurpose[] = [];

  if (leads.error) missing.push("nuevos");
  for (const l of (leads.data ?? []) as Record<string, unknown>[]) {
    clients.push({
      id: `l-${l.id}`,
      name: text(l.name) ?? "—",
      email: null,
      phone: text(l.phone),
      city: null,
      purpose: "nuevos",
      date: String(l.updated_at ?? l.created_at),
    });
  }

  if (orders.error) missing.push("pedido");
  const seenOrders = new Set<string>();
  for (const o of (orders.data ?? []) as Record<string, unknown>[]) {
    const email = text(o.customer_email)?.toLowerCase() ?? null;
    if (email && email === placeholderEmail.toLowerCase()) continue;
    const name = text(o.customer_name);
    if (!email && !name) continue;
    const key = email ?? `n:${name}`;
    if (seenOrders.has(key)) continue; // ya está el pedido más reciente
    seenOrders.add(key);
    clients.push({
      id: `o-${o.id}`,
      name: name ?? "—",
      email,
      phone: text(o.customer_whatsapp) ?? text(o.customer_phone),
      city: text(o.shipping_city),
      purpose: "pedido",
      date: String(o.created_at),
    });
  }

  if (messages.error) missing.push("pregunta");
  const seenMessages = new Set<string>();
  for (const m of (messages.data ?? []) as Record<string, unknown>[]) {
    const email = text(m.email)?.toLowerCase() ?? null;
    const key = email ?? `m:${m.id}`;
    if (seenMessages.has(key)) continue;
    seenMessages.add(key);
    clients.push({
      id: `m-${m.id}`,
      name: text(m.name) ?? "—",
      email,
      phone: text(m.phone),
      city: null,
      purpose: "pregunta",
      date: String(m.created_at),
    });
  }

  clients.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { clients, missing };
}
