import { useMemo, useState } from 'react';
import { actions, useStore } from '../state/store.ts';
import { fixed } from '../views/format.ts';
import { Button, Check, Modal, Segmented } from '../views/ui.tsx';
import { attention, convolve, type Matrix } from './math.ts';

export function LabsDialog() {
  const open = useStore((s) => s.dialog === 'labs');
  const [lab, setLab] = useState<'convolution' | 'attention'>('convolution');
  return (
    <Modal wide open={open} onClose={() => actions.set({ dialog: null })} title="Labs"
      description="Two building blocks you will meet after dense layers. Both are small enough to check by hand.">
      <Segmented label="Lab" value={lab} onChange={setLab} options={[{ value: 'convolution', label: 'Convolution' }, { value: 'attention', label: 'Attention' }]} />
      {lab === 'convolution' ? <Convolution /> : <AttentionLab />}
    </Modal>
  );
}

/** Editable cell that ignores text until it is a number in range. */
function Cell({ value, label, onChange }: { value: number; label: string; onChange: (x: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const bad = text !== null && (text.trim() === '' || !Number.isFinite(Number(text)) || Math.abs(Number(text)) > 99);
  return (
    <input className="cell" aria-label={label} inputMode="decimal" autoComplete="off" value={text ?? String(value)} aria-invalid={bad}
      onChange={(e) => {
        setText(e.target.value);
        const x = Number(e.target.value);
        if (e.target.value.trim() !== '' && Number.isFinite(x) && Math.abs(x) <= 99) onChange(x);
      }} onBlur={() => setText(null)} />
  );
}

const PICTURE: Matrix = ['0000000', '0011100', '0100010', '0100010', '0100010', '0011100', '0000000'].map((r) => [...r].map(Number));
const KERNELS = {
  vertical: { name: 'Vertical edges', kernel: [[1, 0, -1], [2, 0, -2], [1, 0, -1]] },
  horizontal: { name: 'Horizontal edges', kernel: [[1, 2, 1], [0, 0, 0], [-1, -2, -1]] },
  sharpen: { name: 'Sharpen', kernel: [[0, -1, 0], [-1, 5, -1], [0, -1, 0]] },
  identity: { name: 'Copy', kernel: [[0, 0, 0], [0, 1, 0], [0, 0, 0]] },
} as const;
type KernelName = keyof typeof KERNELS;

const replace = (m: Matrix, r: number, c: number, x: number): Matrix => m.map((row, i) => (i === r ? row.map((v, j) => (j === c ? x : v)) : row));

/** Signed fill: orange for positive, blue for negative, as in the main plots. */
const tint = (x: number, full: number) => ({
  background: x === 0 ? 'var(--plate)' : `color-mix(in oklab, var(${x > 0 ? '--field1' : '--field0'}) ${Math.min(100, (Math.abs(x) / full) * 100).toFixed(0)}%, var(--plate))`,
});

function Convolution() {
  const [input, setInput] = useState<Matrix>(PICTURE);
  const [kernel, setKernel] = useState<Matrix>(KERNELS.vertical.kernel);
  const [[r, c], setAt] = useState<[number, number]>([1, 0]);
  const output = useMemo(() => convolve(input, kernel), [input, kernel]);
  const preset = (Object.keys(KERNELS) as KernelName[]).find((k) => JSON.stringify(KERNELS[k].kernel) === JSON.stringify(kernel));
  const terms = kernel.flatMap((row, i) => row.map((w, j) => ({ w, x: input[r + i]![c + j]! }))).filter(({ w }) => w !== 0);
  return (
    <div className="lab">
      <p className="prose">A 3 × 3 kernel slides over the picture. Each output cell is the sum of nine products. Press pixels to draw, and press an output cell to see where it came from.</p>
      <div className="lab-row">
        <figure>
          <div className="pixels" role="group" aria-label="Input picture, 7 by 7">
            {input.map((row, i) => row.map((v, j) => (
              <button key={`${i}-${j}`} type="button" aria-pressed={v === 1} aria-label={`Pixel row ${i + 1}, column ${j + 1}: ${v}`}
                className={i >= r && i < r + 3 && j >= c && j < c + 3 ? 'in-window' : ''} onClick={() => setInput(replace(input, i, j, 1 - v))}>{v}</button>
            )))}
          </div>
          <figcaption>Input</figcaption>
        </figure>
        <figure>
          <div className="kernel" role="group" aria-label="Kernel, 3 by 3">
            {kernel.map((row, i) => row.map((v, j) => <Cell key={`${i}-${j}`} value={v} label={`Kernel row ${i + 1}, column ${j + 1}`} onChange={(x) => setKernel(replace(kernel, i, j, x))} />))}
          </div>
          <figcaption>Kernel</figcaption>
          <label className="inline-field">Preset
            <select value={preset ?? 'custom'} onChange={(e) => setKernel(KERNELS[e.target.value as KernelName].kernel)}>
              {!preset && <option value="custom">Custom</option>}
              {(Object.keys(KERNELS) as KernelName[]).map((k) => <option key={k} value={k}>{KERNELS[k].name}</option>)}
            </select>
          </label>
        </figure>
        <figure>
          <div className="output" role="group" aria-label="Output, 5 by 5">
            {output.map((row, i) => row.map((v, j) => (
              <button key={`${i}-${j}`} type="button" aria-pressed={i === r && j === c} style={tint(v, 4)} aria-label={`Output row ${i + 1}, column ${j + 1}: ${v}`} onClick={() => setAt([i, j])}>{fixed(v, Number.isInteger(v) ? 0 : 1)}</button>
            )))}
          </div>
          <figcaption>Output</figcaption>
        </figure>
      </div>
      <p className="working num" data-testid="conv-working">{terms.length === 0 ? '0' : terms.map(({ w, x }) => `${fixed(w, Number.isInteger(w) ? 0 : 2)}·${x}`).join(' + ')} = {fixed(output[r]![c]!, Number.isInteger(output[r]![c]!) ? 0 : 2)}</p>
      <p className="note">The kernel is not flipped, which is how deep-learning libraries define convolution. Signal-processing texts flip it first.</p>
      <div className="row-actions"><Button onClick={() => { setInput(PICTURE); setKernel(KERNELS.vertical.kernel); setAt([1, 0]); }}>Restore example</Button></div>
    </div>
  );
}

const WORDS = ['the', 'cat', 'sat', 'down'];
const EXAMPLE = {
  Q: [[1, 0], [0, 2], [2, 1], [1, 2]], K: [[1, 0], [0, 2], [2, 0], [1, 1]], V: [[1, 0], [0, 1], [1, 1], [0, 0]],
} satisfies Record<string, Matrix>;

function AttentionLab() {
  const [m, setM] = useState<Record<'Q' | 'K' | 'V', Matrix>>(EXAMPLE);
  const [scaled, setScaled] = useState(true);
  const [causal, setCausal] = useState(false);
  const [row, setRow] = useState(1);
  const { scores, weights, output } = useMemo(() => attention(m.Q, m.K, m.V, { scaled, causal }), [m, scaled, causal]);
  const sum = weights[row]!.reduce((a, b) => a + b, 0);
  return (
    <div className="lab">
      <p className="prose">Each word asks a question (Q). Every word offers a key (K) and a value (V). Matching questions to keys decides how much of each value to blend. The vectors here are made up for illustration, not learned.</p>
      <div className="lab-row">
        {(['Q', 'K', 'V'] as const).map((name) => (
          <figure key={name}>
            <table className="vectors"><tbody>
              {m[name].map((v, i) => (
                <tr key={i}><th scope="row">{WORDS[i]}</th>{v.map((x, d) => <td key={d}><Cell value={x} label={`${name}, ${WORDS[i]}, component ${d + 1}`} onChange={(next) => setM({ ...m, [name]: replace(m[name], i, d, next) })} /></td>)}</tr>
              ))}
            </tbody></table>
            <figcaption>{{ Q: 'Queries', K: 'Keys', V: 'Values' }[name]}</figcaption>
          </figure>
        ))}
        <figure className="scroll-x">
          <table className="weights">
            <thead><tr><td />{WORDS.map((w) => <th key={w} scope="col">{w}</th>)}<th scope="col">Sum</th></tr></thead>
            <tbody>
              {weights.map((w, i) => (
                <tr key={i} className={i === row ? 'chosen' : ''}>
                  <th scope="row"><button type="button" className="link" aria-pressed={i === row} onClick={() => setRow(i)}>{WORDS[i]}</button></th>
                  {w.map((x, j) => <td key={j} style={tint(x, 1)}>{fixed(x, 3)}</td>)}
                  <td data-testid="row-sum">{fixed(w.reduce((a, b) => a + b, 0), 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <figcaption>Attention weights</figcaption>
        </figure>
      </div>
      <div className="row-actions">
        <Check checked={scaled} onChange={() => setScaled(!scaled)}>Divide by √d</Check>
        <Check checked={causal} onChange={() => setCausal(!causal)}>Hide later words</Check>
        <Button onClick={() => { setM(EXAMPLE); setScaled(true); setCausal(false); setRow(1); }}>Restore example</Button>
      </div>
      <p className="working" data-testid="attention-working">
        <strong>{WORDS[row]}</strong>: scores <span className="num">[{scores[row]!.map((s) => (s === -Infinity ? 'hidden' : fixed(s, 2))).join(', ')}]</span>,
        softmax <span className="num">[{weights[row]!.map((w) => fixed(w, 3)).join(', ')}]</span>, which sums to <span className="num">{fixed(sum, 3)}</span>.
        Output <span className="num">[{output[row]!.map((x) => fixed(x, 3)).join(', ')}]</span>.
      </p>
    </div>
  );
}
