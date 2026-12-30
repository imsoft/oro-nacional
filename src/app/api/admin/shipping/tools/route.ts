import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin/server";
import {
  ENVIA_WEBHOOK_TYPE_ID,
  createWebhook,
  listWebhooks,
  lookupZip,
  rateAll,
} from "@/lib/shipping/envia";
import { chargedPrice, eligibleRates, insuredRates, isExpressRate, pickOptions } from "@/lib/shipping/quote";
import { enviaErrorText, getShippingConfig, MISSING_074, quoteDestination } from "@/lib/shipping/server";
import { insuresShipments, normalizeShippingConfig, originComplete, packageWeight, zoneForZip } from "@/lib/shipping/settings";
import { webhookUrl } from "@/lib/shipping/webhook-url";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Herramientas de Configuración › Envíos (solo administradores):
 * - zip: valida un C. P. con geocodes de Envia (estado, ciudad, colonias).
 * - test: «Probar cotización» con la configuración del formulario (sin guardar).
 * - webhook: «Registrar webhook en Envia» (crea el webhook y guarda su secreto
 *   en admin_private_settings; el secreto no se manda al navegador si se guardó).
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request);
  if (!guard.ok) return guard.response;
  const body = await request.json().catch(() => null);
  const action = typeof body?.action === "string" ? body.action : "";

  try {
    if (action === "zip") {
      const zip = typeof body.zip === "string" ? body.zip.replace(/\D/g, "") : "";
      if (!/^\d{5}$/.test(zip)) return NextResponse.json({ error: "El C. P. tiene 5 dígitos" }, { status: 400 });
      const info = await lookupZip(zip);
      if (!info) return NextResponse.json({ error: "Envia no reconoce ese C. P." }, { status: 404 });
      return NextResponse.json(info);
    }

    if (action === "test") {
      const config = normalizeShippingConfig(body.config);
      if (!originComplete(config.origin)) {
        return NextResponse.json({ error: "Completa el origen (calle, número, colonia, ciudad, estado y C. P.)" }, { status: 400 });
      }
      const zip = typeof body.zip === "string" ? body.zip.replace(/\D/g, "") : "";
      const info = /^\d{5}$/.test(zip) ? await lookupZip(zip) : null;
      if (!info) return NextResponse.json({ error: "C. P. de destino no válido" }, { status: 400 });
      const pieces = Math.min(500, Math.max(1, Math.round(Number(body.pieces) || 10)));
      const merchandise = Math.min(1_000_000, Math.max(1, Number(body.merchandise) || 2000));
      const weight = packageWeight(config.pkg, pieces);
      const insuredAmount = insuresShipments(config) ? Math.round(merchandise) : null;
      // Por zona el cliente paga su tarifa, no la de la paquetería
      const zone = config.mode === "zonas" ? zoneForZip(config.zones, zip) : null;
      const { rates, errors } = await rateAll(
        {
          origin: config.origin,
          destination: quoteDestination(info),
          pkg: {
            weightKg: weight,
            lengthCm: config.pkg.lengthCm,
            widthCm: config.pkg.widthCm,
            heightCm: config.pkg.heightCm,
            declaredValue: merchandise,
            insuredAmount,
          },
        },
        config.carriers
      );
      // Con seguro, solo cuentan los servicios que lo incluyen (igual que el checkout)
      const usable = insuresShipments(config) ? insuredRates(rates) : rates;
      const eligible = new Set(eligibleRates(usable, config));
      const picked = pickOptions(usable, config);
      return NextResponse.json({
        destination: `${info.city}, ${info.stateName}`,
        weight,
        merchandise,
        insuredAmount,
        zonePrice: zone?.price ?? null,
        rates: rates.map((r) => ({
          carrier: r.carrierName,
          service: r.service,
          serviceName: r.serviceName,
          cost: r.totalPrice,
          insurance: r.insuranceCost,
          price: zone ? zone.price : chargedPrice(r.totalPrice, config),
          days: r.days,
          estimate: r.deliveryEstimate,
          branch: r.branch,
          express: isExpressRate(r),
          eligible: eligible.has(r),
          picked: r === picked.estandar ? "estandar" : r === picked.express ? "express" : null,
        })),
        errors: errors.map((e) => `${e.carrier}: ${e.message}`),
      });
    }

    if (action === "webhook") {
      const state = await getShippingConfig(guard.admin);
      if (!state.has074) return NextResponse.json({ error: MISSING_074 }, { status: 409 });
      const url = webhookUrl();
      if (!url.startsWith("https://")) {
        return NextResponse.json({ error: "El sitio debe tener una URL https (NEXT_PUBLIC_SITE_URL)" }, { status: 400 });
      }
      let hooks = await listWebhooks();
      let created = false;
      if (!hooks.some((h) => h.url === url)) {
        await createWebhook(url, ENVIA_WEBHOOK_TYPE_ID);
        created = true;
        hooks = await listWebhooks();
      }
      const hook = hooks.find((h) => h.url === url) ?? null;
      const secret = hook?.authToken ?? null;

      let secretStored = false;
      if (secret) {
        const { error } = await guard.admin
          .from("admin_private_settings")
          .update({ envia_webhook_secret: secret, updated_at: new Date().toISOString(), updated_by: guard.user.id })
          .eq("id", true);
        secretStored = !error;
        if (error) console.error("[admin/shipping] guardar secreto del webhook:", error.message);
      }
      await guard.admin
        .from("shipping_settings")
        .update({ webhook_url: url, webhook_registered_at: new Date().toISOString() })
        .eq("id", true);

      return NextResponse.json({
        url,
        created,
        secretStored,
        // Solo si no se pudo guardar: se muestra UNA vez para ponerlo en Vercel
        ...(secret && !secretStored ? { secretOnce: secret } : {}),
        secretMissing: !secret,
      });
    }
  } catch (error) {
    return NextResponse.json({ error: enviaErrorText(error) }, { status: 502 });
  }
  return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
}
