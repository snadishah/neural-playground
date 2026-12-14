import { describe, expect, it } from 'vitest';
import { ACTIVATIONS } from '../../src/engine/activations.ts';

import { gradientError } from '../support/gradcheck.ts';

describe('analytical gradients match central differences', () => {
  for (const act of ACTIVATIONS) {
    for (const hidden of [[], [3], [4, 3], [3, 3, 2, 2, 2]]) {
      for (const B of [1, 5]) {
        it(`${act} hidden=[${hidden}] batch=${B}`, () => {
          const worst = gradientError(hidden, act, B);
          expect(worst.error, `worst coordinate: ${worst.at}`).toBeLessThan(1e-8);
        });
      }
    }
  }
});
