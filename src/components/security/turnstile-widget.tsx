"use client";

// Widget de Cloudflare Turnstile (opcional). Solo se muestra, y su script de
// challenges.cloudflare.com solo se carga, si existe
// NEXT_PUBLIC_TURNSTILE_SITE_KEY y el componente está en la página
// (contacto, Avísame y el paso final del pedido). El servidor lo verifica con
// src/lib/security/turnstile.ts.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "next-intl";

export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
export const TURNSTILE_ENABLED = TURNSTILE_SITE_KEY !== "";

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile")));
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("turnstile"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/** Estado del token para un formulario. `reset()` tras cada envío (los tokens son de un solo uso). */
export function useTurnstile() {
  const [token, setToken] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const reset = useCallback(() => {
    setToken(null);
    setResetSignal((n) => n + 1);
  }, []);
  return {
    enabled: TURNSTILE_ENABLED,
    token,
    /** ¿Falta resolver el reto antes de enviar? */
    missing: TURNSTILE_ENABLED && !token,
    reset,
    widgetProps: { onToken: setToken, resetSignal },
  };
}

export function TurnstileWidget({
  onToken,
  resetSignal = 0,
  className,
}: {
  onToken: (token: string | null) => void;
  resetSignal?: number;
  className?: string;
}) {
  const locale = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!TURNSTILE_ENABLED || !ref.current) return;
    let cancelled = false;
    const el = ref.current;
    loadTurnstile()
      .then((api) => {
        if (cancelled || widgetId.current) return;
        widgetId.current = api.render(el, {
          sitekey: TURNSTILE_SITE_KEY,
          language: locale === "en" ? "en" : "es",
          theme: "light",
          callback: (token: string) => onTokenRef.current(token),
          "expired-callback": () => onTokenRef.current(null),
          "error-callback": () => onTokenRef.current(null),
        });
      })
      .catch(() => onTokenRef.current(null));
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [locale]);

  useEffect(() => {
    if (resetSignal > 0 && widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
  }, [resetSignal]);

  if (!TURNSTILE_ENABLED) return null;
  return <div ref={ref} className={className} style={{ minHeight: 65 }} />;
}
