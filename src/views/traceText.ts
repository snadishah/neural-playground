import { ADAM } from '../engine/optimizer.ts';
import type { Trace, WeightRef } from '../engine/trace.ts';
import type { Setup } from '../setup/schema.ts';
import { precise, tex, texFactor } from './format.ts';

export interface Explanation {
  /** The rule, in symbols. */
  readonly formula: string;
  /** The same rule with this state's numbers. */
  readonly numbers: string;
  readonly text: string;
}

/** The eight steps in plain words. TRACE_FRAMES holds the names used in textbooks. */
export const TITLES = [
  'The dot goes in', 'Add it all up', 'Bend the total', 'Make a guess', 'How wrong was it?', 'Send the blame back', 'Ask a few more dots', 'Change the line',
] as const;

const ACT_TEX = { relu: '\\operatorname{ReLU}', tanh: '\\tanh', sigmoid: '\\sigma', linear: '\\operatorname{id}' } as const;
const SHOWN_TERMS = 3;

/** One entry of TRACE_FRAMES, written out for a frozen state. Pure, so tests can check the numbers. */
export function explain(trace: Trace, ref: WeightRef, frame: number, setup: Setup): Explanation {
  const { point, net, batch } = trace;
  const last = net.weights.length - 1;
  const { l, j, i } = ref;
  const nIn = net.sizes[l]!;
  const k = j * nIn + i;
  const inputs = l === 0 ? point.x : point.a[l - 1]!;
  const z = point.z[l]![j]!;
  const a = point.a[l]![j]!;
  const isOutput = l === last;
  const act = ACT_TEX[setup.activation];
  const unit = isOutput ? 'the output neuron' : `layer ${l + 1}, neuron ${j + 1}`;
  const u = trace.updates.W[l]![k]!;

  switch (frame) {
    case 0:
      return {
        formula: 'x_d = \\dfrac{\\text{raw}_d - \\mu_d}{s_d}',
        numbers: `x_1 = ${tex(point.x[0])},\\quad x_2 = ${tex(point.x[1])}`,
        text: `Dot ${point.index} sits at (${precise(point.raw[0])}, ${precise(point.raw[1])}). Each coordinate is centered and scaled with the mean and spread of the practice dots only, so nothing about the test dots leaks in.`,
      };
    case 1: {
      const order = Array.from({ length: nIn }, (_, m) => m);
      const shown = [i, ...order.filter((m) => m !== i)].slice(0, SHOWN_TERMS).sort((p, q) => p - q);
      const term = (m: number) => `${texFactor(net.weights[l]![j * nIn + m]!)}\\cdot${texFactor(inputs[m]!)}`;
      const rest = order.filter((m) => !shown.includes(m)).reduce((s, m) => s + net.weights[l]![j * nIn + m]! * inputs[m]!, 0);
      const extra = nIn > SHOWN_TERMS ? `+ \\underbrace{${texFactor(rest)}}_{${nIn - SHOWN_TERMS}\\text{ more}}` : '';
      return {
        formula: 'z_j = \\sum_i w_{ji}\\,a_i + b_j',
        numbers: `z = ${shown.map(term).join(' + ')} ${extra} + ${texFactor(net.biases[l]![j]!)} = ${tex(z)}`,
        text: `Now follow ${unit}. It multiplies every incoming value by a weight, adds them up and adds its bias.`,
      };
    }
    case 2:
      return isOutput
        ? { formula: 'z_{\\text{out}} = z', numbers: `z_{\\text{out}} = ${tex(z)}`, text: 'The output neuron has no activation of its own. Its raw sum is called a logit and is turned into a probability next.' }
        : {
          formula: `a_j = ${act}(z_j)`,
          numbers: `a = ${act}(${tex(z)}) = ${tex(a)}`,
          text: setup.activation === 'relu' && z <= 0
            ? 'The sum is not positive, so ReLU outputs zero. For this dot the neuron is off, and no gradient will flow back through it.'
            : 'The activation bends the sum. Without a bend, stacked layers would collapse into a single straight-line classifier.',
        };
    case 3:
      return {
        formula: '\\hat y = \\sigma(z_{\\text{out}}) = \\dfrac{1}{1+e^{-z_{\\text{out}}}}',
        numbers: `\\hat y = \\sigma(${tex(point.logit)}) = ${tex(point.p)}`,
        text: `The network gives this dot probability ${precise(point.p, 3)} of being a triangle. It is a ${point.y === 1 ? 'triangle' : 'circle'}, so the prediction is ${(point.p >= 0.5 ? 1 : 0) === point.y ? 'on the right side' : 'on the wrong side'} of one half.`,
      };
    case 4:
      return {
        formula: '\\ell = \\max(z,0) - y z + \\ln\\!\\left(1+e^{-|z|}\\right)',
        numbers: `\\ell = ${tex(Math.max(point.logit, 0))} - ${point.y}\\cdot${texFactor(point.logit)} + ${tex(Math.log1p(Math.exp(-Math.abs(point.logit))))} = ${tex(point.loss)}`,
        text: `This is cross entropy for target y = ${point.y}, written so that large logits cannot overflow. Confident mistakes cost the most.`,
      };
    case 5: {
      const delta = point.delta[l]![j]!;
      const lines = [`\\delta_{\\text{out}} = \\hat y - y = ${tex(point.delta[last]![0]!)}`];
      if (!isOutput) lines.push(`\\delta_j = ${act}'(z_j)\\textstyle\\sum_k w_{kj}\\delta_k = ${tex(delta)}`);
      lines.push(`\\dfrac{\\partial \\ell}{\\partial w} = ${texFactor(delta)}\\cdot${texFactor(inputs[i]!)} = ${tex(point.gradW[l]![k]!)}`);
      return {
        formula: '\\dfrac{\\partial \\ell}{\\partial w_{ji}} = \\delta_j\\,a_i',
        numbers: lines.join(',\\quad '),
        text: 'The error travels backward along the same lines, scaled by each weight and each slope. This is the gradient for this dot alone. It is shown to explain the idea and is not what the optimizer uses.',
      };
    }
    case 6: {
      const penalty = setup.l2 > 0 ? ` + \\lambda w` : '';
      return {
        formula: `g = \\dfrac{1}{B}\\sum_{n=1}^{B} \\delta_j^{(n)} a_i^{(n)}${penalty}`,
        numbers: setup.l2 > 0
          ? `g = ${tex(u.dataGradient)} + ${tex(setup.l2)}\\cdot${texFactor(u.old)} = ${tex(u.gradient)}`
          : `g = ${tex(u.gradient)}\\qquad (B = ${batch.indices.length})`,
        text: `The optimizer uses the mean over the next batch of ${batch.indices.length} practice ${batch.indices.length === 1 ? 'dot' : 'dots'}, underlined on the map. Dot ${point.index} is ${batch.includesPoint ? 'one of them' : 'not in this batch, so it has no say in this update'}. Its own gradient was ${precise(point.gradW[l]![k]!)}.`,
      };
    }
    default: {
      const eta = tex(setup.lr);
      if (setup.optimizer === 'sgd') {
        return {
          formula: 'w_{\\text{new}} = w - \\eta\\,g',
          numbers: `w_{\\text{new}} = ${tex(u.old, 6)} - ${eta}\\cdot${texFactor(u.gradient)} = ${tex(u.next, 6)}`,
          text: `${direction(u.delta)} Only the button Make this change alters the network.`,
        };
      }
      const t = trace.adamStep + 1;
      return {
        formula: `\\hat m = \\dfrac{m}{1-\\beta_1^{t}},\\quad \\hat v = \\dfrac{v}{1-\\beta_2^{t}},\\quad w_{\\text{new}} = w - \\eta\\,\\dfrac{\\hat m}{\\sqrt{\\hat v}+\\varepsilon}`,
        numbers: `\\hat m = ${tex(u.mHat)},\\quad \\hat v = ${tex(u.vHat)},\\quad w_{\\text{new}} = ${tex(u.old, 6)} ${u.delta < 0 ? '-' : '+'} ${tex(Math.abs(u.delta))} = ${tex(u.next, 6)}`,
        text: `${direction(u.delta)} This is Adam update t = ${t}, with running averages m = ${precise(u.m)} and v = ${precise(u.v)}. Constants are β₁ = ${ADAM.beta1}, β₂ = ${ADAM.beta2} and ε = 1e−8.`,
      };
    }
  }
}

function direction(delta: number): string {
  if (delta === 0) return 'The gradient is exactly zero, so this weight will not move.';
  return `The weight will ${delta > 0 ? 'increase' : 'decrease'} by ${precise(Math.abs(delta))}.`;
}

/** The same step for someone who has never seen a neural network. Every number is from this frozen state. */
export function plain(trace: Trace, ref: WeightRef, frame: number, setup: Setup): string {
  const { point, net, batch } = trace;
  const last = net.weights.length - 1;
  const { l, j, i } = ref;
  const nIn = net.sizes[l]!;
  const k = j * nIn + i;
  const isOutput = l === last;
  const z = point.z[l]![j]!;
  const a = point.a[l]![j]!;
  const u = trace.updates.W[l]![k]!;
  const unit = isOutput ? 'The last neuron' : `Neuron ${j + 1} in layer ${l + 1}`;
  const shape = (y: number) => (y === 1 ? 'triangle' : 'circle');
  const sure = point.p >= 0.5 ? point.p : 1 - point.p;
  const guess = point.p >= 0.5 ? 1 : 0;
  const n = (x: number) => precise(x, 3);

  switch (frame) {
    case 0:
      return `Dot ${point.index} goes in as two numbers: how far across it is (${n(point.raw[0])}) and how far up (${n(point.raw[1])}). That is all the network ever sees. It is not told whether this is a circle or a triangle.`;
    case 1:
      return `${unit} takes the numbers arriving on its ${nIn} ${nIn === 1 ? 'line' : 'lines'}. It multiplies each one by the strength of its line, then adds everything up. The total is ${n(z)}.`;
    case 2:
      if (isOutput) return `The last neuron passes its total, ${n(z)}, straight on. Below zero leans toward circle, above zero toward triangle.`;
      if (setup.activation === 'relu') return z <= 0 ? `The total is not above zero, so this neuron stays silent and passes on 0.` : `The total is above zero, so the neuron passes it on unchanged: ${n(a)}.`;
      if (setup.activation === 'linear') return `This network has no bend, so the neuron passes on its total unchanged: ${n(a)}.`;
      return `The neuron squeezes its total to fit between ${setup.activation === 'tanh' ? '−1 and 1' : '0 and 1'}, and passes on ${n(a)}. Without this bend, the network could only ever draw a straight border.`;
    case 3:
      return `After the last neuron, the network is ${fixedPercent(sure)} sure this is a ${shape(guess)}. It is really a ${shape(point.y)}, so it got this one ${guess === point.y ? 'right' : 'wrong'}.`;
    case 4:
      return `Its mistake score for this dot is ${n(point.loss)}. A perfect answer scores 0 and a coin flip scores 0.693. Being very sure and wrong scores worst of all.`;
    case 5: {
      const g = point.gradW[l]![k]!;
      if (g === 0) return 'Now the blame travels backward along the same lines. None of it reaches this line, so for this dot, changing it would make no difference.';
      return `Now the blame travels backward along the same lines. For this dot, the mistake would shrink if this line’s strength were a little ${g > 0 ? 'lower' : 'higher'}.`;
    }
    case 6:
      if (batch.indices.length === 1) return `It is set to learn from a single practice dot at a time: the one underlined on the map${batch.includesPoint ? ', which is this dot' : ', not this one'}. That dot alone gives a blame of ${n(u.gradient)}.`;
      return `It does not trust one dot alone. It averages the blame over the next ${batch.indices.length} practice dots, underlined on the map${batch.includesPoint ? '. This dot is one of them' : '. This dot is not one of them'}. The average blame is ${n(u.gradient)}.`;
    default:
      if (u.delta === 0) return 'The average blame is exactly zero, so this line keeps its strength.';
      return `So this line’s strength goes ${u.delta > 0 ? 'up' : 'down'} by ${n(Math.abs(u.delta))}, from ${precise(u.old)} to ${precise(u.next)}. Every other line changes by the same rule. That is one small step of learning.`;
  }
}

function fixedPercent(x: number): string {
  return x > 0.995 ? 'over 99%' : `${Math.round(x * 100)}%`;
}
