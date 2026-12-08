import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { guardAdmin } from "@/lib/admin/server";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES = ["user", "admin"] as const;
type Role = (typeof ROLES)[number];

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
}

async function countAdmins(admin: SupabaseClient): Promise<number | null> {
  const { count, error } = await admin
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("role", "admin");
  if (error) {
    console.error("[admin/users] conteo de administradores:", error);
    return null;
  }
  return count ?? 0;
}

/**
 * Cambia el rol de un usuario (admin o cliente). Solo administradores.
 * Un admin no puede quitarse el rol a sí mismo y la tienda nunca se queda
 * sin administradores.
 */
export async function PATCH(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin, user } = guard;

  const body = await readBody(request);
  const userId = typeof body?.userId === "string" ? body.userId : "";
  const role = body?.role as Role;
  if (!UUID_RE.test(userId) || !ROLES.includes(role)) {
    return NextResponse.json({ error: "Datos no válidos" }, { status: 400 });
  }
  if (userId === user.id && role !== "admin") {
    return NextResponse.json({ error: "No puedes quitarte el rol de administrador a ti mismo" }, { status: 400 });
  }

  const { data: target, error: readError } = await admin
    .from("profiles")
    .select("id, role")
    .eq("id", userId)
    .maybeSingle();
  if (readError) {
    console.error("[admin/users] lectura:", readError);
    return NextResponse.json({ error: "No se pudo leer el usuario" }, { status: 500 });
  }
  if (!target) return NextResponse.json({ error: "El usuario no existe" }, { status: 404 });
  if (target.role === role) return NextResponse.json({ success: true, role });

  if (target.role === "admin" && role !== "admin") {
    const admins = await countAdmins(admin);
    if (admins == null) return NextResponse.json({ error: "No se pudo comprobar los administradores" }, { status: 500 });
    if (admins <= 1) {
      return NextResponse.json({ error: "La tienda debe tener al menos un administrador" }, { status: 409 });
    }
  }

  const { error } = await admin
    .from("profiles")
    .update({ role, updated_at: new Date().toISOString() })
    .eq("id", userId);
  if (error) {
    console.error("[admin/users] cambio de rol:", error);
    return NextResponse.json({ error: "No se pudo cambiar el rol" }, { status: 500 });
  }
  return NextResponse.json({ success: true, role });
}

/**
 * Borra la cuenta de un usuario (auth.users). Solo administradores.
 *
 * Qué pasa con sus datos (migraciones 003, 004, 005, 019, 028, 030, 063, 065):
 * - Pedidos (orders.user_id, ON DELETE SET NULL): se conservan y quedan sin
 *   usuario; el nombre, correo y dirección del pedido siguen en la fila.
 *   Además se desvinculan aquí antes de borrar, por si la llave en la base
 *   no fuera SET NULL; si el borrado falla, se vuelven a vincular.
 * - Mensajes de contacto, categorías internas y contenido del sitio
 *   (user_id / created_by / updated_by, SET NULL): se conservan.
 * - Direcciones guardadas (user_addresses, CASCADE): se borran.
 * - Perfil (profiles): se borra; las entradas del blog quedan sin autor.
 * - Favoritos y carrito viven en el navegador (zustand), no en la base.
 */
export async function DELETE(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin, user } = guard;

  const body = await readBody(request);
  const userId = typeof body?.userId === "string" ? body.userId : "";
  if (!UUID_RE.test(userId)) {
    return NextResponse.json({ error: "Datos no válidos" }, { status: 400 });
  }
  if (userId === user.id) {
    return NextResponse.json({ error: "No puedes borrar tu propia cuenta" }, { status: 400 });
  }

  const { data: authUser, error: authReadError } = await admin.auth.admin.getUserById(userId);
  const { data: profile } = await admin.from("profiles").select("id, role").eq("id", userId).maybeSingle();
  if ((authReadError || !authUser?.user) && !profile) {
    return NextResponse.json({ error: "El usuario no existe" }, { status: 404 });
  }

  if (profile?.role === "admin") {
    const admins = await countAdmins(admin);
    if (admins == null) return NextResponse.json({ error: "No se pudo comprobar los administradores" }, { status: 500 });
    if (admins <= 1) {
      return NextResponse.json({ error: "La tienda debe tener al menos un administrador" }, { status: 409 });
    }
  }

  // Los pedidos se conservan: se desvinculan antes de borrar la cuenta
  const { data: unlinked, error: unlinkError } = await admin
    .from("orders")
    .update({ user_id: null })
    .eq("user_id", userId)
    .select("id");
  if (unlinkError) {
    console.error("[admin/users] desvincular pedidos:", unlinkError);
    return NextResponse.json({ error: "No se pudieron desvincular sus pedidos; no se borró la cuenta" }, { status: 500 });
  }
  const orderIds = (unlinked ?? []).map((o: { id: string }) => o.id);

  if (authUser?.user) {
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) {
      console.error("[admin/users] borrar cuenta:", error);
      if (orderIds.length > 0) {
        const { error: relinkError } = await admin.from("orders").update({ user_id: userId }).in("id", orderIds);
        if (relinkError) console.error("[admin/users] volver a vincular pedidos:", relinkError, orderIds);
      }
      return NextResponse.json({ error: "No se pudo borrar la cuenta" }, { status: 500 });
    }
  }

  // Si el perfil no se borró en cascada (o no había usuario en auth), se quita aquí
  const { error: profileError } = await admin.from("profiles").delete().eq("id", userId);
  if (profileError) console.error("[admin/users] borrar perfil:", profileError);

  return NextResponse.json({ success: true, unlinkedOrders: orderIds.length });
}
