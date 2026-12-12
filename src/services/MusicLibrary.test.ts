import { MusicLibraryService, type Track } from './MusicLibrary';

declare const describe: (description: string, run: () => void) => void;
declare const it: (description: string, run: () => void) => void;
declare const expect: (actual: unknown) => {
  toEqual(expected: unknown): void;
  toBe(expected: unknown): void;
};

const createTrack = (overrides: Partial<Track>): Track => ({
  id: 'track-1',
  path: 'track-1.mp3',
  filename: 'Track.mp3',
  name: 'Track',
  artist: 'Artist One (feat. Artist Two)',
  album: 'Album One',
  albumArtist: 'Artist One',
  duration: 180,
  format: 'mp3',
  size: 1,
  lastModified: 0,
  ...overrides,
});

describe('MusicLibraryService artist grouping', () => {
  it('aggregates featured track credits under the album artist', () => {
    const library = new MusicLibraryService();
    library.replaceLibrary(
      [],
      [
        createTrack({ id: 'track-1', artist: 'Artist One (feat. Artist Two)' }),
        createTrack({ id: 'track-2', artist: 'Artist One ft. Artist Three' }),
      ]
    );

    expect(library.getArtists().map(({ name }) => name)).toEqual(['Artist One']);
    expect(library.getArtists()[0].tracks.length).toBe(2);
    expect(library.getAlbums().length).toBe(1);
    expect(library.getAlbums()[0].artist).toBe('Artist One');
  });
});
