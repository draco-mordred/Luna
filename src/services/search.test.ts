import { buildSearchGroups } from './search';
import type { Track } from './MusicLibrary';

declare const describe: (description: string, run: () => void) => void;
declare const it: (description: string, run: () => void) => void;
declare const expect: (actual: unknown) => {
  toEqual(expected: unknown): void;
};

const composerTrack: Track = {
  id: 'track-1',
  path: 'track-1.mp3',
  filename: 'Symphony.mp3',
  name: 'Symphony',
  artist: 'Orchestra',
  album: 'Collected Works',
  duration: 180,
  format: 'mp3',
  size: 1,
  lastModified: 0,
  composer: 'Ada Composer',
};

describe('buildSearchGroups', () => {
  it('includes composer matches only when requested', () => {
    const defaultGroups = buildSearchGroups([composerTrack], 'Ada');
    const androidGroups = buildSearchGroups([composerTrack], 'Ada', true);

    expect(defaultGroups.some((group) => group.title === 'Composers')).toEqual(false);
    expect(
      androidGroups
        .find((group) => group.title === 'Composers')
        ?.items.map(({ type, title }) => ({ type, title }))
    ).toEqual([{ type: 'composer', title: 'Ada Composer' }]);
  });

  it('keeps featured track credits under their album artist in album and artist results', () => {
    const featuredTrack: Track = {
      ...composerTrack,
      id: 'featured-track',
      name: 'Featured Song',
      artist: 'Artist One (feat. Artist Two)',
      album: 'Featured Album',
      albumArtist: 'Artist One',
    };
    const groups = buildSearchGroups([featuredTrack], 'Featured Album');

    expect(
      groups
        .find((group) => group.title === 'Albums')
        ?.items.map(({ title, subtitle }) => ({ title, subtitle }))
    ).toEqual([{ title: 'Featured Album', subtitle: 'Artist One' }]);

    const featuredArtistGroups = buildSearchGroups([featuredTrack], 'Artist Two');
    expect(featuredArtistGroups.find((group) => group.title === 'Artists')?.items).toEqual([]);
    expect(
      featuredArtistGroups
        .find((group) => group.title === 'Tracks')
        ?.items.map(({ title }) => title)
    ).toEqual(['Featured Song']);
  });
});
