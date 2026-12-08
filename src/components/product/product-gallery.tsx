"use client";

import { useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { videoEmbedUrl, type VideoValue } from "@/lib/media/video";

interface ProductGalleryProps {
  images: string[];
  productName: string;
  /** Video opcional del producto (migración 069): va al final de la galería */
  video?: VideoValue | null;
}

/** Video del producto con controles nativos (archivo) o el reproductor de YouTube/Vimeo. */
function GalleryVideo({ video, poster, title, unsupported }: { video: VideoValue; poster?: string; title: string; unsupported: string }) {
  if (video.provider === "file") {
    return (
      <video
        className="absolute inset-0 h-full w-full bg-black object-contain"
        src={video.src}
        poster={poster}
        controls
        playsInline
        preload="metadata"
        aria-label={title}
      >
        {unsupported}
      </video>
    );
  }
  const src = videoEmbedUrl(video);
  if (!src) return null;
  return (
    <iframe
      className="absolute inset-0 h-full w-full border-0 bg-black"
      src={src}
      title={title}
      loading="lazy"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}

const ProductGallery = ({ images, productName, video = null }: ProductGalleryProps) => {
  const t = useTranslations("product");
  const [selectedImage, setSelectedImage] = useState(0);
  const [imageErrors, setImageErrors] = useState<Set<number>>(new Set());

  // Si no hay imágenes ni video, mostrar placeholder
  if ((!images || images.length === 0) && !video) {
    return (
      <div className="space-y-4">
        <div className="relative aspect-square overflow-hidden rounded-2xl bg-muted flex items-center justify-center">
          <div className="text-center text-muted-foreground">
            <div className="text-6xl mb-4">📷</div>
            <p className="text-lg font-medium">{t("imageUnavailable")}</p>
            <p className="text-sm">{t("imageComingSoon")}</p>
          </div>
        </div>
      </div>
    );
  }

  // Filtrar imágenes que han fallado
  const validImages = (images ?? []).filter((_, index) => !imageErrors.has(index));

  // Si todas las imágenes han fallado (y no hay video), mostrar placeholder
  if (validImages.length === 0 && !video) {
    return (
      <div className="space-y-4">
        <div className="relative aspect-square overflow-hidden rounded-2xl bg-muted flex items-center justify-center">
          <div className="text-center text-muted-foreground">
            <div className="text-6xl mb-4">📷</div>
            <p className="text-lg font-medium">{t("imageUnavailable")}</p>
            <p className="text-sm">{t("imageLoadError")}</p>
          </div>
        </div>
      </div>
    );
  }

  // El video, si lo hay, es la última vista de la galería
  const total = validImages.length + (video ? 1 : 0);
  const current = Math.min(selectedImage, total - 1);
  const showingVideo = !!video && current === validImages.length;
  const videoTitle = t("videoTitle", { name: productName });

  const nextImage = () => {
    setSelectedImage((prev) => (Math.min(prev, total - 1) + 1) % total);
  };

  const prevImage = () => {
    setSelectedImage((prev) => (Math.min(prev, total - 1) - 1 + total) % total);
  };

  const handleImageError = (index: number) => {
    setImageErrors(prev => new Set([...prev, index]));
  };

  return (
    <div className="space-y-4">
      {/* Imagen o video principal */}
      <div className="relative aspect-square overflow-hidden rounded-2xl bg-muted">
        {showingVideo && video ? (
          <GalleryVideo video={video} poster={validImages[0]} title={videoTitle} unsupported={t("videoUnsupported")} />
        ) : (
          <Image
            src={validImages[current]}
            alt={t("imageAlt", { name: productName, number: current + 1 })}
            fill
            className="object-cover"
            priority
            onError={() => handleImageError(current)}
          />
        )}

        {/* Botones de navegación (arriba del video para no tapar sus controles) */}
        {total > 1 && (
          <>
            <Button
              variant="outline"
              size="icon"
              className={`absolute left-4 -translate-y-1/2 bg-white/90 backdrop-blur-sm hover:bg-white ${showingVideo ? "top-10" : "top-1/2"}`}
              onClick={prevImage}
              aria-label={t("previousImage")}
            >
              <ChevronLeft className="h-5 w-5" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className={`absolute right-4 -translate-y-1/2 bg-white/90 backdrop-blur-sm hover:bg-white ${showingVideo ? "top-10" : "top-1/2"}`}
              onClick={nextImage}
              aria-label={t("nextImage")}
            >
              <ChevronRight className="h-5 w-5" />
            </Button>
          </>
        )}

        {/* Indicador de imagen */}
        {total > 1 && !showingVideo && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-2">
            {Array.from({ length: total }, (_, index) => (
              <button
                key={index}
                onClick={() => setSelectedImage(index)}
                className={`h-2 w-2 rounded-full transition-all duration-300 ${
                  index === current
                    ? "bg-[#D4AF37] w-6"
                    : "bg-white/60 hover:bg-white/80"
                }`}
                aria-label={video && index === validImages.length ? t("viewVideo", { name: productName }) : t("viewImage", { number: index + 1 })}
              />
            ))}
          </div>
        )}
      </div>

      {/* Miniaturas */}
      {total > 1 && (
        <div className="grid grid-cols-4 gap-4">
          {validImages.map((image, index) => (
            <button
              key={index}
              onClick={() => setSelectedImage(index)}
              aria-label={t("viewImage", { number: index + 1 })}
              aria-pressed={index === current}
              className={`relative aspect-square overflow-hidden rounded-lg transition-all duration-300 ${
                index === current
                  ? "ring-2 ring-[#D4AF37] ring-offset-2"
                  : "opacity-70 hover:opacity-100"
              }`}
            >
              <Image
                src={image}
                alt=""
                fill
                className="object-cover"
                onError={() => handleImageError(index)}
              />
            </button>
          ))}
          {video && (
            <button
              onClick={() => setSelectedImage(validImages.length)}
              aria-label={t("viewVideo", { name: productName })}
              aria-pressed={showingVideo}
              className={`relative aspect-square overflow-hidden rounded-lg bg-[#1B1515] transition-all duration-300 ${
                showingVideo ? "ring-2 ring-[#D4AF37] ring-offset-2" : "opacity-80 hover:opacity-100"
              }`}
            >
              {validImages[0] && <Image src={validImages[0]} alt="" fill className="object-cover opacity-60" />}
              <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-white">
                <Play className="h-6 w-6 fill-white" aria-hidden="true" />
                <span className="text-xs font-semibold">{t("video")}</span>
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default ProductGallery;
