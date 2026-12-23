/** Default network against the linear baseline over ten fixed seeds. Writes docs/evidence/learning-curves.{json,svg}. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Trainer } from '../src/engine/trainer.ts';
import { DEFAULT_SETUP, type Setup } from '../src/setup/schema.ts';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const EPOCHS = 100;
const MODELS = { linear: { ...DEFAULT_SETUP, hidden: [] }, network: DEFAULT_SETUP } satisfies Record<string, Setup>;
type Key = 'trainLoss' | 'valLoss' | 'trainAcc' | 'valAcc';
const KEYS: Key[] = ['trainLoss', 'valLoss', 'trainAcc', 'valAcc'];
const round = (x: number) => Number(x.toFixed(5));
const summary = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return { median: round((s[4]! + s[5]!) / 2), min: round(s[0]!), max: round(s.at(-1)!) };
};

const models = Object.fromEntries(Object.entries(MODELS).map(([name, setup]) => {
  const runs = SEEDS.map((seed) => {
    const t = new Trainer({ ...setup, seed });
    const points = [t.evaluate()];
    for (let e = 0; e < EPOCHS; e++) {
      if (!t.stepEpoch().ok) throw new Error(`Nonfinite update, seed ${seed}`);
      points.push(t.evaluate());
    }
    return points;
  });
  const series = Object.fromEntries(KEYS.map((key) => [key, Array.from({ length: EPOCHS + 1 }, (_, e) => summary(runs.map((r) => r[e]![key])))])) as Record<Key, { median: number; min: number; max: number }[]>;
  return [name, { series, final: Object.fromEntries(KEYS.map((k) => [k, series[k][EPOCHS]])), perSeed: SEEDS.map((seed, i) => ({ seed, ...Object.fromEntries(KEYS.map((k) => [k, round(runs[i]![EPOCHS]![k])])) })) }];
}));

mkdirSync('docs/evidence', { recursive: true });
const { final: linearFinal, perSeed: linearSeeds } = models.linear!;
const { final: networkFinal, perSeed: networkSeeds } = models.network!;
const linear = { final: linearFinal, perSeed: linearSeeds };
const network = { final: networkFinal, perSeed: networkSeeds };
writeFileSync('docs/evidence/learning-curves.json', `${JSON.stringify({ seeds: SEEDS, epochs: EPOCHS, setup: DEFAULT_SETUP, linear, network }, null, 1)}\n`);

/* One small chart per split, on one shared scale. Lines are medians, bands span all ten seeds. */
const W = 380, H = 230, L = 44, T = 34, TOP = 0.9;
const style = { linear: { color: '#667085', dash: '6 4', label: 'Linear baseline' }, network: { color: '#2059BD', dash: '', label: '6-6 tanh network' } };
const panel = (key: Key, title: string, at: number) => {
  const x = (e: number) => at + L + (e / EPOCHS) * W, y = (v: number) => T + H - (Math.min(v, TOP) / TOP) * H;
  const path = (values: number[]) => values.map((v, e) => `${e ? 'L' : 'M'}${x(e).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const marks = (['linear', 'network'] as const).map((m) => {
    const s = models[m]!.series[key];
    const band = `${path(s.map((p) => p.max))}${[...s].reverse().map((p, i) => `L${x(EPOCHS - i).toFixed(1)} ${y(p.min).toFixed(1)}`).join('')}Z`;
    const end = s[EPOCHS]!;
    return `<path d="${band}" fill="${style[m].color}" opacity=".16"/><path d="${path(s.map((p) => p.median))}" fill="none" stroke="${style[m].color}" stroke-width="2" stroke-dasharray="${style[m].dash}"/>
<text x="${x(EPOCHS) - 6}" y="${y(end.max) - 8}" text-anchor="end">${style[m].label}, ${end.median.toFixed(3)}</text>`;
  }).join('\n');
  const grid = [0, 0.2, 0.4, 0.6, 0.8].map((v) => `<path d="M${x(0)} ${y(v)}H${x(EPOCHS)}" stroke="#D9D5C7"/><text x="${x(0) - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
  const ticks = [0, 25, 50, 75, 100].map((e) => `<text x="${x(e)}" y="${T + H + 18}" text-anchor="middle">${e}</text>`).join('');
  return `<text x="${x(0)}" y="18" font-weight="600">${title}</text>${grid}${ticks}${marks}`;
};
writeFileSync('docs/evidence/learning-curves.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 310" font-family="system-ui,sans-serif" font-size="12" fill="#14171D">
<title>Loss in nats by epoch over ten seeds. Median line and full range.</title><rect width="900" height="310" fill="#F7F5EF"/>
${panel('trainLoss', 'Training loss (nats)', 0)}${panel('valLoss', 'Validation loss (nats)', 450)}
<text x="450" y="302" text-anchor="middle">Epoch. Line is the median of seeds 1 to 10, band is their full range.</text></svg>\n`);
for (const [name, m] of Object.entries({ linear, network })) console.log(name, JSON.stringify(m.final));
