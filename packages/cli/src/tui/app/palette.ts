/** An entry of the command palette. */
export interface PaletteItem {
  id: string;
  label: string;
  /** The same as a command, e.g. `cova docs reports`. */
  command?: string;
  group: string;
}

/**
 * How well a query matches a text: all characters of the query in order (fuzzy), higher is better – a match at
 * the start of a word and consecutive characters score more. `undefined` when it does not match.
 */
export function fuzzyScore(query: string, text: string): number | undefined {
  const needle = query.toLowerCase().replace(/\s+/g, '');
  if (!needle) {
    return 0;
  }
  const haystack = text.toLowerCase();
  let score = 0;
  let position = -1;
  let previous = -2;
  for (const char of needle) {
    position = haystack.indexOf(char, position + 1);
    if (position < 0) {
      return undefined;
    }
    const wordStart = position === 0 || /[\s\-_/.·:]/.test(haystack[position - 1]!);
    score += 1 + (wordStart ? 3 : 0) + (position === previous + 1 ? 2 : 0);
    previous = position;
  }
  // shorter texts win between equal matches
  return score - haystack.length / 100;
}

/** Items matching the query, best first; all items in their order without a query. */
export function searchPalette(items: PaletteItem[], query: string): PaletteItem[] {
  if (!query.trim()) {
    return items;
  }
  return items
    .map((item, index) => ({
      item,
      index,
      score: Math.max(
        fuzzyScore(query, `${item.group} ${item.label}`) ?? -Infinity,
        fuzzyScore(query, item.command ?? '') ?? -Infinity,
      ),
    }))
    .filter((candidate) => candidate.score > -Infinity)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((candidate) => candidate.item);
}
