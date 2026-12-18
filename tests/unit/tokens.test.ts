import { expect, test } from 'vitest';
import { rgb } from '../../src/theme/tokens.ts';

test('colors read the same in the long form and the short form the build writes', () => {
  expect(rgb('#FFFFFF')).toEqual([255, 255, 255]);
  expect(rgb('#fff')).toEqual([255, 255, 255]);
  expect(rgb('#0F5FE8')).toEqual([15, 95, 232]);
  expect(rgb('#a4c')).toEqual([170, 68, 204]);
});
