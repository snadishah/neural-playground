import katex from 'katex';
import 'katex/dist/katex.min.css';
import { useMemo } from 'react';

/** Renders app-authored TeX. KaTeX also emits MathML, which screen readers use. */
export default function Tex({ children, block = false }: { children: string; block?: boolean }) {
  const html = useMemo(() => katex.renderToString(children, { displayMode: block, throwOnError: true, strict: 'error', trust: false }), [children, block]);
  return <span className={block ? 'tex block' : 'tex'} dangerouslySetInnerHTML={{ __html: html }} />;
}
