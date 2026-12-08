import { Button, Heading, Hr, Section, Text } from 'react-email';
import * as React from 'react';
import { EmailLayout, emailButton, emailColors } from './components/email-layout';
import type { SiteContactInfo } from '../src/lib/site-contact-settings';

// Link de pago enviado desde el panel (Link de pago › «Correo»). Los links se
// generan en pesos o dólares para clientes de la tienda en México: el correo
// va en español. A meses siempre es «meses con intereses».

export interface PaymentLinkEmailProps {
  /** Datos de contacto vigentes para el pie (Configuración) */
  contact?: SiteContactInfo;
  orderNumber: string;
  /** Nombre del cliente; vacío si el link se generó sin datos */
  customerName: string | null;
  concept: string;
  /** Total que paga el cliente, ya con formato («$1,234.00 MXN») */
  totalText: string;
  url: string;
  /** Fecha y hora de vencimiento con formato; null si no vence */
  expiresText: string | null;
  /** Plazo fijo del link a meses con intereses */
  months: number | null;
  /** Pago mensual con formato */
  monthlyText: string | null;
}

export const PaymentLinkEmail = ({
  contact,
  orderNumber,
  customerName,
  concept,
  totalText,
  url,
  expiresText,
  months,
  monthlyText,
}: PaymentLinkEmailProps) => {
  const preview = `Tu link de pago de Oro Nacional por ${totalText}`;
  return (
    <EmailLayout
      contact={contact}
      preview={preview}
      locale="es"
      notice="Este es un correo automático. Si tienes dudas, responde por WhatsApp o escríbenos."
    >
      <Heading style={h1}>Tu link de pago</Heading>
      <Section style={section}>
        <Text style={text}>{customerName ? `Hola ${customerName},` : 'Hola,'}</Text>
        <Text style={text}>
          Te compartimos el link para pagar tu compra en Oro Nacional con tarjeta, de forma segura con Stripe.
        </Text>
      </Section>

      <Section style={box}>
        <Text style={label}>Concepto</Text>
        <Text style={value}>{concept}</Text>
        <Hr style={hr} />
        <Text style={label}>Total a pagar</Text>
        <Text style={total}>{totalText}</Text>
        {months && (
          <Text style={small}>
            A {months} meses con intereses{monthlyText ? `: ${months} pagos de ${monthlyText}` : ''}. El plazo ya
            está fijo en el link y solo se aceptan tarjetas de crédito de bancos mexicanos.
          </Text>
        )}
        <Text style={small}>Referencia: {orderNumber}</Text>
      </Section>

      <Section style={buttonSection}>
        <Button style={emailButton} href={url}>
          Pagar ahora
        </Button>
      </Section>

      <Section style={section}>
        {expiresText && <Text style={small}>El link vence el {expiresText}. Si vence, pídenos uno nuevo.</Text>}
        <Text style={small}>Si el botón no funciona, copia este enlace en tu navegador:</Text>
        <Text style={link}>{url}</Text>
      </Section>
    </EmailLayout>
  );
};

export default PaymentLinkEmail;

const section = { padding: '0 48px', margin: '12px 0' };
const h1 = {
  color: emailColors.text,
  fontSize: '24px',
  fontWeight: '600',
  lineHeight: '1.25',
  margin: '16px 0 20px',
  padding: '0 48px',
};
const text = { color: emailColors.text, fontSize: '16px', lineHeight: '1.5', margin: '0 0 12px' };
const box = {
  margin: '8px 48px 16px',
  padding: '16px 20px',
  backgroundColor: emailColors.panel,
  border: `1px solid ${emailColors.border}`,
  borderRadius: '8px',
};
const label = { color: emailColors.muted, fontSize: '13px', fontWeight: '600', margin: '0 0 4px' };
const value = { color: emailColors.text, fontSize: '16px', margin: '0 0 8px' };
const total = { color: emailColors.text, fontSize: '22px', fontWeight: '700', margin: '0 0 8px' };
const small = { color: emailColors.body, fontSize: '14px', lineHeight: '1.5', margin: '0 0 8px' };
const link = { color: emailColors.muted, fontSize: '12px', lineHeight: '1.4', margin: '0', wordBreak: 'break-all' as const };
const hr = { borderColor: emailColors.border, margin: '8px 0 12px', width: 'auto' };
const buttonSection = { textAlign: 'center' as const, padding: '8px 48px 16px' };
