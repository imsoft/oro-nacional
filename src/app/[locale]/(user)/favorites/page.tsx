"use client";

import { Link } from "@/i18n/routing";
import Image from "next/image";
import { useTranslations } from 'next-intl';
import { useFavoritesStore } from "@/stores/favorites-store";
import { Heart, ShoppingCart, Trash2 } from "lucide-react";
import { useCartStore } from "@/stores/cart-store";
import { AccountHead, AccountPage } from "@/components/account/account-parts";

const FavoritesPage = () => {
  const t = useTranslations('favorites');
  const { items, removeFavorite } = useFavoritesStore();
  const { addItem } = useCartStore();

  const handleAddToCart = (item: typeof items[0]) => {
    const priceNumber = parseFloat(item.price.replace(/[^0-9.-]+/g, ""));
    addItem({
      id: item.id,
      name: item.name,
      price: priceNumber,
      image: item.image,
      material: item.material,
      slug: item.slug,
    });
  };

  return (
    <AccountPage width="wide">
      <AccountHead
        eyebrow={t("eyebrow")}
        title={t("title")}
        lead={items.length === 0 ? undefined : t("itemCount", { count: items.length })}
      />

      {items.length === 0 ? (
        <div className="acc-empty">
          <div className="acc-icon">
            <Heart size={28} aria-hidden="true" />
          </div>
          <h2>{t("noFavorites")}</h2>
          <p>{t("noFavoritesDesc")}</p>
          <Link href="/catalog" className="btn btn-gold">
            {t("exploreCatalog")}
          </Link>
        </div>
      ) : (
        <>
          <div className="acc-favs">
            {items.map((item) => (
              <article key={item.id} className="acc-fav">
                <div className="acc-fav-img">
                  <Link href={`/product/${item.slug}`} tabIndex={-1} aria-hidden="true">
                    <Image alt="" src={item.image} fill sizes="(max-width: 600px) 100vw, 320px" style={{ objectFit: "cover" }} />
                  </Link>
                  <button
                    type="button"
                    onClick={() => removeFavorite(item.id)}
                    className="acc-fav-rm"
                    aria-label={t("removeFromFavorites")}
                  >
                    <Heart size={20} fill="currentColor" aria-hidden="true" />
                  </button>
                </div>

                <div className="acc-fav-body">
                  {item.category && <span className="acc-fav-cat">{item.category}</span>}
                  <h2>
                    <Link href={`/product/${item.slug}`}>{item.name}</Link>
                  </h2>
                  {item.material && <p className="acc-fav-m">{item.material}</p>}
                  {item.description && <p className="acc-fav-d">{item.description}</p>}
                  <p className="acc-fav-p">{item.price}</p>
                  <div className="acc-fav-a">
                    <button type="button" onClick={() => handleAddToCart(item)} className="btn btn-gold">
                      <ShoppingCart size={16} aria-hidden="true" />
                      {t("addToCart")}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeFavorite(item.id)}
                      className="btn acc-del"
                      aria-label={`${t("remove")}: ${item.name}`}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <div className="acc-fav-more">
            <Link href="/catalog" className="btn btn-ghost">
              {t("keepShopping")}
            </Link>
            <Link href="/cart" className="btn btn-gold">
              <ShoppingCart size={18} aria-hidden="true" />
              {t("viewCart")}
            </Link>
          </div>
        </>
      )}
    </AccountPage>
  );
};

export default FavoritesPage;
