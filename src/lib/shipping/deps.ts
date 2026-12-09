// Dependencias reales de las acciones de envío (correo y existencias), las
// mismas que usa /api/admin/orders/status. SOLO servidor.
import { sendOrderStatusEmail } from "@/lib/email/resend";
import { applyBroquelOrderStock } from "@/lib/orders/stock";
import type { ShippingDeps } from "./order-actions";

export function shippingDeps(): ShippingDeps {
  return {
    status: {
      sendStatusEmail: sendOrderStatusEmail,
      applyStock: applyBroquelOrderStock,
      placeholderEmail: process.env.RESEND_ADMIN_EMAIL || "hola@oronacional.com",
    },
  };
}
