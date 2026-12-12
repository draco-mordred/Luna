import {
  buildAlphaNumericIndex,
  getAdaptiveIndexRailLayout,
  getAlphaNumericIndexAtPosition,
  getAlphaNumericIndexAtProportion,
} from './AlphaNumericIndex';

declare const describe: (description: string, run: () => void) => void;
declare const it: (description: string, run: () => void) => void;
declare const expect: (
  actual: number | Array<{ label: string; targetId: string }> | { height: number; top: number }
) => {
  toEqual(
    expected: Array<{ label: string; targetId: string }> | { height: number; top: number }
  ): void;
  toBe(expected: number): void;
};

describe('buildAlphaNumericIndex', () => {
  it('includes each index label only once and preserves sorted-list target positions', () => {
    const tracks = [
      { name: 'Alpha' },
      { name: 'Another song' },
      { name: 'Beta' },
      { name: '1st track' },
      { name: '2nd track' },
      { name: '#hashtag' },
      { name: '★ star' },
      { name: '!exclaim' },
      { name: '?question' },
      { name: '… ellipsis' },
    ];

    expect(
      buildAlphaNumericIndex(
        tracks,
        (track) => track.name,
        (_track, index) => `track-${index}`
      )
    ).toEqual([
      { label: 'A', targetId: 'track-0' },
      { label: 'B', targetId: 'track-2' },
      { label: '1', targetId: 'track-3' },
      { label: '2', targetId: 'track-4' },
      { label: '#', targetId: 'track-5' },
      { label: '…', targetId: 'track-7' },
    ]);
  });
});

describe('getAlphaNumericIndexAtPosition', () => {
  it('maps a pointer using the index scroller offset and entry height', () => {
    expect(getAlphaNumericIndexAtPosition(9, 180, 18, 100)).toBe(10);
  });

  it('clamps pointer positions to the available entries', () => {
    expect(getAlphaNumericIndexAtPosition(-20, 0, 18, 100)).toBe(0);
    expect(getAlphaNumericIndexAtPosition(40, 1800, 18, 100)).toBe(99);
  });
});

describe('getAlphaNumericIndexAtProportion', () => {
  it('maps a position across the whole rail to a spread index entry', () => {
    expect(getAlphaNumericIndexAtProportion(0, 100, 10)).toBe(0);
    expect(getAlphaNumericIndexAtProportion(55, 100, 10)).toBe(5);
    expect(getAlphaNumericIndexAtProportion(100, 100, 10)).toBe(9);
  });
});

describe('getAdaptiveIndexRailLayout', () => {
  it('centers a viewport-limited rail for tall lists', () => {
    expect(getAdaptiveIndexRailLayout(1200, 60, 860)).toEqual({ height: 400, top: 260 });
  });

  it('keeps a short rail within the viewport bounds', () => {
    expect(getAdaptiveIndexRailLayout(200, 60, 860)).toEqual({ height: 200, top: 60 });
  });
});
