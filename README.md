# Neural Playground

Students can recite backpropagation and still not know why one particular weight went up. Neural Playground trains a small network in your browser. You can watch every unit form its own picture of the data, stop, rewind, pick a point it gets wrong, and see the exact arithmetic behind the next change to any weight. Plain words come first, and the math is one click away.

![A trained network. Each square shows what one unit responds to, beside the decision surface and the learning curve](docs/evidence/paused-light.png)

## Try it in 60 seconds

1. Press **Train**. The boundary bends as the loss falls.
2. Press **Pause**.
3. Drag back along the learning curve. The map, the units and the numbers return to that moment.
4. Click any point, press **Trace**, then **Forward** through the eight steps.
5. Press **Apply one batch**. The app takes one real step and checks all 67 parameters against what Trace predicted.

## Run it

You need Node 26 (see `.nvmrc`).

```bash
npx pnpm@12.30.1 install --frozen-lockfile
```

```bash
npx pnpm@12.30.1 dev
```

Keep that window open and go to the address it prints, usually <http://localhost:5173>. The app stops when the window closes.

**Fastest interesting result:** add `#setup=1&data=xor&n=200&noise=0&layers=0&lr=0.03` to the address and press Train. The network has no hidden layer, so it draws one straight line and stalls near a coin flip. Add a layer and it solves the problem.

## What you can do

- Train on five datasets with zero to five hidden layers, four activations, SGD or Adam.
- Step one batch or one epoch at a time. Pause freezes everything.
- Rewind or replay training through states that were really saved, and train on from any of them. The longer run is kept.
- Point at a unit to see its response on the map, or tilt the map into a 3D landscape where height is probability.
- Pin a run as a baseline, change one thing and compare both on the same axes.
- Work through three short experiments: why a line fails on XOR, how a ReLU unit goes silent, and when a larger network does worse.
- Copy a link that rebuilds the setup, or export a checkpoint that continues exactly where it stopped.
- Take apart a convolution and an attention table by hand.

| Trace, with the math shown | The same map as a landscape |
| --- | --- |
| ![Trace explaining one weight update in words, formula and numbers](docs/evidence/trace-light.png) | ![The decision surface as a 3D landscape, dark theme](docs/evidence/landscape-dark.png) |

## How it works

```mermaid
flowchart LR
  Setup[Setup, link or checkpoint] --> Store[Page state]
  Store -- commands --> Worker
  subgraph Worker[Web Worker]
    Data[Seeded data] --> Engine[Float64 engine]
    Engine --> Update[One shared update rule]
    Engine --> Tape[Saved states]
  end
  Worker -- "frames, about 14 per second" --> Store
  Update -- "predicted update" --> Trace[Trace view]
  Tape -- rewind --> Store
  Store --> Surface[Surface, network, curves]
  Store --> Runs[(Saved runs in this browser)]
```

The engine is written from scratch in typed arrays. React never updates per weight. The main choices are in [architecture.md](docs/architecture.md) and the formulas in [math.md](docs/math.md).

| Choice | Gain | Cost |
| --- | --- | --- |
| Float64 instead of Float32 or WebGPU | Gradients can be checked to 1e−8 and matched to PyTorch | Too slow for large networks |
| Worker with 8 ms slices | Pause responds quickly with no special server headers | A little speed lost to yielding |
| Static files only | Free to host, works offline, private | No accounts or sync between devices |

## Measured results

Two moons, default settings, 100 epochs, seeds 1 to 10. Median, with the full range in brackets.

| | Training loss | Validation loss | Training correct | Validation correct |
| --- | --- | --- | --- | --- |
| Linear baseline | 0.261 (0.199–0.327) | 0.273 (0.162–0.453) | 88.7% (84.5–92.3) | 88.2% (77.8–93.1) |
| 6-6 tanh network | 0.008 (0.002–0.236) | 0.018 (0.009–0.444) | 100.0% (89.9–100.0) | 98.6% (77.8–100.0) |

![Training and validation loss over 100 epochs for the linear baseline and the default network, ten seeds](docs/evidence/learning-curves.svg)

One of the ten seeds keeps the default network near the linear result, which is why its range is wide. It is left in.

Speed on an Apple M1 with 8 GB, in headless Chromium:

| | Pause p95 | Frame p95 | Updates per second |
| --- | --- | --- | --- |
| Default network | 17.9 ms | 16.7 ms | 58,635 |
| Largest network, 1,000 points | 46.6 ms | 16.7 ms | 877 |
| Largest, slowed 4× | 119.6 ms | 133.2 ms | 451 |

In a ten-minute run of 31 million updates, the page heap stayed between 6.7 and 8.4 MB with no upward trend.

The slowed-down row throttles the page thread four times. The training worker is not throttled.

| Numerical check | Result |
| --- | --- |
| Worst gradient error against central differences | 3.0e-11 |
| PyTorch float64 reference, 11 cases | within 1e−12 + 1e−10·\|value\| |

Reproduce these with `pnpm curves`, `pnpm bench` and `pnpm bench:ui` after a build. Raw numbers are in [docs/evidence](docs/evidence). Your timings will differ.

## Known limits

- The largest network, five layers of 32, trains at under 1,000 updates per second and its diagram shows only the largest weights.
- Exact replay holds within one browser engine. `Math.exp` and `Math.tanh` can differ in the last digit between engines, so a run moved to another browser may drift.
- Screen readers were not tested with a person. Roles, names, focus and live regions are tested automatically.
- Physical phones were not tested. Phone sizes were checked in desktop browsers.

## Privacy

Everything stays in your browser. There is no account, analytics or outside request, and a content security policy blocks them. Four local totals (journeys, runs, lessons, active days) appear in Help, where you can reset them, export them or delete all data.

## Browsers

The full browser suite runs in Chromium. Firefox and WebKit run a smaller set covering the main journeys. All use Playwright builds. Versions and counts are in the [release report](docs/release-report.md).

## Contribute

```bash
npx pnpm@12.30.1 exec playwright install chromium firefox webkit
```

```bash
npx pnpm@12.30.1 verify
```

`verify` runs types, lint, unit and component tests, the build, browser tests (all in Chromium, a core set in Firefox and WebKit), and rebuilds the [control matrix](docs/control-matrix.md). A new control needs a row in `tests/e2e/controls.ts`, or the inventory test fails. Changes to the engine need a reference value or a gradient check.

To see the interface under pressure, open the development server with `?data=worst`, `?data=one` or `?data=empty`. These fixtures stay in memory and never touch your saved runs.

`pnpm build` writes static files to `dist/`, which work at a domain root or under `/<repository>/`.

## License

[MIT](LICENSE). Bundled packages and fonts keep their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
