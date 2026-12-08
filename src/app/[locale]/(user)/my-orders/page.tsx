"use client";

import { useEffect, useState } from "react";
import { useRouter, Link } from "@/i18n/routing";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { Package, Loader2, Eye } from "lucide-react";
import { AccountHead, AccountPage } from "@/components/account/account-parts";
import { useAuthStore } from "@/stores/auth-store";
import { getUserOrders } from "@/lib/supabase/orders";
import { dateLocale } from "@/lib/seo";
import { trackingUrl } from "@/lib/orders/tracking";
import type { Order, OrderStatus } from "@/types/order";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const MyOrdersPage = () => {
  const t = useTranslations("profile.orders");
  const tProfile = useTranslations("profile");
  const tDone = useTranslations("payPage.done");
  const locale = useLocale();
  const router = useRouter();
  const { isAuthenticated, hasCheckedSession, user } = useAuthStore();
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Esperar a que se verifique la sesión antes de redirigir o consultar
    if (!hasCheckedSession) return;

    const loadOrders = async () => {
      setIsLoading(true);
      const data = await getUserOrders();
      setOrders(data);
      setIsLoading(false);
    };

    if (!isAuthenticated) {
      router.push("/login");
    } else {
      loadOrders();
    }
  }, [hasCheckedSession, isAuthenticated, router]);

  // El estado se guarda en español en la base; aquí solo se traduce
  const statusLabel = (status: OrderStatus) =>
    t.has(`statuses.${status}`) ? t(`statuses.${status}`) : status;
  const statusBadge = (status: OrderStatus) => (
    <span className={`acc-badge s-${String(status).toLowerCase()}`}>{statusLabel(status)}</span>
  );

  // Montos en la moneda que se cobró (los pedidos en USD guardan total_charged)
  const formatMoney = (amount: number, currency: "MXN" | "USD") =>
    `$${Number(amount).toLocaleString(currency === "USD" ? "en-US" : "es-MX", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} ${currency}`;

  const orderCurrency = (order: Order) =>
    order.currency === "USD" && order.total_charged != null ? "USD" : "MXN";

  const orderTotal = (order: Order) =>
    orderCurrency(order) === "USD" ? Number(order.total_charged) : Number(order.total);

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString(dateLocale(locale), {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  };

  if (hasCheckedSession && !isAuthenticated) {
    return null;
  }

  return (
    <AccountPage width="wide">
      <AccountHead
        back={{ href: "/", label: t("backHome") }}
        eyebrow={tProfile("eyebrow")}
        title={t("title")}
        lead={user?.name ? t("welcome", { name: user.name }) : undefined}
      />

      {!hasCheckedSession || isLoading ? (
        <div className="acc-loading" role="status">
          <Loader2 size={36} className="animate-spin" aria-hidden="true" />
          <p>{t("loading")}</p>
        </div>
      ) : orders.length === 0 ? (
        <div className="acc-empty">
          <div className="acc-icon">
            <Package size={28} aria-hidden="true" />
          </div>
          <h2>{t("emptyTitle")}</h2>
          <p>{t("emptyText")}</p>
          <Link href="/catalog" className="btn btn-gold">
            {t("goCatalog")}
          </Link>
        </div>
      ) : (
        <div className="acc-orders">
          {orders.map((order) => (
            <article key={order.id} className="acc-order">
              <div className="acc-order-top">
                <div>
                  <h2>
                    {t("order", { number: order.order_number })}
                    {statusBadge(order.status)}
                  </h2>
                  <p className="acc-muted">{t("placedOn", { date: formatDate(order.created_at) })}</p>
                </div>
                <div className="acc-total">
                  <p className="acc-muted">{t("total")}</p>
                  <strong>{formatMoney(orderTotal(order), orderCurrency(order))}</strong>
                </div>
              </div>

              <p className="acc-items-t">{t("items", { count: order.items?.length || 0 })}</p>
              <div className="acc-items">
                {order.items?.slice(0, 3).map((item) => (
                  <div key={item.id} className="acc-item">
                    <div className="acc-thumb">
                      {item.product_image ? (
                        <Image src={item.product_image} alt={item.product_name} fill sizes="64px" style={{ objectFit: "cover" }} />
                      ) : (
                        t("noImage")
                      )}
                    </div>
                    <div className="acc-item-b">
                      <p className="acc-item-n">{item.product_name}</p>
                      <p className="acc-muted">{t("quantity", { count: item.quantity })}</p>
                    </div>
                  </div>
                ))}
              </div>
              {order.items && order.items.length > 3 && (
                <p className="acc-muted acc-more">
                  {t("more", { count: order.items.length - 3 })}
                </p>
              )}

              <div className="acc-actions">
                <Dialog>
                  <DialogTrigger asChild>
                    <button type="button" className="btn btn-ghost">
                      <Eye size={16} aria-hidden="true" />
                      {t("details")}
                    </button>
                  </DialogTrigger>
                  <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto rounded-none border-t-[3px] border-t-[#C5AB78]">
                    <DialogHeader>
                      <DialogTitle>{t("detailsTitle", { number: order.order_number })}</DialogTitle>
                      <DialogDescription>{t("detailsDesc")}</DialogDescription>
                    </DialogHeader>

                    <div className="space-y-6 mt-4">
                      {/* Estado */}
                      <div>
                        <h3 className="font-semibold text-foreground mb-2">{t("status")}</h3>
                        <span className="inline-flex border border-[#C5AB78] bg-[#F4F1EB] px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-[#5E4A22]">
                          {statusLabel(order.status)}
                        </span>
                      </div>

                      {/* Dirección de envío */}
                      <div>
                        <h3 className="font-semibold text-foreground mb-2">{t("shippingAddress")}</h3>
                        <p className="text-sm text-muted-foreground">{order.customer_name}</p>
                        <p className="text-sm text-muted-foreground">{order.shipping_address}</p>
                        <p className="text-sm text-muted-foreground">
                          {order.shipping_city}, {order.shipping_state} {order.shipping_zip_code}
                        </p>
                        {order.tracking_number && (
                          <p className="text-sm text-foreground mt-2">
                            <strong>{tDone("tracking")}:</strong> {order.shipping_carrier || "DHL"} · {order.tracking_number}
                            {trackingUrl(order.shipping_carrier, order.tracking_number) && (
                              <>
                                {" "}
                                <a
                                  href={trackingUrl(order.shipping_carrier, order.tracking_number) ?? undefined}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-semibold text-[#7E6637] underline"
                                >
                                  {tDone("trackingLink", { carrier: order.shipping_carrier || "DHL" })}
                                </a>
                              </>
                            )}
                          </p>
                        )}
                      </div>

                      {/* Productos */}
                      <div>
                        <h3 className="font-semibold text-foreground mb-2">{t("products")}</h3>
                        <div className="space-y-3">
                          {order.items?.map((item) => (
                            <div key={item.id} className="flex gap-3 pb-3 border-b border-border last:border-0">
                              <div className="relative w-20 h-20 overflow-hidden bg-[#F4F1EB] flex-shrink-0">
                                {item.product_image && (
                                  <Image
                                    src={item.product_image}
                                    alt={item.product_name}
                                    fill
                                    sizes="80px"
                                    className="object-cover"
                                  />
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="font-medium text-foreground">{item.product_name}</p>
                                <p className="text-sm text-muted-foreground">
                                  {t("quantity", { count: item.quantity })} ×{" "}
                                  {formatMoney(
                                    orderCurrency(order) === "USD" && item.unit_price_charged != null
                                      ? item.unit_price_charged
                                      : item.unit_price,
                                    orderCurrency(order)
                                  )}
                                </p>
                                <p className="text-sm font-semibold text-[#7E6637] mt-1">
                                  {formatMoney(
                                    orderCurrency(order) === "USD" && item.unit_price_charged != null
                                      ? item.unit_price_charged * item.quantity
                                      : item.subtotal,
                                    orderCurrency(order)
                                  )}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Resumen */}
                      <div className="border-t border-border pt-4">
                        <div className="space-y-2">
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">{t("subtotal")}</span>
                            <span className="text-foreground">{formatMoney(orderTotal(order), orderCurrency(order))}</span>
                          </div>
                          <div className="flex justify-between text-lg font-semibold border-t border-border pt-2">
                            <span className="text-foreground">{t("total")}</span>
                            <span className="text-[#7E6637]">{formatMoney(orderTotal(order), orderCurrency(order))}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              </div>
            </article>
          ))}
        </div>
      )}
    </AccountPage>
  );
};

export default MyOrdersPage;
