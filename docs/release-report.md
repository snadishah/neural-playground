# Release report, 24 December 2026

**Every check passes on GitHub's clean Linux machine, in all three browsers.**

| Check | Command | Result |
| --- | --- | --- |
| Clean install | `pnpm install --frozen-lockfile` | Pass |
| Types | `tsc --noEmit` | Pass |
| Lint | `eslint . --max-warnings 0` | Pass |
| Unit and component | `vitest run` | 194 pass |
| Browser, Chromium 161.0.8219.4 | `playwright test` | 102 pass |
| Browser, Firefox 162.0.1 | same, core set | 17 pass |
| Browser, WebKit 27.2 | same, core set | 17 pass |
| Control matrix | `node scripts/control-matrix.ts` | 112 rows pass, 0 fail |

These come from [this GitHub run](https://github.com/snadishah/neural-playground/actions/runs/51572429425). The same command, `pnpm verify`, runs on every push.

The ten-minute run and the speed measurements in the README were made before the interface was redesigned on 24 December. The engine has not changed since. The page speeds have not been measured again.

## Limits

- Browser tests ran headless. No physical phone and no screen reader user was involved.
- On the development Mac, the last full run was interrupted by the locked screen, which stalls browsers. The tests were completed there in parts, without WebKit.
- Speeds, accuracy and known limits are in the [README](../README.md). Remaining work is in [status.md](status.md).

The build is written to `dist/`.
