import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import { listAdminClients } from "@/lib/admin/clients";

export const dynamic = "force-dynamic";

/** Clientes por propósito (Próximos modelos, pedidos y Contacto). Solo administradores. */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  try {
    const result = await listAdminClients(guard.admin, process.env.RESEND_ADMIN_EMAIL || "hola@oronacional.com");
    return NextResponse.json(result);
  } catch (error) {
    console.error("[admin/clients]", error);
    return NextResponse.json({ error: "No se pudieron leer los clientes" }, { status: 500 });
  }
}
