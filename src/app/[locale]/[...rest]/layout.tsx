import { notFoundMetadata } from "@/lib/not-found-metadata";

// Los metadatos van en el layout: la página llama a notFound() y Next solo
// conserva los de los layouts al mostrar la 404.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return notFoundMetadata(locale);
}

export default function CatchAllLayout({ children }: { children: React.ReactNode }) {
  return children;
}
