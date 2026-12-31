import { expect, test } from 'vitest';
import { layerProgress } from '../src/lib/playback';

test('layer progress counts the segments at or below the reported layer', () => {
  const tools = { 1: [0, 0, 0.2, 1, 0, 0.2, 0, 0, 0.4, 1, 0, 0.4, 0, 0, 0.6, 1, 0, 0.6, 0, 0, 0.8, 1, 0, 0.8] };
  expect(layerProgress(tools, 0, 4)).toBe(0);
  expect(layerProgress(tools, 2, 4)).toBe(0.5);
  expect(layerProgress(tools, 9, 4)).toBe(1);
  expect(layerProgress(tools, 1, 0)).toBe(0);
});
