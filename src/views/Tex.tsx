import katex from 'katex';
import 'katex/dist/katex.min.css';
import { useMemo } from 'react';

/** Renders app-authored TeX. KaTeX also emits MathML, which screen readers use. */
export default function Tex({ children, block = false }: { children: string; block?: boolean }) {
  const html = useMemo(() => katex.renderToString(children, { displayMode: block, throwOnError: true, strict: 'error', trust: false }), [children, block]);
  // A block can be wider than a phone, so the keyboard must be able to reach it and scroll it.
  const reach = block ? { tabIndex: 0, role: 'group', 'aria-label': 'Formula' } : {};
  return <span className={block ? 'tex block' : 'tex'} {...reach} dangerouslySetInnerHTML={{ __html: html }} />;
}
