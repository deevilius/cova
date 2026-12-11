/**
 * Gemeinsame Helfer der Voight-ESLint-Regeln.
 */

/** Dateiname mit Vorwärts-Schrägstrichen, damit die Pfad-Prüfungen auch unter Windows greifen. */
export const normalizedFilename = (context) =>
  (context.filename ?? context.getFilename()).replaceAll('\\', '/');

/** Liegt die Datei in einem `spec/`-Verzeichnis eines Projekts (und nicht in `src/screenplay`)? */
export const isSpecFile = (context) => {
  const file = normalizedFilename(context);
  return /(^|\/)spec\//.test(file) && !/(^|\/)src\/screenplay\//.test(file);
};

/** Name einer Property oder eines Members, egal ob `a.b`, `a['b']` oder `{ b: … }`. */
export const keyName = (node) => {
  if (!node) return undefined;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return undefined;
};

export const memberName = (node) => (node.computed ? keyName(node.property) : node.property.name);

/** Statischer String-Wert eines Literals oder Template-Literals ohne Platzhalter, sonst `undefined`. */
export const staticString = (node) => {
  if (!node) return undefined;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return undefined;
};

/** Wurzel-Identifier einer Member-Kette, z. B. `describe` für `describe.serial.only`. */
export const rootIdentifier = (node) => {
  let current = node;
  while (current && current.type === 'MemberExpression') current = current.object;
  return current && current.type === 'Identifier' ? current.name : undefined;
};
