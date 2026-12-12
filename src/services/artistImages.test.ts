import { getArtistInfo } from './artistImages';

declare const afterEach: (run: () => void) => void;
declare const describe: (description: string, run: () => void) => void;
declare const expect: (actual: unknown) => {
  toBe(expected: unknown): void;
};
declare const it: (description: string, run: () => void | Promise<void>) => void;

const originalFetch = window.fetch;
const originalDateNow = Date.now;

const wikiResponse = (pages: Record<string, unknown>) =>
  ({
    ok: true,
    json: async () => ({ query: { pages } }),
  }) as Response;

afterEach(() => {
  window.fetch = originalFetch;
  Date.now = originalDateNow;
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  window.localStorage.clear();
});

describe('getArtistInfo', () => {
  it('does not use an unrelated exact-name Wikipedia page', async () => {
    window.fetch = async () =>
      wikiResponse({
        1: {
          title: 'Sample Artist',
          extract: 'A film actor known for television roles.',
          categories: [{ title: 'Category:American actors' }],
          fullurl: 'https://en.wikipedia.org/wiki/Sample_Artist',
        },
      });

    const info = await getArtistInfo('Sample Artist');

    expect(info.isMusicRelated).toBe(false);
    expect(info.biography).toBe(null);
    expect(info.articleUrl).toBe(null);
  });

  it('uses a matching music-artist page instead of an unrelated search result', async () => {
    window.fetch = async () =>
      wikiResponse({
        1: {
          title: 'Example Musician',
          extract: 'A person with the same name who is an actor.',
          categories: [{ title: 'Category:American actors' }],
        },
        2: {
          title: 'Example Musician (singer)',
          extract: 'Example Musician is a singer and songwriter.',
          categories: [{ title: 'Category:American singers' }],
          thumbnail: { source: 'https://upload.wikimedia.org/example.jpg' },
          fullurl: 'https://en.wikipedia.org/wiki/Example_Musician',
        },
      });

    const info = await getArtistInfo('Example Musician');

    expect(info.isMusicRelated).toBe(true);
    expect(info.biography).toBe('Example Musician is a singer and songwriter.');
    expect(info.articleUrl).toBe('https://en.wikipedia.org/wiki/Example_Musician');
  });

  it('serves expired artist information from cache while offline', async () => {
    const initialTime = 1_700_000_000_000;
    Date.now = () => initialTime;
    let requestCount = 0;
    window.fetch = async () => {
      requestCount += 1;
      return wikiResponse({
        1: {
          title: 'Offline Musician',
          extract: 'Offline Musician is a musician.',
          categories: [{ title: 'Category:Musicians' }],
          thumbnail: { source: 'https://upload.wikimedia.org/offline.jpg' },
          fullurl: 'https://en.wikipedia.org/wiki/Offline_Musician',
        },
      });
    };

    const firstLoad = await getArtistInfo('Offline Musician');
    Date.now = () => initialTime + 31 * 24 * 60 * 60 * 1000;
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const offlineLoad = await getArtistInfo('Offline Musician');

    expect(firstLoad.isMusicRelated).toBe(true);
    expect(offlineLoad.biography).toBe(firstLoad.biography);
    expect(requestCount).toBe(1);
    expect(window.localStorage.getItem('luna-artist-image:v3:offline%20musician') !== null).toBe(
      true
    );
  });
});
