// Pedido con tarjeta que se creó pero aún no se paga (sessionStorage).
// Si el cliente regresa a /checkout y vuelve a confirmar, el servidor cancela
// este pedido para no dejar dos abiertos; al pagarse, la página del pedido
// vacía el carrito y borra la marca.

export const PENDING_CARD_ORDER_KEY = "on-pending-card-order";

export interface PendingCardOrder {
  orderId: string;
  token: string;
}
