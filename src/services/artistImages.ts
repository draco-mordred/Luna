import { useEffect, useRef, useState } from 'react';

const CACHE_PREFIX = 'luna-artist-image:v3:';
const IMAGE_DATABASE_NAME = 'luna-artist-images';
const IMAGE_DATABASE_VERSION = 1;
const IMAGE_STORE_NAME = 'images';
const MAX_ARTIST_IMAGE_SIZE = 12 * 1024 * 1024;
const IMAGE_CACHE_DURATION = 30 * 24 * 60 * 60 * 1000;
const MISS_CACHE_DURATION = 24 * 60 * 60 * 1000;

interface CachedArtistImage {
  isMusicRelated: boolean;
  imageUrl: string | null;
  biography?: string | null;
  articleUrl?: string | null;
  expiresAt: number;
}

interface WikipediaPage {
  title?: string;
  thumbnail?: { source?: string };
  extract?: string;
  fullurl?: string;
  categories?: Array<{ title?: string }>;
}

interface WikipediaSearchResponse {
  query?: {
    pages?: Record<string, WikipediaPage>;
  };
}

interface WikimediaCommonsSearchResponse {
  query?: {
    pages?: Record<
      string,
      {
        imageinfo?: Array<{ thumburl?: string; url?: string }>;
      }
    >;
  };
}

export interface ArtistWebInfo {
  isMusicRelated: boolean;
  imageUrl: string | null;
  biography: string | null;
  articleUrl: string | null;
}

const MUSIC_ARTIST_ROLE_PATTERN =
  /\b(?:musicians?|singers?|songwriters?|rappers?|vocalists?|composers?|instrumentalists?|guitarists?|pianists?|drummers?|bassists?|keyboardists?|violinists?|conductors?|lyricists?|disc jockeys?|djs?|record producers?|music producers?|music directors?|recording artists?|music artists?|bands?|musical groups?|music groups?|orchestras?|choirs?)\b/i;

const imageCache = new Map<string, CachedArtistImage>();
const pendingRequests = new Map<string, Promise<ArtistWebInfo>>();
const downloadedImageUrls = new Map<string, string>();
const pendingImageDownloads = new Map<string, Promise<string | null>>();
let imageDatabasePromise: Promise<IDBDatabase> | null = null;

const normalizeArtistName = (artist: string) => artist.trim().toLocaleLowerCase();

const normalizeArticleTitle = (title: string) =>
  normalizeArtistName(title.replace(/_/g, ' ').replace(/\s+\([^)]*\)$/, ''));

const isMusicArtistPage = (page: WikipediaPage) =>
  Boolean(
    page &&
    (page.categories?.some((category) => MUSIC_ARTIST_ROLE_PATTERN.test(category.title ?? '')) ||
      MUSIC_ARTIST_ROLE_PATTERN.test((page.extract ?? '').slice(0, 500)))
  );

const isWikipediaArticleUrl = (value: string | undefined): value is string => {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'en.wikipedia.org' &&
      url.pathname.startsWith('/wiki/')
    );
  } catch {
    return false;
  }
};

const emptyArtistInfo = (): ArtistWebInfo => ({
  isMusicRelated: false,
  imageUrl: null,
  biography: null,
  articleUrl: null,
});

const toArtistWebInfo = (entry: CachedArtistImage): ArtistWebInfo => ({
  isMusicRelated: entry.isMusicRelated,
  imageUrl: entry.imageUrl,
  biography: entry.biography ?? null,
  articleUrl: entry.articleUrl ?? null,
});

const requestPersistentImageStorage = () => {
  if (!navigator.storage?.persist) return;
  void navigator.storage.persist().catch((error: unknown) => {
    console.warn('Could not request persistent storage for the artist image cache:', error);
  });
};

const isWikimediaImageUrl = (value: string | undefined): value is string => {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'upload.wikimedia.org';
  } catch {
    return false;
  }
};

const readCachedImage = (key: string, allowExpired = false): CachedArtistImage | null => {
  const memoryEntry = imageCache.get(key);
  if (memoryEntry) {
    const isValid =
      typeof memoryEntry.expiresAt === 'number' &&
      typeof memoryEntry.isMusicRelated === 'boolean' &&
      memoryEntry.biography !== undefined;
    if (isValid && (allowExpired || memoryEntry.expiresAt > Date.now())) return memoryEntry;
    if (!isValid) imageCache.delete(key);
  }

  try {
    const storedValue = window.localStorage.getItem(`${CACHE_PREFIX}${encodeURIComponent(key)}`);
    if (!storedValue) return null;
    const entry = JSON.parse(storedValue) as CachedArtistImage;
    if (
      typeof entry.expiresAt !== 'number' ||
      typeof entry.isMusicRelated !== 'boolean' ||
      (entry.imageUrl !== null && !isWikimediaImageUrl(entry.imageUrl)) ||
      (entry.biography !== undefined &&
        entry.biography !== null &&
        typeof entry.biography !== 'string') ||
      (entry.articleUrl !== undefined &&
        entry.articleUrl !== null &&
        (typeof entry.articleUrl !== 'string' || !isWikipediaArticleUrl(entry.articleUrl))) ||
      entry.biography === undefined
    ) {
      window.localStorage.removeItem(`${CACHE_PREFIX}${encodeURIComponent(key)}`);
      return null;
    }
    if (!allowExpired && entry.expiresAt <= Date.now()) return null;
    imageCache.set(key, entry);
    return entry;
  } catch (error) {
    console.warn('Could not read cached artist artwork:', error);
    return null;
  }
};

const writeCachedImage = (key: string, info: ArtistWebInfo) => {
  const entry = {
    ...info,
    expiresAt:
      Date.now() +
      (info.isMusicRelated && (info.imageUrl || info.biography)
        ? IMAGE_CACHE_DURATION
        : MISS_CACHE_DURATION),
  };
  imageCache.set(key, entry);
  try {
    window.localStorage.setItem(`${CACHE_PREFIX}${encodeURIComponent(key)}`, JSON.stringify(entry));
  } catch (error) {
    console.warn('Could not cache artist artwork:', error);
  }
};

const lookupArtistInfo = async (artist: string): Promise<ArtistWebInfo> => {
  const searchUrl = new URL('https://en.wikipedia.org/w/api.php');
  searchUrl.search = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `intitle:${artist}`,
    gsrnamespace: '0',
    gsrlimit: '5',
    cllimit: '50',
    exintro: '1',
    explaintext: '1',
    exchars: '1200',
    exsectionformat: 'plain',
    prop: 'pageimages|extracts|info|categories',
    inprop: 'url',
    piprop: 'thumbnail',
    pithumbsize: '800',
    format: 'json',
    origin: '*',
  }).toString();

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(searchUrl, { signal: controller.signal });
    if (!response.ok) throw new Error(`Wikipedia artist lookup failed (HTTP ${response.status}).`);

    const data = (await response.json()) as WikipediaSearchResponse;
    const pages = Object.values(data.query?.pages ?? {});
    const artistKey = normalizeArtistName(artist);
    const page = pages.find(
      (candidate) =>
        candidate.title &&
        normalizeArticleTitle(candidate.title) === artistKey &&
        isMusicArtistPage(candidate)
    );
    if (!page) return emptyArtistInfo();

    const wikipediaImageUrl = page?.thumbnail?.source;
    const imageUrl = isWikimediaImageUrl(wikipediaImageUrl)
      ? wikipediaImageUrl
      : await lookupCommonsArtistImage(artist);
    return {
      isMusicRelated: true,
      imageUrl,
      biography: page?.extract?.trim() || null,
      articleUrl: isWikipediaArticleUrl(page.fullurl) ? page.fullurl : null,
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
};

const lookupCommonsArtistImage = async (artist: string): Promise<string | null> => {
  const searchUrl = new URL('https://commons.wikimedia.org/w/api.php');
  searchUrl.search = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `"${artist}"`,
    gsrnamespace: '6',
    gsrlimit: '5',
    prop: 'imageinfo',
    iiprop: 'url',
    iiurlwidth: '800',
    format: 'json',
    origin: '*',
  }).toString();

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(searchUrl, { signal: controller.signal });
    if (!response.ok) {
      console.warn(
        `Wikimedia Commons artist image lookup failed for "${artist}" (HTTP ${response.status}).`
      );
      return null;
    }

    const data = (await response.json()) as WikimediaCommonsSearchResponse;
    const pages = Object.values(data.query?.pages ?? {});
    for (const page of pages) {
      const imageUrl = page.imageinfo?.[0]?.thumburl ?? page.imageinfo?.[0]?.url;
      if (isWikimediaImageUrl(imageUrl)) return imageUrl;
    }
    return null;
  } catch (error) {
    console.warn(`Could not find artist artwork in Wikimedia Commons for "${artist}":`, error);
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
};

export const getArtistInfo = (artist: string): Promise<ArtistWebInfo> => {
  const key = normalizeArtistName(artist);
  if (!key) return Promise.resolve(emptyArtistInfo());

  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const cachedInfo = readCachedImage(key, isOffline);
  if (cachedInfo && (isOffline || cachedInfo.expiresAt > Date.now())) {
    return Promise.resolve(toArtistWebInfo(cachedInfo));
  }

  const staleInfo = readCachedImage(key, true);
  if (isOffline) {
    return Promise.resolve(staleInfo ? toArtistWebInfo(staleInfo) : emptyArtistInfo());
  }

  const pendingRequest = pendingRequests.get(key);
  if (pendingRequest) return pendingRequest;

  const request = lookupArtistInfo(artist)
    .then((info) => {
      writeCachedImage(key, info);
      return info;
    })
    .catch((error: unknown) => {
      console.warn(`Could not resolve web information for "${artist}":`, error);
      if (staleInfo) return toArtistWebInfo(staleInfo);
      const emptyInfo = emptyArtistInfo();
      writeCachedImage(key, emptyInfo);
      return emptyInfo;
    });
  pendingRequests.set(key, request);
  void request.then(() => pendingRequests.delete(key));
  return request;
};

export const getArtistImage = (artist: string, allowDownload = true): Promise<string | null> =>
  getDownloadedArtistImage(artist, allowDownload);

const openArtistImageDatabase = (): Promise<IDBDatabase> => {
  if (imageDatabasePromise) return imageDatabasePromise;
  imageDatabasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(IMAGE_DATABASE_NAME, IMAGE_DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(IMAGE_STORE_NAME)) {
        database.createObjectStore(IMAGE_STORE_NAME, { keyPath: 'artist' });
      }
    };
    request.onsuccess = () => {
      requestPersistentImageStorage();
      resolve(request.result);
    };
    request.onerror = () =>
      reject(request.error ?? new Error('Could not open artist image cache.'));
    request.onblocked = () => reject(new Error('Artist image cache upgrade is blocked.'));
  }).catch((error: unknown) => {
    imageDatabasePromise = null;
    throw error;
  });
  return imageDatabasePromise;
};

const getCachedArtistImageBlob = async (
  artist: string,
  sourceUrl?: string
): Promise<Blob | null> => {
  const database = await openArtistImageDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE_NAME, 'readonly');
    const request = transaction.objectStore(IMAGE_STORE_NAME).get(artist);
    request.onsuccess = () => {
      const cached = request.result as { sourceUrl?: string; image?: Blob } | undefined;
      resolve(
        cached &&
          (!sourceUrl || cached.sourceUrl === sourceUrl) &&
          cached.image instanceof Blob &&
          cached.image.size <= MAX_ARTIST_IMAGE_SIZE
          ? cached.image
          : null
      );
    };
    request.onerror = () =>
      reject(request.error ?? new Error('Could not read cached artist image.'));
  });
};

const getCachedArtistImageUrl = async (
  artist: string,
  sourceUrl?: string
): Promise<string | null> => {
  try {
    const image = await getCachedArtistImageBlob(artist, sourceUrl);
    if (!image) return null;
    const objectUrl = URL.createObjectURL(image);
    downloadedImageUrls.set(artist, objectUrl);
    return objectUrl;
  } catch (error) {
    console.warn(`Could not read cached artist image for "${artist}":`, error);
    return null;
  }
};

const cacheArtistImageBlob = async (
  artist: string,
  sourceUrl: string,
  image: Blob
): Promise<void> => {
  const database = await openArtistImageDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE_NAME, 'readwrite');
    transaction
      .objectStore(IMAGE_STORE_NAME)
      .put({ artist, sourceUrl, image, cachedAt: Date.now() });
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('Could not save downloaded artist image.'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('Saving the downloaded artist image was aborted.'));
  });
};

const getDownloadedArtistImage = async (
  artistName: string,
  allowDownload: boolean
): Promise<string | null> => {
  const artist = normalizeArtistName(artistName);
  if (!artist) return null;
  const cachedObjectUrl = downloadedImageUrls.get(artist);
  if (cachedObjectUrl) return cachedObjectUrl;
  const pendingDownload = pendingImageDownloads.get(artist);
  if (pendingDownload) return pendingDownload;

  const download = (async () => {
    const cachedObjectUrl = await getCachedArtistImageUrl(artist);
    if (cachedObjectUrl) return cachedObjectUrl;

    if (!allowDownload) return null;
    if (!navigator.onLine) {
      return null;
    }

    const { imageUrl } = await getArtistInfo(artistName);
    if (!imageUrl) return null;
    try {
      const response = await fetch(imageUrl);
      if (!response.ok) {
        throw new Error(`Artist image download failed (HTTP ${response.status}).`);
      }
      const declaredSize = Number(response.headers.get('content-length'));
      if (Number.isFinite(declaredSize) && declaredSize > MAX_ARTIST_IMAGE_SIZE) {
        throw new Error('Artist image exceeds the 12 MB cache limit.');
      }
      const image = await response.blob();
      if (!image.type.startsWith('image/') || image.size > MAX_ARTIST_IMAGE_SIZE) {
        throw new Error('Artist image is not a supported image or exceeds the 12 MB cache limit.');
      }
      try {
        await cacheArtistImageBlob(artist, imageUrl, image);
      } catch (error) {
        console.warn(
          `Could not persist artist image for "${artistName}"; using it for this session:`,
          error
        );
      }
      const objectUrl = URL.createObjectURL(image);
      downloadedImageUrls.set(artist, objectUrl);
      return objectUrl;
    } catch (error) {
      console.warn(`Could not download or cache artist image for "${artistName}":`, error);
      const cachedFallback = await getCachedArtistImageUrl(artist);
      if (cachedFallback) return cachedFallback;
      downloadedImageUrls.set(artist, imageUrl);
      return imageUrl;
    }
  })();

  pendingImageDownloads.set(artist, download);
  void download.then(() => pendingImageDownloads.delete(artist));
  return download;
};

interface UseArtistImageOptions {
  enabled?: boolean;
  allowDownload?: boolean;
  loadWhenVisible?: boolean;
}

export const useArtistImage = (
  artist: string,
  { enabled = true, allowDownload = true, loadWhenVisible = false }: UseArtistImageOptions = {}
) => {
  const elementRef = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ artist: string; imageUrl: string | null } | null>(null);
  const normalizedArtist = normalizeArtistName(artist);

  useEffect(() => {
    if (!enabled || !normalizedArtist) return;
    let isMounted = true;
    const load = () => {
      void getArtistImage(artist, allowDownload).then((imageUrl) => {
        if (isMounted) setResult({ artist: normalizedArtist, imageUrl });
      });
    };

    if (!loadWhenVisible || !elementRef.current || !('IntersectionObserver' in window)) {
      load();
      return () => {
        isMounted = false;
      };
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        load();
      },
      { rootMargin: '240px' }
    );
    observer.observe(elementRef.current);

    return () => {
      isMounted = false;
      observer.disconnect();
    };
  }, [allowDownload, artist, enabled, loadWhenVisible, normalizedArtist]);

  return {
    elementRef,
    imageUrl: enabled && result?.artist === normalizedArtist ? result.imageUrl : null,
  };
};
