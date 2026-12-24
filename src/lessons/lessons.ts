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
  /** The picture that shows this experiment best. */
  readonly view: 'map' | 'network';
  readonly steps: readonly LessonStep[];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (x: number) => x.toFixed(3);
const same = (s: State, setup: Setup) => changedKeys(s.setup, setup).length === 0;
const done = (s: State, setup: Setup, until: number) => same(s, setup) && s.phase === 'paused' && (s.frame?.completedEpochs ?? 0) >= until;
const waiting = (s: State, setup: Setup, until: number): Verdict => ({
  ok: false,
  measured: same(s, setup) && s.frame
    ? `Round ${s.frame.completedEpochs} of ${until}.`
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
  return { ok, measured: ok ? 'Kept. The next run will be compared with this one.' : 'Not kept yet.' };
};

export const LESSONS: readonly Lesson[] = [
  {
    id: 'xor',
    title: 'One straight line is not enough',
    question: 'Some patterns cannot be split with a ruler. What does a network need to split them?',
    minutes: 3,
    view: 'map',
    steps: [
      {
        kind: 'predict',
        prompt: 'Circles fill two opposite corners, triangles fill the other two. A network with no hidden neurons can only draw one straight border. How many dots could the best straight border get right?',
        options: [{ id: 'half', text: 'Never more than half' }, { id: 'most', text: 'About three quarters' }, { id: 'all', text: 'All of them' }],
        answer: 'most',
      },
      {
        kind: 'measure', action: 'Train without hidden neurons',
        prompt: `Train the simplest network for ${epochs.xor} rounds and watch where it puts its border.`,
        run: { setup: xor, until: epochs.xor },
        check: (s) => (done(s, xor, epochs.xor) && s.frame
          ? { ok: s.frame.metrics.trainAcc < 0.8, measured: `It gets ${pct(s.frame.metrics.trainAcc)} of the practice dots right. Its mistake score is ${num(s.frame.metrics.trainLoss)}, and flipping a coin scores 0.693.` }
          : waiting(s, xor, epochs.xor)),
        hints: ['The score barely moves because every corner pulls the border in a different direction.', 'Corrections from opposite corners cancel each other out, so it hardly changes at all.'],
      },
      {
        kind: 'measure', action: 'Keep this run', prompt: 'Keep this result, so you can compare the next one with it.', run: 'pin', check: pinned(xor),
        hints: ['The Compare page shows the kept run and the newest run side by side.'],
      },
      {
        kind: 'measure', action: 'Add 4 neurons and train',
        prompt: 'Now change one thing: add a layer of 4 neurons that can bend (the bend is called tanh). The dots stay exactly the same.',
        run: { setup: bent, until: epochs.xor },
        check: (s) => (done(s, bent, epochs.xor) && s.frame
          ? { ok: s.frame.metrics.trainAcc >= 0.97, measured: `It gets ${pct(s.frame.metrics.trainAcc)} of the practice dots and ${pct(s.frame.metrics.valAcc)} of the test dots right.` }
          : waiting(s, bent, epochs.xor)),
        hints: ['Each neuron adds one bend to the border. Open Look inside to see what each one contributes.'],
      },
      {
        kind: 'explain',
        text: [
          'The best straight border cuts off one corner and gives up on another, so it gets about three quarters right. The network does even worse, because saying “fifty-fifty” everywhere gives nearly the same average mistake score.',
          'Hidden neurons bend the map first. After bending, the circles and triangles really are on opposite sides of one line, and that is all the last neuron needs. Experts call this pattern XOR.',
        ],
      },
    ],
  },
  {
    id: 'relu',
    title: 'The neuron that stopped listening',
    question: 'Correct a network too hard and some of its neurons switch off for good. How?',
    minutes: 4,
    view: 'network',
    steps: [
      {
        kind: 'predict',
        prompt: 'These neurons (called ReLU) pass on nothing when their total is below zero. Suppose one huge correction pushes a neuron’s total below zero for every practice dot. What happens to it next?',
        options: [{ id: 'recovers', text: 'The next corrections pull it back' }, { id: 'stuck', text: 'It gets no corrections and stays off' }, { id: 'negative', text: 'It starts passing on negative numbers' }],
        answer: 'stuck',
      },
      {
        kind: 'measure', action: 'Train with huge corrections',
        prompt: `Train 8 of these neurons for ${epochs.relu} rounds with corrections 100 times too big (correction size 3).`,
        run: { setup: hot, until: epochs.relu },
        check: (s) => {
          if (!done(s, hot, epochs.relu)) return waiting(s, hot, epochs.relu);
          const off = inactiveUnits(s).length;
          return { ok: off > 0, measured: `${off} of 8 neurons are off for all ${s.data.train.length} practice dots.` };
        },
        hints: ['Neurons that are off for every practice dot are crossed out in the picture.'],
      },
      {
        kind: 'measure', action: 'Show me one',
        prompt: 'Look at one line that feeds a crossed-out neuron. How big will its next correction be?',
        run: 'find-inactive',
        check: (s) => {
          const { trace, weight } = s;
          if (!trace || !weight) return { ok: false, measured: 'No line chosen yet.' };
          if (!inactiveUnits(s).some((u) => u.l === weight.l && u.j === weight.j)) return { ok: false, measured: 'This line feeds a neuron that still responds.' };
          const g = trace.updates.W[weight.l]![weight.j * trace.net.sizes[weight.l]! + weight.i]!.gradient;
          return { ok: g === 0, measured: `The blame reaching this line is ${g === 0 ? 'exactly 0' : num(g)}, so it will not change.` };
        },
        hints: ['The picture now shows only the path of that line.', 'Open Follow a dot to walk through the same line step by step.'],
      },
      {
        kind: 'measure', action: 'Train with small corrections',
        prompt: 'Start over from exactly the same place, with corrections 100 times smaller (0.03).',
        run: { setup: calm, until: epochs.relu },
        check: (s) => {
          if (!done(s, calm, epochs.relu)) return waiting(s, calm, epochs.relu);
          const off = inactiveUnits(s).length;
          return { ok: off === 0, measured: `${off} of 8 neurons are off.` };
        },
        hints: ['The start and the order of the dots are identical. Only the size of the corrections changed.'],
      },
      {
        kind: 'explain',
        text: [
          'Blame travels back through a neuron only while it is switched on. A neuron that is off for every dot receives a blame of exactly zero, so nothing ever changes it back.',
          'Smaller corrections make this less likely, and so does a different kind of bend. A few switched-off neurons are often harmless. A whole layer of them stops all learning. Experts call these dead ReLUs.',
        ],
      },
    ],
  },
  {
    id: 'overfit',
    title: 'Learning by heart is not learning',
    question: 'A bigger network can do worse on dots it has never seen. When does that happen?',
    minutes: 4,
    view: 'map',
    steps: [
      {
        kind: 'predict',
        prompt: `This network has ${parameterCount(large.hidden).toLocaleString('en')} numbers to adjust, but only 40 messy practice dots. As it practises more and more, what will happen to its mistake score on the test dots?`,
        options: [{ id: 'falls', text: 'It keeps falling' }, { id: 'turns', text: 'It falls, then climbs' }, { id: 'flat', text: 'It stays flat' }],
        answer: 'turns',
      },
      {
        kind: 'measure', action: `Train for ${epochs.overfit} rounds`,
        prompt: 'Train it and watch the border twist itself around single dots.',
        run: { setup: large, until: epochs.overfit },
        check: (s) => {
          if (!done(s, large, epochs.overfit) || !s.frame) return waiting(s, large, epochs.overfit);
          const { trainLoss, valLoss } = s.frame.metrics;
          const best = s.history.reduce((a, b) => (b.valLoss < a.valLoss ? b : a));
          return {
            ok: trainLoss < 0.05 && valLoss > 2 * best.valLoss,
            measured: `On practice dots its mistake score is only ${num(trainLoss)}. On test dots it reached ${num(best.valLoss)} at round ${Math.round(best.epoch)}, then climbed to ${num(valLoss)}.`,
          };
        },
        hints: ['Look for small islands of color that exist only to catch one dot.', 'The chart below shows the moment the two lines part.'],
      },
      {
        kind: 'measure', action: 'Keep this run', prompt: 'Keep this run, so you can compare the next one with it.', run: 'pin', check: pinned(large),
        hints: ['The kept run stays on the chart as a thin grey line.'],
      },
      {
        kind: 'measure', action: 'Add smoothing and train',
        prompt: 'Same network, same dots, plus smoothing of 0.03. It pulls every line’s strength toward zero.',
        run: { setup: restrained, until: epochs.overfit },
        check: (s) => {
          if (!done(s, restrained, epochs.overfit) || !s.frame) return waiting(s, restrained, epochs.overfit);
          const before = s.baseline?.checkpoint.history.at(-1)?.valLoss;
          const { valLoss, trainLoss } = s.frame.metrics;
          return before === undefined
            ? { ok: false, measured: 'Keep the first run to compare with it.' }
            : { ok: valLoss < before, measured: `The mistake score on test dots is ${num(valLoss)}, down from ${num(before)}. On practice dots it is higher, at ${num(trainLoss)}.` };
        },
        hints: ['Open Look inside. Smoothing keeps most lines thin.'],
      },
      {
        kind: 'explain',
        text: [
          'A big network can wrap its border around single messy dots. Its score on practice dots keeps improving, but those details do not repeat in new dots, and being sure and wrong costs a lot. Experts call this overfitting.',
          'Smoothing made it worse on practice dots and better on test dots, which is what counts. More dots, a smaller network or stopping earlier can help in the same way. This is one small example, so try others before you call it a rule.',
        ],
      },
    ],
  },
];
