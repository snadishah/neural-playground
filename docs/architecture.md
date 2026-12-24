# Architecture

Neural Playground is one static page. A Web Worker owns the network and trains it. The page sends commands and draws the frames it gets back. There is no server.

```mermaid
flowchart LR
  subgraph Page
    UI[React controls] --> Store[Zustand store]
    Store --> Canvas[Canvas surface]
    Store --> SVG[SVG network and curves]
    Store --> TraceView[Follow a dot and KaTeX]
  end
  subgraph Worker
    Controller --> Engine[Float64 engine]
    Controller --> Tape[Saved states for rewinding]
    Data[Seeded datasets] --> Engine
  end
  Store -- "typed commands: runId, seq" --> Controller
  Controller -- "frames, surfaces, traces, checkpoints" --> Store
  Store <--> IDB[(IndexedDB runs)]
  Store <--> Prefs[(localStorage preferences)]
  Store <--> Files[JSON checkpoint files]
  Link[URL fragment setup] --> Store
```

## Where things live

| Folder | Holds | May import |
| --- | --- | --- |
| `src/engine` | Math, trainer, trace, history, tape. No DOM. | datasets, setup |
| `src/datasets` | Seeded generators, split, normalization | engine PRNG |
| `src/setup` | Setup schema, limits, share link | nothing above it |
| `src/worker` | Protocol, scheduling, worker entry, client | engine |
| `src/records` | Checkpoints, run library, preferences | engine, setup |
| `src/state` | Store, actions, view geometry | all of the above |
| `src/pages` | One file per tab | views, lessons, labs |
| `src/views`, `src/lessons`, `src/labs` | The parts pages are built from | store |
| `src/theme` | Tokens and styles | nothing |
| `src/dev` | Worst-case fixtures, development only | store types |

## Decisions

**One update rule.** Training and Follow a dot call the same `updateParameter` function. The explanation cannot drift from what the optimizer does, and Make this change compares every parameter with the prediction bit for bit.

**Two-phase updates.** An update is staged, checked for nonfinite values and only then committed. A bad batch changes nothing, and the last good state is offered instead.

**Float64 everywhere in the engine.** It makes gradient checks and PyTorch comparison meaningful at 1e-12. Float32 would be faster and is not needed at this size.

**Short slices, not shared memory.** The worker trains in 8 ms slices and yields between them, so a pause waits for at most one slice or one drawing pass. SharedArrayBuffer needs special headers that GitHub Pages does not send.

**Frames carry the logits.** The worker already evaluates every point for the metrics, so it sends those numbers along. An earlier version recomputed them on the page. On the largest network with a 4× slower page thread, the change cut p95 pause latency from 180 to 102 ms and raised drawing from 7.6 to 13.5 updates per second.

**Rewinding shows saved states, never a reconstruction.** The worker keeps a tape of real trainer states. The first dozen steps are all kept, then each gap is 7% longer than the last, so memory grows only with the logarithm of the run. Every stop on the timeline is one of them. Training from an earlier stop saves the longer run first, then continues as a new run.

**Every unit has its own picture.** The worker's forward pass already computes each hidden unit at every map cell, so a 21 × 21 picture per unit comes out of work it does anyway. The page draws them on one canvas over the network.

**The 3D landscape is plain WebGL2.** One mesh and two small shaders, loaded only when 3D is chosen. A 3D library would have been a large download for one mesh. Without WebGL2 the app says so and offers the flat map.

**SVG for the network, Canvas for the surface.** The network's lines, focus and hit testing are SVG. The surface has up to 161 × 161 cells and 1,000 points. Per-frame SVG changes bypass React. Networks with many weights draw only the largest ones, and the legend says so.

**Valibot for validation.** It compiles nothing at run time, so the page can ship a content security policy without `unsafe-eval`. Links, files, stored records and worker messages all go through it.

**Relative asset paths.** The same build runs at a domain root and under `/<repository>/`.

**Offline by precache.** A small generated service worker stores one exact build. Page loads try the network first, so a new release appears on the next visit.

## State machine

`starting → idle → training ⇄ paused`, plus `halted` (nonfinite update, restore offered) and `crashed` (worker died, restart offered). Every command carries a run ID and a sequence number. Events from an older run are dropped.

## Versions

Checked against each project's own documentation in December 2026. Exact versions are in `package.json` and `pnpm-lock.yaml`.

| Choice | Version | Why |
| --- | --- | --- |
| Node | 26 LTS | Runs the TypeScript scripts directly |
| Vite, React | 8.4, 19.3 | Static output, module workers |
| TypeScript | 6.0 | Version 7 exists, but typescript-eslint 8.77 supports up to 6.0 |
| Vitest, Playwright | 5.1, 1.66 | Unit and component tests, three browser engines |
| ESLint | 10.17 | `eslint-plugin-jsx-a11y` does not support ESLint 10 yet, so accessibility is checked with axe in the browser |
| Radix Dialog | 1.3 | Focus trap and labelling. The only component library used |
