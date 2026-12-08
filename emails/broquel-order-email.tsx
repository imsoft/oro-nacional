import { Button, Column, Heading, Hr, Row, Section, Text } from 'react-email';
import * as React from 'react';
import { EmailLayout, emailButton, emailColors } from './components/email-layout';
import type { SiteContactInfo } from '../src/lib/site-contact-settings';

// Correo al cliente de un pedido del catálogo de broqueles (etapa 2).
// variant: 'paid' (tarjeta cobrada), 'transfer' (pendiente de transferencia),
// 'link' (solicitud de link de pago).

export type BroquelEmailVariant = 'paid' | 'transfer' | 'link';

export interface BroquelEmailLine {
  name: string;
  /** '3 pares', '1 paquete' ... */
  detail: string;
  subtotal: number;
}

export interface BroquelEmailBank {
  bankName: string | null;
  holder: string | null;
  clabe: string | null;
  accountNumber: string | null;
}

export interface BroquelOrderEmailProps {
  /** Datos de contacto vigentes para el pie (Configuración) */
  contact?: SiteContactInfo;
  variant: BroquelEmailVariant;
  locale: 'es' | 'en';
  orderNumber: string;
  customerName: string;
  lines: BroquelEmailLine[];
  shipping: number;
  /** Envío por confirmar (no incluido en el total) */
  shippingPending: boolean;
  /** Envío exprés elegido en el pago */
  shippingExpress?: boolean;
  total: number;
  months: number | null;
  monthly: number | null;
  bank: BroquelEmailBank | null;
  /** Link de pago (variant link) */
  payUrl: string | null;
  pageUrl: string;
  pdfUrl: string;
  address: string;
  whatsappDisplay: string;
}

const tr = {
  es: {
    preview: {
      paid: 'Recibimos tu pago. Tu pedido está confirmado.',
      transfer: 'Tu pedido está apartado. Estos son los datos para tu transferencia.',
      link: 'Recibimos tu solicitud de link de pago.',
    },
    title: {
      paid: 'Pedido confirmado',
      transfer: 'Pedido recibido: pendiente de transferencia',
      link: 'Solicitud de link de pago recibida',
    },
    hello: 'Hola',
    intro: {
      paid: 'Recibimos tu pago con tarjeta. Preparamos tu pedido y te avisaremos por correo cuando salga a paquetería.',
      transfer: 'Recibimos tu pedido. Para confirmarlo, haz tu transferencia con los datos de abajo y envíanos el comprobante por WhatsApp.',
      link: 'Recibimos tu solicitud. Un asesor revisará tu pedido y te contactará por WhatsApp. Ya puedes pagar con tarjeta desde el link de abajo.',
    },
    order: 'Número de pedido',
    summary: 'Resumen',
    shipping: 'Envío',
    shippingStd: 'Envío estándar',
    shippingExp: 'Envío exprés',
    free: 'Gratis',
    shipPending: 'Por confirmar por WhatsApp',
    total: 'Total',
    monthly: (m: number, v: string) => `${m} pagos mensuales de ${v} (meses con intereses)`,
    bankTitle: 'Datos para transferencia',
    bank: 'Banco',
    holder: 'Beneficiario',
    clabe: 'CLABE',
    account: 'Cuenta',
    reference: 'Referencia',
    bankMissing: 'En breve te enviaremos los datos bancarios por correo o WhatsApp.',
    sendReceipt: (w: string) => `Envía tu comprobante por WhatsApp al ${w} indicando tu número de pedido.`,
    pay: 'Pagar ahora',
    payNote: (m: number | null) =>
      m ? `El link es para pagar a ${m} meses con intereses con tarjeta de crédito participante. Vence en 7 días.` : 'Pago con tarjeta de crédito o débito.',
    shipTo: 'Envío a',
    view: 'Ver mi pedido',
    pdf: 'Descargar resumen en PDF',
    notice: 'Este es un correo automático. Si tienes dudas, escríbenos por WhatsApp.',
  },
  en: {
    preview: {
      paid: 'We received your payment. Your order is confirmed.',
      transfer: 'Your order is reserved. Here are the details for your bank transfer.',
      link: 'We received your payment link request.',
    },
    title: {
      paid: 'Order confirmed',
      transfer: 'Order received: awaiting bank transfer',
      link: 'Payment link request received',
    },
    hello: 'Hi',
    intro: {
      paid: 'We received your card payment. We are preparing your order and will email you when it ships.',
      transfer: 'We received your order. To confirm it, make your transfer with the details below and send us the receipt by WhatsApp.',
      link: 'We received your request. An advisor will review your order and contact you by WhatsApp. You can already pay by card with the link below.',
    },
    order: 'Order number',
    summary: 'Summary',
    shipping: 'Shipping',
    shippingStd: 'Standard shipping',
    shippingExp: 'Express shipping',
    free: 'Free',
    shipPending: 'To be confirmed by WhatsApp',
    total: 'Total',
    monthly: (m: number, v: string) => `${m} monthly payments of ${v} (installments with interest)`,
    bankTitle: 'Bank transfer details',
    bank: 'Bank',
    holder: 'Account holder',
    clabe: 'CLABE',
    account: 'Account',
    reference: 'Reference',
    bankMissing: 'We will send you the bank details by email or WhatsApp shortly.',
    sendReceipt: (w: string) => `Send your receipt by WhatsApp to ${w} with your order number.`,
    pay: 'Pay now',
    payNote: (m: number | null) =>
      m ? `This link is for ${m} monthly installments with interest on a participating credit card. It expires in 7 days.` : 'Pay by credit or debit card.',
    shipTo: 'Ship to',
    view: 'View my order',
    pdf: 'Download PDF summary',
    notice: 'This is an automatic email. If you have questions, message us on WhatsApp.',
  },
};

export const BroquelOrderEmail = (p: BroquelOrderEmailProps) => {
  const t = tr[p.locale];
  const money = (n: number) =>
    new Intl.NumberFormat(p.locale === 'en' ? 'en-US' : 'es-MX', { style: 'currency', currency: 'MXN' }).format(n) +
    (p.locale === 'en' ? ' MXN' : '');

  return (
    <EmailLayout contact={p.contact} preview={t.preview[p.variant]} locale={p.locale} notice={t.notice}>
      <Heading style={h1}>{t.title[p.variant]}</Heading>
      <Section style={section}>
        <Text style={text}>
          {t.hello} {p.customerName},
        </Text>
        <Text style={text}>{t.intro[p.variant]}</Text>
      </Section>

      <Section style={section}>
        <Text style={label}>{t.order}</Text>
        <Text style={orderNo}>{p.orderNumber}</Text>
      </Section>

      {p.variant === 'transfer' && (
        <Section style={box}>
          <Text style={boxTitle}>{t.bankTitle}</Text>
          {p.bank ? (
            <>
              {p.bank.bankName && <Text style={kv}>{t.bank}: <strong>{p.bank.bankName}</strong></Text>}
              {p.bank.holder && <Text style={kv}>{t.holder}: <strong>{p.bank.holder}</strong></Text>}
              {p.bank.clabe && <Text style={kv}>{t.clabe}: <strong>{p.bank.clabe}</strong></Text>}
              {p.bank.accountNumber && <Text style={kv}>{t.account}: <strong>{p.bank.accountNumber}</strong></Text>}
              <Text style={kv}>{t.reference}: <strong>{p.orderNumber}</strong></Text>
              <Text style={kv}>{t.total}: <strong>{money(p.total)}</strong></Text>
            </>
          ) : (
            <Text style={kv}>{t.bankMissing}</Text>
          )}
          <Text style={note}>{t.sendReceipt(p.whatsappDisplay)}</Text>
        </Section>
      )}

      {p.variant === 'link' && p.payUrl && (
        <Section style={{ ...section, textAlign: 'center' as const }}>
          <Button href={p.payUrl} style={emailButton}>
            {t.pay}
          </Button>
          <Text style={note}>{t.payNote(p.months)}</Text>
        </Section>
      )}

      <Hr style={hr} />

      <Section style={section}>
        <Heading style={h2}>{t.summary}</Heading>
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
        <Row style={lineRow}>
          <Column style={{ width: '70%' }}>
            <Text style={lineName}>{p.shippingExpress ? t.shippingExp : t.shippingStd}</Text>
          </Column>
          <Column style={{ width: '30%' }}>
            <Text style={lineAmount}>{p.shippingPending ? t.shipPending : p.shipping > 0 ? money(p.shipping) : t.free}</Text>
          </Column>
        </Row>
        <Row>
          <Column style={{ width: '50%' }}>
            <Text style={totalLabel}>{t.total}</Text>
          </Column>
          <Column style={{ width: '50%' }}>
            <Text style={totalValue}>{money(p.total)}</Text>
          </Column>
        </Row>
        {p.months && p.monthly ? <Text style={note}>{t.monthly(p.months, money(p.monthly))}</Text> : null}
      </Section>

      <Section style={section}>
        <Text style={label}>{t.shipTo}</Text>
        <Text style={text}>{p.address}</Text>
      </Section>

      <Section style={{ ...section, textAlign: 'center' as const }}>
        <Button href={p.pageUrl} style={secondaryButton}>
          {t.view}
        </Button>
        <Text style={{ ...note, marginTop: '14px' }}>
          <a href={p.pdfUrl} style={link}>
            {t.pdf}
          </a>
        </Text>
      </Section>
    </EmailLayout>
  );
};

export default BroquelOrderEmail;

const h1 = { color: emailColors.text, fontSize: '24px', fontWeight: '600', lineHeight: '1.25', padding: '0 48px', margin: '30px 0 16px' };
const h2 = { color: emailColors.text, fontSize: '18px', fontWeight: '600', margin: '0 0 12px' };
const section = { padding: '0 48px', margin: '16px 0' };
const text = { color: emailColors.text, fontSize: '16px', lineHeight: '1.5', margin: '0 0 8px' };
const label = { color: emailColors.muted, fontSize: '14px', fontWeight: '600', margin: '0 0 4px' };
const orderNo = { color: emailColors.goldDark, fontSize: '20px', fontWeight: '600', margin: '0' };
const box = { margin: '16px 48px', padding: '16px 20px', backgroundColor: '#FBF8EE', border: '1px solid #E3D6B2', borderRadius: '8px' };
const boxTitle = { color: emailColors.text, fontSize: '16px', fontWeight: '600', margin: '0 0 8px' };
const kv = { color: emailColors.text, fontSize: '15px', lineHeight: '1.5', margin: '0 0 4px' };
const note = { color: emailColors.muted, fontSize: '13px', lineHeight: '1.5', margin: '8px 0 0' };
const hr = { borderColor: emailColors.border, margin: '28px 48px', width: 'auto' };
const lineRow = { borderBottom: `1px solid ${emailColors.border}` };
const lineName = { color: emailColors.text, fontSize: '14px', fontWeight: '600', margin: '8px 0 0' };
const lineDetail = { color: emailColors.muted, fontSize: '13px', margin: '0 0 8px' };
const lineAmount = { color: emailColors.text, fontSize: '14px', textAlign: 'right' as const, margin: '8px 0' };
const totalLabel = { color: emailColors.text, fontSize: '18px', fontWeight: '600', margin: '12px 0 0' };
const totalValue = { color: emailColors.goldDark, fontSize: '18px', fontWeight: '600', textAlign: 'right' as const, margin: '12px 0 0' };
const link = { color: emailColors.goldDark, textDecoration: 'underline' };
const secondaryButton = { ...emailButton, backgroundColor: '#ffffff', border: `1px solid ${emailColors.gold}` };
