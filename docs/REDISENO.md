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
5. **«Editar en la página» (módulo 12)** cubre los textos, las fotos y los enlaces marcados en el código, el menú principal y el pie (migración 068) y el orden y la visibilidad de las secciones, con borrador y botón de publicar (ver «Edición en la página y orden de secciones»). No es un editor libre tipo Wix: solo se cambian los espacios registrados.

## Datos del diseño (versión 1796670659)

- **Paleta:** `#1B1515` texto, `#7E6637` / `#A38A56` / `#C5AB78` champaña, `#E7E2D8` bordes, `#F4F1EB` y `#F7F5F0` fondos, `#6F675E` texto secundario.
- **Tipografías:** Inter (texto), Playfair Display y Great Vibes (títulos del catálogo), Montserrat (PDFs).
- **Contenedor:** `.wrap` con ancho máximo de 1328 px y relleno lateral de 56 px (20 px en móvil).
- **Escala de descuento por pares** (`tierD`): 10–19 → 15 %, 20–29 → 22 %, 30–59 → 26 %, 60–89 → 32 %, 90 o más → 37 %. Los paquetes listos no cuentan para la escala.
- **Paquetes:** 15 pares (15 %, Lista 5), 20 (22 %, Lista 4), 30 (26 %, Lista 3), 60 (32 %, Lista 2) y 90 (37 %, Lista 1), todos con caja. Precios base en `PK` de `Catalogo.dc.html`; se reescalan con la calculadora. Desde la migración 067 el panel crea y borra paquetes de cualquier tamaño (ver «Paquetes de tamaño libre»).
- **Precio por modelo:** fórmula de la calculadora Broquel por modelo, que ya está en producción (`calculateBroquelBreakdown`).

## Etapas

| Etapa | Contenido | Estado |
|---|---|---|
| 0 | Base: tipografías, CSS del diseño, barra de avisos, encabezado (con menú de admin solo para admins), encabezado fijo y pie | hecho |
| 1 | Catálogo por familias, oreja a escala, modelos próximos, paquetes, descuentos, carrito lateral y pedido por WhatsApp | hecho (1a datos, 1b interfaz) |
| 2 | Pago (tarjeta, transferencia, solicitud de link, envío), descuentos en el servidor, PDFs automáticos | hecho (migraciones 062 y 064) |
| 3 | Inicio, Nosotros, Blog, Contacto y Legal | hecho |
| 4 | Panel renovado, prospectos «Avísame», contenido administrable, inventario | hecho |
| 5 | Inglés, pruebas en escritorio y móvil, SEO y publicación (las redirecciones de categorías viejas ya se hicieron en la etapa 1b) | hecho; publicar cuando se autorice |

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
- **Después de la etapa 2:** «Finalizar compra» lleva al checkout nuevo.
- **PDFs del catálogo:** se generan con los modelos del día en `/api/catalogo/pdf/{es|en}/{catalogo-digital|proximos|paquete-N}` (`src/lib/broquel-catalog/catalog-pdf.ts`, pdf-lib con fuentes estándar). Se guardan una hora (ISR) y el panel los regenera al cambiar el catálogo (`revalidateCatalogPdfs`). Los archivos fijos de `public/rediseno/pdf` quedan como respaldo si la generación falla. En Productos › «PDFs y paquetes» están los enlaces y las «3 opciones por presupuesto» con cotización en PDF.

## Etapa 2: pago

Checkout del carrito de broqueles en `/checkout` (estilos en `src/styles/on-pay.css`, textos en `payPage`). El navegador manda solo cantidades y datos del cliente; `POST /api/pedidos` recalcula precios, descuentos y envío con `getBroquelCatalog` y rechaza con 409 si el total esperado no coincide. Requiere la migración `062_broquel_checkout.sql`.

- **Tarjeta:** `/checkout/pedido/[id]?t=token` crea o reutiliza el PaymentIntent (MXN, un solo pago) y el webhook de Stripe marca el pedido como pagado (`finalizePaidOrder`, rama `order_kind = 'broquel'`).
- **Transferencia:** el pedido queda Pendiente y la página muestra los datos bancarios de Configuración (o el aviso de que se enviarán aparte). El admin lo confirma pasándolo a Procesando, lo que marca el cobro como Pagado.
- **Link de pago:** meses con intereses de 3, 6 o 12 (página `/pago/[id]`) o un solo pago (la página del pedido).
- **Valores en `orders`:** `payment_method` es `Tarjeta`, `Transferencia` o `Link de pago`; `payment_status` es `Pendiente`, `Pagado` o `Fallido`.
- **Envío:** tarifa estándar de `store_settings`, gratis desde `free_shipping_from`; si el costo está vacío no se cobra y el pedido queda con `shipping_pending` («Por confirmar»).
- **PDF del pedido:** `/api/pedidos/[id]/pdf?t=` con pdf-lib.
- **Correos:** al cliente y a la tienda en cada forma de pago.
- **Pruebas:** `node scripts/test-broquel-pricing.mjs` y `node scripts/test-broquel-order-server.mjs`.
- El checkout anterior de productos sigue en `/checkout/productos`.

## Etapa 4: panel

Estructura de `Panel.dc.html` en `src/components/admin/panel/` (menú lateral, barra superior, pestañas) con estilos en `src/styles/on-panel.css` bajo `.on-panel`. `AdminShell` sigue decidiendo quién ve el panel; los datos privados se leen con RLS o por rutas `/api/admin/*` que verifican el rol en el servidor (`guardAdmin` en `src/lib/admin/server.ts`) y usan el service role. No requiere migración propia.

- **Resumen** (`/admin`): pedidos por atender (pagados por enviar y transferencias por confirmar), links sin pagar, modelos activos, prospectos nuevos, cobrado del mes, paridad del oro, existencias bajas y pendientes para abrir la tienda calculados con los datos capturados.
- **Productos** (`/admin/catalogo`): catálogo de `broquel_catalog` con clasificación (disponible/temporada, próximo, oculto), familia, ficha completa, fotos (bucket `product-images`, carpeta `broqueles/`; `photo_path` guarda la URL pública) y alta de subcategorías de Broquel sin ficha. Pestaña Inventario con existencia y mínimo. Cada cambio visible regenera `/catalog` y el inicio en es y en.
- **Prospectos** (`/admin/prospectos`): `catalog_leads` con búsqueda, filtro por estado, notas, WhatsApp y exportación CSV.
- **Pedidos**: forma de pago, estado de cobro y valores nuevos de la etapa 2 se muestran tal cual si no se conocen.
- **Configuración**: datos de la empresa y legales, banco para transferencia y envío (vacío = por confirmar). Las columnas de banco y legales son de la migración 062; si no se ha corrido, el panel lo avisa. Las páginas legales leen razón social, RFC y domicilio de ahí, con `SITE_LEGAL` como respaldo.
- Las pantallas de la tienda anterior (blog y fotos de la portada en Contenido, calculadoras en Precios, links de pago, productos por talla e importación desde Excel, categorías, categorías internas, mensajes y usuarios) usan el mismo diseño con las piezas de `src/components/admin/panel/kit.tsx` y `src/styles/on-panel-kit.css` (encabezado, campos, tablas que en móvil se vuelven tarjetas, diálogos, plegables). Las que no tienen sección propia siguen en el menú bajo «Más secciones».

## Etapa 5: páginas restantes, inglés y SEO

- Envíos, Cuidados, Preguntas frecuentes, cuenta (inicio de sesión, registro, contraseña, perfil, pedidos, favoritos) y 404 con el diseño (`on-info.css`, `on-account.css`).
- Cada página pública tiene título, descripción, canónico, hreflang e imagen para compartir (`buildPageMetadata` en `src/lib/seo.ts`). Las privadas llevan noindex y `robots.ts` las bloquea; se borró el `public/robots.txt` viejo, que tapaba al generado.
- Los artículos del blog solo declaran (hreflang, sitemap) los idiomas en que están escritos.
- Textos revisados en inglés; se quitaron promesas sin confirmar (devoluciones a 30 días, recogida en tienda, facturas, rastreo en tiempo real).
- Revisado con Playwright en Chrome, Safari y Firefox de 320 a 1440 px y con axe.

## Edición en la página y orden de secciones

Requiere la migración `supabase/migrations/063_site_content.sql` (la corre una persona en el SQL Editor de Supabase). Mientras no se corra, el sitio se ve igual que con `messages/*.json` y el panel avisa que falta.

- **Datos.** `site_content` guarda por clave de `messages/*.json` e idioma el texto publicado y el borrador (`draft_pending`; borrador `NULL` = volver al original). `site_sections` guarda por página `{ order, hidden }` publicado y en borrador. El público solo lee lo publicado (RLS y permisos por columna); se escribe por `/api/admin/site-content` (verifica el rol con `guardAdmin` y usa el service role). Publicar y descartar aplican todo lo pendiente, en los dos idiomas (`publish_site_content()` y `discard_site_content()`).
- **Textos publicados.** `src/i18n/request.ts` pone los textos publicados encima de `messages/{locale}.json` (`getPublishedTexts`, en caché con la etiqueta `site-content`; publicar la invalida con `revalidateTag` y regenera todo con `revalidatePath("/[locale]", "layout")`).
- **Modo edición = Draft Mode de Next.** «✎ Editar en la página» (menú lateral del panel, Contenido → «Páginas y orden» y menú «Administración» del encabezado) llama a `/api/admin/site-content/edit-mode`, que verifica que sea admin y activa Draft Mode. Con Draft Mode las páginas se pintan con los borradores (solo los ve ese admin) y el layout carga el editor (`src/components/site-editor/`), que se descarga solo en ese caso. «Salir» (barra) o «Salir de la edición» (panel) borra la cookie.
- **Cómo se sabe qué clave es cada texto.** En Draft Mode el servidor envuelve cada texto de los mensajes con marcas invisibles (U+2063 + índice de la clave en base 4 + texto + U+2064 + índice; `src/lib/site-content/messages.ts`). Pasan por `t()`, `t.rich()` y `t.raw()` igual en componentes de servidor y de cliente, así que el código de las páginas no cambia. El editor recorre los nodos de texto, empareja las marcas, pone el borde punteado en el elemento que contiene cada texto y, al hacer clic, usa la posición del cursor para elegir el texto exacto. Fuera del modo edición no hay marcas. Lo que no se puede editar así: textos en atributos (alt, aria-label, placeholder, título de la pestaña) y los que el código parte o arma (p. ej. el horario se parte en líneas: se edita el texto completo).
- **Editor.** Barra MODO EDICIÓN del diseño (páginas, ES/EN, cambios sin publicar, «Secciones ▾», «Descartar», «Publicar cambios», «Salir») y editor a la derecha (abajo en móvil) con estado (original, publicado, borrador), «Aceptar», «Cancelar» y «Volver al original». Los textos sin valores se ven al escribir; los demás al aceptar (la página se vuelve a pintar con el borrador). Se rechaza (aviso con `role="alert"`) un texto que pierde o inventa valores `{n}`, cambia etiquetas `<strong>…</strong>` o tiene llaves mal cerradas (`src/lib/site-content/icu.ts`, también en el servidor). Como en el diseño, la página no responde a clics en el modo edición (salvo acordeones y preguntas) y se cambia de página con la barra.
- **Páginas editables:** Inicio, Catálogo, Nosotros, Blog, Contacto, Privacidad y Términos, Envíos, Cuidados y Preguntas frecuentes.
- **Orden de secciones** (`src/lib/site-content/sections.ts`): Inicio, Nosotros, Contacto y Blog. Cada vista arma sus secciones en un objeto y las pinta con `OrderedSections`; la página pasa `getSectionSlots(page)`. La portada (con el h1) es fija. Las ocultas no se envían a los visitantes; en el modo edición se ven atenuadas con la etiqueta «Oculta en el sitio». En el panel se suben, bajan y apagan; en la barra solo se ocultan («Secciones ▾»), como en el diseño.
- **No se replicó del diseño:** el orden de Catálogo (sus bloques son pestañas y filtros) y de Legal (el orden lo da la página que se abre).

### Fotos, enlaces y referencias (migración 065)

Requiere `supabase/migrations/065_site_media.sql`, después de la 063. Sin ella las fotos y enlaces son los del código, Nosotros muestra las referencias del diseño (textos de `aboutPage.refs`) y el editor y el panel avisan que falta.

- **Datos.** `site_media` guarda por espacio (`home.hero.main`, `about.visit.cta`…) la foto (`{ src, y }`) o el enlace (`{ href }`) publicado y el borrador. `site_references` guarda cada referencia (captura, encuadre, captura completa, estrellas 0–5, visible, orden y `tag`/`title`/`text`/`alt` en es y en) publicada y en borrador; la migración siembra las 5 del diseño si la tabla está vacía. El público solo lee lo publicado (RLS y permisos por columna). «Publicar cambios» y «Descartar» llaman también a `publish_site_media()` / `discard_site_media()`.
- **Espacios.** Registro en `src/lib/site-content/media.ts` (`MEDIA_SLOTS`). Las vistas usan `<EditableImage slot src …>` y `<EditableLink slot href …>` (`src/components/site-editor/site-media.tsx`); el layout lee lo publicado (`getSiteMedia`, caché con la etiqueta `site-content`) o el borrador en el modo edición y lo pasa por contexto. Fotos: portada (3), aviso de temporada, promoción, portada del catálogo y las 6 de «Así se ven» en Inicio; portada, 3 artículos y Visítanos en Nosotros; portadas de Contacto y Blog. Enlaces: avisos del tablero (3), botones de temporada y paquete personalizado en Inicio; «Cómo llegar» en Nosotros y Contacto; botón del blog sin artículos. Envíos, Cuidados, Preguntas y Legal no tienen fotos.
- **Editor.** Clic en una foto (aunque la tape un botón): subir una nueva (se convierte a JPG/PNG con `toPdfFriendlyImage`, máximo 10 MB, sube directo a `product-images/sitio/` con URL firmada; ver «Biblioteca de medios y video»), elegir una del sitio, de las subidas o «Elegir de la biblioteca», encuadre vertical y texto alternativo (la clave de messages se lee de las marcas del atributo `alt`). Clic en un texto dentro de un enlace editable: además del texto se cambia el enlace (ruta del sitio, ancla, https://, mailto: o tel:). Todo se ve antes de aceptar.
- **Referencias.** Contenido → «Referencias» (`/admin/referencias`, `/api/admin/site-content/references`): agregar captura, nombre, estrellas, visible, orden, «Editar datos» (es/en, encuadre, captura completa) y quitar. Nosotros las recibe de `getSiteReferences(locale)`; en el modo edición la sección muestra un acceso al panel porque sus textos ya no vienen de messages.
- **Pendiente:** las fotos subidas no se borran de Storage al cambiarlas o quitarlas (se borran a mano desde la Biblioteca de medios, migración 069); las capturas de los modelos y de los PDF siguen en Productos.

## Reglas de la tienda, paquetes y PDFs

Requiere `supabase/migrations/064_store_rules.sql`; sin ella todo usa los valores del diseño y el panel avisa.

- **Escala de descuento** en `store_settings.pair_discount_tiers`, editable en Configuración. La leen el cobro (`getPairDiscountTiers`), el catálogo, el inicio y los PDF. Los textos que la citan llevan marcas `[[desde]]`, `[[pct-desde]]`, `[[pct-max]]` y `[[escala]]` que `src/i18n/request.ts` reemplaza con la escala vigente (`src/lib/broquel-catalog/discount-text.ts`); no son marcas ICU, así que al editar el texto en la página se pueden quitar. Guardar Configuración invalida la caché (`discount-tiers`) y regenera el sitio.
- **Paquetes listos** en `broquel_packages`, editables en Productos → «PDFs y paquetes» (contenido, descuento, con o sin caja, a la venta o no). `getBroquelPackages` usa los del diseño si falta la tabla.
- **Envío exprés:** se ofrece si el costo exprés es mayor a 0. **Guía DHL:** se captura al pasar el pedido a «Enviado» y va en el correo, el PDF y «Mis pedidos».
- **Existencias:** al confirmarse el pago se descuentan los pares de los modelos sueltos y de los paquetes listos (`apply_broquel_order_stock`), una sola vez por pedido. Con «Desactivar solo los modelos que se agoten» se ocultan los que llegan a 0.
- **Pedidos con tarjeta sin pagar:** se cancelan (nunca se borran) después de los días elegidos.
- **PDF del catálogo, próximos y paquetes:** `/api/catalogo/pdf/{es|en}/{catalogo-digital|proximos|paquete-N}`, generados con los modelos del día (pdf-lib), en caché una hora y regenerados al cambiar el catálogo o los paquetes; si fallan, redirigen a los PDF fijos de `public/rediseno/pdf`. En el panel, «3 opciones por presupuesto» arma cotizaciones con precios del servidor. Las fotos que no sean JPG o PNG se convierten al subirlas.

### Paquetes de tamaño libre (migración 067)

Requiere `supabase/migrations/067_paquetes_libres.sql`, después de la 064: quita el CHECK que limitaba `broquel_packages.pairs` a 15/20/30/60/90 (ahora de 2 a 500), ordena por pares y agrega un índice en `order_items.package_pairs`. `apply_broquel_order_stock` no cambia (une por `bp.pairs = i.package_pairs`).

- **Lista dinámica.** `readBroquelPackages` devuelve las filas guardadas ordenadas por pares; sin la tabla o con la tabla vacía, los 5 del diseño (`BROQUEL_PACKAGES` queda solo como respaldo, precio base, foto y PDF fijo de esos tamaños). Antes del primer cambio desde el panel se guardan los 5 del diseño para que no desaparezcan.
- **Panel** (Productos › «PDFs y paquetes» › «Paquetes de pares»): «+ Nuevo paquete» (pares, texto de lista y descuento sugerido por la escala; luego se eligen los modelos, que deben sumar los pares), «Borrar paquete» con confirmación, «Subir foto» (`/api/admin/packages/photo`, bucket `product-images/broqueles/`, convertida con `toPdfFriendlyImage`) y «Quitar foto». API: `GET/POST/PUT/DELETE /api/admin/packages`. Un paquete con pedidos (`order_items.package_pairs`) o el último que queda no se borra: se quita de la tienda y se avisa.
- **Precio.** Los paquetes nuevos no tienen precio de diseño: es la suma de sus modelos al precio del día menos su descuento, calculada en el servidor (`storePackagePrice`). El cobro nunca usa precios del navegador.
- **Paquete personalizado.** Sus opciones son los tamaños de todos los paquetes (también los quitados de la tienda): `customPackSizes`. `/api/pedidos` acepta cualquier tamaño de 2 a 500, pero si ya no es de ningún paquete lo cobra como pedido libre (`quoteOrder` → `quote.pack`).
- **Sin foto.** El catálogo, el inicio, el pago y los PDF muestran un recuadro champaña con el número de pares.
- **PDF.** `/api/catalogo/pdf/{es|en}/paquete-N` sirve cualquier paquete a la venta; si no existe o no está a la venta, 404. Si la generación falla, los 5 del diseño redirigen a su PDF fijo y los demás responden 404. `revalidateCatalogPdfs` regenera toda la carpeta `/api/catalogo/pdf`. El catálogo digital pasa a otra página si hay muchos paquetes.
- **Textos.** Las marcas `[[paquetes]]` («15, 20, 30, 60 y 90») y `[[paquetes-o]]` («… o 90») se reemplazan con los tamaños vigentes (`getCachedPackageSizes`, etiqueta `store-packages`); crear, borrar o quitar de la tienda un paquete regenera el sitio.

## Fotos, enlaces y referencias (migración 065)

Con la 063 y la 065, el modo edición también cambia fotos (subir, elegir, recorte vertical y texto alternativo) y enlaces de Inicio, Nosotros, Contacto y Blog (lugares registrados en `src/lib/site-content/media.ts`). Las referencias de Nosotros se administran en Contenido → «Referencias» (`site_references`). «Publicar cambios» publica textos, secciones, fotos y enlaces. La pestaña vieja «Fotos de la portada» (`hero_images`) se quitó: el inicio nuevo no la usa y `/admin/hero` lleva a «Páginas y orden».

## Panel: lo que faltaba del diseño (migración 066)

- **Contacto en Configuración:** teléfono, correo, dirección, Instagram, Facebook, TikTok y horario (es/en) salen de `store_settings`, con `site-contact.ts` de respaldo, en todo el sitio, los correos, el JSON-LD y los PDF (`getCachedSiteContact`, etiqueta `site-contact`).
- **Descuento por pago en efectivo en mostrador**, **contraseña de Precios** verificada en el servidor (hash en `admin_private_settings`) y botón «Bloquear».
- **Pedidos:** «Confirmar pago» para transferencias (mismo camino que pasar a Procesando: correo al cliente y existencias) y «Marcar enviado» con guía.
- **Link de pago:** «Correo» (envía el link al cliente) y «Cancelar» (expira la sesión de Stripe).
- **Clientes:** pantalla con Próximos modelos, Pedido realizado y Resolver preguntas, con búsqueda y exportación a Excel.
- **Fuera de alcance (integraciones externas):** facturación CFDI y sincronizar existencias con el sistema SIA. La cotización y las guías automáticas se hicieron después con Envia.com (ver «Envíos con Envia.com»).

## Menú principal y pie editables (migración 068)

Requiere `supabase/migrations/068_site_nav.sql`, después de la 063 y la 065. Sin ella, o mientras un lugar no tenga enlaces guardados, el encabezado y el pie pintan los enlaces del código (`NAV_DEFAULTS` en `src/lib/site-content/nav.ts`) con el mismo HTML de antes.

- **Datos.** `site_nav` guarda cada enlace con su lugar (`header` o `footer.shop|company|service|legal`) y `published`/`draft` en JSONB (`{ es, en, href, visible, sort }`) más `draft_pending`, como `site_references`. El público solo lee `id, location, published` de las filas publicadas (RLS y permisos por columna); una restricción `CHECK` rechaza destinos que no sean `/ruta`, `https://`, `mailto:`, `tel:` o `pdf:<documento>`. «Publicar cambios» y «Descartar» llaman también a `publish_site_nav()` / `discard_site_nav()`; el endpoint salta las partes cuya migración falte.
- **Lectura.** El layout llama a `getSiteNav(locale)` (`src/lib/site-content/nav-server.ts`): lo publicado va en `unstable_cache` con la etiqueta `site-nav` (publicar la invalida junto con `site-content` y regenera con `revalidatePath("/[locale]", "layout")`); en el modo edición lee los borradores sin caché. `SiteNavProvider` lo pasa a `SiteNavLinks` (encabezado, barra fija y celular usan el mismo menú) y a las columnas del pie.
- **Enlaces.** Rutas del sitio con `Link` de `@/i18n/routing` (conservan el idioma); `https://` en otra pestaña con `rel="noopener noreferrer"`; `pdf:catalogo-digital`/`pdf:proximos`/`pdf:paquete-N` abren el PDF generado en el idioma actual; `mailto:` y `tel:` sin pestaña nueva. El servidor valida cada destino (`normalizeNavHref`): nada de `javascript:`, `data:`, `http://` ni `//`.
- **Panel.** Contenido → «Menú y pie» (`/admin/menu`, `/api/admin/site-content/nav`): por lugar, nombre en español e inglés, destino (con sugerencias), visible, ▲/▼ para ordenar, «Quitar», «+ Agregar enlace» (máximo 12), «Guardar borrador», «Deshacer» y «Volver al original». La primera vez que se guarda un lugar, sus enlaces del código se copian a la tabla con los textos publicados de ese momento. Los títulos de las columnas del pie siguen siendo textos (`site.footer.*`) que se editan en la página.
- **Modo edición.** Los enlaces del menú y del pie llevan `data-onp-nav`; al hacer clic se abre un aviso con el acceso a «Menú y pie» en vez del editor de texto. Una columna del pie con todos sus enlaces ocultos no se pinta (en el modo edición sí, para poder hallarla).
- **Volver al original:** al publicar, si un lugar se queda sin filas vuelven los enlaces del código.

## Biblioteca de medios y video (migración 069)

Requiere `supabase/migrations/069_media_library.sql`, después de la 065. **Sin ella todo se ve y funciona como antes**: no hay videos, `/admin/medios` lista los archivos de Storage sin datos (sin editar ni borrar), el campo de video del producto y la sección de video del editor avisan que falta, y la ficha del producto lee `video_url` aparte (si la columna no existe no pasa nada).

- **Subidas directas a Storage.** Antes las fotos pasaban por `/api/admin/site-content/upload` y `/api/admin/catalog/[code]/photo` con un límite de 6 MB, pero Vercel corta los cuerpos de petición en ~4.5 MB: una foto de 4.5–6 MB (o un WebP que crece al convertirlo a PNG) fallaba con 413. Ahora `uploadMedia` (`src/lib/media/upload-client.ts`) convierte la foto en el navegador (`toPdfFriendlyImage`), pide una URL firmada (`POST /api/admin/media/sign`: `guardAdmin` + `createSignedUploadUrl` con service role), sube con `uploadToSignedUrl` y avisa a `POST /api/admin/media`, que revisa en Storage que exista, su tipo y tamaño reales (si no cumple, lo borra) y lo registra. La foto del modelo se asigna después con `POST /api/admin/catalog/[code]/photo` `{ path, kind }`. Carpetas: `sitio/` (páginas, referencias, biblioteca) y `broqueles/` (catálogo). Los productos por talla y el blog ya subían directo desde el navegador.
- **Límites.** Fotos JPG/PNG/WebP hasta 10 MB; videos MP4/WebM hasta 50 MB (también es el límite por archivo de Supabase en el plan gratuito; en Pro se configura en Storage → Settings). Todo cuenta contra el espacio de Storage del plan (1 GB en el gratuito) y la transferencia de salida: **para videos largos o con mucho tráfico conviene subirlos a YouTube o Vimeo y pegar el enlace**. Se recomienda comprimir los videos (HandBrake, 1080p o menos, sin audio para fondos).
- **Biblioteca** (`media_assets`, solo admin por RLS; `/admin/medios`, en Contenido): ruta, bucket, tipo, mime, tamaño, ancho/alto o duración, texto alternativo es/en, nombre original, fecha y quién subió. Filtro foto/video, búsqueda, subir (texto alternativo obligatorio para fotos), editar texto alternativo, copiar enlace y borrar. Antes de borrar se revisa si está en uso (`findUsages` en `src/lib/media/server.ts`: `site_media` publicado o en borrador, referencias, fotos y video de productos, blog, modelos y paquetes del catálogo y `hero_images`); si lo está, se muestra dónde y no se borra. La 069 registra lo que ya había en `sitio/` y `broqueles/` y las fotos subidas que usa `site_media`.
- **«Elegir de la biblioteca».** En el modo edición, el editor de foto tiene el botón además de subir (`MediaPicker`, `src/components/admin/media/media-picker.tsx`); también se usa para el video del producto. Las fotos de cualquier carpeta del bucket `product-images` son válidas en las páginas.
- **Video en las páginas.** `site_media.kind` admite `'video'`. Los espacios `<foto>.video` (registro en `MEDIA_SLOTS`): portada del inicio (`home.hero.main.video`) y portadas de Nosotros, Contacto y Blog. Valor `{ provider: "file", src }` (archivo de Storage) o `{ provider: "youtube" | "vimeo", id }` (`src/lib/media/video.ts` parsea y valida el ID de youtube.com, youtu.be, shorts, embed, vimeo.com y player.vimeo.com). `EditableImage` pinta el video encima de la foto con la misma clase: `autoplay muted loop playsInline`, `poster` con la foto, botón para pausar (WCAG 2.2.2); YouTube/Vimeo como fondo con `youtube-nocookie.com` / `player.vimeo.com` (`background=1`), recortado tipo cover. No se monta con `prefers-reduced-motion`, ahorro de datos (`saveData`) o conexión 2G: se ve la foto. Se publica con «Publicar cambios» como las fotos.
- **Video del producto.** `products.video_url` (enlace de YouTube/Vimeo o URL de un video de la biblioteca). Formulario del producto: tarjeta «Video». Ficha: última vista de la galería, con controles nativos o el reproductor (iframe con título). Importación desde Excel: columna «Video» (URL).
- **CSP** (`next.config.ts`): no había. Se agregó una acotada a `frame-src` (YouTube sin cookies, Vimeo, y lo que ya se insertaba: Stripe, Google Tag Manager y `vercel.live` de las vistas previas) y `media-src` (`'self'`, `blob:` y el origen de Supabase). No restringe scripts, estilos ni conexiones.

## Seguridad

- **Enlaces de pago a meses con token.** `/pago/[id]` y `/api/pago/[id]` exigen `?t=<token>` (columna `orders.access_token` de la 062, 24 bytes aleatorios, comparación en tiempo constante, `src/lib/payment-links/token.ts`) cuando el pedido lo tiene; sin token o con uno incorrecto responden 404 como si no existiera. `createInstallmentLink` (panel) y los pedidos de broqueles con link a meses guardan en `payment_link_url` la URL con token, así que el panel, «Correo», copiar, WhatsApp, el PDF y la página del pedido ya la usan. El regreso del 3D Secure también lleva el token. Los enlaces anteriores sin token (solo los del panel en producción) siguen abriendo, pero con correo y teléfono enmascarados y sin poder cambiar el correo del pedido: el que escriba el cliente queda en las notas del admin y solo se usa como recibo de Stripe. En ningún caso el pago sobrescribe nombre, correo o teléfono que capturó el admin: solo completa los que siguen como «Por confirmar»; en la página se ven en gris y no se pueden editar. `/pago/gracias` solo muestra el número que trae la URL y `/api/checkout/status` exige el client secret: sin cambios.
- **Modo edición con sesión firmada.** La cookie de Draft Mode (`__prerender_bypass`) es igual para todos y dura hasta el siguiente deploy, así que ya no basta. Al entrar (`/api/admin/site-content/edit-mode`, con `guardAdmin`) se pone además `oro_edit_session`: id del admin y vencimiento a 8 h, firmada con HMAC-SHA256, `httpOnly`, `secure`, `sameSite=lax` (`src/lib/site-content/edit-session.ts`). `isEditMode()` exige las dos cookies, firma y fecha válidas y que el usuario siga siendo admin (consulta `profiles` con service role, recordada 30 s); si algo falla se ve lo publicado, sin errores. Textos (`i18n/request.ts`, `getDraftTexts`), secciones, fotos, referencias y menú pasan por `isEditMode()`. Salir borra ambas cookies. Secreto: `EDIT_MODE_SECRET` (opcional, 16 caracteres o más) o, si no existe, uno derivado de `SUPABASE_SERVICE_ROLE_KEY` con HMAC y una etiqueta. Cambiar el secreto cierra las sesiones de edición abiertas. Después de 8 h hay que volver a entrar desde el panel; el panel sigue mostrando «Salir de la edición» mientras exista la cookie de Draft Mode.
- **Vista previa del blog.** Ya no usa `dangerouslySetInnerHTML`: pinta el contenido con `BlogPostBody`, el mismo renderizador (sin HTML crudo) del blog público, así que la vista previa se ve igual que el artículo publicado. El único `dangerouslySetInnerHTML` que queda es el JSON-LD (`src/components/seo/json-ld.tsx`), que escapa `<`.
- **`store_settings` se lee en público (revisado, sin cambios).** Columnas: nombre, correo, teléfono, sitio, dirección, descripción, envíos y tiempo de entrega (016), tipo de cambio (039), datos bancarios y legales (062), escala de descuento, ocultar agotados y días para cancelar pedidos sin pagar (064), redes, horario y descuento en efectivo (066). Todo es público a propósito: contacto y datos legales salen en el sitio, la CLABE en el pago por transferencia, la escala y el envío en el catálogo; ocultar agotados y los días de cancelación son reglas sin datos sensibles. Por eso no hay permisos por columna (además, varios `select("*")` con la llave anon dejarían de funcionar). **Regla:** nada secreto va en `store_settings`; lo privado va en `admin_private_settings` (066, sin acceso para anon ni authenticated).
Hallazgos de la auditoría de diciembre 2026 (M1, B1, B2, B4, S4) y cómo quedaron.

- **Límite de peticiones** (`src/lib/security/rate-limit.ts`). `rateLimit([{ key, limit, windowSec }])` cuenta por ventana fija; `peekRateLimit` consulta sin contar. Con `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` la cuenta vive en Upstash Redis (API REST con `fetch`, pipeline `INCR` + `EXPIRE`, claves con SHA-256: no quedan correos ni IPs); sin ellas, o si Upstash falla o tarda más de 1.5 s, en memoria de la instancia (la petición nunca se cae por eso). `getClientIp` lee `x-forwarded-for` (la pone Vercel) o `x-real-ip`. Límites:
  - Contacto: 5 por IP cada 10 min, 20 por IP al día y 3 por correo por hora.
  - Avísame: 5 por IP cada 10 min y 3 por WhatsApp al día.
  - Reenvío de verificación: 5 por IP y 3 por correo cada 10 min.
  - `/api/pedidos`: 10 por IP y 6 por correo cada 10 min; transferencia y link (mandan correo al recibirse) además 5 por IP y 3 por correo.
  - `/api/checkout`: 10 por IP y 6 por correo cada 10 min.
  - Contraseña de Precios: 5 intentos fallidos cada 15 min por usuario (desbloquear o cambiarla).
  - Respuesta 429 con `Retry-After` y `code: "rate_limited"`; el navegador muestra `security.rateLimited` de `messages/*.json`.
- **Contacto (M1).** El navegador ya no inserta en `contact_messages`: manda el formulario a `/api/email/contact`, que valida (nombre 1–120, correo 3–254 con formato, teléfono ≤ 30, mensaje 1–5000; el asunto sale del tema elegido, no de texto libre), revisa la trampa para bots (campo oculto `website` y al menos 3 s de llenado; si cae, responde OK sin guardar), aplica el límite, verifica Turnstile, liga `user_id` solo si el token de sesión se verifica en el servidor, inserta con service role y manda los correos. El correo al cliente tiene asunto fijo y el nombre se escapa (React); si el nombre parece enlace o correo, el saludo lo omite. Validación en `src/lib/contact/submission.ts`.
- **Migración 073** (`073_contacto_solo_servidor.sql`): quita la política de INSERT pública de `contact_messages`. **Correrla DESPUÉS de publicar este código en producción**: `main` todavía inserta desde el navegador y, si se corre antes, el formulario de contacto de producción deja de guardar mensajes.
- **Turnstile (opcional).** Con `NEXT_PUBLIC_TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY` se muestra el widget (`src/components/security/turnstile-widget.tsx`; el script de `challenges.cloudflare.com` se carga solo donde está el widget) en contacto, Avísame, `/checkout` y `/checkout/productos`, y el servidor lo verifica (`src/lib/security/turnstile.ts`). Token vacío o rechazado → 403 `code: "captcha"`. Si Cloudflare no responde se deja pasar (sigue el límite). Sin las variables todo funciona como antes. La CSP (`frame-src`) incluye `https://challenges.cloudflare.com`.
- **Contraseña de Precios (B4).** Comparación en tiempo constante (scrypt + `timingSafeEqual`; el código inicial se compara por SHA-256). El código de fábrica solo vale si no hay contraseña guardada (066) ni `PRICING_UNLOCK_CODE`; en ese caso Configuración muestra un aviso para cambiarla. Límite de intentos fallidos arriba.
- **Reenvío de verificación (S4).** Antes se generaba el enlace con `generateLink({ type: 'signup', password })`, que obliga a mandar una contraseña (aleatoria) para una cuenta existente sin confirmar. Ahora usa `type: 'magiclink'` (sin contraseña): al abrirlo Supabase confirma el correo e inicia sesión. Si falla, se usa el reenvío estándar de Supabase.

## Envíos con Envia.com (migración 074)

Requiere `supabase/migrations/074_envios_envia.sql` (después de la 064; crea `admin_private_settings` si la 066 no se corrió). **Sin la 074 todo funciona como antes**: envío con la tarifa fija de Configuración › Envío y guía capturada a mano; Configuración y el pedido avisan que falta.

- **Cliente de servidor** (`src/lib/shipping/envia.ts`, sin imports de Next): cotizar (`rateCarrier`, `rateAll`: una paquetería por petición, en paralelo con `Promise.allSettled` y 8 s de límite cada una), `generateLabel`, `cancelLabel`, `schedulePickup` (horas como enteros), `trackShipments` (generaltrack), `lookupZip` (geocodes, sin token), `listWebhooks`/`createWebhook` y `verifyWebhookSignature`. Envia manda errores con **HTTP 200 y `meta: "error"`**: se revisa siempre, además de 401 (`auth`), 402 (`no_balance`), 5xx y timeout (`EnviaError` con código). Los montos pueden venir como texto: `toAmount`.
- **Variables:** `ENVIA_API_TOKEN` (sin ella: tarifa fija), `ENVIA_ENV` = `production` (por omisión) o `test` (`api-test.envia.com` / `queries.test.envia.com`), `ENVIA_WEBHOOK_SECRET` y `SHIPPING_QUOTE_SECRET` (opcionales). El navegador nunca llama a Envia, así que la CSP no cambia.
- **Configuración** (`shipping_settings`, una fila, solo service role; panel: Configuración › «Envíos con Envia», `/api/admin/shipping/settings` y `/tools`). Valores por omisión:
  - Modo de cobro: **`fijo`** (lo de siempre). `envia` = cotización en vivo; solo se activa con la 074, el modo elegido, `ENVIA_API_TOKEN` y el origen completo.
  - `zonas` (migración 077) = dos tarifas según el estado del C. P. de entrega: `zones = {nearPrice, farPrice, nearStates}`, por omisión $600 para Jalisco, Aguascalientes, Colima, Guanajuato, Michoacán, Nayarit y Zacatecas, y $900 para el resto. No llama a Envia, no ofrece exprés, respeta el envío gratis y obliga el seguro en las guías. Un C. P. que no es de ningún estado se rechaza (`unknown_zip`).
  - Paqueterías: Estafeta, FedEx, DHL y Paquetexpress (también UPS, Sendex, AMPM y 99 Minutos). Servicios en sucursal (`_od`/`_do` o `dropOff ≠ 0`): **no**.
  - Margen fijo $0 y 0 %; el precio al cliente se redondea hacia arriba al peso.
  - Envío gratis desde `free_shipping_from` (store_settings) también en modo envia, **solo el estándar** (igual que en modo fijo); la tienda absorbe la guía.
  - Seguro: **no**. Con él se manda `packages[].additionalServices: [{ service: "envia_insurance", data: { amount } }]` por el subtotal (costo extra). `declaredValue` (valor aproximado, no asegurado) se manda siempre.
  - Origen: nombre, teléfono, calle, número, colonia, ciudad, estado (código de 2 letras) y C. P.; la primera vez se prellena con la dirección de Configuración y el C. P. se valida con geocodes.
  - Paquete: 0.3 kg, 15 × 10 × 5 cm, **+0.01 kg por par/pieza** del pedido.
  - Recolección: 09:00 a 18:00.
  - «Probar cotización» cotiza a un C. P. de ejemplo con lo que hay en el formulario (sin guardar) y muestra costo de Envia, precio al cliente y cuál sería Estándar/Exprés.
- **Checkout de broqueles** (`/checkout`, modo envia): al escribir el C. P. (5 dígitos, con espera de 450 ms) y cada vez que cambia el carrito, el navegador llama `POST /api/shipping/quote` con el C. P. y el carrito (cantidades). Límite: 20 por IP cada 10 min y 150 al día. El servidor calcula mercancía y peso, valida el C. P. (geocodes; inexistente → aviso), cotiza (caché de 10 min por C. P. y peso) y devuelve **Estándar** (la terrestre más barata) y **Exprés** (la más barata cuyo servicio se llama express/next_day/saver…; se clasifica por nombre porque en producción varios «ground» traen 1 día), con precio final, días y paquetería. Cada opción lleva un `quoteToken` HMAC (`src/lib/shipping/quote.ts`; secreto `SHIPPING_QUOTE_SECRET` o derivado de `SUPABASE_SERVICE_ROLE_KEY` con etiqueta) con C. P., método, paquetería, servicio, costo de Envia, precio cobrado, peso, mínimo del envío gratis y vencimiento (30 min). `/api/pedidos` lo verifica (`resolveCheckoutShipping`): firma, vencimiento, C. P. del pedido, método, peso del carrito y, si era gratis, que la mercancía siga llegando; si algo no cuadra responde 409 `shipping_changed` y la página recotiza. **El precio del envío nunca sale del navegador.** Si Envia falla o no hay tarifas, la página muestra la tarifa fija con aviso y manda el pedido sin token (se cobra la fija): nunca se bloquea la venta. El pedido guarda `envia_carrier`, `envia_service`, `envia_quoted_cost` y `shipping_charged`.
- **Checkout anterior de productos** (`/api/checkout`, `/checkout/productos`): sin cambios; ahí los precios ya incluyen el envío (`shipping_cost = 0`). Sus guías también se pueden crear desde el panel.
- **Panel › Pedidos › detalle › «Guía de envío (Envia)»** (`/api/admin/shipping/orders/[id]`, `guardAdmin`, lógica en `src/lib/shipping/order-actions.ts`):
  - «Crear guía» (solo pagados): propone la paquetería cotizada en el checkout, destino editable (calle y número exterior se separan de la dirección; colonia con las del C. P.), peso y medidas editables, «Recotizar» y opción de ver las paqueterías excluidas. Muestra el costo y pide confirmar («Se cobrarán $X del saldo de Envia»). El servidor recotiza antes de cobrar: si el costo cambió más de $1 responde 409 sin generar. Al crearla guarda guía, etiqueta, link de rastreo, costo y paquete, y pasa el pedido a «Enviado» con `changeOrderStatus` (correo al cliente con el rastreo de Envia). Un pedido con guía activa no genera otra.
  - «Imprimir etiqueta» (PDF 4×6 de Envia), «Rastrear», «Actualizar rastreo» (generaltrack), «Programar recolección» (fecha de hoy a 14 días y horario; vacío = el de Configuración) y «Cancelar guía» (confirmación; informa el reembolso; limpia la guía y regresa el pedido a «Procesando» sin correo).
- **Rastreo.** `POST /api/envia/webhook` (tipo 3, `tracking.simple`): firma obligatoria `X-Webhook-Signature = v1=hex(HMAC-SHA256(secreto, "${X-Webhook-Timestamp}.${X-Webhook-Event}.${cuerpo}"))` con comparación en tiempo constante; timestamp (milisegundos) de más de 10 min se rechaza; deduplica por `X-Webhook-Id` (`envia_webhook_events`); sin secreto responde 503 y no procesa; si falla al guardar responde 500 y libera el id para que Envia reintente. Guarda `tracking_status`, `tracking_events` (máx. 60) y `tracking_updated_at`; con `Delivered` pasa el pedido a «Entregado» con el flujo de siempre, una sola vez. «Mis pedidos», la página del pedido y el correo usan el `trackUrl` de Envia (`orderTrackingUrl` en `src/lib/orders/tracking.ts`, solo https); las guías capturadas a mano siguen con el link de DHL.
- **Registrar el webhook:** Configuración › «Registrar webhook en Envia» (ya publicado el sitio): busca el de `NEXT_PUBLIC_SITE_URL/api/envia/webhook`, lo crea si no existe (`POST /webhooks`, `type_id` 3), lee su `auth_token` y lo guarda en `admin_private_settings.envia_webhook_secret` (nunca en `store_settings` ni en el navegador). Solo si no se puede guardar, lo muestra una vez para ponerlo en Vercel como `ENVIA_WEBHOOK_SECRET` (que siempre tiene prioridad).
- **Datos privados:** `shipping_settings`, `envia_webhook_events` y `admin_private_settings` no tienen permisos para anon ni authenticated. Las columnas nuevas de `orders` siguen las políticas existentes de la tabla (el cliente ve las de sus propios pedidos).
- **Pruebas:** `node --no-warnings scripts/test-envia.mjs` (Envia y Supabase simulados; el `fetch` real queda bloqueado). Una cotización real de solo lectura (dic/2026, GDL 44100, 0.3 kg) dio Estándar FedEx ground $149.46 / Exprés Estafeta express $200 a CDMX 06600, y Paquetexpress ground $158 / Estafeta express $200 a Monterrey 64000; Redpack respondió «not available».
- **Probar guías sin costo:** pedir a Envia un token del ambiente de pruebas y poner `ENVIA_ENV=test` en un ambiente de vista previa. Con el token de producción, crear una guía cobra del saldo.

## Migraciones del rediseño

Se corren en el SQL Editor de Supabase, en orden; todas se pueden correr más de una vez: 061 (prospectos), 062 (pago), 063 (textos y secciones), 064 (reglas de la tienda y paquetes), 065 (fotos, enlaces y referencias), 066 (contacto, efectivo, contraseña de Precios), 067 (paquetes de cualquier número de pares), 068 (menú principal y pie), 069 (biblioteca de medios y video), 070 (cierra permisos de productos y Storage) , 071 (activa RLS en categorías, tallas, imágenes y especificaciones) y 072 (activa RLS en blog, mensajes de contacto, direcciones y tablas antiguas); estas tres urgen también en producción. La 073 (contacto solo por el servidor) va al final y **solo después de publicar el código** que manda el formulario por la API: ver «Seguridad». La 074 (envíos con Envia) se puede correr en cualquier momento después de la 064; sin ella el envío sigue con la tarifa fija. La 077 (envío por zonas) va después de la 074 y no cambia el cobro hasta activar «Tarifa por zona» en el panel.

## Pendiente del cliente

Todo se captura en el panel, en Configuración (migraciones 062, 064 y 066); mientras tanto el sitio usa valores de respaldo.

- Datos bancarios para transferencia: banco, beneficiario y CLABE.
- Costo de envío: fijo, gratis a partir de cierto monto, o vacío para "por confirmar".
- Razón social, RFC y domicilio fiscal para la página Legal.
- Política de cambios y devoluciones, y si hay recogida en tienda y facturación (CFDI), para agregarlas a Preguntas frecuentes.
- Fotos y costos de los modelos próximos que no estén en el diseño.
