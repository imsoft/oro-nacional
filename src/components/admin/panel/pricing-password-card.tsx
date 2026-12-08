"use client";

// Configuración › «Contraseña de precios»: cambia la contraseña que
// desbloquea los parámetros de Precios (distinta a la de entrada al panel).
// Se comprueba y se guarda en el servidor (/api/admin/pricing-lock, hash en
// admin_private_settings de la migración 066).
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { adminFetch, errorText } from "@/lib/admin/client";
import { Pill } from "./ui";

// legacy: desbloquea el código de fábrica (no hay contraseña propia ni PRICING_UNLOCK_CODE)
type LockInfo = { has066: boolean; custom: boolean; legacy?: boolean };

export function PricingPasswordCard() {
  const [info, setInfo] = useState<LockInfo | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    adminFetch<LockInfo>("/api/admin/pricing-lock")
      .then(setInfo)
      .catch(() => setInfo({ has066: false, custom: false }));
  }, []);

  const save = async () => {
    setError(null);
    if (next.length < 6) {
      setError("La contraseña nueva debe tener al menos 6 caracteres.");
      return;
    }
    if (next !== repeat) {
      setError("La contraseña nueva no coincide en los dos campos.");
      return;
    }
    setSaving(true);
    try {
      await adminFetch("/api/admin/pricing-lock", { method: "PUT", body: JSON.stringify({ current, next }) });
      toast.success("Contraseña de precios actualizada");
      setCurrent("");
      setNext("");
      setRepeat("");
      setInfo((i) => (i ? { ...i, custom: true, legacy: false } : i));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const disabled = !info?.has066;

  return (
    <div className="card">
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <h2 style={{ margin: 0 }}>Contraseña de precios</h2>
        {info &&
          (info.has066 ? (
            <Pill tone={info.custom ? "ok" : "warn"}>{info.custom ? "Propia" : "Código inicial"}</Pill>
          ) : (
            <Pill tone="warn">Falta correr la migración 066</Pill>
          ))}
      </div>
      <p className="sub">
        Desbloquea los parámetros de Precios. Es distinta a la contraseña de entrada al panel y se comprueba en el
        servidor.
      </p>
      {info?.legacy && (
        <div className="pn-alert" role="status" style={{ marginBottom: 12 }}>
          {info.has066
            ? "Precios se desbloquea con el código de fábrica. Conviene cambiarlo por una contraseña propia aquí abajo."
            : "Precios se desbloquea con el código de fábrica. Corre la migración 066 para poner una contraseña propia, o define PRICING_UNLOCK_CODE en Vercel."}
        </div>
      )}
      <form
        className="pn-grid"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="fld">
          <label className="lbl" htmlFor="pp-cur">
            Contraseña actual
          </label>
          <input
            id="pp-cur"
            className="in"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            disabled={disabled}
          />
        </div>
        <div className="fld">
          <label className="lbl" htmlFor="pp-new">
            Contraseña nueva
          </label>
          <input
            id="pp-new"
            className="in"
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            disabled={disabled}
          />
        </div>
        <div className="fld">
          <label className="lbl" htmlFor="pp-rep">
            Repite la nueva
          </label>
          <input
            id="pp-rep"
            className="in"
            type="password"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            disabled={disabled}
          />
        </div>
        <div className="fld" style={{ justifyContent: "flex-end" }}>
          <button type="submit" className="btn btn-line" disabled={disabled || saving || !current || !next}>
            {saving ? "Guardando…" : "Cambiar contraseña"}
          </button>
        </div>
      </form>
      {error && (
        <p className="pn-err" role="alert" style={{ marginTop: 8 }}>
          {error}
        </p>
      )}
    </div>
  );
}
