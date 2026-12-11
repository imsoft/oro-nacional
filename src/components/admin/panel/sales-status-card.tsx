"use client";

// Configuración › «Ventas en línea» (migración 075). Con la pausa activa los
// clientes ven «Sin existencia» y no pueden hacer pedidos; los administradores
// sí, para probar.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { adminFetch, errorText } from "@/lib/admin/client";
import { Pill, Switch } from "./ui";

type Status = { has075: boolean; paused: boolean };

export function SalesStatusCard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    adminFetch<Status>("/api/admin/sales-status")
      .then(setStatus)
      .catch(() => setStatus({ has075: false, paused: false }));
  }, []);

  const toggle = async (paused: boolean) => {
    setSaving(true);
    try {
      const next = await adminFetch<Status>("/api/admin/sales-status", {
        method: "POST",
        body: JSON.stringify({ paused }),
      });
      setStatus(next);
      toast.success(paused ? "Ventas en pausa: los clientes ven «Sin existencia»" : "Ventas abiertas de nuevo");
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
          Ventas en línea
          {status && status.has075 && (
            <Pill tone={status.paused ? "warn" : "ok"}>{status.paused ? "En pausa" : "Abiertas"}</Pill>
          )}
        </h2>
        {status?.has075 && (
          <label style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 600, fontSize: 14 }}>
            Pausar ventas
            <Switch
              checked={status.paused}
              onChange={toggle}
              label="Pausar ventas en línea"
              disabled={saving}
            />
          </label>
        )}
      </div>
      {!status ? (
        <p className="sub">Cargando…</p>
      ) : !status.has075 ? (
        <p className="sub">Falta correr la migración 075 en el SQL Editor de Supabase para poder pausar las ventas.</p>
      ) : (
        <p className="sub">
          En pausa, el sitio muestra «Sin existencia» en el catálogo y los paquetes, avisa en la barra de arriba y no
          deja enviar pedidos. Tú y los demás administradores sí pueden comprar, para probar. Los links de pago que creas
          a mano siguen funcionando.
        </p>
      )}
    </div>
  );
}
