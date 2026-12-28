import { it } from 'vitest';
import { soak } from './helpers';

it.each([
  [42, 45],
  [99, 28],
])('tohum %i, rüzgar %i kt: 50 dakikada ihlal, çarpışma, arazi teması ve takılma olmaz', soak, 60_000);
