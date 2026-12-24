import { line } from 'd3-shape';
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { type HistoryPoint, type Series } from '../engine/history.ts';
import { SETUP_LABELS } from '../setup/schema.ts';
import { actions, useStore, type Metric } from '../state/store.ts';
import type { Frame } from '../worker/protocol.ts';
import { fixed, percent, precise, whole } from './format.ts';
import { scaleLinear, scaleLog } from './scales.ts';
import { Button, Check, Segmented, useSize } from './ui.tsx';

const METRICS: Record<Metric, { series: Series[]; unit: string; about: string; show: (x: number) => string }> = {
  loss: { series: ['trainLoss', 'valLoss'], unit: 'mistake score', about: 'How wrong it is, counting how sure it was. Lower is better. Textbooks call this the loss.', show: (x) => fixed(x) },
  accuracy: { series: ['trainAcc', 'valAcc'], unit: 'dots right', about: 'The share of dots it gets right. Higher is better.', show: (x) => percent(x, 1) },
  gradient: { series: ['gradNorm'], unit: 'size of correction asked for', about: 'How strongly the last handful of dots asked for a change. It usually shrinks as the network learns. Textbooks call this the gradient.', show: (x) => precise(x, 3) },
};
const NAMES: Record<Series, string> = {
  trainLoss: 'Practice dots', valLoss: 'Test dots', trainAcc: 'Practice dots', valAcc: 'Test dots', gradNorm: 'Last small step',
};
const KIND: Record<Series, string> = {
  trainLoss: 'train', trainAcc: 'train', gradNorm: 'train', valLoss: 'validation', valAcc: 'validation',
};
const PAD = { left: 52, right: 14, top: 10, bottom: 24 };
/** Half the slider's thumb, so its center travels exactly along the chart's axis. */
const THUMB = 9;
/** History holds whole epochs. A pause between two of them adds the exact state on show. */
function upToNow(history: readonly HistoryPoint[], frame: Frame | null): readonly HistoryPoint[] {
  const last = history.at(-1);
  if (!frame || !last || frame.rewoundFrom !== null || frame.step <= last.step) return history;
  return [...history, { ...last, step: frame.step, epoch: frame.epoch, ...frame.metrics }];
}

export function Curves() {
  const recorded = useStore((s) => s.history);
  const frame = useStore((s) => (s.phase === 'training' ? null : s.frame));
  const events = useStore((s) => s.events);
  const baseline = useStore((s) => s.baseline);
  const metric = useStore((s) => s.metric);
  // A frame does not carry a gradient, so that chart keeps to the recorded points.
  const history = useMemo(() => (metric === 'gradient' ? recorded : upToNow(recorded, frame)), [recorded, frame, metric]);
  const hidden = useStore((s) => s.hiddenSeries);
  const phase = useStore((s) => s.phase);
  const shownEpoch = useStore((s) => s.frame?.epoch ?? 0);
  const rewound = useStore((s) => s.frame?.rewoundFrom != null);
  const empty = history.length < 2;
  const [log, setLog] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const [measure, { width, height }] = useSize<HTMLDivElement>();
  const clip = useId();
  const { series, unit, about, show } = METRICS[metric];
  const visible = useMemo(() => METRICS[metric].series.filter((k) => !hidden.includes(k)), [metric, hidden]);
  const withBaseline = baseline !== null && !hidden.includes('baseline');

  const drawn: readonly HistoryPoint[] = history;
  const reference = useMemo((): readonly HistoryPoint[] => baseline?.checkpoint.history ?? [], [baseline]);
  const plot = useMemo(() => {
    const [w, h] = [width - PAD.left - PAD.right, height - PAD.top - PAD.bottom];
    if (w <= 0 || h <= 0) return null;
    const all = [...drawn, ...(withBaseline ? reference : [])];
    const values = all.flatMap((p) => visible.map((k) => p[k])).filter(Number.isFinite);
    const lastEpoch = Math.max(1, drawn.at(-1)?.epoch ?? 0, (withBaseline && reference.at(-1)?.epoch) || 0);
    const x = scaleLinear([0, lastEpoch], [0, w]);
    const positive = values.filter((v) => v > 0);
    const useLog = log && metric !== 'accuracy' && positive.length > 0;
    const y = useLog
      ? scaleLog([Math.min(...positive), Math.max(...positive) * 1.05], [h, 0]).clamp(true)
      : scaleLinear(metric === 'accuracy' ? [Math.min(0.5, ...values), 1] : [0, Math.max(0.1, ...values) * 1.05], [h, 0]);
    const path = (points: readonly HistoryPoint[], key: Series) =>
      line<HistoryPoint>((p) => x(p.epoch), (p) => y(p[key])).defined((p) => !useLog || p[key] > 0)(points) ?? '';
    const ticks = useLog ? y.ticks(4).filter((_, i, all_) => all_.length < 8 || i % Math.ceil(all_.length / 6) === 0) : y.ticks(4);
    return { w, h, x, y, ticks, lines: visible.map((k) => ({ k, d: path(drawn, k), ref: withBaseline ? path(reference, k) : '' })) };
  }, [width, height, drawn, reference, visible, withBaseline, log, metric]);

  const at = cursor === null ? null : drawn[Math.min(cursor, drawn.length - 1)] ?? null;
  const near = (list: readonly HistoryPoint[], epoch: number) =>
    list.length ? list.reduce((a, b) => (Math.abs(b.epoch - epoch) < Math.abs(a.epoch - epoch) ? b : a)) : null;
  const baseAt = at && withBaseline ? near(reference, at.epoch) : null;
  const onKey = (e: KeyboardEvent) => {
    const last = drawn.length - 1;
    const from = cursor ?? last;
    const move: Record<string, number | null> = {
      ArrowLeft: Math.max(0, from - 1), ArrowRight: Math.min(last, from + 1), Home: 0, End: last, Escape: null,
    };
    if (!(e.key in move)) return;
    e.preventDefault();
    setCursor(move[e.key]!);
  };
  // The numbers beside the chart always describe the moment on the map.
  const latest: HistoryPoint | undefined = rewound && frame ? { ...near(history, frame.epoch)!, ...frame.metrics } : history.at(-1);
  const summary = summarize(history, metric, show);
  const lastEpoch = plot ? plot.x.domain()[1]! : 1;
  const dragging = useRef(false);
  const rewindTo = (clientX: number, node: Element) => {
    if (!plot) return;
    const rect = node.getBoundingClientRect();
    rewindToEpoch(plot.x.invert(((clientX - rect.left) * width) / rect.width - PAD.left));
  };

  return (
    <section className="curves" aria-labelledby="curves-title">
      <header className="section-head">
        <h3 id="curves-title">How it learned over time</h3>
        <RewindStatus />
      </header>
      <div className="chart-tools">
        <Segmented compact label="Chart" value={metric} onChange={(m) => actions.set({ metric: m })}
          options={[{ value: 'accuracy', label: 'Dots right' }, { value: 'loss', label: 'Mistake score' }, { value: 'gradient', label: 'Corrections' }]} />
        <p className="note">{about}</p>
      </div>
      <div className="tape">
      <div className="chart" ref={measure} role="group" tabIndex={0} aria-label="Learning chart. Left and right arrows read values." onKeyDown={onKey} onBlur={() => setCursor(null)}
        onPointerDown={(e) => {
          if (e.button !== 0 || empty) return;
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          rewindTo(e.clientX, e.currentTarget);
        }}
        onPointerUp={() => (dragging.current = false)} onPointerCancel={() => (dragging.current = false)}
        onPointerLeave={() => setCursor(null)} onPointerMove={(e) => {
          if (!plot) return;
          if (dragging.current) rewindTo(e.clientX, e.currentTarget);
          const rect = e.currentTarget.getBoundingClientRect();
          const hit = near(drawn, plot.x.invert(((e.clientX - rect.left) * width) / rect.width - PAD.left));
          setCursor(hit ? drawn.indexOf(hit) : null);
        }}>
        {plot && (
          <svg width={width} height={height} role="img" aria-label={summary}>
            <defs>
              <clipPath id={clip}><rect x="0" y="-2" width={plot.w} height={plot.h + 4} /></clipPath>
              <clipPath id={`${clip}-past`}><rect x="0" y="-2" width={Math.max(0, plot.x(shownEpoch))} height={plot.h + 4} /></clipPath>
            </defs>
            <g transform={`translate(${PAD.left} ${PAD.top})`}>
              {plot.ticks.map((v) => (
                <g key={v} transform={`translate(0 ${plot.y(v)})`}>
                  <line x2={plot.w} className="grid" />
                  <text x="-8" dy="0.35em" textAnchor="end">{metric === 'accuracy' ? percent(v) : precise(v, 2).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')}</text>
                </g>
              ))}
              {plot.x.ticks(Math.max(2, Math.floor(plot.w / 90))).map((v) => (
                <g key={v} transform={`translate(${plot.x(v)} ${plot.h})`}><line y2="5" className="axis" /><text y="17" textAnchor={plot.x(v) > plot.w - 12 ? 'end' : 'middle'} dx={plot.x(v) > plot.w - 12 ? PAD.right : 0}>{v.toLocaleString('en')}</text></g>
              ))}
              <line y1={plot.h} y2={plot.h} x2={plot.w} className="axis" />
              <text x="-10" y={plot.h + 17} textAnchor="end" className="axis-title">round</text>
              {events.map((e, i) => (
                <g key={i} transform={`translate(${plot.x(e.epoch)} 0)`} className="event">
                  <line y2={plot.h} /><path d={`M-4 ${plot.h}h8l-4 -6z`} /><title>{`Round ${fixed(e.epoch, 1)}: ${SETUP_LABELS[e.key]} ${e.from} → ${e.to}`}</title>
                </g>
              ))}
              <text x="7" y="9" className="axis-title">{unit}</text>
              <g clipPath={`url(#${clip})`}>
                {plot.lines.map(({ k, ref }) => ref && <path key={`b${k}`} d={ref} className={`curve baseline ${KIND[k]}`} />)}
                {plot.lines.map(({ k, d }) => <path key={k} d={d} className={`curve ${KIND[k]} ${rewound ? 'future' : ''}`} />)}
              </g>
              {rewound && (
                <>
                  <g clipPath={`url(#${clip}-past)`} aria-hidden="true">{plot.lines.map(({ k, d }) => <path key={k} d={d} className={`curve past ${KIND[k]}`} />)}</g>
                  <line className="playhead" x1={plot.x(shownEpoch)} x2={plot.x(shownEpoch)} y2={plot.h + 24} />
                </>
              )}
              {at && (
                <g className="cursor" transform={`translate(${plot.x(at.epoch)} 0)`}>
                  <line y2={plot.h} />
                  {visible.map((k) => <circle key={k} cy={plot.y(at[k])} r="4" className={KIND[k]} />)}
                </g>
              )}
            </g>
          </svg>
        )}
        {at && plot && (
          <div className="tooltip" style={plot.x(at.epoch) > plot.w / 2 ? { right: width - PAD.left - plot.x(at.epoch) + 12 } : { left: PAD.left + plot.x(at.epoch) + 12 }} role="status">
            <strong>Round {fixed(at.epoch, 1)}, small step {whole(at.step)}</strong>
            {visible.map((k) => <span key={k}>{NAMES[k]} <b className="num">{show(at[k])}</b></span>)}
            {baseAt && visible.map((k) => <span key={`b${k}`}>Kept run, {NAMES[k].toLowerCase()} <b className="num">{show(baseAt[k])}</b></span>)}
          </div>
        )}
        {empty && <p className="chart-empty">Nothing here yet. Press Train and the chart draws itself.</p>}
      </div>
      {plot && <Timeline lastEpoch={lastEpoch} style={{ marginLeft: PAD.left - THUMB, width: plot.w + THUMB * 2 }} />}
      </div>
      <p className="note">Drag the handle to go back to any moment. The map goes back with it.</p>
      <div className="series" role="group" aria-label="Lines shown">
        {series.map((k) => (
          <Check key={k} checked={!hidden.includes(k)} onChange={() => actions.toggleSeries(k)}>
            <svg width="26" height="8" aria-hidden="true"><line x1="1" x2="25" y1="4" y2="4" className={`curve ${KIND[k]}`} /></svg>
            {NAMES[k]} <b className="num">{latest ? show(latest[k]) : '–'}</b>
          </Check>
        ))}
        {baseline && (
          <Check checked={withBaseline} onChange={() => actions.toggleSeries('baseline')}>
            <svg width="26" height="8" aria-hidden="true"><line x1="1" x2="25" y1="4" y2="4" className="curve baseline" /></svg>Kept run
          </Check>
        )}
        {metric !== 'accuracy' && <Check checked={log} onChange={() => setLog(!log)}>Zoom in on small values</Check>}
        {phase !== 'training' && !empty && <p className="note" data-testid="chart-summary">{summarize(history, metric, show, true)}</p>}
      </div>
    </section>
  );
}

/** Shows the recorded state closest to an epoch, or the newest one at the end. */
function rewindToEpoch(epoch: number): void {
  const { frame, history, phase } = useStore.getState();
  // While training the tape is not listed yet, but the chart's own points name real steps.
  const places = phase === 'training' ? history : frame?.tape ?? [];
  if (places.length < 2) return;
  const best = places.reduce((a, b) => (Math.abs(b.epoch - epoch) <= Math.abs(a.epoch - epoch) ? b : a));
  actions.rewind(best === places.at(-1) ? null : best.step);
}

/** A handle on the chart's own axis. Every stop is a state that really happened. */
function Timeline({ lastEpoch, style }: { lastEpoch: number; style: React.CSSProperties }) {
  const epoch = useStore((s) => s.frame?.epoch ?? 0);
  const step = useStore((s) => s.frame?.step ?? 0);
  const newest = useStore((s) => s.frame?.rewoundFrom ?? s.frame?.step ?? 0);
  const tape = useStore((s) => s.frame?.tape);
  const phase = useStore((s) => s.phase);
  const replaying = useStore((s) => s.replaying);
  const ready = phase === 'paused' && (tape?.length ?? 0) > 1;
  const usable = ready || phase === 'training';
  return (
    <div className="timeline">
      <Button look="quiet" icon={replaying ? 'pause' : 'replay'} aria-label={replaying ? 'Stop replay' : 'Play it back'} title={replaying ? 'Stop replay' : 'Play your run back from the start'}
        disabled={!ready} why={phase === 'training' ? 'Pause first' : 'Train first, then play it back'} onClick={actions.replay} />
      <input type="range" aria-label="Go back in time" aria-valuetext={`Round ${fixed(epoch, 1)}, small step ${whole(step)} of ${whole(newest)}`} min={0} max={lastEpoch} step="any" value={Math.min(epoch, lastEpoch)}
        style={{ ...style, '--fill': `${(Math.min(epoch, lastEpoch) / lastEpoch) * 100}%` } as React.CSSProperties} aria-disabled={!usable}
        onChange={(e) => { if (usable) rewindToEpoch(Number(e.target.value)); }}
        onKeyDown={(e) => {
          const keys: Record<string, () => void> = {
            ArrowLeft: () => actions.rewindBy(-1), ArrowDown: () => actions.rewindBy(-1), ArrowRight: () => actions.rewindBy(1), ArrowUp: () => actions.rewindBy(1),
            Home: () => actions.rewind(tape?.[0]?.step ?? 0), End: () => actions.rewind(null),
          };
          const run = keys[e.key];
          if (!run) return;
          e.preventDefault();
          if (ready) run();
        }} />
    </div>
  );
}

/** Shown above the chart while an earlier state is on show. */
function RewindStatus() {
  const text = useStore((s) => {
    const { frame } = s;
    if (!frame || frame.rewoundFrom === null) return null;
    return `Showing small step ${frame.step.toLocaleString('en')} of ${frame.rewoundFrom.toLocaleString('en')}`;
  });
  if (!text) return null;
  return (
    <div className="rewind-status">
      <p role="status" data-testid="rewind-status">{text}</p>
      <Button onClick={() => actions.rewind(null)}>Back to now</Button>
    </div>
  );
}

function summarize(history: readonly HistoryPoint[], metric: Metric, show: (x: number) => string, brief = false): string {
  const last = history.at(-1);
  if (!last || last.step === 0) return 'Nothing recorded yet.';
  const { series } = METRICS[metric];
  const now = series.map((k) => `${NAMES[k].toLowerCase()} ${show(last[k])}`).join(', ');
  if (metric === 'gradient') return `Round ${fixed(last.epoch, 1)}: ${show(last.gradNorm)}.`;
  const key = metric === 'loss' ? 'valLoss' : 'valAcc';
  const best = history.reduce((a, b) => ((metric === 'loss' ? b[key] < a[key] : b[key] > a[key]) ? b : a));
  // The current numbers already stand beside the chart, so the visible note skips them.
  return `${brief ? '' : `Round ${fixed(last.epoch, 1)}: ${now}. `}Best on test dots: ${show(best[key])}, at round ${fixed(best.epoch, 1)}.`;
}
