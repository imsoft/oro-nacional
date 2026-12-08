import { Column, Heading, Hr, Link, Row, Section, Text } from 'react-email';
import * as React from 'react';
import { EmailLayout, emailColors } from './components/email-layout';
import type { SiteContactInfo } from '../src/lib/site-contact-settings';
import type { BroquelEmailLine, BroquelEmailVariant } from './broquel-order-email';

// Aviso interno (siempre en español) de un pedido del catálogo de broqueles.

export interface BroquelOrderAdminEmailProps {
  /** Datos de contacto vigentes para el pie (Configuración) */
  contact?: SiteContactInfo;
  variant: BroquelEmailVariant;
  orderNumber: string;
  method: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  /** wa.me del cliente con un mensaje listo */
  customerWhatsAppHref: string | null;
  address: string;
  notes: string | null;
  lines: BroquelEmailLine[];
  totalPairs: number | null;
  discountPercent: number;
  shipping: number;
  shippingPending: boolean;
  /** Envío exprés elegido en el pago */
  shippingExpress?: boolean;
  total: number;
  months: number | null;
  payUrl: string | null;
  bankMissing: boolean;
  pdfUrl: string;
}

const heading: Record<BroquelEmailVariant, string> = {
  paid: 'Pedido pagado con tarjeta',
  transfer: 'Nuevo pedido por transferencia',
  link: 'Solicitud de link de pago',
};

const todo: Record<BroquelEmailVariant, string> = {
  paid: 'El pago ya se recibió en Stripe. Prepara el envío y cambia el estado del pedido en el panel.',
  transfer:
    'Pendiente de pago. Cuando llegue el comprobante y veas el depósito, cambia el pedido a «Procesando» en el panel: queda marcado como pagado y el cliente recibe el aviso.',
  link: 'Confirma el pedido con el cliente por WhatsApp y mándale el link de pago (abajo). El pedido se marca como pagado solo cuando Stripe confirma el cobro.',
};

export const BroquelOrderAdminEmail = (p: BroquelOrderAdminEmailProps) => {
  const money = (n: number) =>
    new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);
  return (
    <EmailLayout contact={p.contact} preview={`${heading[p.variant]} ${p.orderNumber}`} locale="es">
      <Heading style={h1}>
        {heading[p.variant]} · {p.orderNumber}
      </Heading>
      <Section style={section}>
        <Text style={text}>{todo[p.variant]}</Text>
        {p.bankMissing && (
          <Text style={alert}>
            Faltan los datos bancarios en la configuración de la tienda. Envía al cliente banco, beneficiario y CLABE por
            WhatsApp o correo, y captúralos en el panel para los siguientes pedidos.
          </Text>
        )}
        {p.payUrl && (
          <Text style={text}>
            Link de pago{p.months ? ` a ${p.months} meses con intereses` : ' (un solo pago)'}:{' '}
            <Link href={p.payUrl} style={link}>
              {p.payUrl}
            </Link>
          </Text>
        )}
      </Section>

      <Hr style={hr} />
      <Section style={section}>
        <Text style={label}>Cliente</Text>
        <Text style={text}>{p.customerName}</Text>
        <Text style={text}>{p.customerEmail}</Text>
        <Text style={text}>
          {p.customerPhone}
          {p.customerWhatsAppHref && (
            <>
              {' · '}
              <Link href={p.customerWhatsAppHref} style={link}>
                Abrir WhatsApp
              </Link>
            </>
          )}
        </Text>
        <Text style={label}>Envío a</Text>
        <Text style={text}>{p.address}</Text>
        <Text style={label}>Método de pago</Text>
        <Text style={text}>{p.method}</Text>
        {p.notes && (
          <>
            <Text style={label}>Notas del cliente</Text>
            <Text style={text}>{p.notes}</Text>
          </>
        )}
      </Section>

      <Hr style={hr} />
      <Section style={section}>
        <Heading style={h2}>
          Pedido{p.totalPairs ? ` · ${p.totalPairs} pares` : ''}
          {p.discountPercent ? ` · descuento ${p.discountPercent} %` : ''}
        </Heading>
        {p.lines.map((l, i) => (
          <Row key={i} style={lineRow}>
            <Column style={{ width: '70%' }}>
              <Text style={lineName}>{l.name}</Text>
              <Text style={lineDetail}>{l.detail}</Text>
            </Column>
            <Column style={{ width: '30%' }}>
              <Text style={lineAmount}>{money(l.subtotal)}</Text>
            </Column>
          </Row>
        ))}
        <Text style={text}>Envío {p.shippingExpress ? 'exprés' : 'estándar'}: {p.shippingPending ? 'Por confirmar (no se cobró; acuérdalo con el cliente)' : p.shipping > 0 ? money(p.shipping) : 'Gratis'}</Text>
        <Text style={total}>Total: {money(p.total)}</Text>
        <Text style={text}>
          <Link href={p.pdfUrl} style={link}>
            PDF del pedido
          </Link>
        </Text>
      </Section>
    </EmailLayout>
  );
};

export default BroquelOrderAdminEmail;

const h1 = { color: emailColors.text, fontSize: '22px', fontWeight: '600', lineHeight: '1.3', padding: '0 48px', margin: '28px 0 12px' };
const h2 = { color: emailColors.text, fontSize: '17px', fontWeight: '600', margin: '0 0 10px' };
const section = { padding: '0 48px', margin: '14px 0' };
const text = { color: emailColors.text, fontSize: '15px', lineHeight: '1.5', margin: '0 0 6px' };
const label = { color: emailColors.muted, fontSize: '13px', fontWeight: '600', margin: '10px 0 2px' };
const alert = { color: '#7A2E0E', backgroundColor: '#FEF3E2', border: '1px solid #F5C98B', borderRadius: '6px', padding: '10px 12px', fontSize: '14px', lineHeight: '1.5', margin: '8px 0' };
const hr = { borderColor: emailColors.border, margin: '24px 48px', width: 'auto' };
const lineRow = { borderBottom: `1px solid ${emailColors.border}` };
const lineName = { color: emailColors.text, fontSize: '14px', fontWeight: '600', margin: '8px 0 0' };
const lineDetail = { color: emailColors.muted, fontSize: '13px', margin: '0 0 8px' };
const lineAmount = { color: emailColors.text, fontSize: '14px', textAlign: 'right' as const, margin: '8px 0' };
const total = { color: emailColors.goldDark, fontSize: '18px', fontWeight: '600', margin: '10px 0 6px' };
const link = { color: emailColors.goldDark, textDecoration: 'underline', wordBreak: 'break-all' as const };
