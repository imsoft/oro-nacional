import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/routing";
import { getBroquelCatalog } from "@/lib/broquel-catalog/server";
import { formatMxn } from "@/lib/broquel-catalog/cart";

/**
 * Paquetes listos en el inicio (sección «Surte tu vitrina de una vez» de
 * Main.dc.html). Reemplaza las categorías viejas (anillos, collares...), que
 * ya redirigen al catálogo de broqueles. Usa las tarjetas del catálogo con
 * los precios calculados en el servidor; cada una lleva a los paquetes del
 * catálogo, donde se agregan al pedido. El inicio completo llega en la etapa 3.
 */
export async function HomePackages() {
  const [t, catalog] = await Promise.all([getTranslations("bcat"), getBroquelCatalog()]);
  if (catalog.packages.length === 0) return null;

  return (
    <div className="on-site on-cat">
      <section className="home-pk" aria-labelledby="home-pk-title">
        <div className="wrap">
          <div className="pk-head">
            <div>
              <div className="eyebrow">{t("packages.eyebrow")}</div>
              <h2 id="home-pk-title" className="gv">
                {t("home.title")}
              </h2>
            </div>
            <Link href="/catalog" className="pklink">
              {t("home.all")}
            </Link>
          </div>
          <div className="pkgrid">
            {catalog.packages.map((p) => {
              const alt = t("packages.alt", { pairs: p.pairs });
              return (
                <article key={p.pairs} className="pkc">
                  <div className="pkph">
                    {p.photo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.photo} alt={alt} loading="lazy" />
                    )}
                    <span className="pkbadge">{`${p.list} · ${p.discount}%`}</span>
                  </div>
                  <div className="pkbd">
                    <h3 className="pkn">{t("cart.packageName", { pairs: p.pairs })}</h3>
                    {catalog.pricesAvailable && (
                      <>
                        <span className="pkpr">{t("packages.from", { price: formatMxn(p.price) })}</span>
                        <span className="pkpp">{t("packages.perPair", { price: formatMxn(p.price / p.pairs) })}</span>
                      </>
                    )}
                    <span className="pkmeta">{t("packages.meta", { models: p.models, pairs: p.pairs })}</span>
                    <span className="pkbox">{t("cart.withBox")}</span>
                    <Link href="/catalog#paquetes" className="pkbtn">
                      {t("home.cta")}
                      <span className="sr-only"> · {t("cart.packageName", { pairs: p.pairs })}</span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
