import { useMemo } from 'react';
import { DATASETS, generate, type DatasetKind } from '../datasets/index.ts';
import { ACTIVATIONS } from '../engine/activations.ts';
import { parameterCount } from '../engine/network.ts';
import type { Pace } from '../records/prefs.ts';
import { ACTIVATION_NAMES, DATASET_NAMES, DEFAULT_SETUP, LIMITS } from '../setup/schema.ts';
import { actions, useStore } from '../state/store.ts';
import { fitView, toPixel } from '../state/view.ts';
import { whole } from './format.ts';
import { Button, Choice, linearScale, logScale, NumberField, Popover, Segmented } from './ui.tsx';

const SCALES = {
  n: linearScale(LIMITS.n), noise: linearScale(LIMITS.noise), trainFrac: linearScale(LIMITS.trainFrac),
  lr: logScale(LIMITS.lr), l2: logScale(LIMITS.l2, 0.0001), batchSize: linearScale(LIMITS.batchSize),
  seed: linearScale(LIMITS.seed),
};

/** Drawn from the real generator, so the picture is the data. */
function Thumbnail({ dataset }: { dataset: DatasetKind }) {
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
  return <svg className="thumb" viewBox="0 0 34 34" width="34" height="34" aria-hidden="true">{marks}</svg>;
}

function DataSettings() {
  const setup = useStore((s) => s.setup);
  return (
    <div className="settings">
      <p className="note">The network must learn to tell circles from triangles. Changing the data starts a new run.</p>
      <fieldset className="datasets">
        <legend className="sr-only">Dataset</legend>
        {DATASETS.map((d) => (
          <label key={d}>
            <input type="radio" name="dataset" value={d} checked={setup.dataset === d} onChange={() => actions.change({ dataset: d })} />
            <span><Thumbnail dataset={d} />{DATASET_NAMES[d]}</span>
          </label>
        ))}
      </fieldset>
      <NumberField label="Points" value={setup.n} limits={LIMITS.n} scale={SCALES.n} integer onCommit={(n) => actions.change({ n })} />
      <NumberField label="Noise" hint="How messy the shapes are." value={setup.noise} limits={LIMITS.noise} scale={SCALES.noise} onCommit={(noise) => actions.change({ noise })} />
      <NumberField label="Training share" hint="The rest is hidden from training and used as a fair test." value={setup.trainFrac} limits={LIMITS.trainFrac} scale={SCALES.trainFrac} percentage
        onCommit={(trainFrac) => actions.change({ trainFrac })} />
      <div className="seed">
        <NumberField label="Seed" hint="The same seed always gives the same points and the same run." value={setup.seed} limits={LIMITS.seed} scale={SCALES.seed} integer slider={false}
          onCommit={(seed) => actions.change({ seed })} />
        <Button icon="dice" aria-label="Random seed" title="Pick a random seed"
          onClick={() => actions.change({ seed: crypto.getRandomValues(new Uint32Array(1))[0]! % 100000 })} />
      </div>
    </div>
  );
}

function NetworkSettings() {
  const setup = useStore((s) => s.setup);
  const { hidden } = setup;
  const setLayer = (index: number, units: number) => actions.change({ hidden: hidden.map((u, l) => (l === index ? units : u)) });
  return (
    <div className="settings">
      <p className="note">More units can draw more complicated borders, but need more examples. Changing the network starts a new run.</p>
      <ol className="layers">
        {hidden.map((units, l) => (
          <li key={l}>
            <span>Layer {l + 1}</span>
            <Button icon="minus" look="quiet" aria-label={`Fewer units in layer ${l + 1}`} disabled={units <= LIMITS.units.min}
              why="A layer needs at least one unit" onClick={() => setLayer(l, units - 1)} />
            <output aria-label={`Units in layer ${l + 1}`}>{units}</output>
            <Button icon="plus" look="quiet" aria-label={`More units in layer ${l + 1}`} disabled={units >= LIMITS.units.max}
              why="Layers hold at most 32 units" onClick={() => setLayer(l, units + 1)} />
            <Button icon="close" look="quiet" aria-label={`Remove layer ${l + 1}`} onClick={() => actions.change({ hidden: hidden.filter((_, k) => k !== l) })} />
          </li>
        ))}
      </ol>
      {hidden.length === 0 && <p>No hidden layers. This is a linear classifier: it can only draw one straight border.</p>}
      <Button icon="plus" className="full" disabled={hidden.length >= LIMITS.layers.max} why="Five hidden layers is the limit"
        onClick={() => actions.change({ hidden: [...hidden, hidden.at(-1) ?? 4] })}>Add layer</Button>
      <Choice label="Activation" value={setup.activation} onChange={(activation) => actions.change({ activation })}
        options={ACTIVATIONS.map((value) => ({ value, label: ACTIVATION_NAMES[value] }))} />
      <p className="note">The bend each unit adds. Without one, any network draws a straight line.</p>
      <p className="count"><span>Numbers to learn</span><output data-testid="parameters">{whole(parameterCount(hidden))}</output></p>
    </div>
  );
}

function LearningSettings() {
  const setup = useStore((s) => s.setup);
  return (
    <div className="settings">
      <p className="note">These can change while training runs. Each change is marked on the chart.</p>
      <NumberField label="Learning rate" hint="How big each correction is. Too small is slow, too big overshoots." value={setup.lr} limits={LIMITS.lr} scale={SCALES.lr} onCommit={(lr) => actions.change({ lr })} />
      <NumberField label="Batch size" hint="How many points it looks at before each correction." value={setup.batchSize} limits={LIMITS.batchSize} scale={SCALES.batchSize} integer
        onCommit={(batchSize) => actions.change({ batchSize })} />
      <NumberField label="L2 penalty" hint="Pulls weights toward zero, which keeps the border smooth." value={setup.l2} limits={LIMITS.l2} scale={SCALES.l2} onCommit={(l2) => actions.change({ l2 })} />
      <div className="field row"><span id="optimizer-name">Optimizer</span>
        <Segmented label="Optimizer" value={setup.optimizer} onChange={(optimizer) => actions.change({ optimizer })}
          options={[{ value: 'sgd', label: 'SGD' }, { value: 'adam', label: 'Adam' }]} />
      </div>
      <p className="note">SGD follows the slope directly. Adam also remembers recent slopes and adapts each step.</p>
    </div>
  );
}

export function SpeedChoice() {
  const pace = useStore((s) => s.prefs.pace);
  return (
    <Choice<Pace> label="Speed" value={pace} onChange={actions.setPace}
      options={[{ value: 'slow', label: 'Slow, 3 epochs/s' }, { value: 'steady', label: 'Steady, 20 epochs/s' }, { value: 'max', label: 'Full speed' }]} />
  );
}

/** The whole setup at a glance. Each item opens its own controls. */
export function SetupBar() {
  const setup = useStore((s) => s.setup);
  return (
    <div className="setup-bar" role="group" aria-label="Setup">
      <Popover label="Data" value={`${DATASET_NAMES[setup.dataset]}, ${whole(setup.n)} points`} picture={<Thumbnail dataset={setup.dataset} />}><DataSettings /></Popover>
      <Popover label="Network" value={`${setup.hidden.length ? setup.hidden.join(' × ') : 'No layers'}, ${ACTIVATION_NAMES[setup.activation]}`}><NetworkSettings /></Popover>
      <Popover label="Learning" value={`${setup.optimizer === 'adam' ? 'Adam' : 'SGD'}, rate ${setup.lr}`}><LearningSettings /></Popover>
    </div>
  );
}

/** Everything in one list, for small screens. */
export function SetupPanel() {
  return (
    <div className="setup">
      <section aria-labelledby="setup-data"><h3 id="setup-data">Data</h3><DataSettings /></section>
      <section aria-labelledby="setup-network"><h3 id="setup-network">Network</h3><NetworkSettings /></section>
      <section aria-labelledby="setup-learning"><h3 id="setup-learning">Learning</h3><LearningSettings /><SpeedChoice /></section>
    </div>
  );
}
