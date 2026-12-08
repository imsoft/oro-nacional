// Revisión de textos ICU antes de guardar un cambio (cliente y servidor).
// Un texto editado debe conservar los mismos valores ({n}, {count, plural, …})
// y las mismas etiquetas (<strong>…</strong>) que el original; si no, next-intl
// fallaría al pintarlo o perdería el formato.

export interface IcuShape {
  args: Set<string>;
  tags: Set<string>;
  error: string | null;
}

const SYNTAX = "{}<>#|";

/**
 * Lee un mensaje ICU (la parte que usa next-intl) y devuelve los nombres de
 * valores y etiquetas. No es un parser completo: valida llaves, etiquetas y
 * opciones de plural/select, que es lo que puede romper un texto editado.
 */
export function analyzeMessage(message: string): IcuShape {
  const args = new Set<string>();
  const tags = new Set<string>();
  let i = 0;
  const n = message.length;

  const fail = (error: string): IcuShape => ({ args, tags, error });

  // Lee texto hasta el cierre del mensaje actual. Devuelve un error o null.
  const parseText = (depth: number, tagStack: string[]): string | null => {
    while (i < n) {
      const c = message[i];
      if (c === "'") {
        // '' es un apóstrofo; '{…}' es texto literal
        if (message[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (i + 1 < n && SYNTAX.includes(message[i + 1])) {
          const close = message.indexOf("'", i + 1);
          if (close < 0) return "Hay un apóstrofo sin cerrar antes de { o <.";
          i = close + 1;
          continue;
        }
        i++;
        continue;
      }
      if (c === "{") {
        i++;
        const err = parseArgument(depth);
        if (err) return err;
        continue;
      }
      if (c === "}") {
        if (depth === 0) return "Sobra una llave de cierre «}».";
        return null; // fin del submensaje: lo consume quien lo abrió
      }
      if (c === "<") {
        const m = /^<(\/?)([A-Za-z][\w-]*)\s*(\/?)>/.exec(message.slice(i));
        if (m) {
          const [whole, closing, name, selfClosing] = m;
          if (closing) {
            if (tagStack[tagStack.length - 1] !== name) return `La etiqueta </${name}> no corresponde a la que está abierta.`;
            tagStack.pop();
          } else if (!selfClosing) {
            tagStack.push(name);
            tags.add(name);
          } else {
            tags.add(name);
          }
          i += whole.length;
          continue;
        }
      }
      i++;
    }
    return null;
  };

  const skipSpaces = () => {
    while (i < n && /\s/.test(message[i])) i++;
  };

  const parseArgument = (depth: number): string | null => {
    skipSpaces();
    const nameMatch = /^[A-Za-z0-9_]+/.exec(message.slice(i));
    if (!nameMatch) return "Hay una llave «{» sin un nombre de valor válido.";
    args.add(nameMatch[0]);
    i += nameMatch[0].length;
    skipSpaces();
    if (message[i] === "}") {
      i++;
      return null;
    }
    if (message[i] !== ",") return `El valor {${nameMatch[0]}} no está bien cerrado.`;
    i++;
    skipSpaces();
    const typeMatch = /^[a-z]+/.exec(message.slice(i));
    if (!typeMatch) return `Falta el tipo del valor {${nameMatch[0]}}.`;
    const type = typeMatch[0];
    i += type.length;
    skipSpaces();
    if (type === "plural" || type === "select" || type === "selectordinal") {
      if (message[i] !== ",") return `Faltan las opciones de {${nameMatch[0]}, ${type}}.`;
      i++;
      let options = 0;
      let hasOther = false;
      while (i < n) {
        skipSpaces();
        if (message[i] === "}") {
          i++;
          if (options === 0) return `{${nameMatch[0]}, ${type}} no tiene opciones.`;
          if (!hasOther) return `{${nameMatch[0]}, ${type}} necesita la opción «other».`;
          return null;
        }
        const sel = /^(=\d+|[A-Za-z0-9_]+|offset:\s*\d+)/.exec(message.slice(i));
        if (!sel) return `Opción no válida en {${nameMatch[0]}, ${type}}.`;
        i += sel[0].length;
        if (sel[0].startsWith("offset:")) continue;
        if (sel[0] === "other") hasOther = true;
        skipSpaces();
        if (message[i] !== "{") return `La opción «${sel[0]}» necesita su texto entre llaves.`;
        i++;
        const innerStack: string[] = [];
        const err = parseText(depth + 1, innerStack);
        if (err) return err;
        if (innerStack.length) return `La etiqueta <${innerStack[innerStack.length - 1]}> no está cerrada.`;
        if (message[i] !== "}") return "Falta una llave de cierre «}».";
        i++;
        options++;
      }
      return "Falta una llave de cierre «}».";
    }
    // number, date, time con estilo opcional
    const close = message.indexOf("}", i);
    if (close < 0) return "Falta una llave de cierre «}».";
    i = close + 1;
    return null;
  };

  const stack: string[] = [];
  const err = parseText(0, stack);
  if (err) return fail(err);
  if (stack.length) return fail(`La etiqueta <${stack[stack.length - 1]}> no está cerrada.`);
  return { args, tags, error: null };
}

const list = (s: Set<string>, fmt: (x: string) => string) => [...s].map(fmt).join(", ");

/**
 * Compara el texto editado con el original. Devuelve el error para mostrar
 * (role="alert") o null si se puede guardar.
 */
export function validateEdit(original: string, edited: string): string | null {
  if (!edited.trim()) return "El texto no puede quedar vacío.";
  if (edited.length > 5000) return "El texto es demasiado largo (máximo 5,000 caracteres).";
  const a = analyzeMessage(original);
  const b = analyzeMessage(edited);
  if (b.error) return b.error;
  const missingArgs = new Set([...a.args].filter((x) => !b.args.has(x)));
  const extraArgs = new Set([...b.args].filter((x) => !a.args.has(x)));
  const missingTags = new Set([...a.tags].filter((x) => !b.tags.has(x)));
  const extraTags = new Set([...b.tags].filter((x) => !a.tags.has(x)));
  const many = (set: Set<string>) => set.size > 1;
  if (missingArgs.size) {
    return many(missingArgs)
      ? `Faltan ${list(missingArgs, (x) => `{${x}}`)}: se llenan solos en la página, déjalos en el texto.`
      : `Falta ${list(missingArgs, (x) => `{${x}}`)}: se llena solo en la página, déjalo en el texto.`;
  }
  if (extraArgs.size) {
    return `${list(extraArgs, (x) => `{${x}}`)} no ${many(extraArgs) ? "existen" : "existe"} en este texto. Usa solo los valores del original.`;
  }
  if (missingTags.size) {
    return `${many(missingTags) ? "Faltan las etiquetas" : "Falta la etiqueta"} ${list(missingTags, (x) => `<${x}>…</${x}>`)} del texto original.`;
  }
  if (extraTags.size) {
    return `${many(extraTags) ? "Las etiquetas" : "La etiqueta"} ${list(extraTags, (x) => `<${x}>`)} no ${many(extraTags) ? "existen" : "existe"} en este texto.`;
  }
  return null;
}
