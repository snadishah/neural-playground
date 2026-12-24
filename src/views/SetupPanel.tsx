import { useMemo } from 'react';
import { DATASETS, generate, type DatasetKind } from '../datasets/index.ts';
import { ACTIVATIONS } from '../engine/activations.ts';
import { parameterCount } from '../engine/network.ts';
import { ACTIVATION_NAMES, DATASET_NAMES, DEFAULT_SETUP, LIMITS, OPTIMIZER_NAMES, SETUP_LABELS, type Setup } from '../setup/schema.ts';
import { actions, useStore } from '../state/store.ts';
import { fitView, toPixel } from '../state/view.ts';
import { whole } from './format.ts';
import { Button, Choice, linearScale, logScale, NumberField, Segmented } from './ui.tsx';

const SCALES = {
  n: linearScale(LIMITS.n), noise: linearScale(LIMITS.noise), trainFrac: linearScale(LIMITS.trainFrac),
  lr: logScale(LIMITS.lr), l2: logScale(LIMITS.l2, 0.0001), batchSize: linearScale(LIMITS.batchSize),
  seed: linearScale(LIMITS.seed),
};

/** Drawn from the real generator, so the picture is the data. */
export function Thumbnail({ dataset, side = 40 }: { dataset: DatasetKind; side?: number }) {
  const marks = useMemo(() => {
    const data = generate({ ...DEFAULT_SETUP, dataset, n: 60, noise: 0.03, seed: 5 });
    const view = fitView(data);
    return Array.from({ length: data.n }, (_, k) => {
      const [x, y] = toPixel(view, 34, data.raw[k * 2]!, data.raw[k * 2 + 1]!);
      return data.y[k] === 0
        ? <circle key={k} cx={x} cy={y} r="1.5" className="c0" />
        : <path key={k} d={`M${x} ${y - 2}l1.9 3.3h-3.8z`} className="c1" />;
    });
  }, [dataset]);
  return <svg className="thumb" viewBox="0 0 34 34" width={side} height={side} aria-hidden="true">{marks}</svg>;
}

export function DataSettings() {
  const setup = useStore((s) => s.setup);
  return (
    <div className="settings">
      <p>Choose which pattern the network has to learn. A new choice starts a new run, and your old run is saved.</p>
      <fieldset className="datasets">
        <legend className="sr-only">Pattern</legend>
        {DATASETS.map((d) => (
          <label key={d}>
            <input type="radio" name="dataset" value={d} checked={setup.dataset === d} onChange={() => actions.change({ dataset: d })} />
            <span><Thumbnail dataset={d} />{DATASET_NAMES[d]}</span>
          </label>
        ))}
      </fieldset>
      <NumberField label={SETUP_LABELS.n} hint="More dots give it more to learn from." value={setup.n} limits={LIMITS.n} scale={SCALES.n} integer onCommit={(n) => actions.change({ n })} />
      <NumberField label={SETUP_LABELS.noise} hint="How far dots stray from the pattern. Textbooks call this noise." value={setup.noise} limits={LIMITS.noise} scale={SCALES.noise} onCommit={(noise) => actions.change({ noise })} />
      <NumberField label={SETUP_LABELS.trainFrac} hint="The rest become test dots, which it never learns from." value={setup.trainFrac} limits={LIMITS.trainFrac} scale={SCALES.trainFrac} percentage
        onCommit={(trainFrac) => actions.change({ trainFrac })} />
      <div className="seed">
        <NumberField label={SETUP_LABELS.seed} hint="The same number always deals the same dots, so a run can be repeated. Textbooks call this the seed." value={setup.seed} limits={LIMITS.seed} scale={SCALES.seed} integer slider={false}
          onCommit={(seed) => actions.change({ seed })} />
        <Button icon="dice" onClick={() => actions.change({ seed: crypto.getRandomValues(new Uint32Array(1))[0]! % 100000 })}>Shuffle</Button>
      </div>
    </div>
  );
}

const BENDS: Record<Setup['activation'], string> = {
  tanh: 'Squeezes the total to between −1 and 1. A good all-rounder.',
  relu: 'Passes on totals above zero, and nothing below. Used in most large networks.',
  sigmoid: 'Squeezes the total to between 0 and 1.',
  linear: 'No bend at all. The border can only ever be a straight line.',
};

export function NetworkSettings() {
  const setup = useStore((s) => s.setup);
  const { hidden } = setup;
  const setLayer = (index: number, units: number) => actions.change({ hidden: hidden.map((u, l) => (l === index ? units : u)) });
  return (
    <div className="settings">
      <p>Neurons stand in columns called layers. More neurons can draw a more complicated border. A change starts a new run, and your old run is saved.</p>
      <ol className="layers">
        {hidden.map((units, l) => (
          <li key={l}>
            <span>Layer {l + 1}</span>
            <Button icon="minus" aria-label={`Fewer neurons in layer ${l + 1}`} title="One neuron fewer" disabled={units <= LIMITS.units.min}
              why="A layer needs at least one neuron" onClick={() => setLayer(l, units - 1)} />
            <output aria-label={`Neurons in layer ${l + 1}`}>{units}</output>
            <Button icon="plus" aria-label={`More neurons in layer ${l + 1}`} title="One neuron more" disabled={units >= LIMITS.units.max}
              why="A layer holds at most 32 neurons" onClick={() => setLayer(l, units + 1)} />
            <Button icon="trash" look="quiet" aria-label={`Remove layer ${l + 1}`} title="Remove this layer" onClick={() => actions.change({ hidden: hidden.filter((_, k) => k !== l) })} />
          </li>
        ))}
      </ol>
      {hidden.length === 0 && <p>There are no neurons in the middle, so it can only draw one straight border.</p>}
      <Button icon="plus" className="start" disabled={hidden.length >= LIMITS.layers.max} why="Five layers is the limit"
        onClick={() => actions.change({ hidden: [...hidden, hidden.at(-1) ?? 4] })}>Add a layer</Button>
      <div>
        <Choice label={SETUP_LABELS.activation} value={setup.activation} onChange={(activation) => actions.change({ activation })}
          options={ACTIVATIONS.map((value) => ({ value, label: ACTIVATION_NAMES[value] }))} />
        <p className="note">{BENDS[setup.activation]} Textbooks call this the activation.</p>
      </div>
      <p className="count"><span>Numbers it has to learn</span><output data-testid="parameters">{whole(parameterCount(hidden))}</output></p>
    </div>
  );
}

export function LearningSettings() {
  const setup = useStore((s) => s.setup);
  return (
    <div className="settings">
      <p>You can change these at any time, even while it trains. The chart on the Train page marks each change.</p>
      <NumberField label={SETUP_LABELS.lr} hint="Too small and it learns slowly. Too big and it keeps overshooting. Textbooks call this the learning rate." value={setup.lr} limits={LIMITS.lr} scale={SCALES.lr} onCommit={(lr) => actions.change({ lr })} />
      <NumberField label={SETUP_LABELS.batchSize} hint="How many dots it looks at before each correction. Textbooks call this the batch size." value={setup.batchSize} limits={LIMITS.batchSize} scale={SCALES.batchSize} integer
        onCommit={(batchSize) => actions.change({ batchSize })} />
      <NumberField label={SETUP_LABELS.l2} hint="Pulls lines toward zero strength, which keeps the border simple. Textbooks call this the L2 penalty." value={setup.l2} limits={LIMITS.l2} scale={SCALES.l2} onCommit={(l2) => actions.change({ l2 })} />
      <div>
        <div className="field row"><span>{SETUP_LABELS.optimizer}</span>
          <Segmented label="Method" value={setup.optimizer} onChange={(optimizer) => actions.change({ optimizer })}
            options={(['sgd', 'adam'] as const).map((value) => ({ value, label: OPTIMIZER_NAMES[value] }))} />
        </div>
        <p className="note">Simple follows the blame directly. Smart also remembers recent corrections and adapts each step.</p>
      </div>
    </div>
  );
}
