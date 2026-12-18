/** Fixed decimals with a true minus sign. */
export function fixed(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return String(x);
  const text = x.toFixed(digits);
  if (Math.abs(x) >= 1000) return x.toLocaleString('en', { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace('-', '−');
  return (Number(text) === 0 ? text.replace('-', '') : text).replace('-', '−');
}

/** Four significant digits, switching to powers of ten when that is clearer. */
export function precise(x: number, digits = 4): string {
  if (x === 0) return '0';
  if (!Number.isFinite(x)) return String(x);
  const size = Math.abs(x);
  if (size >= 1e5 || size < 1e-4) {
    const [m, e] = x.toExponential(digits - 1).split('e');
    return `${m!.replace('-', '−')}e${Number(e) < 0 ? '−' : ''}${Math.abs(Number(e))}`;
  }
  return x.toPrecision(digits).replace('-', '−');
}

/** The same number for KaTeX. */
export function tex(x: number, digits = 4): string {
  const text = precise(x, digits).replaceAll('−', '-');
  const [m, e] = text.split('e');
  return e === undefined ? m! : `${m} \\times 10^{${e}}`;
}

/** Parenthesized when negative, for use after an operator. */
export function texFactor(x: number, digits = 4): string {
  return x < 0 ? `(${tex(x, digits)})` : tex(x, digits);
}

export const percent = (x: number, digits = 0) => `${(x * 100).toFixed(digits)}%`;
export const whole = (x: number) => new Intl.NumberFormat('en').format(Math.round(x));
export const subscript = (n: number) => String(n).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)]!);
