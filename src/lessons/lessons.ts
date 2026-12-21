import { parameterCount } from '../engine/network.ts';
import { changedKeys, DEFAULT_SETUP, type Setup } from '../setup/schema.ts';
import type { State } from '../state/store.ts';

export interface Verdict { readonly ok: boolean; readonly measured: string }
export interface Option { readonly id: string; readonly text: string }

export type LessonStep =
  | { readonly kind: 'predict'; readonly prompt: string; readonly options: readonly Option[]; readonly answer: string }
  | {
    readonly kind: 'measure'; readonly prompt: string; readonly action: string; readonly hints: readonly string[];
    readonly run: { readonly setup: Setup; readonly until: number } | 'pin' | 'find-inactive';
    readonly check: (s: State) => Verdict;
  }
  | { readonly kind: 'explain'; readonly text: readonly string[] };

export interface Lesson {
  readonly id: string;
  readonly title: string;
  readonly question: string;
  readonly minutes: number;
  readonly steps: readonly LessonStep[];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (x: number) => x.toFixed(3);
const same = (s: State, setup: Setup) => changedKeys(s.setup, setup).length === 0;
const done = (s: State, setup: Setup, until: number) => same(s, setup) && s.phase === 'paused' && (s.frame?.completedEpochs ?? 0) >= until;
const waiting = (s: State, setup: Setup, until: number): Verdict => ({
  ok: false,
  measured: same(s, setup) && s.frame
    ? `Epoch ${s.frame.completedEpochs} of ${until}.`
    : 'Not measured yet.',
});

/** ReLU units whose input is never positive on any training point. */
export function inactiveUnits({ frame }: Pick<State, 'frame'>): { l: number; j: number }[] {
  if (!frame || frame.setup.activation !== 'relu') return [];
  return frame.unitActive.slice(0, -1).flatMap((layer, l) => Array.from(layer, (share, j) => ({ l, j, share })))
    .filter((u) => u.share === 0).map(({ l, j }) => ({ l, j }));
}

const xor: Setup = { ...DEFAULT_SETUP, dataset: 'xor', n: 200, noise: 0, hidden: [], lr: 0.03 };
const bent: Setup = { ...xor, hidden: [4] };
const hot: Setup = { ...DEFAULT_SETUP, hidden: [8], activation: 'relu', optimizer: 'sgd', lr: 3, batchSize: 8 };
const calm: Setup = { ...hot, lr: 0.03 };
const large: Setup = {
  ...DEFAULT_SETUP, n: 80, noise: 0.35, trainFrac: 0.5, seed: 4, hidden: [32, 32], activation: 'relu', batchSize: 8,
};
const restrained: Setup = { ...large, l2: 0.03 };

/** Setups and epoch counts used by the experiments, exported so tests can measure them. */
export const EXPERIMENTS = { xor, bent, hot, calm, large, restrained, epochs: { xor: 60, relu: 30, overfit: 200 } } as const;
const { epochs } = EXPERIMENTS;

const pinned = (setup: Setup) => (s: State): Verdict => {
  const ok = s.baseline !== null && changedKeys(s.baseline.checkpoint.state.setup, setup).length === 0;
  return { ok, measured: ok ? 'Pinned. Its curves stay on the chart.' : 'Not pinned yet.' };
};

export const LESSONS: readonly Lesson[] = [
  {
    id: 'xor',
    title: 'One straight line is not enough',
    question: 'Why does a linear classifier fail on XOR?',
    minutes: 3,
    steps: [
      {
        kind: 'predict',
        prompt: 'Each class fills two opposite corners. A network with no hidden layer can only draw one straight line. How many points could the best possible line get right?',
        options: [{ id: 'half', text: 'Never more than half' }, { id: 'most', text: 'About three quarters' }, { id: 'all', text: 'All of them' }],
        answer: 'most',
      },
      {
        kind: 'measure', action: 'Train the linear model',
        prompt: `Train the linear model for ${epochs.xor} epochs and watch where it puts its line.`,
        run: { setup: xor, until: epochs.xor },
        check: (s) => (done(s, xor, epochs.xor) && s.frame
          ? { ok: s.frame.metrics.trainAcc < 0.8, measured: `${pct(s.frame.metrics.trainAcc)} of training points correct. Loss is ${num(s.frame.metrics.trainLoss)}, and a coin flip scores 0.693.` }
          : waiting(s, xor, epochs.xor)),
        hints: ['The loss barely moves because every corner pulls the line in a different direction.', 'Trace any point. The batch gradient is small because errors from opposite corners cancel.'],
      },
      {
        kind: 'measure', action: 'Pin as baseline', prompt: 'Keep this result so you can compare against it.', run: 'pin', check: pinned(xor),
        hints: ['The Compare runs tab under the map lists what differs between the two runs.'],
      },
      {
        kind: 'measure', action: 'Add 4 tanh units and train',
        prompt: 'Now change one thing: add a single hidden layer of 4 tanh units. Same seed, same points.',
        run: { setup: bent, until: epochs.xor },
        check: (s) => (done(s, bent, epochs.xor) && s.frame
          ? { ok: s.frame.metrics.trainAcc >= 0.97, measured: `${pct(s.frame.metrics.trainAcc)} of training points and ${pct(s.frame.metrics.valAcc)} of validation points correct.` }
          : waiting(s, bent, epochs.xor)),
        hints: ['Each hidden unit contributes one bend. Hover the lines in the diagram to see which inputs it mixes.'],
      },
      {
        kind: 'explain',
        text: [
          'The best single line isolates one corner and gives up on another, so it gets about three quarters right. Training does worse than that, because it lowers the average loss and a cautious 50% everywhere is nearly as good.',
          'Hidden units first bend the plane into new coordinates. In those coordinates the two classes sit on opposite sides of one line, which is all the output unit needs.',
        ],
      },
    ],
  },
  {
    id: 'relu',
    title: 'The unit that stopped listening',
    question: 'How can a ReLU unit go permanently quiet?',
    minutes: 4,
    steps: [
      {
        kind: 'predict',
        prompt: 'A ReLU outputs zero when its input is negative. Suppose one large update makes that input negative for every training point. What happens to the unit next?',
        options: [{ id: 'recovers', text: 'The next batches pull it back' }, { id: 'stuck', text: 'It gets no gradient and stays off' }, { id: 'negative', text: 'It starts sending negative values' }],
        answer: 'stuck',
      },
      {
        kind: 'measure', action: 'Train with learning rate 3',
        prompt: `Train 8 ReLU units with a learning rate of 3, far too high, for ${epochs.relu} epochs.`,
        run: { setup: hot, until: epochs.relu },
        check: (s) => {
          if (!done(s, hot, epochs.relu)) return waiting(s, hot, epochs.relu);
          const off = inactiveUnits(s).length;
          return { ok: off > 0, measured: `${off} of 8 units are off for all ${s.data.train.length} training points.` };
        },
        hints: ['Units that are off for every training point are struck through in the diagram.'],
      },
      {
        kind: 'measure', action: 'Show me one',
        prompt: 'Trace a weight that feeds one of the struck-through units and read its batch gradient.',
        run: 'find-inactive',
        check: (s) => {
          const { trace, weight } = s;
          if (!trace || !weight) return { ok: false, measured: 'No trace open.' };
          if (!inactiveUnits(s).some((u) => u.l === weight.l && u.j === weight.j)) return { ok: false, measured: 'The traced weight feeds a unit that still responds.' };
          const g = trace.updates.W[weight.l]![weight.j * trace.net.sizes[weight.l]! + weight.i]!.gradient;
          return { ok: g === 0, measured: `Batch gradient is ${g === 0 ? 'exactly 0' : num(g)}. This weight will not move.` };
        },
        hints: ['Click a struck-through unit, then choose Trace this weight.', 'Step 7, Batch gradient, shows the number the optimizer will use.'],
      },
      {
        kind: 'measure', action: 'Train with learning rate 0.03',
        prompt: 'Start over from the same weights with a learning rate 100 times smaller.',
        run: { setup: calm, until: epochs.relu },
        check: (s) => {
          if (!done(s, calm, epochs.relu)) return waiting(s, calm, epochs.relu);
          const off = inactiveUnits(s).length;
          return { ok: off === 0, measured: `${off} of 8 units are off.` };
        },
        hints: ['Same seed means the same starting weights and the same batches. Only the step size changed.'],
      },
      {
        kind: 'explain',
        text: [
          'The slope of a ReLU is zero for negative input. Backpropagation multiplies by that slope, so an inactive unit receives a gradient of exactly zero from every point, and plain gradient descent leaves it where it is.',
          'Smaller steps, careful initial weights, or an activation with some slope everywhere all make this less likely. A few inactive units are not always harmful. A whole layer of them blocks learning.',
        ],
      },
    ],
  },
  {
    id: 'overfit',
    title: 'Memorizing the noise',
    question: 'When does a larger network do worse?',
    minutes: 4,
    steps: [
      {
        kind: 'predict',
        prompt: `This network has ${parameterCount(large.hidden).toLocaleString('en')} parameters and only 40 noisy training points. As training continues, what will the validation loss do?`,
        options: [{ id: 'falls', text: 'Fall along with training loss' }, { id: 'turns', text: 'Fall, then climb' }, { id: 'flat', text: 'Stay flat' }],
        answer: 'turns',
      },
      {
        kind: 'measure', action: `Train for ${epochs.overfit} epochs`,
        prompt: 'Train it and compare the two lines on the chart.',
        run: { setup: large, until: epochs.overfit },
        check: (s) => {
          if (!done(s, large, epochs.overfit) || !s.frame) return waiting(s, large, epochs.overfit);
          const { trainLoss, valLoss } = s.frame.metrics;
          const best = s.history.reduce((a, b) => (b.valLoss < a.valLoss ? b : a));
          return {
            ok: trainLoss < 0.05 && valLoss > 2 * best.valLoss,
            measured: `Training loss is ${num(trainLoss)}. Validation loss reached ${num(best.valLoss)} at epoch ${Math.round(best.epoch)}, then climbed to ${num(valLoss)}.`,
          };
        },
        hints: ['Look for small islands in the surface that exist only to capture one point.', 'Switch the chart to Accuracy. It changes far less than the loss, because the loss also punishes misplaced confidence.'],
      },
      {
        kind: 'measure', action: 'Pin as baseline', prompt: 'Keep this run for comparison.', run: 'pin', check: pinned(large),
        hints: ['Baseline curves are drawn thinner on the same axes.'],
      },
      {
        kind: 'measure', action: 'Add an L2 penalty and train',
        prompt: 'Same network, same points, plus an L2 penalty of 0.03 that charges for large weights.',
        run: { setup: restrained, until: epochs.overfit },
        check: (s) => {
          if (!done(s, restrained, epochs.overfit) || !s.frame) return waiting(s, restrained, epochs.overfit);
          const before = s.baseline?.checkpoint.history.at(-1)?.valLoss;
          const { valLoss, trainLoss } = s.frame.metrics;
          return before === undefined
            ? { ok: false, measured: 'Pin the first run to compare against it.' }
            : { ok: valLoss < before, measured: `Validation loss is ${num(valLoss)}, down from ${num(before)}. Training loss is higher, at ${num(trainLoss)}.` };
        },
        hints: ['Compare line widths in the diagram. The penalty keeps most weights small.'],
      },
      {
        kind: 'explain',
        text: [
          'With enough parameters, the network can wrap its boundary around single noisy points. Training loss keeps falling, but those details do not repeat in new data, and each confident mistake on a validation point costs a lot.',
          'The penalty made training loss worse and validation loss better. More data, a smaller network or stopping at the lowest validation loss can help in the same way. This is one seed on one small dataset, so try others before drawing a general rule.',
        ],
      },
    ],
  },
];
