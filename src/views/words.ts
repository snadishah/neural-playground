import type { Tab } from '../state/store.ts';
import type { IconName } from './ui.tsx';

/** The one place that explains the pages, the main buttons and the vocabulary. */
export const PAGES: readonly { readonly tab: Tab; readonly name: string; readonly icon: IconName; readonly about: string }[] = [
  { tab: 'start', name: 'Start here', icon: 'help', about: 'The short introduction, from zero.' },
  { tab: 'train', name: 'Train', icon: 'play', about: 'Let the network practise and watch its map change.' },
  { tab: 'inside', name: 'Look inside', icon: 'labs', about: 'See the network itself, and what each neuron has learned.' },
  { tab: 'why', name: 'Follow a dot', icon: 'route', about: 'Pick one dot and see, step by step, how the network judged it.' },
  { tab: 'change', name: 'Change it', icon: 'setup', about: 'Try other dots, a bigger network or bigger corrections.' },
  { tab: 'experiments', name: 'Experiments', icon: 'flask', about: 'Guess what will happen, then test your guess.' },
  { tab: 'compare', name: 'Compare', icon: 'runs', about: 'Put two runs side by side, and open your saved ones.' },
];

export const BUTTONS = {
  train: { name: 'Train', icon: 'play', about: 'Lets the network practise, over and over, until you press Pause.' },
  step: { name: 'One small step', icon: 'batch', about: 'Looks at a handful of dots and makes a single correction. Good for watching closely.' },
  round: { name: 'One full round', icon: 'epoch', about: 'Goes through every practice dot once, correcting as it goes.' },
  reset: { name: 'Start over', icon: 'reset', about: 'Makes the network forget everything it has learned.' },
} as const satisfies Record<string, { name: string; icon: IconName; about: string }>;

export const WORDS: readonly [word: string, meaning: string, textbook: string | null][] = [
  ['Dot', 'One example: a blue circle or an orange triangle at some place on the map.', 'data point'],
  ['Map', 'The network’s guess at every place, shown as color. Blue means circle, orange means triangle.', 'decision surface'],
  ['Border', 'The black line where the network cannot decide between the two.', 'decision boundary'],
  ['Neuron', 'A tiny calculator. It adds up what arrives, bends the total, and passes one number on.', 'unit'],
  ['Line strength', 'How much one neuron listens to another. Learning means changing these.', 'weight'],
  ['Practice dots', 'The dots it learns from. They are drawn filled in.', 'training set'],
  ['Test dots', 'Dots it never learns from. They show whether it found the pattern or only memorized. They are drawn hollow.', 'validation set'],
  ['Small step', 'One correction, made after looking at a handful of dots.', 'batch'],
  ['Round', 'One pass through every practice dot.', 'epoch'],
  ['Mistake score', 'How wrong it is, counting how sure it was. Lower is better.', 'loss'],
  ['Blame', 'Which way to change a line, and how much, so the mistake shrinks.', 'gradient'],
  ['Correction size', 'How far each correction moves the lines.', 'learning rate'],
  ['Smoothing', 'A pull toward weaker lines, which keeps the border simple.', 'L2 penalty'],
];
