// PDF con el resumen de un pedido de broqueles (pdf-lib, sin navegador).
// SOLO servidor: lee las fotos de public/rediseno (incluidas en la función de
// Vercel con outputFileTracingIncludes en next.config.ts).

import { readFile } from 'fs/promises';
import path from 'path';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import type { BankDetails, BroquelOrder } from './broquel';
import { INSTALLMENT_PLANS, getFinancedTotal } from '@/lib/payment-links/installments';
import { DEFAULT_SITE_CONTACT, type SiteContactInfo } from '@/lib/site-contact-settings';

const GOLD = rgb(0x7e / 255, 0x66 / 255, 0x37 / 255);
const INK = rgb(0x1b / 255, 0x15 / 255, 0x15 / 255);
const MUTED = rgb(0x6f / 255, 0x67 / 255, 0x5e / 255);
const LINE = rgb(0xe7 / 255, 0xe2 / 255, 0xd8 / 255);
const PANEL = rgb(0xfb / 255, 0xf8 / 255, 0xee / 255);

const A4: [number, number] = [595.28, 841.89];
const M = 44; // margen

/** Textos con el contacto vigente (Configuración, migración 066). */
function makeTexts(SITE_CONTACT: SiteContactInfo) {
  return {
  es: {
    title: 'Resumen de pedido',
    order: 'Pedido',
    date: 'Fecha',
    customer: 'Cliente',
    shipTo: 'Envío a',
    code: 'Clave',
    item: 'Concepto',
    qty: 'Cantidad',
    amount: 'Importe',
    pairs: (n: number) => `${n} ${n === 1 ? 'par' : 'pares'}`,
    packages: (n: number) => `${n} ${n === 1 ? 'paquete' : 'paquetes'}`,
    shipping: 'Envío',
    shippingStd: 'Envío estándar',
    shippingExp: 'Envío exprés',
    tracking: (carrier: string, n: string) => `Guía ${carrier}: ${n}`,
    free: 'Gratis',
    shipPending: 'Por confirmar',
    total: 'Total',
    totalPairs: (n: number) => `Total de pares: ${n}`,
    method: 'Método de pago',
    methods: { Tarjeta: 'Tarjeta de crédito o débito', Transferencia: 'Transferencia bancaria', 'Link de pago': 'Link de pago' } as Record<string, string>,
    status: 'Estado del pago',
    paid: 'Pagado',
    pending: 'Pendiente',
    howToPay: 'Instrucciones de pago',
    bank: 'Banco',
    holder: 'Beneficiario',
    clabe: 'CLABE',
    account: 'Cuenta',
    reference: 'Referencia',
    bankMissing: 'Te enviaremos los datos bancarios por correo o WhatsApp.',
    sendReceipt: `Envía tu comprobante por WhatsApp al ${SITE_CONTACT.phoneIntlDisplay} con tu número de pedido.`,
    cardPaid: 'Pago con tarjeta recibido. Gracias por tu compra.',
    cardPending: 'Pago con tarjeta pendiente. Puedes completarlo desde la página de tu pedido.',
    link: (url: string) => `Paga con tarjeta desde este link: ${url}`,
    months: (m: number, v: string) => `${m} pagos mensuales de ${v} (meses con intereses, tarjeta de crédito participante).`,
    linkNote: 'Un asesor te contactará por WhatsApp para confirmar tu pedido.',
    currency: 'Precios en pesos mexicanos (MXN), IVA incluido.',
    quoteInsurance: 'Seguro de envío',
    quoteTitle: 'Cotización',
    quoteInfo: 'Condiciones',
    quoteDaily: 'Precios del día: pueden cambiar con la cotización del oro y las tarifas de la paquetería.',
    quoteShipping: 'El envío se confirma al hacer el pedido, según el código postal de entrega.',
    quoteMonths: (m: number, v: string, total: string) => `${m} meses con intereses: ${m} pagos de ${v} (total ${total}).`,
  },
  en: {
    title: 'Order summary',
    order: 'Order',
    date: 'Date',
    customer: 'Customer',
    shipTo: 'Ship to',
    code: 'Code',
    item: 'Item',
    qty: 'Quantity',
    amount: 'Amount',
    pairs: (n: number) => `${n} ${n === 1 ? 'pair' : 'pairs'}`,
    packages: (n: number) => `${n} ${n === 1 ? 'package' : 'packages'}`,
    shipping: 'Shipping',
    shippingStd: 'Standard shipping',
    shippingExp: 'Express shipping',
    tracking: (carrier: string, n: string) => `${carrier} tracking: ${n}`,
    free: 'Free',
    shipPending: 'To be confirmed',
    total: 'Total',
    totalPairs: (n: number) => `Total pairs: ${n}`,
    method: 'Payment method',
    methods: { Tarjeta: 'Credit or debit card', Transferencia: 'Bank transfer', 'Link de pago': 'Payment link' } as Record<string, string>,
    status: 'Payment status',
    paid: 'Paid',
    pending: 'Pending',
    howToPay: 'Payment instructions',
    bank: 'Bank',
    holder: 'Account holder',
    clabe: 'CLABE',
    account: 'Account',
    reference: 'Reference',
    bankMissing: 'We will send you the bank details by email or WhatsApp.',
    sendReceipt: `Send your receipt by WhatsApp to ${SITE_CONTACT.phoneIntlDisplay} with your order number.`,
    cardPaid: 'Card payment received. Thank you for your purchase.',
    cardPending: 'Card payment pending. You can complete it from your order page.',
    link: (url: string) => `Pay by card with this link: ${url}`,
    months: (m: number, v: string) => `${m} monthly payments of ${v} (installments with interest, participating credit card).`,
    linkNote: 'An advisor will contact you by WhatsApp to confirm your order.',
    currency: 'Prices in Mexican pesos (MXN), VAT included.',
    quoteInsurance: 'Shipping insurance',
    quoteTitle: 'Quote',
    quoteInfo: 'Terms',
    quoteDaily: "Today's prices: they may change with the gold price and carrier rates.",
    quoteShipping: 'Shipping is confirmed when you place the order, based on the delivery ZIP code.',
    quoteMonths: (m: number, v: string, total: string) => `${m} monthly payments of ${v}, with interest (total ${total}).`,
  },
};
}


// Las fuentes estándar del PDF usan WinAnsi: se cambian los caracteres que no tiene
const WINANSI_EXTRA = '–—‘’“”•€…';
function safe(text: string): string {
  return Array.from(text)
    .map((ch) => {
      const c = ch.charCodeAt(0);
      if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WINANSI_EXTRA.includes(ch)) return ch;
      if (ch === '−') return '-';
      return '-';
    })
    .join('');
}

const money = (n: number) =>
  (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Lee una imagen de public/ (solo rutas /rediseno/... .jpg o .png). */
async function loadPublicImage(doc: PDFDocument, cache: Map<string, PDFImage | null>, src: string | null) {
  if (!src || !/^\/rediseno\/[A-Za-z0-9/_.-]+\.(jpe?g|png)$/i.test(src) || src.includes('..')) return null;
  if (cache.has(src)) return cache.get(src) ?? null;
  let img: PDFImage | null = null;
  try {
    const bytes = await readFile(path.join(process.cwd(), 'public', src));
    img = /\.png$/i.test(src) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch {
    img = null;
  }
  cache.set(src, img);
  return img;
}

/** Parte un texto en renglones que quepan en `width`. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = safe(text).split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= width) {
      line = next;
    } else {
      if (line) lines.push(line);
      // Palabra más larga que el renglón (p. ej. un link): se corta
      let rest = w;
      while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut--;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function buildBroquelOrderPdf(
  order: BroquelOrder,
  bank: BankDetails | null,
  payUrl: string | null,
  contact: SiteContactInfo = DEFAULT_SITE_CONTACT,
  /** quote: cotización del panel (sin número de pedido ni instrucciones de pago) */
  opts: { quote?: boolean; /** Parte del envío que es el seguro (MXN) */ insurance?: number } = {}
): Promise<Uint8Array> {
  const locale = order.locale === 'en' ? 'en' : 'es';
  const t = makeTexts(contact)[locale];
  const doc = await PDFDocument.create();
  const isQuote = opts.quote === true;
  doc.setTitle(safe(isQuote ? `${t.quoteTitle} - Oro Nacional` : `${t.title} ${order.order_number} - Oro Nacional`));
  doc.setAuthor('Oro Nacional');
  doc.setCreator('oronacional.com');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const images = new Map<string, PDFImage | null>();

  let page: PDFPage = doc.addPage(A4);
  let y = A4[1] - M;
  const width = A4[0] - 2 * M;

  const text = (s: string, x: number, yy: number, size = 10, f: PDFFont = font, color = INK) =>
    page.drawText(safe(s), { x, y: yy, size, font: f, color });
  const rightText = (s: string, xRight: number, yy: number, size = 10, f: PDFFont = font, color = INK) => {
    const v = safe(s);
    page.drawText(v, { x: xRight - f.widthOfTextAtSize(v, size), y: yy, size, font: f, color });
  };
  const newPageIfNeeded = (need: number) => {
    if (y - need < M + 30) {
      page = doc.addPage(A4);
      y = A4[1] - M;
    }
  };

  // ---------- Encabezado ----------
  const logo = await loadPublicImage(doc, images, '/rediseno/logo-oro-nacional-10k.png');
  if (logo) {
    const h = 54;
    const w = (logo.width / logo.height) * h;
    page.drawImage(logo, { x: M, y: y - h, width: w, height: h });
  } else {
    text('Oro Nacional', M, y - 24, 20, bold, GOLD);
  }
  rightText(isQuote ? t.quoteTitle : t.title, A4[0] - M, y - 16, 16, bold);
  if (!isQuote) rightText(`${t.order} ${order.order_number}`, A4[0] - M, y - 34, 11, bold, GOLD);
  const date = new Date(order.created_at).toLocaleDateString(locale === 'en' ? 'en-US' : 'es-MX', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'America/Mexico_City',
  });
  rightText(`${t.date}: ${date}`, A4[0] - M, y - 50, 9, font, MUTED);
  y -= 70;
  page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 1.2, color: GOLD });
  y -= 22;

  // ---------- Cliente y envío ----------
  const colW = width / 2 - 10;
  if (!isQuote || order.customer_name) text(t.customer.toUpperCase(), M, y, 8, bold, GOLD);
  text(t.shipTo.toUpperCase(), M + width / 2 + 10, y, 8, bold, GOLD);
  y -= 14;
  const left = [order.customer_name, order.customer_email, order.customer_phone];
  const right = isQuote
    ? order.shipping_zip_code
      ? [
          ...(order.shipping_address ? wrap(order.shipping_address, font, 10, colW) : []),
          `C. P. ${order.shipping_zip_code}`,
          `${order.shipping_method === 'express' ? t.shippingExp : t.shippingStd}${order.shipping_carrier ? ` · ${order.shipping_carrier}` : ''}`,
        ]
      : [t.shipPending]
    : [
    ...wrap(order.shipping_address, font, 10, colW),
    `${order.shipping_city}, ${order.shipping_state}`,
    `C. P. ${order.shipping_zip_code}`,
    order.shipping_method === 'express' ? t.shippingExp : t.shippingStd,
    ...(order.tracking_number ? [t.tracking(order.shipping_carrier || 'DHL', order.tracking_number)] : []),
  ];
  const rows = Math.max(left.length, right.length);
  for (let i = 0; i < rows; i++) {
    if (left[i]) text(wrap(left[i], font, 10, colW)[0] ?? '', M, y, 10);
    if (right[i]) text(right[i], M + width / 2 + 10, y, 10);
    y -= 14;
  }
  y -= 10;

  // ---------- Líneas ----------
  const colQty = A4[0] - M - 150;
  const colAmt = A4[0] - M;
  page.drawRectangle({ x: M, y: y - 6, width, height: 20, color: PANEL });
  text(t.item, M + 8, y, 9, bold, MUTED);
  rightText(t.qty, colQty + 50, y, 9, bold, MUTED);
  rightText(t.amount, colAmt - 8, y, 9, bold, MUTED);
  y -= 24;

  for (const item of order.items ?? []) {
    const kind = item.line_kind ?? 'producto';
    const img = kind === 'modelo' || kind === 'paquete' ? await loadPublicImage(doc, images, item.product_image) : null;
    const imgH = kind === 'paquete' ? 34 : 18;
    const imgW = img ? Math.min(60, (img.width / img.height) * imgH) : 0;
    const nameX = M + 8 + (kind === 'modelo' || kind === 'paquete' ? 68 : 0);
    let name = item.product_name;
    if (locale === 'en' && kind === 'paquete' && item.package_pairs) name = `Package of ${item.package_pairs} pairs${/con caja/i.test(item.product_name) ? ' with box' : ''}`;
    if (locale === 'en' && kind === 'descuento') name = `Quantity discount (${Number(order.discount_percent ?? 0)}%)`;
    if (locale === 'en' && kind === 'financiamiento') name = `Financing cost (${order.installments_plan ?? ''} months)`;
    const nameLines = wrap(name, kind === 'modelo' ? font : bold, 10, colQty - 60 - nameX);
    const rowH = Math.max(img ? imgH + 6 : 0, nameLines.length * 13 + 6, 20) + 4;
    newPageIfNeeded(rowH + 6);

    if (img) page.drawImage(img, { x: M + 8, y: y - imgH + 9, width: imgW, height: imgH });
    nameLines.forEach((l, i) => text(l, nameX, y - i * 13, 10, kind === 'modelo' ? font : bold, kind === 'descuento' ? GOLD : INK));
    const qty =
      kind === 'modelo' ? t.pairs(item.quantity) : kind === 'paquete' ? t.packages(item.quantity) : '';
    if (qty) rightText(qty, colQty + 50, y, 10, font, MUTED);
    rightText(money(Number(item.subtotal)), colAmt - 8, y, 10, kind === 'descuento' ? bold : font, kind === 'descuento' ? GOLD : INK);
    y -= rowH;
    page.drawLine({ start: { x: M, y: y + 13 }, end: { x: A4[0] - M, y: y + 13 }, thickness: 0.5, color: LINE });
  }

  // ---------- Totales ----------
  newPageIfNeeded(80);
  y -= 8;
  if (order.total_pairs) text(t.totalPairs(order.total_pairs), M + 8, y, 10, font, MUTED);
  const shipping = Number(order.shipping_cost ?? 0);
  const insurance = opts.insurance ?? 0;
  rightText(order.shipping_method === 'express' ? t.shippingExp : t.shippingStd, colQty + 50, y, 10, font, MUTED);
  rightText(order.shipping_pending ? t.shipPending : shipping > 0 ? money(shipping - insurance) : t.free, colAmt - 8, y, 10);
  if (insurance > 0) {
    y -= 15;
    rightText(t.quoteInsurance, colQty + 50, y, 10, font, MUTED);
    rightText(money(insurance), colAmt - 8, y, 10);
  }
  y -= 22;
  const total = Number(order.total_charged ?? order.total);
  const totalText = `${money(total)} MXN`;
  rightText(totalText, colAmt - 8, y, 14, bold, GOLD);
  rightText(t.total, colAmt - 8 - bold.widthOfTextAtSize(totalText, 14) - 18, y, 14, bold);
  y -= 16;
  text(t.currency, M + 8, y, 8, font, MUTED);
  y -= 26;

  // ---------- Pago ----------
  const paid = order.payment_status === 'Pagado';
  const info: string[] = [];
  if (isQuote) {
    if (order.shipping_pending) {
      info.push(t.quoteShipping);
    } else {
      for (const plan of INSTALLMENT_PLANS) {
        const f = getFinancedTotal(total, plan.months);
        if (f?.meetsMinimum) info.push(t.quoteMonths(plan.months, money(f.monthly), money(f.total)));
      }
    }
    info.push(t.quoteDaily);
  } else {
    info.push(`${t.method}: ${t.methods[order.payment_method] ?? order.payment_method}`);
    info.push(`${t.status}: ${paid ? t.paid : t.pending}`);
  }
  if (isQuote) {
    // Sin instrucciones de pago: todavía no hay pedido
  } else if (!paid) {
    if (order.payment_method === 'Transferencia') {
      if (bank) {
        if (bank.bankName) info.push(`${t.bank}: ${bank.bankName}`);
        if (bank.holder) info.push(`${t.holder}: ${bank.holder}`);
        if (bank.clabe) info.push(`${t.clabe}: ${bank.clabe}`);
        if (bank.accountNumber) info.push(`${t.account}: ${bank.accountNumber}`);
        info.push(`${t.reference}: ${order.order_number}`);
      } else {
        info.push(t.bankMissing);
      }
      info.push(t.sendReceipt);
    } else if (order.payment_method === 'Link de pago') {
      if (payUrl) info.push(t.link(payUrl));
      if (order.installments_plan) info.push(t.months(order.installments_plan, money(total / order.installments_plan)));
      info.push(t.linkNote);
    } else {
      info.push(t.cardPending);
    }
  } else if (order.payment_method === 'Tarjeta' || order.payment_method === 'Link de pago') {
    info.push(t.cardPaid);
  }
  const infoLines = info.flatMap((l) => wrap(l, font, 10, width - 32));
  const boxH = 30 + infoLines.length * 14;
  newPageIfNeeded(boxH + 10);
  page.drawRectangle({ x: M, y: y - boxH + 12, width, height: boxH, color: PANEL, borderColor: rgb(0xe3 / 255, 0xd6 / 255, 0xb2 / 255), borderWidth: 1 });
  text((isQuote ? t.quoteInfo : t.howToPay).toUpperCase(), M + 16, y - 6, 8, bold, GOLD);
  let yy = y - 24;
  for (const l of infoLines) {
    text(l, M + 16, yy, 10);
    yy -= 14;
  }

  // ---------- Pie en cada página ----------
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const footer = safe(
      `Oro Nacional · ${contact.streetAddress}, ${contact.city}, ${contact.state} · WhatsApp ${contact.phoneIntlDisplay} · ${contact.website}`
    );
    const size = 7.5;
    const fw = font.widthOfTextAtSize(footer, size);
    p.drawText(footer, { x: Math.max(M, (A4[0] - fw) / 2), y: 24, size, font, color: MUTED });
    if (pages.length > 1) {
      const n = `${i + 1}/${pages.length}`;
      p.drawText(n, { x: A4[0] - M - font.widthOfTextAtSize(n, size), y: 24, size, font, color: MUTED });
    }
  });

  return doc.save();
}
