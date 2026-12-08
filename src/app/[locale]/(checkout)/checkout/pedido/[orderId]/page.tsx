import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Navbar from "@/components/shared/navbar";
import Footer from "@/components/shared/footer";
import { OrderView } from "@/components/pay/order-view";
import { toSiteLocale } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const locale = toSiteLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "payPage.meta" });
  // Página privada (el layout de /checkout ya pone noindex); sin Referer hacia afuera con el token
  return { title: `${t("orderTitle")} | Oro Nacional`, referrer: "no-referrer" };
}

/** Confirmación y pago de un pedido del catálogo (enlace con token secreto). */
export default async function OrderPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  return (
    <>
      <Navbar />
      <OrderView orderId={orderId} />
      <Footer />
    </>
  );
}
