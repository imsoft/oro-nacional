import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import {
  findUsages,
  getAsset,
  isMissingMediaLibrary,
  listAssets,
  MEDIA_MIGRATION_MSG,
  publicUrlOf,
  registerAsset,
  ASSET_COLUMNS,
  rowToAsset,
  verifyUpload,
} from "@/lib/media/server";
import { MEDIA_BUCKET, type MediaAsset, type MediaAssetKind } from "@/lib/media/library";

export const dynamic = "force-dynamic";

/** Biblioteca: GET ?kind=image|video&q=texto&limit=200 */
export async function GET(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const params = new URL(request.url).searchParams;
  const kindParam = params.get("kind");
  const kind: MediaAssetKind | null = kindParam === "image" || kindParam === "video" ? kindParam : null;
  const list = await listAssets(guard.admin, {
    kind,
    q: params.get("q") ?? "",
    limit: Number(params.get("limit")) || 200,
  });
  return NextResponse.json(list);
}

/**
 * Registra un archivo recién subido con URL firmada (/api/admin/media/sign).
 * Revisa en Storage que exista, su tipo y su tamaño; si no cumple, lo borra.
 * Body: { path, allow?, name?, altEs?, altEn?, width?, height?, duration? }
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin, user } = guard;
  const body = await request.json().catch(() => null);
  const path = typeof body?.path === "string" ? body.path : "";
  const allow = (Array.isArray(body?.allow) ? body.allow : ["image", "video"]).filter(
    (k: unknown): k is MediaAssetKind => k === "image" || k === "video"
  );
  const checked = await verifyUpload(admin, path, allow.length ? allow : ["image", "video"]);
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });

  const reg = await registerAsset(admin, user.id, {
    path,
    kind: checked.kind,
    mime: checked.mime,
    size: checked.size,
    width: body?.width,
    height: body?.height,
    duration: body?.duration,
    altEs: body?.altEs,
    altEn: body?.altEn,
    name: body?.name,
  });
  const asset = reg.id ? await getAsset(admin, reg.id) : null;
  return NextResponse.json({ success: true, url: publicUrlOf(admin, MEDIA_BUCKET, path), asset, registered: reg.registered });
}

/** Cambia el texto alternativo: { id, altEs, altEn } */
export async function PATCH(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;
  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Archivo no válido" }, { status: 400 });
  const altEs = typeof body?.altEs === "string" ? body.altEs.trim().slice(0, 300) : "";
  const altEn = typeof body?.altEn === "string" ? body.altEn.trim().slice(0, 300) : "";
  const current = await getAsset(admin, id);
  if (!current) return NextResponse.json({ error: "El archivo no existe" }, { status: 404 });
  if (current.kind === "image" && !altEs) {
    return NextResponse.json({ error: "Escribe el texto alternativo en español." }, { status: 422 });
  }
  const { data, error } = await admin
    .from("media_assets")
    .update({ alt_es: altEs || null, alt_en: altEn || null, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select(ASSET_COLUMNS)
    .maybeSingle();
  if (error || !data) {
    const missing = isMissingMediaLibrary(error);
    return NextResponse.json({ error: missing ? MEDIA_MIGRATION_MSG : "No se pudo guardar" }, { status: missing ? 503 : 500 });
  }
  return NextResponse.json({ success: true, asset: rowToAsset(admin, data as Parameters<typeof rowToAsset>[1]) satisfies MediaAsset });
}

/**
 * Borra un archivo de la biblioteca y de Storage: DELETE ?id=. Si está en
 * uso (páginas, referencias, productos, blog, catálogo) responde 409 con la
 * lista y no borra nada.
 */
export async function DELETE(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const { admin } = guard;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const asset = await getAsset(admin, id);
  if (!asset) return NextResponse.json({ error: "El archivo no existe o falta la migración 069" }, { status: 404 });

  const usages = await findUsages(admin, asset.url, asset.path);
  if (usages.length > 0) {
    return NextResponse.json({ error: "El archivo está en uso: quítalo de ahí antes de borrarlo.", usages }, { status: 409 });
  }
  const { error: storageError } = await admin.storage.from(asset.bucket).remove([asset.path]);
  if (storageError) {
    console.error("[media] borrar de Storage:", storageError);
    return NextResponse.json({ error: "No se pudo borrar el archivo" }, { status: 500 });
  }
  const { error } = await admin.from("media_assets").delete().eq("id", asset.id);
  if (error) {
    console.error("[media] borrar fila:", error);
    return NextResponse.json({ error: "Se borró el archivo pero no su registro" }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
