import {
  artistCreditIncludes,
  artistGroupIncludes,
  getAlbumArtistName,
  getArtistGroupNames,
  splitArtistCredits,
} from './artistCredits';

declare const describe: (description: string, run: () => void) => void;
declare const it: (description: string, run: () => void) => void;
declare const expect: (actual: unknown) => {
  toEqual(expected: unknown): void;
  toBe(expected: unknown): void;
};

describe('splitArtistCredits', () => {
  it('splits common featuring words and separators into individual artists', () => {
    expect(splitArtistCredits('Artist One feat. Artist Two')).toEqual(['Artist One', 'Artist Two']);
    expect(splitArtistCredits('Artist One FT Artist Two')).toEqual(['Artist One', 'Artist Two']);
    expect(splitArtistCredits('Artist One featuring Artist Two')).toEqual([
      'Artist One',
      'Artist Two',
    ]);
    expect(splitArtistCredits('Artist One x Artist Two')).toEqual(['Artist One', 'Artist Two']);
    expect(splitArtistCredits('Artist One, Artist Two')).toEqual(['Artist One', 'Artist Two']);
    expect(splitArtistCredits('Artist One & Artist Two')).toEqual(['Artist One', 'Artist Two']);
    expect(splitArtistCredits('Artist One; Artist Two')).toEqual(['Artist One', 'Artist Two']);
    expect(splitArtistCredits('Artist One / Artist Two')).toEqual(['Artist One', 'Artist Two']);
  });

  it('does not split an x that is part of an artist name', () => {
    expect(splitArtistCredits('X Ambassadors')).toEqual(['X Ambassadors']);
  });

  it('cleans parenthesized featuring credits', () => {
    expect(splitArtistCredits('Artist One (feat. Artist Two)')).toEqual([
      'Artist One',
      'Artist Two',
    ]);
    expect(splitArtistCredits('Artist One (ft Artist Two and Artist Three)')).toEqual([
      'Artist One',
      'Artist Two',
      'Artist Three',
    ]);
  });

  it('removes duplicate artist names without changing their display order', () => {
    expect(splitArtistCredits('Artist One feat. artist one')).toEqual(['Artist One']);
  });
});

describe('artist grouping', () => {
  it('uses the album artist instead of featured track artists', () => {
    expect(getArtistGroupNames('Artist One (feat. Artist Two)', 'Artist One')).toEqual([
      'Artist One',
    ]);
    expect(getAlbumArtistName('Artist One (feat. Artist Two)', 'Artist One')).toBe('Artist One');
    expect(artistGroupIncludes('Artist One (feat. Artist Two)', 'Artist One', 'Artist One')).toBe(
      true
    );
    expect(artistGroupIncludes('Artist One (feat. Artist Two)', 'Artist One', 'Artist Two')).toBe(
      false
    );
  });

  it('falls back to the lead credit for common feature separators', () => {
    [
      'Artist One (feat. Artist Two)',
      'Artist One featuring Artist Two',
      'Artist One X Artist Two',
      'Artist One and Artist Two',
      'Artist One ft. Artist Two',
      'Artist One FT Artist Two',
    ].forEach((credit) => {
      expect(getArtistGroupNames(credit)).toEqual(['Artist One']);
    });
  });

  it('keeps independently credited album artists in the group', () => {
    expect(getArtistGroupNames('Artist One feat. Guest Artist', 'Artist One & Artist Two')).toEqual(
      ['Artist One', 'Artist Two']
    );
  });
});

describe('artistCreditIncludes', () => {
  it('matches an individual artist in a collaborative credit case-insensitively', () => {
    expect(artistCreditIncludes('Artist One feat. Artist Two', 'artist two')).toBe(true);
  });

  it('does not match a partial artist name', () => {
    expect(artistCreditIncludes('Artist One feat. Artist Two', 'Artist')).toBe(false);
  });
});
