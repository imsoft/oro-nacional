import type { ReactNode } from "react";

/**
 * Cuerpo de un artículo del blog. El panel guarda el contenido como texto
 * con un markdown sencillo, una línea por párrafo:
 *   # / ## título de sección, ### subtítulo, - o • lista, 1. lista numerada,
 *   --- separador y **negritas** dentro del texto.
 * El primer «# título» se omite si repite el título del artículo (ya es el h1).
 */

/** Negritas en línea: **texto** */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : (
      part
    )
  );
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

type Block =
  | { kind: "h2" | "h3" | "p"; text: string }
  | { kind: "hr" }
  | { kind: "ul" | "ol"; items: string[] };

function parse(content: string, title: string): Block[] {
  const blocks: Block[] = [];
  let skippedTitle = false;

  for (const raw of content.split("\n")) {
    const line = raw.trim();
    if (!line) continue;

    const list = line.match(/^(?:[-•*])\s+(.*)$/);
    const ordered = line.match(/^\d+[.)]\s+(.*)$/);
    const last = blocks[blocks.length - 1];

    if (line.startsWith("### ")) {
      blocks.push({ kind: "h3", text: line.slice(4) });
    } else if (line.startsWith("## ")) {
      blocks.push({ kind: "h2", text: line.slice(3) });
    } else if (line.startsWith("# ")) {
      const text = line.slice(2);
      if (!skippedTitle && blocks.length === 0 && norm(text) === norm(title)) {
        skippedTitle = true;
        continue;
      }
      blocks.push({ kind: "h2", text });
    } else if (/^-{3,}$/.test(line)) {
      blocks.push({ kind: "hr" });
    } else if (list) {
      if (last?.kind === "ul") last.items.push(list[1]);
      else blocks.push({ kind: "ul", items: [list[1]] });
    } else if (ordered) {
      if (last?.kind === "ol") last.items.push(ordered[1]);
      else blocks.push({ kind: "ol", items: [ordered[1]] });
    } else {
      blocks.push({ kind: "p", text: line });
    }
  }
  return blocks;
}

/** Minutos de lectura aproximados (200 palabras por minuto). */
export function readingMinutes(content: string): number {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

export function BlogPostBody({ content, title }: { content: string; title: string }) {
  return (
    <div className="bp-body">
      {parse(content, title).map((b, i) => {
        switch (b.kind) {
          case "h2":
            return <h2 key={i}>{inline(b.text)}</h2>;
          case "h3":
            return <h3 key={i}>{inline(b.text)}</h3>;
          case "hr":
            return <hr key={i} />;
          case "ul":
            return (
              <ul key={i}>
                {b.items.map((it, j) => (
                  <li key={j}>{inline(it)}</li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={i}>
                {b.items.map((it, j) => (
                  <li key={j}>{inline(it)}</li>
                ))}
              </ol>
            );
          default:
            return <p key={i}>{inline(b.text)}</p>;
        }
      })}
    </div>
  );
}
