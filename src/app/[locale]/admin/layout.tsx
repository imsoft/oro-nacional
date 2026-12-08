import type { Metadata } from "next";
import AdminShell from "./admin-shell";
import { isEditMode } from "@/lib/site-content/server";

// El panel no se indexa; la verificación de sesión vive en AdminShell (cliente)
export const metadata: Metadata = {
  title: "Panel de administración | Oro Nacional",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Con «Editar en la página» activo, el panel muestra «Salir de la edición»
  const editing = await isEditMode();
  return <AdminShell editing={editing}>{children}</AdminShell>;
}
