"use client";

import React, { createContext, useContext, useState, useEffect } from 'react';
import { useLocale } from 'next-intl';
import { getStoreSettings } from '@/lib/supabase/settings';

export type Currency = 'MXN' | 'USD';

interface CurrencyContextType {
  currency: Currency;
  setCurrency: (currency: Currency) => void;
  exchangeRate: number;
  setExchangeRate: (rate: number) => void;
  convertPrice: (priceMXN: number, priceUSD?: number | null) => number;
  formatPrice: (price: number) => string;
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined);

const CURRENCY_STORAGE_KEY = 'oro-nacional-currency';
const DEFAULT_EXCHANGE_RATE = 18.00; // 18 MXN = 1 USD (valor por defecto)

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const locale = useLocale() as 'es' | 'en';
  // Determinar moneda basada en el idioma: español → MXN, inglés → USD
  const defaultCurrency: Currency = locale === 'es' ? 'MXN' : 'USD';
  
  const [currency, setCurrencyState] = useState<Currency>(defaultCurrency);
  const [exchangeRate, setExchangeRateState] = useState<number>(DEFAULT_EXCHANGE_RATE);
  // Idioma con el que se sincronizó la moneda por última vez
  const [syncedLocale, setSyncedLocale] = useState(locale);

  // Sincronizar moneda con el idioma cuando cambia: Español → MXN, Inglés → USD.
  // Se ajusta durante el render (patrón de React para estado que depende de props),
  // no en un efecto. No se guarda en localStorage: es automático según el idioma.
  if (syncedLocale !== locale) {
    setSyncedLocale(locale);
    setCurrencyState(defaultCurrency);
  }

  // Cargar tasa de cambio desde store_settings
  useEffect(() => {
    const loadExchangeRate = async () => {
      try {
        const settings = await getStoreSettings();
        if (settings?.exchange_rate) {
          setExchangeRateState(settings.exchange_rate);
        }
      } catch (error) {
        console.error('Error loading exchange rate:', error);
      }
    };
    loadExchangeRate();
  }, []);

  // Función para establecer moneda (aunque ahora es automático según idioma)
  // Se mantiene para compatibilidad pero la moneda se sincroniza con el idioma
  const setCurrency = (newCurrency: Currency) => {
    // La moneda se establece automáticamente según el idioma
    // Esta función se mantiene por compatibilidad pero no tiene efecto
    // ya que la moneda se vuelve a sincronizar cuando cambia el locale
    setCurrencyState(newCurrency);
  };

  // Convertir precio según la moneda seleccionada
  // exchangeRate ahora es MXN por USD (ej: 18 significa 18 MXN = 1 USD)
  const convertPrice = (priceMXN: number, priceUSD?: number | null): number => {
    if (currency === 'USD') {
      // Si hay precio USD fijo, usarlo; si no, convertir desde MXN
      // Conversión: precio_mxn / tasa_mxn (ej: 180 MXN / 18 = 10 USD)
      return priceUSD ?? (exchangeRate > 0 ? priceMXN / exchangeRate : priceMXN);
    }
    // Si es MXN, devolver el precio MXN directamente
    return priceMXN;
  };

  // Formatear precio según la moneda
  const formatPrice = (price: number): string => {
    if (currency === 'USD') {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(price);
    }
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(price);
  };

  return (
    <CurrencyContext.Provider
      value={{
        currency,
        setCurrency,
        exchangeRate,
        setExchangeRate: setExchangeRateState,
        convertPrice,
        formatPrice,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const context = useContext(CurrencyContext);
  if (context === undefined) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return context;
}

