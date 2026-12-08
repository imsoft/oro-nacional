"use client";

// Portada de las calculadoras de precios con el diseño del panel. Las
// pestañas Broqueles / Por gramo de la sección Precios llevan a cada una.
import { Gem, Scale } from "lucide-react";
import { Link } from "@/i18n/routing";
import { PanelCard, PanelHead } from "@/components/admin/panel/kit";

export default function PriceCalculatorIndexPage() {
  const calculatorTypes = [
    {
      id: "gramo",
      title: "Calculadora por gramo",
      description: "Calcula precios basados en el peso del oro y factores de costo",
      icon: Scale,
      href: "/admin/calculadora-precios/gramo",
    },
    {
      id: "broquel",
      title: "Calculadora por broquel",
      description: "Calcula precios para productos tipo broquel con precio fijo por pieza",
      icon: Gem,
      href: "/admin/calculadora-precios/broquel",
    },
  ];

  return (
    <div className="c-precios pn-stack">
      <PanelHead title="Calculadoras de precios" sub="Selecciona el tipo de calculadora que deseas utilizar." />

      <div className="pn-calcs">
        {calculatorTypes.map((calc) => {
          const Icon = calc.icon;
          return (
            <Link key={calc.id} href={calc.href} className="card pn-calc">
              <span className="ic">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span style={{ minWidth: 0 }}>
                <h2>{calc.title}</h2>
                <p className="sub">{calc.description}</p>
              </span>
              <span className="pn-go" aria-hidden="true">
                Abrir →
              </span>
            </Link>
          );
        })}
      </div>

      <PanelCard title="Información">
        <ul className="pn-fxlist">
          <li>
            <b>Por gramo:</b> utiliza esta calculadora para productos cuyo precio se calcula en base al peso del oro,
            factores de producción y comisiones variables.
          </li>
          <li>
            <b>Por broquel:</b> utiliza esta calculadora para productos con precio fijo por pieza, como broqueles y aretes
            pequeños.
          </li>
        </ul>
      </PanelCard>
    </div>
  );
}
