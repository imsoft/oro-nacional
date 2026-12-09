// =============================================
// Types para el Sistema de Pedidos/Órdenes
// =============================================

export type OrderStatus = 'Pendiente' | 'Procesando' | 'Enviado' | 'Entregado' | 'Cancelado';
// 'Transferencia' y 'Link de pago': checkout de broqueles (migración 062)
export type PaymentMethod = 'Tarjeta' | 'Transferencia' | 'Link de pago';
export type PaymentStatus = 'Pendiente' | 'Pagado' | 'Fallido' | 'Reembolsado';

// Tipo para un item del pedido
export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  product_slug: string | null;
  product_sku: string | null;
  product_image: string | null;
  quantity: number;
  unit_price: number;
  // Precio unitario en la moneda cobrada (ver Order.currency)
  unit_price_charged?: number | null;
  size: string | null;
  material: string | null;
  subtotal: number;
  created_at: string;
  // Checkout de broqueles (migración 062)
  line_kind?: 'producto' | 'modelo' | 'paquete' | 'descuento' | 'financiamiento';
  model_code?: string | null;
  package_pairs?: number | null;
}

// Tipo para un pedido completo
export interface Order {
  id: string;
  order_number: string;
  user_id: string | null;

  // Información del cliente
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  // WhatsApp capturado en el checkout
  customer_whatsapp?: string | null;

  // Dirección de envío
  shipping_address: string;
  shipping_city: string;
  shipping_state: string;
  shipping_zip_code: string;
  shipping_country: string;

  // Información del pedido
  subtotal: number;
  shipping_cost: number;
  tax: number;
  total: number;

  // Moneda cobrada al cliente (subtotal/total siempre están en MXN)
  currency?: 'MXN' | 'USD';
  total_charged?: number | null;
  exchange_rate?: number | null;
  confirmation_sent_at?: string | null;

  // Estado
  status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;

  // Notas
  customer_notes: string | null;
  admin_notes: string | null;

  // Stripe
  stripe_payment_intent_id: string | null;

  // Enlaces de pago (ver src/lib/payment-links/server.ts)
  source?: 'web' | 'payment_link';
  stripe_checkout_session_id?: string | null;
  payment_link_url?: string | null;
  payment_link_description?: string | null;
  payment_link_expires_at?: string | null;
  installments_plan?: number | null;
  base_amount?: number | null;

  // Checkout de broqueles (migración 062)
  order_kind?: 'productos' | 'broquel';
  discount_percent?: number | null;
  discount_amount?: number | null;
  custom_pack?: number | null;
  total_pairs?: number | null;
  access_token?: string | null;
  shipping_pending?: boolean | null;
  locale?: 'es' | 'en' | null;

  // Reglas de la tienda (migración 064). Ausentes si no se ha corrido.
  shipping_method?: 'estandar' | 'express' | null;
  tracking_number?: string | null;
  shipping_carrier?: string | null;
  stock_applied_at?: string | null;

  // Envíos con Envia.com (migración 074). Ausentes si no se ha corrido.
  envia_carrier?: string | null;
  envia_service?: string | null;
  envia_quoted_cost?: number | null;
  shipping_charged?: number | null;
  envia_shipment_id?: string | null;
  envia_label_url?: string | null;
  envia_track_url?: string | null;
  envia_label_cost?: number | null;
  envia_label_created_at?: string | null;
  envia_package?: { weightKg: number; lengthCm: number; widthCm: number; heightCm: number } | null;
  pickup_confirmation?: string | null;
  pickup_date?: string | null;
  tracking_status?: string | null;
  tracking_events?: Array<{ date: string | null; event: string; description: string | null; location: string | null }> | null;
  tracking_updated_at?: string | null;

  // Timestamps
  created_at: string;
  updated_at: string;
  shipped_at: string | null;
  delivered_at: string | null;
  deleted_at: string | null;

  // Relación con items (opcional)
  items?: OrderItem[];
}

// Tipo para listar pedidos (versión resumida)
export interface OrderListItem {
  id: string;
  order_number: string;
  customer_name: string;
  customer_email: string;
  total: number;
  status: OrderStatus;
  payment_status: PaymentStatus;
  // Forma de pago (Tarjeta; la etapa 2 del rediseño agrega transferencia) y origen
  payment_method?: string | null;
  source?: 'web' | 'payment_link' | null;
  currency?: 'MXN' | 'USD' | null;
  total_charged?: number | null;
  total_pairs?: number | null;
  created_at: string;
  items_count?: number;
}

// Tipo para actualizar el estado de un pedido
export interface UpdateOrderStatusData {
  status?: OrderStatus;
  payment_status?: PaymentStatus;
  admin_notes?: string;
  shipped_at?: string;
  delivered_at?: string;
}

// Tipo para las estadísticas del dashboard admin
export interface OrderStats {
  total_orders: number;
  pending_orders: number;
  processing_orders: number;
  shipped_orders: number;
  delivered_orders: number;
  cancelled_orders: number;
  total_revenue: number;
  average_order_value: number;
}
