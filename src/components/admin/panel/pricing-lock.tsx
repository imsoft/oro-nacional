"use client";

// «Contraseña de precios» (Panel.dc.html): diálogo para desbloquear los
// parámetros de las calculadoras. La contraseña se comprueba en el servidor
// (/api/admin/pricing-lock); el navegador ya no conoce el código.
import { useState } from "react";
import { adminFetch, errorText } from "@/lib/admin/client";
import { Field, PanelDialog, Spinner } from "./kit";

export function PricingUnlockDialog({
  open,
  onOpenChange,
  onUnlocked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUnlocked: () => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const close = (next: boolean) => {
    if (!next) {
      setPassword("");
      setError(null);
    }
    onOpenChange(next);
  };

  const submit = async () => {
    if (!password.trim()) {
      setError("Escribe la contraseña de precios.");
      return;
    }
    setChecking(true);
    setError(null);
    try {
      await adminFetch("/api/admin/pricing-lock", { method: "POST", body: JSON.stringify({ password }) });
      setPassword("");
      onUnlocked();
      onOpenChange(false);
    } catch (e) {
      setError(errorText(e));
      setPassword("");
    } finally {
      setChecking(false);
    }
  };

  return (
    <PanelDialog
      open={open}
      onOpenChange={close}
      size="sm"
      title="Desbloquear campos de edición"
      description="Escribe la contraseña de precios (es distinta a la de entrada al panel)."
      footer={
        <button type="button" className="btn btn-pri" onClick={submit} disabled={checking}>
          {checking ? <Spinner /> : null}
          Desbloquear
        </button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Contraseña de precios" htmlFor="pricing-pw" error={error ?? undefined}>
          <input
            id="pricing-pw"
            className="in"
            type="password"
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!error}
            autoFocus
          />
        </Field>
      </form>
    </PanelDialog>
  );
}
