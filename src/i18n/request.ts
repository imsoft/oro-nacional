import { getRequestConfig } from 'next-intl/server';
import { routing } from './routing';
import { applyOverrides, markMessages, type Messages } from '@/lib/site-content/messages';
import { getDraftTexts, getPublishedTexts, isEditMode } from '@/lib/site-content/server';
import { getCachedDiscountTiers } from '@/lib/broquel-catalog/discount-tiers-cache';
import { fillDiscountTokens } from '@/lib/broquel-catalog/discount-text';
import { getCachedPackageSizes } from '@/lib/broquel-catalog/package-sizes-cache';

export default getRequestConfig(async ({ requestLocale }) => {
  // This typically corresponds to the `[locale]` segment
  let locale = await requestLocale;

  // Ensure that a valid locale is used
  if (!locale || !routing.locales.includes(locale as 'es' | 'en')) {
    locale = routing.defaultLocale;
  }
  const siteLocale = locale as 'es' | 'en';

  const base = (await import(`../../messages/${locale}.json`)).default as Messages;
  // Escala de descuento y tamaños de paquete vigentes para las marcas [[…]] de los textos
  const [tiers, packageSizes] = await Promise.all([getCachedDiscountTiers(), getCachedPackageSizes()]);

  // Textos editados desde «Editar en la página» (migración 063). Lo publicado
  // va encima de messages/*.json para todos; en el modo edición (solo admin)
  // se usan los borradores y cada texto lleva marcas invisibles con su clave
  // para que el editor sepa qué texto es cuál (ver src/lib/site-content).
  if (await isEditMode()) {
    return {
      locale,
      messages: markMessages(
        fillDiscountTokens(applyOverrides(base, await getDraftTexts(siteLocale)), tiers, siteLocale, packageSizes)
      ),
    };
  }

  return {
    locale,
    messages: fillDiscountTokens(applyOverrides(base, await getPublishedTexts(siteLocale)), tiers, siteLocale, packageSizes),
  };
});
