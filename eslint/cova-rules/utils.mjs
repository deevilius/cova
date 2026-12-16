/**
 * Shared helpers of the COVA ESLint rules.
 */

/** File name with forward slashes, so that the path checks also work on Windows. */
export const normalizedFilename = (context) =>
  (context.filename ?? context.getFilename()).replaceAll('\\', '/');

/** Is the file in a project's `spec/` folder (and not in `src/screenplay`)? */
export const isSpecFile = (context) => {
  const file = normalizedFilename(context);
  return /(^|\/)spec\//.test(file) && !/(^|\/)src\/screenplay\//.test(file);
};

/** Name of a property or member, whether `a.b`, `a['b']` or `{ b: … }`. */
export const keyName = (node) => {
  if (!node) return undefined;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return undefined;
};

export const memberName = (node) => (node.computed ? keyName(node.property) : node.property.name);

/** Static string value of a literal or a template literal without placeholders, otherwise `undefined`. */
export const staticString = (node) => {
  if (!node) return undefined;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return undefined;
};

/** Root identifier of a member chain, e.g. `describe` for `describe.serial.only`. */
export const rootIdentifier = (node) => {
  let current = node;
  while (current && current.type === 'MemberExpression') current = current.object;
  return current && current.type === 'Identifier' ? current.name : undefined;
};
