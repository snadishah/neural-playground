/** Every deterministic check, in dependency order. Stops at the first failing stage. */
import { spawn } from 'node:child_process';

const run = (name: string, args: string[]) => new Promise<boolean>((done) => {
  const from = performance.now();
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (d: Buffer) => (output += d.toString()));
  child.stderr.on('data', (d: Buffer) => (output += d.toString()));
  child.on('close', (code) => {
    console.log(`${code === 0 ? 'pass' : 'FAIL'}  ${name}  ${((performance.now() - from) / 1000).toFixed(1)} s`);
    if (code !== 0) console.log(output.slice(-6000));
    done(code === 0);
  });
});
const bin = (path: string) => `node_modules/${path}`;

const stages: [string, string[]][][] = [
  [['typecheck', [bin('typescript/bin/tsc'), '--noEmit']], ['lint', [bin('eslint/bin/eslint.js'), '.', '--max-warnings', '0']]],
  [['unit and component tests', [bin('vitest/vitest.mjs'), 'run']]],
  [['build', [bin('vite/bin/vite.js'), 'build']]],
  [['browser tests', [bin('@playwright/test/cli.js'), 'test']]],
  [['control matrix', ['scripts/control-matrix.ts']]],
];
for (const stage of stages) {
  if ((await Promise.all(stage.map(([name, args]) => run(name, args)))).includes(false)) process.exit(1);
}
console.log('All checks passed.');
