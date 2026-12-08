"use client";

// Carga el editor en la página solo en el modo edición: el layout pinta este
// componente únicamente con Draft Mode activo, así que los visitantes no
// descargan el editor ni los textos originales que trae.
import dynamic from "next/dynamic";

const SiteEditor = dynamic(() => import("./site-editor"), { ssr: false });

export function SiteEditorLoader() {
  return <SiteEditor />;
}
