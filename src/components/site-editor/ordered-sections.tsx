// Pinta las secciones de una página en el orden guardado (Contenido →
// «Páginas y orden»). Sirve en componentes de servidor y de cliente.
// Las ocultas solo llegan en el modo edición y se ven atenuadas, como en el
// diseño (.onp-dim); a los visitantes ni siquiera se les envían.
import { Fragment, type ReactNode } from "react";
import type { SectionSlot } from "@/lib/site-content/sections";

export function OrderedSections({
  slots,
  blocks,
}: {
  slots: SectionSlot[];
  blocks: Record<string, ReactNode>;
}) {
  return (
    <>
      {slots.map((slot) =>
        slot.hidden ? (
          <div key={slot.id} className="onp-dim" data-onp-section={slot.id}>
            {blocks[slot.id]}
          </div>
        ) : (
          <Fragment key={slot.id}>{blocks[slot.id]}</Fragment>
        )
      )}
    </>
  );
}
