"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { X, Star, GripVertical, ImagePlus } from "lucide-react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Pill } from "@/components/admin/panel/ui";

interface ExistingImage {
  id?: string;
  image_url: string;
  alt_text?: { es: string; en: string };
  display_order: number;
  is_primary: boolean;
}

interface ExistingImageWithId extends Omit<ExistingImage, 'id'> {
  id: string;
}

interface NewImageItem {
  id: string;
  file: File;
  preview: string;
  display_order: number;
  is_primary: boolean;
}

interface ProductImagesManagerProps {
  existingImages: ExistingImage[];
  newImages: File[];
  onExistingImagesChange: (images: ExistingImage[]) => void;
  onNewImagesChange: (images: File[]) => void;
  onDeleteImage: (imageId: string, index: number) => void;
  productName?: string;
  // Imagen nueva elegida como principal (controlada por el formulario para poder guardarla)
  primaryNewImage?: File | null;
  onPrimaryNewImageChange?: (file: File | null) => void;
}

function SortableImageItem({
  image,
  index,
  onDelete,
  onSetPrimary,
  isNew = false,
  productName,
}: {
  image: ExistingImageWithId | NewImageItem;
  index: number;
  onDelete: () => void;
  onSetPrimary: () => void;
  isNew?: boolean;
  productName?: string;
}) {
  const t = useTranslations("admin");

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: image.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const imageUrl = 'preview' in image ? image.preview : image.image_url;

  return (
    <div ref={setNodeRef} style={style} className={`pn-media pn-sortimg${image.is_primary ? " primary" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl}
        alt={productName ? `${productName} - Image ${index + 1}` : `Product image ${index + 1}`}
      />

      {/* Asa para arrastrar y número de orden */}
      <span
        {...attributes}
        {...listeners}
        className="pn-imghandle"
        aria-label={`Mover imagen ${index + 1}`}
        title="Arrastrar para reordenar"
      >
        <GripVertical className="h-4 w-4" aria-hidden="true" />#{index + 1}
      </span>

      <div className="pn-media-b">
        <span className="pn-chips">
          {image.is_primary && <Pill tone="org">{t('productForm.primaryImage') || 'Principal'}</Pill>}
          {isNew && <Pill tone="info">{t('productForm.newImage') || 'Nueva'}</Pill>}
        </span>
        <span className="pn-actions">
          <button
            type="button"
            className={`btn btn-icon ${image.is_primary ? "btn-gold" : "btn-line"}`}
            onClick={onSetPrimary}
            title={t('productForm.setPrimaryImage') || 'Establecer como principal'}
            aria-label={t('productForm.setPrimaryImage') || 'Establecer como principal'}
            aria-pressed={image.is_primary}
          >
            <Star className="h-4 w-4" aria-hidden="true" fill={image.is_primary ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            className="btn btn-red btn-icon"
            onClick={onDelete}
            title={t('productForm.deleteImage') || 'Eliminar imagen'}
            aria-label={t('productForm.deleteImage') || 'Eliminar imagen'}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </span>
      </div>
    </div>
  );
}

export function ProductImagesManager({
  existingImages,
  newImages,
  onExistingImagesChange,
  onNewImagesChange,
  onDeleteImage,
  productName,
  primaryNewImage,
  onPrimaryNewImageChange,
}: ProductImagesManagerProps) {
  const t = useTranslations("admin");
  const [newImagesWithMetadata, setNewImagesWithMetadata] = useState<NewImageItem[]>([]);

  // Convertir File[] a NewImageItem[] con metadata
  useEffect(() => {
    const convertedImages = newImages.map((file, index) => {
      // Buscar si ya existe en el estado para preservar is_primary
      const existingItem = newImagesWithMetadata.find(
        item => item.file.name === file.name && item.file.size === file.size
      );

      return {
        id: `new-${index}-${file.name}`,
        file,
        preview: URL.createObjectURL(file),
        display_order: index,
        is_primary: primaryNewImage !== undefined
          // Controlado por el formulario: la principal es el archivo elegido, o la primera si no hay existentes
          ? (primaryNewImage ? file === primaryNewImage : (index === 0 && existingImages.length === 0))
          : existingItem?.is_primary ?? (index === 0 && existingImages.length === 0),
      };
    });

    // Se guarda en un efecto a propósito: las vistas previas son object URLs (un recurso del
    // navegador) que se crean aquí y se liberan en la limpieza; crearlas durante el render
    // las duplicaría en modo estricto. Además conserva is_primary del estado anterior.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNewImagesWithMetadata(convertedImages);

    // Cleanup URLs cuando el componente se desmonte o las imágenes cambien
    return () => {
      convertedImages.forEach(item => URL.revokeObjectURL(item.preview));
    };
  }, [newImages, existingImages.length, primaryNewImage]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ensure all existing images have valid IDs for DnD
  const existingImagesWithIds: ExistingImageWithId[] = existingImages.map((img, index) => ({
    ...img,
    id: img.id || `temp-${index}-${img.image_url.slice(-20)}`,
  }));

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // Combinar todas las imágenes para un único contexto de DnD
  const allImages = [...existingImagesWithIds, ...newImagesWithMetadata];

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = allImages.findIndex((img) => img.id === active.id);
      const newIndex = allImages.findIndex((img) => img.id === over.id);

      const reorderedImages = arrayMove(allImages, oldIndex, newIndex).map(
        (img, index) => ({
          ...img,
          display_order: index,
        })
      );

      // Separar imágenes existentes y nuevas
      const existingReordered = reorderedImages
        .filter((img): img is ExistingImageWithId => !('preview' in img))
        .map((img, index) => ({ ...img, display_order: index }));

      const newReordered = reorderedImages
        .filter((img): img is NewImageItem => 'preview' in img)
        .map((img, index) => ({ ...img, display_order: index }));

      onExistingImagesChange(existingReordered);

      // Actualizar el orden de los archivos
      const reorderedFiles = newReordered.map(item => item.file);
      onNewImagesChange(reorderedFiles);
    }
  };

  const handleSetPrimary = (imageId: string) => {
    const isNewImage = imageId.startsWith('new-');

    if (isNewImage) {
      // Actualizar nuevas imágenes
      const updatedNew = newImagesWithMetadata.map((img) => ({
        ...img,
        is_primary: img.id === imageId,
      }));
      setNewImagesWithMetadata(updatedNew);
      onPrimaryNewImageChange?.(updatedNew.find((img) => img.is_primary)?.file ?? null);

      // Quitar primary de imágenes existentes
      if (existingImagesWithIds.length > 0) {
        const updatedExisting = existingImagesWithIds.map((img) => ({
          ...img,
          is_primary: false,
        }));
        onExistingImagesChange(updatedExisting);
      }
    } else {
      // Actualizar imágenes existentes
      const updatedExisting = existingImagesWithIds.map((img) => ({
        ...img,
        is_primary: img.id === imageId,
      }));
      onExistingImagesChange(updatedExisting);
      onPrimaryNewImageChange?.(null);

      // Quitar primary de nuevas imágenes
      if (newImagesWithMetadata.length > 0) {
        const updatedNew = newImagesWithMetadata.map((img) => ({
          ...img,
          is_primary: false,
        }));
        setNewImagesWithMetadata(updatedNew);
      }
    }
  };

  const handleDeleteExistingImage = (imageId: string, index: number) => {
    onDeleteImage(imageId, index);
  };

  const handleDeleteNewImage = (index: number) => {
    const filtered = newImages.filter((_, i) => i !== index);
    // Si se quita la imagen nueva marcada como principal, limpiar la selección
    if (primaryNewImage && newImages[index] === primaryNewImage) {
      onPrimaryNewImageChange?.(null);
    }
    onNewImagesChange(filtered);
  };

  const totalImages = allImages.length;

  return (
    <div className="pn-stack">
      {/* Subir nuevas imágenes */}
      <div className="fld">
        <span className="lbl" id="images-lbl">{t('productForm.uploadImages') || 'Subir Imágenes'}</span>
        <label className="up" htmlFor="images" style={{ alignSelf: "flex-start" }}>
          <input
            id="images"
            type="file"
            accept="image/*"
            multiple
            aria-labelledby="images-lbl"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              onNewImagesChange([...newImages, ...files]);
            }}
          />
          <ImagePlus className="h-4 w-4" aria-hidden="true" />
          Elegir fotos
        </label>
        <p className="pn-hint">
          {t('productForm.imagesHint') || 'Puedes subir múltiples imágenes. Arrastra para reordenar y haz clic en la estrella para establecer como principal.'}
        </p>
      </div>

      {/* Todas las imágenes con drag and drop */}
      {totalImages > 0 && (
        <div>
          <h4 className="pn-h3" style={{ marginBottom: 2 }}>
            {t('productForm.allImages') || 'Todas las Imágenes'} ({totalImages})
          </h4>
          <p className="pn-note" style={{ marginBottom: 10 }}>
            {t('productForm.dragToReorder') || 'Arrastra para reordenar. Haz clic en la estrella para establecer como imagen principal.'}
          </p>

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={allImages.map((img) => img.id)}
              strategy={verticalListSortingStrategy}
            >
              <div className="pn-gallery">
                {allImages.map((image, index) => {
                  const isNew = 'preview' in image;
                  const actualIndex = isNew
                    ? newImagesWithMetadata.findIndex(img => img.id === image.id)
                    : existingImagesWithIds.findIndex(img => img.id === image.id);

                  return (
                    <SortableImageItem
                      key={image.id}
                      image={image}
                      index={index}
                      isNew={isNew}
                      onDelete={() =>
                        isNew
                          ? handleDeleteNewImage(actualIndex)
                          : handleDeleteExistingImage(image.id, actualIndex)
                      }
                      onSetPrimary={() => handleSetPrimary(image.id)}
                      productName={productName}
                    />
                  );
                })}
              </div>
            </SortableContext>
          </DndContext>
        </div>
      )}
    </div>
  );
}
