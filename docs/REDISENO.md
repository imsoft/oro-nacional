# Rediseño Oro Nacional (diciembre 2026)

Trato cerrado: los 13 módulos de la cotización de 4/dic/2026, en 1 semana, por $15,000. El sitio debe verse **exactamente** como el diseño del cliente.

## Fuente del diseño

- Artifact del cliente: https://claude.ai/artifact/LFWRFfj5Ukn76gDVoKz9Vz (versión `1796670659-303c`).
- Copia local (no se sube a git): `.design/rediseno/project/*.dc.html`, con 8 pantallas: Main (Inicio), Catalogo, Nosotros, Blog, Contacto, Pago, Legal y Panel.
- Imágenes y PDFs del diseño: `.design/rediseno/blobs/<hash>` (lista en `blobs/list.txt`). En el HTML aparecen como `/_blob/<hash>`.
- Los archivos `.dc.html` usan plantillas `{{...}}` y un `<script>` con la lógica y los datos (modelos, paquetes, descuentos). Para replicar un comportamiento, leer el script de esa pantalla.

## Reglas para replicar el diseño

1. **Lo visual se copia tal cual.** El CSS de cada pantalla vive en su `<style>`; se lleva a la app casi literal, encerrado bajo la clase `.on-site` para que no choque con el panel admin.
2. **Donde el diseño define un comportamiento, se sigue el diseño**, por ejemplo: si los pares de paquete cuentan para el descuento o cómo se arma el mensaje de WhatsApp.
3. **Lo que el diseño simula se hace real:** precios de la calculadora, carrito persistente, cobros en el servidor, formularios que guardan y paneles conectados a Supabase.
4. **Se conservan del sitio actual:** Stripe (tarjeta y meses con plazo fijo en `/pago/[orderId]`), webhooks, correos, cuentas y es/en con MXN/USD.
5. **El "modo edición" del diseño no se copia.** Lo que cubre es la edición de textos e imágenes principales y el orden de secciones desde el panel (módulo 12), con botón de publicar. No es un editor libre tipo Wix.

## Datos del diseño (versión 1796670659)

- **Paleta:** `#1B1515` texto, `#7E6637` / `#A38A56` / `#C5AB78` champaña, `#E7E2D8` bordes, `#F4F1EB` y `#F7F5F0` fondos, `#6F675E` texto secundario.
- **Tipografías:** Inter (texto), Playfair Display y Great Vibes (títulos del catálogo), Montserrat (PDFs).
- **Contenedor:** `.wrap` con ancho máximo de 1328 px y relleno lateral de 56 px (20 px en móvil).
- **Escala de descuento por pares** (`tierD`): 10–19 → 15 %, 20–29 → 22 %, 30–59 → 26 %, 60–89 → 32 %, 90 o más → 37 %. Los paquetes listos no cuentan para la escala.
- **Paquetes:** 15 pares (15 %, Lista 5), 20 (22 %, Lista 4), 30 (26 %, Lista 3), 60 (32 %, Lista 2) y 90 (37 %, Lista 1), todos con caja. Precios base en `PK` de `Catalogo.dc.html`; se reescalan con la calculadora.
- **Precio por modelo:** fórmula de la calculadora Broquel por modelo, que ya está en producción (`calculateBroquelBreakdown`).

## Etapas

| Etapa | Contenido | Estado |
|---|---|---|
| 0 | Base: tipografías, CSS del diseño, barra de avisos, encabezado (con menú de admin solo para admins), encabezado fijo y pie | hecho |
| 1 | Catálogo por familias, oreja a escala, modelos próximos, paquetes, descuentos, carrito lateral y pedido por WhatsApp | hecho (1a datos, 1b interfaz) |
| 2 | Pago (tarjeta, transferencia, solicitud de link, envío), descuentos en el servidor, PDFs automáticos | pendiente |
| 3 | Inicio, Nosotros, Blog, Contacto y Legal | hecho |
| 4 | Panel renovado, prospectos «Avísame», contenido administrable, inventario | hecho |
| 5 | Inglés, pruebas en escritorio y móvil, SEO y publicación (las redirecciones de categorías viejas ya se hicieron en la etapa 1b) | pendiente |

Se trabaja en la rama `rediseno`; Vercel genera una URL de vista previa para el cliente. Se une a `main` al terminar.

## Etapa 1a: datos del catálogo por modelo

Migración `supabase/migrations/060_broquel_catalog.sql` (la corre una persona en el SQL Editor de Supabase).

- **Modelo = subcategoría de "Broquel".** Cada modelo sigue siendo una fila de `internal_subcategories` (clave en `special_code`) con sus costos en `subcategory_broquel_pricing`; así la calculadora Broquel del admin sigue funcionando igual.
- **`broquel_catalog`** (1:1 con la subcategoría): clave, nombre público es/en, familia, estado (`disponible`, `proximo`, `oculto`), temporada, medida (texto de la tarjeta, mm para la oreja y si es aproximada), figura del visor, fotos (tarjeta, zoom y recorte con su proporción), etiquetas de filtro, orden, inventario y mínimo (etapa 4) y el precio SIA del diseño solo como referencia. "Temporada" del panel del diseño = `disponible` con `season_label`.
- **`broquel_families`**: clave del diseño (BB, BR, BRCO...), nombres, orden en Disponibles y en Próximos, figura y modelo inicial de la oreja y unidad (mm o número). Va en tabla porque el panel del diseño permite reasignar familias y el orden difiere entre las dos vistas.
- **RLS:** familias y modelos no ocultos se leen en público; solo el admin escribe. Los costos no son públicos: el precio lo calcula el servidor.
- **Código:** `src/lib/broquel-catalog/`. `server.ts` (`getBroquelCatalog()`, solo servidor, con service role) devuelve familias con modelos y precio por par (`calculateBroquelBreakdown` con 1 pieza = 1 par y los parámetros actuales; `null` en próximos) y los paquetes. `discounts.ts` (escala `tierD`) y `packages.ts` (paquetes, precios de referencia y reescalado `ONP_RAT`) no tienen dependencias y sirven en cliente y servidor.
- **Siembra:** 105 modelos del diseño (100 disponibles, 3 próximos, 2 ocultos: BB-3 y BRR-4), todos con costos; 24 familias. Los nombres de las 18 subcategorías existentes no se cambian.
- **Archivos en `public/rediseno/`:** foto de la oreja (`catalogo/oreja.jpg`), fotos de tarjeta y de zoom de los 105 modelos (`modelos/<CLAVE>.jpg` y `modelos/<CLAVE>-zoom.jpg`), recortes para la oreja de los 7 modelos con visor de foto (`oreja/<CLAVE>.png`), cajas de paquetes (`paquetes/<pares>.jpg`) y PDFs (`pdf/paquete-{15,20,30,60,90}.pdf`, `pdf/catalogo-digital-2026.pdf`, `pdf/proximos-modelos-2026.pdf`). La siembra apunta `photo_path`, `photo_full_path`, `face_photo_path` y la foto de cada paquete a estos archivos.
- **Fotos:** están todas las del catálogo. Una nueva corrida de la 060 completa las fotos que sigan vacías sin tocar lo demás.

## Etapa 1b: página del catálogo

`/catalog` (`src/app/[locale]/(catalog)/catalog/page.tsx`) lee `getBroquelCatalog()` en el servidor (se regenera cada 60 s) y pinta `BroquelCatalogView` (`src/components/broquel-catalog/`). Estilos del diseño en `src/styles/on-catalog.css` bajo `.on-cat`; textos en `messages/*.json`, espacio `bcat`.

- **Carrito:** `src/stores/broquel-cart-store.ts` (zustand, clave `on-broquel-cart`) guarda solo cantidades: pares por modelo, tamaño del paquete personalizado y paquetes listos. Los precios vienen del servidor. `src/lib/broquel-catalog/cart.ts` arma el resumen (descuento `dApl`/`dCard` del diseño, totales y mensaje de WhatsApp) y sirve también para el cobro de la etapa 2.
- **Encabezado:** en `/catalog` el botón «Carrito» abre el panel lateral; en las demás páginas lleva a `/catalog?carrito=1`. El contador cuenta pares. `?tab=proximos` abre la pestaña de próximos.
- **«Avísame»:** `/api/catalog/avisame` guarda nombre y WhatsApp en `catalog_leads` (migración `061_catalog_leads.sql`, la corre una persona). Si repiten el teléfono se actualiza el mismo registro.
- **Ajustes al diseño:** la barra «Tu paquete» se pega debajo del encabezado fijo (en el diseño quedaba tapada) y en móvil es compacta; la pestaña «Ver mi carrito» va abajo a la derecha en móvil para no tapar las tarjetas.
- **Pendiente para la etapa 2:** «Finalizar compra» todavía lleva al checkout anterior; los PDF (catálogo digital, próximos y paquetes) abren los archivos fijos del diseño y aún no se generan con los modelos del día; las opciones de paquete del panel llegan en la etapa 4.

## Etapa 4: panel

Estructura de `Panel.dc.html` en `src/components/admin/panel/` (menú lateral, barra superior, pestañas) con estilos en `src/styles/on-panel.css` bajo `.on-panel`. `AdminShell` sigue decidiendo quién ve el panel; los datos privados se leen con RLS o por rutas `/api/admin/*` que verifican el rol en el servidor (`guardAdmin` en `src/lib/admin/server.ts`) y usan el service role. No requiere migración propia.

- **Resumen** (`/admin`): pedidos por atender (pagados por enviar y transferencias por confirmar), links sin pagar, modelos activos, prospectos nuevos, cobrado del mes, paridad del oro, existencias bajas y pendientes para abrir la tienda calculados con los datos capturados.
- **Productos** (`/admin/catalogo`): catálogo de `broquel_catalog` con clasificación (disponible/temporada, próximo, oculto), familia, ficha completa, fotos (bucket `product-images`, carpeta `broqueles/`; `photo_path` guarda la URL pública) y alta de subcategorías de Broquel sin ficha. Pestaña Inventario con existencia y mínimo. Cada cambio visible regenera `/catalog` y el inicio en es y en.
- **Prospectos** (`/admin/prospectos`): `catalog_leads` con búsqueda, filtro por estado, notas, WhatsApp y exportación CSV.
- **Pedidos**: forma de pago, estado de cobro y valores nuevos de la etapa 2 se muestran tal cual si no se conocen.
- **Configuración**: datos de la empresa y legales, banco para transferencia y envío (vacío = por confirmar). Las columnas de banco y legales son de la migración 062; si no se ha corrido, el panel lo avisa. Las páginas legales leen razón social, RFC y domicilio de ahí, con `SITE_LEGAL` como respaldo.
- Las pantallas de la tienda anterior siguen en el menú bajo «Tienda anterior».

## Pendiente del cliente

- Datos bancarios para transferencia: banco, beneficiario y CLABE.
- Costo de envío: fijo, gratis a partir de cierto monto, o "por confirmar".
- Razón social, RFC y domicilio fiscal para la página Legal.
- Fotos y costos de los modelos próximos que no estén en el diseño.
