"use client";

import { useRouter } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "lucide-react";
import { PanelHead } from "@/components/admin/panel/kit";
import { ProductForm } from "@/components/admin/product-form-multilingual";
import { use } from "react";

interface EditProductPageProps {
  params: Promise<{
    id: string;
  }>;
}

export default function EditProductPage({ params }: EditProductPageProps) {
  const { id } = use(params);
  const router = useRouter();
  const t = useTranslations("admin");

  const handleSuccess = () => {
    router.push("/admin/productos");
  };

  const handleCancel = () => {
    router.back();
  };

  return (
    <div className="c-productos" style={{ maxWidth: 1100 }}>
      <PanelHead
        back={
          <button type="button" onClick={() => router.back()}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t("back")}
          </button>
        }
        title={t("productForm.editProduct")}
        sub={t("productForm.editProductSubtitle")}
      />

      {/* Product Form */}
      <ProductForm
        productId={id}
        onSuccess={handleSuccess}
        onCancel={handleCancel}
      />
    </div>
  );
}
