# Release report, 24 December 2026

**Every local check passes, including from a clean install.**

| Check | Command | Result |
| --- | --- | --- |
| Clean install | `pnpm install --frozen-lockfile` in a fresh clone | Pass |
| Types | `tsc --noEmit` | Pass |
| Lint | `eslint . --max-warnings 0` | Pass |
| Unit and component | `vitest run` | 194 pass |
| Browser, Chromium 161.0.8219.4 | `playwright test` | 97 pass |
| Browser, Firefox 162.0.1 | same, core set | 17 pass |
| Browser, WebKit (Playwright build 2413) | same, core set | 17 pass |
| Control matrix | `node scripts/control-matrix.ts` | 112 rows pass, 0 fail |
| Ten-minute run | `SOAK=1 playwright test --config playwright.perf.config.ts -g ten-minute` | Pass, 31 million updates |
| GitHub Actions | runs `pnpm verify` on every push | See the Actions tab |

The first eight rows ran together in the fresh clone with `pnpm verify`.

## Limits

- Browser tests ran headless on one Apple M1 with 8 GB. No physical phone and no screen reader user was involved.
- The computer was also running other work during the browser tests.
- Speeds, accuracy and known limits are in the [README](../README.md). Remaining work is in [status.md](status.md).

The build is written to `dist/`.
