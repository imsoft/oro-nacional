"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Upload, Trash2, Check } from "lucide-react";
import { PanelLoading, Pill } from "@/components/admin/panel/ui";
import { ConfirmDialog, PanelCard, PanelHead, Spinner } from "@/components/admin/panel/kit";
import {
  getAllHeroImages,
  replaceHeroImage,
  deleteHeroImage,
  uploadHeroImage,
  type HeroImage,
} from "@/lib/supabase/hero-images";

export default function HeroImagesAdmin() {
  const t = useTranslations('admin.hero');
  const [heroImages, setHeroImages] = useState<HeroImage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [imageToDelete, setImageToDelete] = useState<HeroImage | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Los setState van en el callback de la promesa, no de forma síncrona, para que el
  // efecto de montaje pueda llamarla (isLoading ya inicia en true)
  const fetchHeroImages = () =>
    getAllHeroImages().then((images) => {
      setHeroImages(images);
      setIsLoading(false);
    });

  // Recarga con indicador de carga (después de subir, reemplazar o eliminar)
  const loadHeroImages = async () => {
    setIsLoading(true);
    await fetchHeroImages();
  };

  useEffect(() => {
    fetchHeroImages();
  }, []);

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
    heroImage?: HeroImage
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      alert(t('invalidFileType') || 'Por favor selecciona un archivo de imagen válido.');
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      alert(t('fileTooLarge') || 'El archivo es demasiado grande. Máximo 5MB.');
      return;
    }

    try {
      if (heroImage) {
        // Replace existing image
        const index = heroImages.findIndex((img) => img.id === heroImage.id);
        setUploadingIndex(index);
        const updatedImage = await replaceHeroImage(heroImage.id, file);
        if (updatedImage) {
          await loadHeroImages();
        } else {
          alert(t('uploadError') || 'Error al subir la imagen. Por favor intenta de nuevo.');
        }
      } else {
        // Add new image (if less than 3)
        if (heroImages.length >= 3) {
          alert(t('maxImagesReached') || 'Ya tienes el máximo de 3 imágenes.');
          return;
        }
        setUploadingIndex(heroImages.length);
        // El orden real (max + 1) se calcula en uploadHeroImage; este valor es solo un respaldo
        const nextOrder = heroImages.reduce((max, img) => Math.max(max, img.display_order), -1) + 1;
        const newImage = await uploadHeroImage(file, nextOrder);
        if (newImage) {
          await loadHeroImages();
        } else {
          alert(t('uploadError') || 'Error al subir la imagen. Por favor intenta de nuevo.');
        }
      }
    } catch (error) {
      console.error('Error uploading image:', error);
      alert(t('uploadError') || 'Error al subir la imagen. Por favor intenta de nuevo.');
    } finally {
      setUploadingIndex(null);
    }
  };

  const handleDeleteClick = (image: HeroImage) => {
    setImageToDelete(image);
    setDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!imageToDelete) return;

    setIsDeleting(true);
    try {
      const success = await deleteHeroImage(imageToDelete.id);
      if (success) {
        await loadHeroImages();
        setDeleteDialogOpen(false);
        setImageToDelete(null);
      } else {
        alert(t('deleteError') || 'Error al eliminar la imagen. Por favor intenta de nuevo.');
      }
    } catch (error) {
      console.error('Error deleting image:', error);
      alert(t('deleteError') || 'Error al eliminar la imagen. Por favor intenta de nuevo.');
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading) {
    return <PanelLoading text="Cargando fotos…" />;
  }

  return (
    <div className="c-contenido pn-stack">
      <PanelHead title={t('title')} sub={t('subtitle')} />

      <PanelCard
        title={t('imagesTitle')}
        sub={t('imagesDescription')}
        actions={<span className="pn-muted" style={{ fontSize: 12.5 }}>{heroImages.length} de 3</span>}
      >
        <div className="pn-herogrid">
          {/* Fotos actuales */}
          {heroImages.map((image, index) => (
            <div key={image.id} className="pn-media">
              <div className="pn-hero-img">
                <Image src={image.image_url} alt={`${t('image')} ${index + 1} de la portada`} fill className="object-cover" />
                {uploadingIndex === index && (
                  <div className="pn-hero-busy" role="status">
                    <Spinner size={22} />
                    <span className="pn-sr">Subiendo…</span>
                  </div>
                )}
              </div>
              <div className="pn-media-b">
                <span className="pn-actions">
                  <strong>
                    {t('image')} {index + 1}
                  </strong>
                  {image.is_active && (
                    <Pill tone="ok">
                      <Check className="h-3 w-3" aria-hidden="true" style={{ marginRight: 3 }} />
                      {t('active')}
                    </Pill>
                  )}
                </span>
                <span className="pn-actions">
                  <button
                    type="button"
                    className="btn btn-line btn-sm"
                    disabled={uploadingIndex !== null}
                    onClick={() => document.getElementById(`file-${image.id}`)?.click()}
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    {t('replace')}
                  </button>
                  <input
                    id={`file-${image.id}`}
                    type="file"
                    accept="image/*"
                    hidden
                    aria-label={`${t('replace')} ${t('image')} ${index + 1}`}
                    onChange={(e) => handleFileChange(e, image)}
                  />
                  <button
                    type="button"
                    className="btn btn-red btn-sm btn-icon"
                    disabled={uploadingIndex !== null}
                    aria-label={`${t('delete')} ${t('image')} ${index + 1}`}
                    onClick={() => handleDeleteClick(image)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </span>
              </div>
            </div>
          ))}

          {/* Espacio para una foto nueva (máximo 3) */}
          {heroImages.length < 3 && (
            <div>
              <button
                type="button"
                onClick={() => document.getElementById('file-new')?.click()}
                disabled={uploadingIndex !== null}
                className="pn-drop pn-hero-add"
              >
                {uploadingIndex === heroImages.length ? (
                  <>
                    <Spinner size={22} />
                    <span>Subiendo…</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-6 w-6" aria-hidden="true" />
                    <strong>{t('uploadNew')}</strong>
                  </>
                )}
              </button>
              <input
                id="file-new"
                type="file"
                accept="image/*"
                hidden
                aria-label={t('uploadNew')}
                onChange={(e) => handleFileChange(e)}
              />
            </div>
          )}
        </div>

        <div className="pn-box" style={{ marginTop: 14 }}>
          <h3 className="pn-h3">{t('tips')}</h3>
          <ul className="pn-tips">
            <li>{t('tip1')}</li>
            <li>{t('tip2')}</li>
            <li>{t('tip3')}</li>
          </ul>
        </div>
      </PanelCard>

      {/* Confirmación para eliminar */}
      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title={t('deleteTitle')}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        busy={isDeleting}
        busyLabel={t('deleting')}
        onConfirm={handleDeleteConfirm}
      >
        <p>{t('deleteDescription')}</p>
      </ConfirmDialog>
    </div>
  );
}
