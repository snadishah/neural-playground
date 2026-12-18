/** Theme values for canvas drawing. Read once per theme, straight from theme.css. */
const NAMES = [
  'plate', 'ink', 'ink-2', 'ink-3', 'rule', 'rule-strong', 'class0', 'class1', 'field0', 'field-mid', 'field1', 'contour', 'tile-mid',
] as const;
type Name = (typeof NAMES)[number];
export type Tokens = Record<Name, string> & { readonly sans: string };

let cache: { theme: string; tokens: Tokens } | null = null;

export function tokens(): Tokens {
  const theme = document.documentElement.dataset.theme ?? 'light';
  if (cache?.theme === theme) return cache.tokens;
  const style = getComputedStyle(document.documentElement);
  const entries = [...NAMES, 'sans'].map((name) => [name, style.getPropertyValue(`--${name}`).trim()]);
  cache = { theme, tokens: Object.fromEntries(entries) as Tokens };
  return cache.tokens;
}

/** Accepts #rgb too, because the build shortens #ffffff to #fff. */
export function rgb(hex: string): [number, number, number] {
  const digits = hex.slice(1);
  const value = parseInt(digits.length === 3 ? digits.replace(/./g, '$&$&') : digits, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
