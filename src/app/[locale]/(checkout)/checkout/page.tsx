import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { PayView } from "@/components/pay/pay-view";
import { getBroquelCatalog } from "@/lib/broquel-catalog/server";
import { toCheckoutCatalog } from "@/lib/broquel-catalog/order";
import { getBankDetails, getShippingSettings, getStoreShipping } from "@/lib/orders/broquel";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabase as anonClient } from "@/lib/supabase/client";
import { isStripeConfigured } from "@/lib/stripe/config";
import { getShippingMode } from "@/lib/shipping/server";
import { toSiteLocale } from "@/lib/seo";

// Precios al momento: el total que se ve aquí es el que cobra /api/pedidos
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "payPage.meta" });
  // noindex: lo pone el layout de /checkout
  return { title: `${t("title")} | Oro Nacional` };
}

/** Pago del catálogo de broqueles (Pago.dc.html). */
export default async function CheckoutPage() {
  const admin = createAdminClient();
  const [catalog, shipping, bank, shippingMode] = await Promise.all([
    getBroquelCatalog(),
    admin ? getStoreShipping(admin) : getShippingSettings(anonClient),
    admin ? getBankDetails(admin) : Promise.resolve(null),
    // «envia» solo con la migración 074, el modo elegido en el panel y ENVIA_API_TOKEN
    getShippingMode(admin),
  ]);

  return (
    <>
      <Navbar />
      <PayView
        catalog={toCheckoutCatalog(catalog)}
        pricesAvailable={catalog.pricesAvailable}
        shipping={shipping}
        bank={bank}
        cardEnabled={isStripeConfigured()}
        shippingMode={shippingMode}
      />
      <Footer />
    </>
  );
}
