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
  const unit = isOutput ? 'the output unit' : `layer ${l + 1}, unit ${j + 1}`;
  const u = trace.updates.W[l]![k]!;

  switch (frame) {
    case 0:
      return {
        formula: 'x_d = \\dfrac{\\text{raw}_d - \\mu_d}{s_d}',
        numbers: `x_1 = ${tex(point.x[0])},\\quad x_2 = ${tex(point.x[1])}`,
        text: `Point ${point.index} sits at (${precise(point.raw[0])}, ${precise(point.raw[1])}). Each coordinate is centered and scaled with the mean and spread of the training points only, so validation data never leaks in.`,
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
        ? { formula: 'z_{\\text{out}} = z', numbers: `z_{\\text{out}} = ${tex(z)}`, text: 'The output unit has no activation of its own. Its raw sum is called a logit and is turned into a probability next.' }
        : {
          formula: `a_j = ${act}(z_j)`,
          numbers: `a = ${act}(${tex(z)}) = ${tex(a)}`,
          text: setup.activation === 'relu' && z <= 0
            ? 'The sum is not positive, so ReLU outputs zero. For this point the unit is off, and no gradient will flow back through it.'
            : 'The activation bends the sum. Without a bend, stacked layers would collapse into a single straight-line classifier.',
        };
    case 3:
      return {
        formula: '\\hat y = \\sigma(z_{\\text{out}}) = \\dfrac{1}{1+e^{-z_{\\text{out}}}}',
        numbers: `\\hat y = \\sigma(${tex(point.logit)}) = ${tex(point.p)}`,
        text: `The network gives this point probability ${precise(point.p, 3)} of being a triangle. It is a ${point.y === 1 ? 'triangle' : 'circle'}, so the prediction is ${(point.p >= 0.5 ? 1 : 0) === point.y ? 'on the right side' : 'on the wrong side'} of one half.`,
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
        text: 'The error travels backward along the same lines, scaled by each weight and each slope. This is the gradient for this point alone. It is shown to explain the idea and is not what the optimizer uses.',
      };
    }
    case 6: {
      const penalty = setup.l2 > 0 ? ` + \\lambda w` : '';
      return {
        formula: `g = \\dfrac{1}{B}\\sum_{n=1}^{B} \\delta_j^{(n)} a_i^{(n)}${penalty}`,
        numbers: setup.l2 > 0
          ? `g = ${tex(u.dataGradient)} + ${tex(setup.l2)}\\cdot${texFactor(u.old)} = ${tex(u.gradient)}`
          : `g = ${tex(u.gradient)}\\qquad (B = ${batch.indices.length})`,
        text: `The optimizer uses the mean over the next batch of ${batch.indices.length} training ${batch.indices.length === 1 ? 'point' : 'points'}, underlined on the surface. Point ${point.index} is ${batch.includesPoint ? 'one of them' : 'not in this batch, so it has no say in this update'}. Its own gradient was ${precise(point.gradW[l]![k]!)}.`,
      };
    }
    default: {
      const eta = tex(setup.lr);
      if (setup.optimizer === 'sgd') {
        return {
          formula: 'w_{\\text{new}} = w - \\eta\\,g',
          numbers: `w_{\\text{new}} = ${tex(u.old, 6)} - ${eta}\\cdot${texFactor(u.gradient)} = ${tex(u.next, 6)}`,
          text: `${direction(u.delta)} Only Apply one batch changes the model.`,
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
  const unit = isOutput ? 'The output unit' : `Unit ${j + 1} in layer ${l + 1}`;
  const shape = (y: number) => (y === 1 ? 'triangle' : 'circle');
  const sure = point.p >= 0.5 ? point.p : 1 - point.p;
  const guess = point.p >= 0.5 ? 1 : 0;
  const n = (x: number) => precise(x, 3);

  switch (frame) {
    case 0:
      return `Point ${point.index} goes in as two numbers: how far across it is (${n(point.raw[0])}) and how far up (${n(point.raw[1])}). Both are first rescaled to a common size.`;
    case 1:
      return `${unit} takes every value arriving on its ${nIn} lines, multiplies each by that line’s weight, and adds them up. The total is ${n(z)}.`;
    case 2:
      if (isOutput) return `The output unit passes its total, ${n(z)}, straight on. Below zero leans circle, above zero leans triangle.`;
      if (setup.activation === 'relu') return z <= 0 ? `The total is not above zero, so this unit stays silent and passes on 0.` : `The total is above zero, so the unit passes it on unchanged: ${n(a)}.`;
      if (setup.activation === 'linear') return `This network has no bend, so the unit passes on its total unchanged: ${n(a)}.`;
      return `The unit squeezes its total into the range ${setup.activation === 'tanh' ? '−1 to 1' : '0 to 1'} and passes on ${n(a)}. This bend is what lets a network draw curves.`;
    case 3:
      return `After the last layer, the network is ${fixedPercent(sure)} sure this is a ${shape(guess)}. It is really a ${shape(point.y)}, so it got this one ${guess === point.y ? 'right' : 'wrong'}.`;
    case 4:
      return `The penalty for that answer is ${n(point.loss)}. A perfect answer costs 0 and a coin flip costs 0.693. Being confidently wrong costs the most.`;
    case 5: {
      const g = point.gradW[l]![k]!;
      if (g === 0) return 'The blame flows back along the same lines. None of it reaches this line, so for this point changing it would make no difference.';
      return `The blame flows back along the same lines. For this point alone, making this weight ${g > 0 ? 'smaller' : 'larger'} would shrink the penalty.`;
    }
    case 6:
      if (batch.indices.length === 1) return `With a batch of 1, it learns from a single training point at a time: the one underlined on the map${batch.includesPoint ? ', which is this point' : ', not this one'}. That point alone gives ${n(u.gradient)}.`;
      return `It never learns from one point alone. It averages the blame over the next ${batch.indices.length} training points, underlined on the map${batch.includesPoint ? ', and this point is one of them' : '. This point is not one of them'}. The average is ${n(u.gradient)}.`;
    default:
      if (u.delta === 0) return 'The average blame is exactly zero, so this weight stays where it is.';
      return `So the weight moves ${u.delta > 0 ? 'up' : 'down'} by ${n(Math.abs(u.delta))}, from ${precise(u.old)} to ${precise(u.next)}. Every other weight moves by the same rule. That is one step of learning.`;
  }
}

function fixedPercent(x: number): string {
  return x > 0.995 ? 'over 99%' : `${Math.round(x * 100)}%`;
}
