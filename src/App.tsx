import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import PlayBar from './components/PlayBar';
import AndroidDock from './components/AndroidDock';
import StreamingPlayBar from './components/StreamingPlayBar';
import Sidebar from './components/Sidebar';
import type { PlaylistAction } from './components/PlaylistOptionsMenu';
import PlaylistDialog from './components/PlaylistDialog';
import type { PlaylistDialogState } from './components/PlaylistDialog';
import TrackMetadataEditor from './components/TrackMetadataEditor';
import TopNavbar from './components/TopNavbar';
import WindowTitleBar from './components/WindowTitleBar/WindowTitleBar';
import type { Playlist, Track } from './services/MusicLibrary';
import { getAudiomackPlaybackUrl } from './services/audiomack';
import {
  setAudioContextOutputDevice,
  setAudioOutputForElements,
} from './services/audioOutputDevices';
import {
  getAndroidAppearance,
  getAndroidDeviceInfo,
  isAndroidNativeApp,
  isAndroidPreview,
  clearAndroidNowPlaying,
  listenForAndroidMediaControls,
  loadAndroidMusicLibraryCache,
  saveAndroidMusicLibraryCache,
  scanAndroidMusicLibrary,
  setAndroidStatusBarStyle,
  updateAndroidNowPlaying,
} from './services/androidMusicLibrary';
import type { AndroidAppearance, AndroidDeviceInfo } from './services/androidMusicLibrary';
import type {
  AppSettings,
  DesktopPlayBarStyle,
  DesktopTitleBarStyle,
  IconStyle,
  MusicLibraryResponse,
  MusicLibraryScanProgress,
  PlayerWindowMode,
  SeekbarStyle,
  ThemeMode,
  TrackMetadataUpdate,
  VisualizerStyle,
  WindowMaterial,
} from './types/electron';
import type { AndroidPlayBarStyle, NowPlayingLayout } from './types/android';
import './App.css';
import ReleaseNotesDialog from './components/ReleaseNotesDialog';
import AndroidStartupSplash from './components/AndroidStartupSplash';
import RouteErrorBoundary from './components/RouteErrorBoundary';
import PlatformToolsSetupPrompt from './components/PlatformToolsSetupPrompt';
import {
  loadRecentMediaHistory,
  clearRecentQueue,
  recordPlayedTrack,
  recordViewedAlbum,
  recordViewedArtist,
  rememberRecentMediaEnabled,
  REMEMBER_RECENT_MEDIA_KEY,
  saveRecentQueue,
} from './services/recentMedia';
import { getLibraryItemPath } from './utils/libraryNavigation';
import { getDominantImageColor } from './utils/imageColors';
import { getAlbumArtistName, getArtistGroupNames } from './utils/artistCredits';
import { createMusicMix } from './utils/musicMix';
import {
  BROWSER_MUSIC_METADATA_VERSION,
  getBrowserMusicFilePath,
  loadBrowserMusicLibraryCache,
  releaseBrowserMusicTracks,
  saveBrowserMusicLibraryCache,
  scanBrowserMusicFiles,
} from './services/browserMusicLibrary';
import packageJson from '../package.json';

const Tracks = lazy(() => import('./pages/Tracks'));
const HomePage = lazy(() => import('./pages/Home'));
const Albums = lazy(() => import('./pages/Albums'));
const Artists = lazy(() => import('./pages/Artists'));
const Composer = lazy(() => import('./pages/Composer'));
const Genres = lazy(() => import('./pages/Genres'));
const Settings = lazy(() => import('./pages/Settings'));
const Search = lazy(() => import('./pages/Search'));
const CollectionDetails = lazy(() => import('./pages/CollectionDetails'));
const PlaylistsPage = lazy(() => import('./pages/Playlists'));
const RadioPage = lazy(() => import('./pages/Radio'));
const PlayQueuePage = lazy(() => import('./pages/PlayQueue'));
const SyncPage = lazy(() => import('./pages/Sync'));

const ANDROID_LIBRARY_ROUTES = ['/tracks', '/albums', '/artists', '/composer', '/genres'];
const ANDROID_PLAYBAR_STYLES: AndroidPlayBarStyle[] = [
  'floating',
  'dock',
  'pill',
  'control',
  'reverse',
  'flock',
  'trace',
  'spin',
];

const getInitialAndroidPlayBarStyle = (): AndroidPlayBarStyle => {
  const savedStyle = window.localStorage.getItem('luna-android-playbar-style');
  return ANDROID_PLAYBAR_STYLES.includes(savedStyle as AndroidPlayBarStyle)
    ? (savedStyle as AndroidPlayBarStyle)
    : 'floating';
};

const getInitialDesktopPlayBarStyle = (): DesktopPlayBarStyle =>
  window.localStorage.getItem('luna-desktop-playbar-style') === 'floating'
    ? 'floating'
    : 'standard';

const getInitialDesktopTitleBarStyle = (): DesktopTitleBarStyle => {
  const savedStyle = window.localStorage.getItem('luna-desktop-titlebar-style');
  return savedStyle === 'macos' || savedStyle === 'music' ? savedStyle : 'windows';
};

const getInitialThemeMode = (): ThemeMode => {
  const savedTheme = window.localStorage.getItem('luna-theme');

  return savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system'
    ? savedTheme
    : 'system';
};

const getInitialSystemTheme = (): 'light' | 'dark' =>
  window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

const getInitialAccentColor = (): string => {
  const savedAccent = window.localStorage.getItem('luna-accent');
  return savedAccent && /^#[\da-f]{6}$/i.test(savedAccent) ? savedAccent : '#ff4444';
};

const getInitialVolume = (): number => {
  const savedVolume = window.localStorage.getItem('luna-volume');
  if (savedVolume === null) return 0.7;
  const parsedVolume = Number(savedVolume);
  return Number.isFinite(parsedVolume) ? Math.max(0, Math.min(1, parsedVolume)) : 0.7;
};

const getInitialZoomSteps = (): number => {
  const savedSteps = Number(window.localStorage.getItem('luna-zoom-steps'));
  return Number.isInteger(savedSteps) ? Math.max(-5, Math.min(5, savedSteps)) : 0;
};

const getInitialLovedTrackIds = (): string[] => {
  try {
    const saved = window.localStorage.getItem('luna-loved-track-ids');
    const parsed: unknown = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed)
      ? parsed.filter((trackId): trackId is string => typeof trackId === 'string')
      : [];
  } catch (error) {
    console.error('Could not read saved favorite tracks:', error);
    return [];
  }
};

const getInitialFavoriteCollectionValues = (storageKey: string): string[] => {
  try {
    const saved = window.localStorage.getItem(storageKey);
    const parsed: unknown = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : [];
  } catch (error) {
    console.error(`Could not read saved favorites from ${storageKey}:`, error);
    return [];
  }
};

const normalizeCrossfadeSeconds = (value: unknown): number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10 ? value : 0;

const clampVolume = (value: number): number =>
  Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

const shuffleTracks = (tracks: Track[]): Track[] => {
  const shuffled = [...tracks];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled;
};

interface LibraryReadIssue {
  path: string;
  type: 'folder' | 'track';
}

const parseLibraryReadIssues = (errors: string[] = []): LibraryReadIssue[] =>
  errors.flatMap((message) => {
    const type = message.startsWith('Cannot read ')
      ? 'folder'
      : message.startsWith('Cannot index ')
        ? 'track'
        : null;
    if (!type) return [];
    const start = message.indexOf('"');
    const end = message.indexOf('":', start + 1);
    if (start < 0 || end <= start) return [];
    return [{ path: message.slice(start + 1, end), type }];
  });

const mergeAndroidTracks = (existingTracks: Track[], scannedTracks: Track[]): Track[] => {
  const tracksByPath = new Map(existingTracks.map((track) => [track.path, track]));
  scannedTracks.forEach((track) => {
    const previousTrack = tracksByPath.get(track.path);
    tracksByPath.set(
      track.path,
      previousTrack?.albumArt && !track.albumArt
        ? { ...track, albumArt: previousTrack.albumArt }
        : track
    );
  });
  return [...tracksByPath.values()].sort(
    (first, second) =>
      first.name.localeCompare(second.name, undefined, { sensitivity: 'base' }) ||
      first.artist.localeCompare(second.artist, undefined, { sensitivity: 'base' })
  );
};

const getInitialCrossfadeSeconds = (): number => {
  const savedValue = window.localStorage.getItem('luna-crossfade-seconds');
  return normalizeCrossfadeSeconds(savedValue === null ? null : Number(savedValue));
};

const ICON_STYLES: IconStyle[] = [
  'material',
  'windows',
  'apple',
  'vlc',
  'round-filled',
  'round-outline',
];
const SEEKBAR_STYLES: SeekbarStyle[] = ['default', 'windows', 'vlc', 'apple', 'samsung'];
const VISUALIZER_STYLES: VisualizerStyle[] = [
  'wave-smooth',
  'wave-sharp',
  'wave-organic',
  'bars-thin',
  'bars-rounded',
  'bars-outline',
  'bars-alternating',
  'bars-dense',
  'bars-pill',
];

const getInitialIconStyle = (): IconStyle => {
  const savedValue = window.localStorage.getItem('luna-icon-style');
  return ICON_STYLES.find((style) => style === savedValue) ?? 'material';
};

const normalizeIconStyle = (value: unknown): IconStyle =>
  ICON_STYLES.find((style) => style === value) ?? 'material';

const getInitialSeekbarStyle = (): SeekbarStyle => {
  const savedValue = window.localStorage.getItem('luna-seekbar-style');
  return SEEKBAR_STYLES.find((style) => style === savedValue) ?? 'default';
};

const getInitialVisualizerStyle = (): VisualizerStyle => {
  const savedValue = window.localStorage.getItem('luna-visualizer-style');
  return VISUALIZER_STYLES.find((style) => style === savedValue) ?? 'wave-smooth';
};

const hexToRgb = (hex: string): string => {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return '255, 68, 68';

  const red = Number.parseInt(cleaned.slice(0, 2), 16);
  const green = Number.parseInt(cleaned.slice(2, 4), 16);
  const blue = Number.parseInt(cleaned.slice(4, 6), 16);
  return `${red}, ${green}, ${blue}`;
};

const colorToRgbString = (color: string): string => {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    return hexToRgb(trimmed);
  }
  if (trimmed.startsWith('rgb(') || trimmed.startsWith('rgba(')) {
    return trimmed.replace(/^rgba?\((.*)\)$/i, '$1');
  }
  return trimmed;
};

const getPlayButtonAccent = (accent: string, theme: 'light' | 'dark'): number[] => {
  const rgb = colorToRgbString(accent)
    .split(',')
    .slice(0, 3)
    .map((channel) => Math.max(0, Math.min(255, Number.parseFloat(channel.trim()))));
  const source = rgb.every(Number.isFinite) ? rgb : [255, 68, 68];
  const background = theme === 'dark' ? [17, 17, 17] : [245, 245, 247];
  const contrastRatio = (color: number[]) => {
    const luminance = (channels: number[]) => {
      const [red, green, blue] = channels.map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const first = luminance(color);
    const second = luminance(background);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  };

  if (contrastRatio(source) >= 3) return source;
  const mixTarget = theme === 'dark' ? 255 : 17;
  for (let amount = 0.05; amount <= 0.6; amount += 0.05) {
    const mixed = source.map((channel) => Math.round(channel + (mixTarget - channel) * amount));
    if (contrastRatio(mixed) >= 3) return mixed;
  }
  return source.map((channel) => Math.round(channel + (mixTarget - channel) * 0.6));
};

const App = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const isAndroidNative = isAndroidNativeApp();
  const isAndroidPreviewMode = isAndroidPreview();
  const isAndroidApp = isAndroidNative || isAndroidPreviewMode;
  useEffect(() => {
    if (!isAndroidPreviewMode || new URLSearchParams(location.search).has('android-preview'))
      return;
    const search = new URLSearchParams(location.search);
    search.set('android-preview', '1');
    navigate(
      { pathname: location.pathname, search: `?${search.toString()}`, hash: location.hash },
      { replace: true }
    );
  }, [isAndroidPreviewMode, location.hash, location.pathname, location.search, navigate]);
  const [themeMode, setThemeMode] = useState<ThemeMode>(getInitialThemeMode);
  const [androidAppearance, setAndroidAppearance] = useState<AndroidAppearance | null>(null);
  const [androidDeviceInfo, setAndroidDeviceInfo] = useState<AndroidDeviceInfo | null>(null);
  const [androidAppearanceLoaded, setAndroidAppearanceLoaded] = useState(
    !isAndroidApp || isAndroidPreviewMode
  );
  const [androidAppearanceError, setAndroidAppearanceError] = useState<string | null>(null);
  const [androidMaterialYouEnabled, setAndroidMaterialYouEnabled] = useState(
    () => isAndroidApp && window.localStorage.getItem('luna-android-material-you') !== 'false'
  );
  const [androidBackgroundPlaybackEnabled, setAndroidBackgroundPlaybackEnabled] = useState(
    () =>
      isAndroidApp && window.localStorage.getItem('luna-android-background-playback') !== 'false'
  );
  const [androidLockScreenControlsEnabled, setAndroidLockScreenControlsEnabled] = useState(
    () =>
      isAndroidApp && window.localStorage.getItem('luna-android-lock-screen-controls') !== 'false'
  );
  const [androidDockCompact, setAndroidDockCompact] = useState(
    () => isAndroidApp && window.localStorage.getItem('luna-android-dock-compact') === 'true'
  );
  const [androidDockMenuOpen, setAndroidDockMenuOpen] = useState(false);
  const [androidPlayBarStyle, setAndroidPlayBarStyle] = useState<AndroidPlayBarStyle>(
    getInitialAndroidPlayBarStyle
  );
  const [desktopPlayBarStyle, setDesktopPlayBarStyle] = useState<DesktopPlayBarStyle>(() =>
    isAndroidApp ? 'standard' : getInitialDesktopPlayBarStyle()
  );
  const [desktopTitleBarStyle, setDesktopTitleBarStyle] = useState<DesktopTitleBarStyle>(
    getInitialDesktopTitleBarStyle
  );
  const [nowPlayingLayout, setNowPlayingLayout] = useState<NowPlayingLayout>(() => {
    const savedLayout =
      window.localStorage.getItem('luna-now-playing-layout') ??
      window.localStorage.getItem('luna-android-np-layout');
    return savedLayout === 'full-art' || savedLayout === 'theatre' ? savedLayout : 'standard';
  });
  const [audioOutputDeviceId, setAudioOutputDeviceId] = useState(
    () => window.localStorage.getItem('luna-audio-output-device') || 'default'
  );
  useEffect(() => {
    window.localStorage.setItem('luna-now-playing-layout', nowPlayingLayout);
  }, [nowPlayingLayout]);
  useEffect(() => {
    window.localStorage.setItem('luna-audio-output-device', audioOutputDeviceId);
  }, [audioOutputDeviceId]);
  const [androidLibrarySearchQuery, setAndroidLibrarySearchQuery] = useState('');
  const [androidStartupSplashVisible, setAndroidStartupSplashVisible] = useState(
    isAndroidApp && !isAndroidPreviewMode
  );
  const [windowMaterial, setWindowMaterial] = useState<WindowMaterial>('default');
  const [supportsWindowMaterial, setSupportsWindowMaterial] = useState(false);
  const [windowMaterialAppliedAtLaunch, setWindowMaterialAppliedAtLaunch] =
    useState<WindowMaterial>('default');
  const [accentColor, setAccentColor] = useState(getInitialAccentColor);
  const [useSystemAccentColor, setUseSystemAccentColor] = useState(
    () => window.localStorage.getItem('luna-use-system-accent') !== 'false'
  );
  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(getInitialSystemTheme);
  const [systemAccentColor, setSystemAccentColor] = useState<string | null>(null);
  const [playerWindowMode, setPlayerWindowMode] = useState<PlayerWindowMode>('normal');
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [zoomSteps, setZoomSteps] = useState(getInitialZoomSteps);
  const [lyricOffsetSteps, setLyricOffsetSteps] = useState(() => {
    const savedOffset = Number(window.localStorage.getItem('luna-lyrics-offset-steps'));
    return Number.isInteger(savedOffset) ? Math.max(-5, Math.min(5, savedOffset)) : 0;
  });
  const [crossfadeSeconds, setCrossfadeSeconds] = useState(getInitialCrossfadeSeconds);
  const [volumeNormalization, setVolumeNormalization] = useState(
    () => window.localStorage.getItem('luna-volume-normalization') === 'true'
  );
  const [gaplessPlayback, setGaplessPlayback] = useState(
    () => window.localStorage.getItem('luna-gapless-playback') === 'true'
  );
  const [iconStyle, setIconStyle] = useState<IconStyle>(getInitialIconStyle);
  const [seekbarStyle, setSeekbarStyle] = useState<SeekbarStyle>(getInitialSeekbarStyle);
  const [visualizerStyle, setVisualizerStyle] =
    useState<VisualizerStyle>(getInitialVisualizerStyle);
  const [showVisualizer, setShowVisualizer] = useState(
    () => window.localStorage.getItem('luna-show-visualizer') === 'true'
  );
  const [autoDownloadArtistImages, setAutoDownloadArtistImages] = useState(
    () => window.localStorage.getItem('luna-auto-download-artist-images') !== 'false'
  );
  const [showArtistImageBackground, setShowArtistImageBackground] = useState(
    () => window.localStorage.getItem('luna-show-artist-background') === 'true'
  );
  const [showLyrics, setShowLyrics] = useState(
    () => window.localStorage.getItem('luna-show-lyrics') !== 'false'
  );
  const [showSyncedLyricsOnPlayBar, setShowSyncedLyricsOnPlayBar] = useState(
    () => window.localStorage.getItem('luna-show-synced-lyrics-on-playbar') !== 'false'
  );
  const [syncLyricsDisplay, setSyncLyricsDisplay] = useState(
    () => window.localStorage.getItem('luna-sync-lyrics-display') !== 'false'
  );
  const [showBrowseSection, setShowBrowseSection] = useState(
    () => window.localStorage.getItem('luna-show-browse') !== 'false'
  );
  const [showRadioSection, setShowRadioSection] = useState(
    () => window.localStorage.getItem('luna-show-radio') !== 'false'
  );
  const [settingsLoaded, setSettingsLoaded] = useState(!window.electronAPI);
  const [hasSeenReleaseNotes, setHasSeenReleaseNotes] = useState(
    () => window.localStorage.getItem(`luna-release-notes-seen-${packageJson.version}`) === 'true'
  );
  const [libraryTracks, setLibraryTracks] = useState<Track[]>([]);
  const displayedLibraryTracks = useMemo(() => {
    const query = isAndroidApp ? androidLibrarySearchQuery.trim().toLocaleLowerCase() : '';
    if (!query) return libraryTracks;
    return libraryTracks.filter((track) =>
      [track.name, track.artist, track.album, track.genre, track.composer].some((value) =>
        value?.toLocaleLowerCase().includes(query)
      )
    );
  }, [androidLibrarySearchQuery, isAndroidApp, libraryTracks]);
  const libraryTracksRef = useRef(libraryTracks);
  useLayoutEffect(() => {
    libraryTracksRef.current = libraryTracks;
  }, [libraryTracks]);
  useEffect(() => () => releaseBrowserMusicTracks(libraryTracksRef.current), []);
  const [playlists, setPlaylists] = useState<Playlist[]>(() => {
    try {
      const savedPlaylists = window.localStorage.getItem('luna-playlists');
      return savedPlaylists ? (JSON.parse(savedPlaylists) as Playlist[]) : [];
    } catch (error) {
      console.error('Could not read saved playlists from local storage:', error);
      return [];
    }
  });
  const [playlistDialog, setPlaylistDialog] = useState<PlaylistDialogState | null>(null);
  const [trackMetadataDialog, setTrackMetadataDialog] = useState<Track | null>(null);
  const [musicFolders, setMusicFolders] = useState<string[]>([]);
  const [isLibraryLoading, setIsLibraryLoading] = useState(
    Boolean(window.electronAPI) || isAndroidPreviewMode
  );
  const [initialLibraryLoaded, setInitialLibraryLoaded] = useState(
    !window.electronAPI && (!isAndroidApp || isAndroidPreviewMode)
  );
  const [libraryReconciled, setLibraryReconciled] = useState(!window.electronAPI);
  const [libraryScanProgress, setLibraryScanProgress] = useState<MusicLibraryScanProgress | null>(
    null
  );
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [playbackNotice, setPlaybackNotice] = useState<string | null>(null);
  const [playbackNoticeExiting, setPlaybackNoticeExiting] = useState(false);
  const [unavailableTrackForFix, setUnavailableTrackForFix] = useState<Track | null>(null);
  const [libraryReadIssues, setLibraryReadIssues] = useState<LibraryReadIssue[]>([]);
  const [lastPlayedTrackPath, setLastPlayedTrackPath] = useState<string | null>(null);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [trackAccentColor, setTrackAccentColor] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSeekRevision, setPlaybackSeekRevision] = useState(0);
  const [, setRecentMediaRevision] = useState(0);
  const [rememberRecentMedia, setRememberRecentMedia] = useState(rememberRecentMediaEnabled);
  const [recentPlayCounts, setRecentPlayCounts] = useState(() =>
    rememberRecentMedia ? loadRecentMediaHistory().playCounts : {}
  );
  const handleRememberRecentMediaChange = (enabled: boolean) => {
    setRememberRecentMedia(enabled);
    setRecentPlayCounts(enabled ? loadRecentMediaHistory().playCounts : {});
  };
  const [androidAmoledDarkMode, setAndroidAmoledDarkMode] = useState(
    () => window.localStorage.getItem('luna-amoled-dark-mode') === 'true'
  );
  const [volume, setVolume] = useState(getInitialVolume);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (isAndroidApp) return true;
    if (typeof window === 'undefined') return false;
    const screenWidth = window.screen?.width ?? window.innerWidth;
    return Math.abs(window.innerWidth - screenWidth) > 4;
  });
  const [isShuffled, setIsShuffled] = useState(
    () => window.localStorage.getItem('luna-shuffled') === 'true'
  );
  const [repeatMode, setRepeatMode] = useState<'off' | 'one' | 'all'>(() => {
    const savedMode = window.localStorage.getItem('luna-repeat-mode');
    return savedMode === 'one' || savedMode === 'all' ? savedMode : 'off';
  });
  const [playQueue, setPlayQueue] = useState<Track[]>([]);
  const [playQueueIndex, setPlayQueueIndex] = useState(0);
  const [isAutoplayEnabled, setIsAutoplayEnabled] = useState(
    () => window.localStorage.getItem('luna-autoplay-enabled') === 'true'
  );
  const playQueueBaseRef = useRef<Track[]>([]);
  const autoplayPlayedTrackIdsRef = useRef<Set<string>>(new Set());
  const [visualizerAnalyser, setVisualizerAnalyser] = useState<AnalyserNode | null>(null);
  const [lovedTrackIds, setLovedTrackIds] = useState<string[]>(getInitialLovedTrackIds);
  const [favoriteAlbumKeys, setFavoriteAlbumKeys] = useState<string[]>(() =>
    getInitialFavoriteCollectionValues('luna-favorite-album-keys')
  );
  const [favoriteArtistNames, setFavoriteArtistNames] = useState<string[]>(() =>
    getInitialFavoriteCollectionValues('luna-favorite-artist-names')
  );
  const audioARef = useRef<HTMLAudioElement>(null);
  const audioBRef = useRef<HTMLAudioElement>(null);
  const audiomackAudioRef = useRef<HTMLAudioElement>(null);
  const previewFolderInputRef = useRef<HTMLInputElement>(null);
  const previewFilesRef = useRef<File[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioAnalyserRef = useRef<AnalyserNode | null>(null);
  const audioCompressorRef = useRef<DynamicsCompressorNode | null>(null);
  const audioSourceNodesRef = useRef(new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>());
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const preloadedTrackRef = useRef<{ trackId: string; audio: HTMLAudioElement } | null>(null);
  const crossfadeFrameRef = useRef<number | null>(null);
  const crossfadeOutgoingRef = useRef<HTMLAudioElement | null>(null);
  const crossfadeStartedRef = useRef(false);
  const crossfadeRequestIdRef = useRef(0);
  const volumeRef = useRef(volume);
  const playbackNoticeTimeoutRef = useRef<number | null>(null);
  const unavailableTrackHandlingRef = useRef<string | null>(null);
  const initialLoadStarted = useRef(false);
  const activeLibraryScanIdRef = useRef<string | null>(null);
  const playbackNotificationUnavailableRef = useRef(false);
  const recentQueueRestoredRef = useRef(false);
  const androidLibraryTouchRef = useRef<{
    x: number;
    y: number;
    t: number;
    width: number;
    axis: 'undecided' | 'horizontal' | 'vertical';
  } | null>(null);
  const pageTransitionRef = useRef<HTMLDivElement | null>(null);
  const mainAreaRef = useRef<HTMLDivElement | null>(null);
  const androidLibrarySwipeCleanupRef = useRef<number | null>(null);
  const [librarySwipeEnter, setLibrarySwipeEnter] = useState<{
    dir: 'next' | 'prev';
    duration: number;
  } | null>(null);

  useEffect(() => {
    window.localStorage.setItem(REMEMBER_RECENT_MEDIA_KEY, String(rememberRecentMedia));
  }, [rememberRecentMedia]);

  useEffect(() => {
    window.localStorage.setItem('luna-autoplay-enabled', String(isAutoplayEnabled));
  }, [isAutoplayEnabled]);

  useEffect(() => {
    window.localStorage.setItem('luna-amoled-dark-mode', String(androidAmoledDarkMode));
  }, [androidAmoledDarkMode]);

  useEffect(() => {
    window.localStorage.setItem('luna-loved-track-ids', JSON.stringify(lovedTrackIds));
  }, [lovedTrackIds]);

  useEffect(() => {
    window.localStorage.setItem('luna-favorite-album-keys', JSON.stringify(favoriteAlbumKeys));
  }, [favoriteAlbumKeys]);

  useEffect(() => {
    window.localStorage.setItem('luna-favorite-artist-names', JSON.stringify(favoriteArtistNames));
  }, [favoriteArtistNames]);

  useEffect(() => {
    if (
      isAndroidPreviewMode ||
      !initialLibraryLoaded ||
      !rememberRecentMedia ||
      recentQueueRestoredRef.current
    ) {
      return;
    }
    recentQueueRestoredRef.current = true;
    const savedQueue = loadRecentMediaHistory();
    const tracksByPath = new Map(libraryTracks.map((track) => [track.path, track]));
    const restoredQueue = savedQueue.queuePaths
      .map((path) => tracksByPath.get(path))
      .filter((track): track is Track => Boolean(track));
    if (!restoredQueue.length) return;
    const restoredIndex = Math.min(savedQueue.queueIndex, restoredQueue.length - 1);
    setPlayQueue(restoredQueue);
    setPlayQueueIndex(restoredIndex);
    playQueueBaseRef.current = restoredQueue;
    autoplayPlayedTrackIdsRef.current = new Set(restoredQueue.map((track) => track.id));
  }, [initialLibraryLoaded, isAndroidPreviewMode, libraryTracks, rememberRecentMedia]);

  useEffect(() => {
    if (!isAndroidPreviewMode && rememberRecentMedia && playQueue.length) {
      saveRecentQueue(playQueue, playQueueIndex);
    }
  }, [isAndroidPreviewMode, playQueue, playQueueIndex, rememberRecentMedia]);

  useEffect(() => {
    if (!rememberRecentMedia) return;
    const query = new URLSearchParams(location.search);
    if (location.pathname.startsWith('/albums/detail')) {
      const album = query.get('name');
      const artist = query.get('artist');
      if (album && artist) {
        recordViewedAlbum(album, artist);
        setRecentMediaRevision((revision) => revision + 1);
      }
    } else if (location.pathname.startsWith('/artists/detail')) {
      const artist = query.get('name');
      if (artist) {
        recordViewedArtist(artist);
        setRecentMediaRevision((revision) => revision + 1);
      }
    }
  }, [location.pathname, location.search, rememberRecentMedia]);

  useEffect(() => {
    if (!isAndroidApp) return undefined;
    const handleAndroidBack = () => {
      if (document.querySelector('.now-playing.visible')) {
        window.dispatchEvent(new Event('luna-android-collapse-now-playing'));
        return;
      }

      const historyIndex = window.history.state?.idx;
      if (typeof historyIndex === 'number' && historyIndex > 0) {
        navigate(-1);
      } else if (location.pathname !== '/') {
        navigate('/', { replace: true });
      }
    };
    window.addEventListener('luna-android-back', handleAndroidBack);
    return () => window.removeEventListener('luna-android-back', handleAndroidBack);
  }, [isAndroidApp, location.pathname, navigate]);

  useEffect(() => {
    if (!isAndroidNative) return;
    if (!currentTrack || !androidBackgroundPlaybackEnabled) {
      void clearAndroidNowPlaying().catch((error: unknown) => {
        console.error('Could not clear the Android Now Playing notification:', error);
      });
      return;
    }
    playbackNotificationUnavailableRef.current = false;
    let active = true;
    const updatePlaybackState = async () => {
      if (!active || playbackNotificationUnavailableRef.current) return;
      const position = activeAudioRef.current?.currentTime ?? 0;
      try {
        await updateAndroidNowPlaying(
          currentTrack,
          isPlaying,
          position,
          androidBackgroundPlaybackEnabled,
          androidLockScreenControlsEnabled,
          isShuffled,
          repeatMode
        );
      } catch (error: unknown) {
        playbackNotificationUnavailableRef.current = true;
        console.error('Could not update Android playback controls:', error);
        setLibraryError(
          error instanceof Error && error.message.includes('PERMISSION_DENIED')
            ? 'Allow Luna notifications to use Android playback and lock-screen controls.'
            : 'Could not start Android background playback controls.'
        );
      }
    };
    void updatePlaybackState();
    return () => {
      active = false;
    };
  }, [
    androidBackgroundPlaybackEnabled,
    androidLockScreenControlsEnabled,
    currentTrack,
    isAndroidNative,
    isShuffled,
    isPlaying,
    playbackSeekRevision,
    repeatMode,
  ]);

  useEffect(
    () => () => {
      if (playbackNoticeTimeoutRef.current !== null) {
        window.clearTimeout(playbackNoticeTimeoutRef.current);
      }
    },
    []
  );
  useEffect(() => {
    if (!isAndroidNative) return;

    let active = true;
    getAndroidAppearance()
      .then((appearance) => {
        if (!active) return;
        setAndroidAppearance(appearance);
        if (!appearance.supportsMaterialYou) {
          setAndroidMaterialYouEnabled(false);
        }
      })
      .catch((error: unknown) => {
        console.error('Could not read Android appearance settings:', error);
        if (active) {
          setAndroidAppearanceError(
            'Could not read wallpaper colors. Luna will keep using its selected accent.'
          );
        }
      })
      .finally(() => {
        if (active) setAndroidAppearanceLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [isAndroidNative]);

  useEffect(() => {
    if (!isAndroidNative) return;
    let active = true;
    getAndroidDeviceInfo()
      .then((deviceInfo) => {
        if (active) setAndroidDeviceInfo(deviceInfo);
      })
      .catch((error: unknown) => {
        console.error('Could not read Android device information:', error);
      });
    return () => {
      active = false;
    };
  }, [isAndroidNative]);

  useEffect(() => {
    if (
      !isAndroidApp ||
      !androidStartupSplashVisible ||
      !initialLibraryLoaded ||
      !androidAppearanceLoaded
    ) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setAndroidStartupSplashVisible(false);
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [androidAppearanceLoaded, androidStartupSplashVisible, initialLibraryLoaded, isAndroidApp]);

  const closePlaylistDialog = useCallback(() => setPlaylistDialog(null), []);
  const closeTrackMetadataDialog = useCallback(() => setTrackMetadataDialog(null), []);
  const handleOpenTrackMetadata = useCallback((track: Track) => {
    setTrackMetadataDialog(track);
  }, []);

  useEffect(() => {
    const compressor = audioCompressorRef.current;
    if (!compressor) return;
    const now = audioContextRef.current?.currentTime ?? 0;
    compressor.threshold.setTargetAtTime(volumeNormalization ? -18 : 0, now, 0.02);
    compressor.knee.setTargetAtTime(volumeNormalization ? 12 : 0, now, 0.02);
    compressor.ratio.setTargetAtTime(volumeNormalization ? 3 : 1, now, 0.02);
    compressor.attack.setTargetAtTime(0.003, now, 0.02);
    compressor.release.setTargetAtTime(0.25, now, 0.02);
  }, [volumeNormalization]);

  const showPlaybackNotice = useCallback((message: string) => {
    if (playbackNoticeTimeoutRef.current !== null) {
      window.clearTimeout(playbackNoticeTimeoutRef.current);
    }
    setPlaybackNoticeExiting(false);
    setPlaybackNotice(message);
    playbackNoticeTimeoutRef.current = window.setTimeout(() => {
      setPlaybackNoticeExiting(true);
      playbackNoticeTimeoutRef.current = window.setTimeout(() => {
        setPlaybackNotice(null);
        setPlaybackNoticeExiting(false);
        setUnavailableTrackForFix(null);
        setLibraryReadIssues([]);
        playbackNoticeTimeoutRef.current = null;
      }, 360);
    }, 6500);
  }, []);

  const notifyUnavailableTrack = useCallback(
    (track: Track) => {
      setLibraryReadIssues([]);
      setUnavailableTrackForFix(track);
      showPlaybackNotice(
        `“${track.name}” can’t be played because its file is unavailable. Skipping to the next track.`
      );
    },
    [showPlaybackNotice]
  );

  const prepareVisualizerAudio = useCallback(
    (audio: HTMLAudioElement) => {
      try {
        let audioContext = audioContextRef.current;
        if (!audioContext) {
          audioContext = new window.AudioContext();
          audioContextRef.current = audioContext;
        }

        let analyser = audioAnalyserRef.current;
        if (!analyser) {
          analyser = audioContext.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.82;
          audioAnalyserRef.current = analyser;
          setVisualizerAnalyser(analyser);
        }
        let compressor = audioCompressorRef.current;
        if (!compressor) {
          compressor = audioContext.createDynamicsCompressor();
          compressor.threshold.value = volumeNormalization ? -18 : 0;
          compressor.knee.value = volumeNormalization ? 12 : 0;
          compressor.ratio.value = volumeNormalization ? 3 : 1;
          compressor.attack.value = 0.003;
          compressor.release.value = 0.25;
          compressor.connect(analyser);
          analyser.connect(audioContext.destination);
          audioCompressorRef.current = compressor;
        }

        if (!audioSourceNodesRef.current.has(audio)) {
          const source = audioContext.createMediaElementSource(audio);
          source.connect(compressor);
          audioSourceNodesRef.current.set(audio, source);
        }

        if (audioOutputDeviceId !== 'default') {
          void setAudioContextOutputDevice(audioContext, audioOutputDeviceId).catch(
            (error: unknown) => {
              console.error('Could not restore the selected audio output:', error);
              setLibraryError(
                error instanceof Error
                  ? `Could not restore the selected audio output: ${error.message}`
                  : 'Could not restore the selected audio output.'
              );
            }
          );
        }

        if (audioContext.state === 'suspended') {
          void audioContext.resume().catch((error: unknown) => {
            console.error('Could not resume the audio visualizer context:', error);
          });
        }
      } catch (error) {
        console.error('Could not initialize audio visualization:', error);
        setLibraryError('Could not initialize the audio visualizer.');
      }
    },
    [audioOutputDeviceId, volumeNormalization]
  );

  useEffect(
    () => () => {
      const audioContext = audioContextRef.current;
      if (audioContext && audioContext.state !== 'closed') {
        void audioContext.close().catch((error: unknown) => {
          console.error('Could not close the audio visualizer context:', error);
        });
      }
    },
    []
  );

  const applyLibraryResponse = useCallback((response: MusicLibraryResponse) => {
    setLibraryTracks(response.tracks);
    if (response.playlists) setPlaylists(response.playlists);
    setCurrentTrack((current) =>
      current ? (response.tracks.find((track) => track.path === current.path) ?? current) : null
    );
    setMusicFolders(response.folders);
    setLibraryError(
      response.errors.length > 0
        ? `${response.errors.length} music folder item(s) could not be read. Check that the folders are accessible.`
        : null
    );
  }, []);

  const handleSaveTrackMetadata = useCallback(
    async (track: Track, metadata: TrackMetadataUpdate) => {
      if (!window.electronAPI) {
        throw new Error('Editing audio file metadata is only available in the Luna desktop app.');
      }
      const response = await window.electronAPI.saveTrackMetadata(track.path, metadata);
      const tracksByPath = new Map(response.tracks.map((item) => [item.path, item]));
      const refreshTrack = (item: Track) => tracksByPath.get(item.path) ?? item;
      setLibraryTracks(response.tracks);
      setCurrentTrack((current) => (current ? refreshTrack(current) : null));
      setPlayQueue((queue) => queue.map(refreshTrack));
      playQueueBaseRef.current = playQueueBaseRef.current.map(refreshTrack);
      setMusicFolders(response.folders);
      setLibraryError(
        response.errors.length > 0
          ? `Metadata was saved, but ${response.errors.length} library item(s) could not be refreshed.`
          : `Metadata saved to “${track.filename}”.`
      );
    },
    []
  );

  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI
      .getWindowMode()
      .then(setPlayerWindowMode)
      .catch((error: unknown) => console.error('Could not read the player window mode:', error));
    return window.electronAPI.onWindowModeChanged(setPlayerWindowMode);
  }, []);

  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI
      .loadAppSettings()
      .then((settings: AppSettings) => {
        setThemeMode(settings.themeMode);
        setWindowMaterial(settings.windowMaterial ?? 'default');
        setSupportsWindowMaterial(settings.supportsWindowMaterial ?? false);
        setWindowMaterialAppliedAtLaunch(settings.windowMaterialAppliedAtLaunch ?? 'default');
        setAccentColor(settings.accentColor);
        setUseSystemAccentColor(settings.useSystemAccentColor ?? true);
        setLastPlayedTrackPath(settings.lastPlayedTrackPath);
        setSystemTheme(settings.systemTheme);
        setSystemAccentColor(settings.systemAccentColor);
        setAlwaysOnTop(settings.alwaysOnTop ?? false);
        setCrossfadeSeconds(
          settings.crossfadeSeconds === undefined
            ? getInitialCrossfadeSeconds()
            : normalizeCrossfadeSeconds(settings.crossfadeSeconds)
        );
        setVolumeNormalization(
          settings.volumeNormalization ??
            window.localStorage.getItem('luna-volume-normalization') === 'true'
        );
        setGaplessPlayback(
          settings.gaplessPlayback ??
            window.localStorage.getItem('luna-gapless-playback') === 'true'
        );
        setIconStyle(normalizeIconStyle(settings.iconStyle));
        setSeekbarStyle(settings.seekbarStyle ?? getInitialSeekbarStyle());
        setDesktopPlayBarStyle(settings.desktopPlayBarStyle ?? getInitialDesktopPlayBarStyle());
        setDesktopTitleBarStyle(settings.desktopTitleBarStyle ?? 'windows');
        setVisualizerStyle(settings.visualizerStyle ?? getInitialVisualizerStyle());
        setShowVisualizer(
          settings.showVisualizer ?? window.localStorage.getItem('luna-show-visualizer') === 'true'
        );
        const shouldAutoDownloadArtistImages =
          settings.autoDownloadArtistImages ??
          window.localStorage.getItem('luna-auto-download-artist-images') !== 'false';
        const shouldShowArtistImageBackground =
          settings.showArtistImageBackground ??
          window.localStorage.getItem('luna-show-artist-background') === 'true';
        setAutoDownloadArtistImages(shouldAutoDownloadArtistImages);
        setShowArtistImageBackground(
          shouldAutoDownloadArtistImages && shouldShowArtistImageBackground
        );
        setShowLyrics(
          settings.showLyrics ?? window.localStorage.getItem('luna-show-lyrics') !== 'false'
        );
        setShowSyncedLyricsOnPlayBar(
          settings.showSyncedLyricsOnPlayBar ??
            window.localStorage.getItem('luna-show-synced-lyrics-on-playbar') !== 'false'
        );
        setSyncLyricsDisplay(
          settings.syncLyricsDisplay ??
            window.localStorage.getItem('luna-sync-lyrics-display') !== 'false'
        );
        setIsShuffled(
          settings.isShuffled ?? window.localStorage.getItem('luna-shuffled') === 'true'
        );
        setRepeatMode(
          settings.repeatMode ??
            (window.localStorage.getItem('luna-repeat-mode') as 'off' | 'one' | 'all' | null) ??
            'off'
        );
        setShowBrowseSection(
          settings.showBrowseSection ?? window.localStorage.getItem('luna-show-browse') !== 'false'
        );
        setShowRadioSection(
          settings.showRadioSection ?? window.localStorage.getItem('luna-show-radio') !== 'false'
        );
      })
      .catch((error: unknown) => {
        console.error('Could not load app settings:', error);
        setLibraryError('Could not load your saved app settings.');
      })
      .finally(() => setSettingsLoaded(true));
  }, []);

  useEffect(() => {
    const unsubscribe = window.electronAPI?.onSystemThemeChanged(setSystemTheme);
    if (window.electronAPI) return unsubscribe;

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const updateSystemTheme = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'dark' : 'light');
    };
    mediaQuery.addEventListener('change', updateSystemTheme);
    return () => mediaQuery.removeEventListener('change', updateSystemTheme);
  }, []);

  useEffect(() => {
    if (window.electronAPI?.platform !== 'win32') return undefined;
    return window.electronAPI.onSystemAccentColorChanged(setSystemAccentColor);
  }, []);

  useEffect(() => {
    if (window.electronAPI?.platform !== 'win32') return undefined;
    const root = document.documentElement;
    root.dataset.windowFocused = String(document.hasFocus());
    const unsubscribe = window.electronAPI.onWindowFocusChanged((isFocused) => {
      root.dataset.windowFocused = String(isFocused);
    });
    return () => {
      unsubscribe();
      delete root.dataset.windowFocused;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = window.electronAPI?.onMusicLibraryScanProgress((progress) => {
      if (progress.phase === 'discovering') {
        activeLibraryScanIdRef.current = progress.scanId;
        setIsLibraryLoading(true);
        setMusicFolders(progress.folders);
        setLibraryScanProgress(progress);
        return;
      }
      if (activeLibraryScanIdRef.current !== progress.scanId) return;

      if (progress.tracks.length > 0) {
        setLibraryTracks((currentTracks) => {
          const tracksByPath = new Map(currentTracks.map((track) => [track.path, track]));
          progress.tracks.forEach((track) => tracksByPath.set(track.path, track));
          return [...tracksByPath.values()];
        });
      }
      setLibraryScanProgress(progress);
      if (progress.phase === 'complete') {
        activeLibraryScanIdRef.current = null;
        setIsLibraryLoading(false);
        const scanErrors = progress.errors ?? [];
        const repairItems = parseLibraryReadIssues(scanErrors);
        setLibraryReadIssues(repairItems);
        setLibraryError(
          scanErrors.length > 0
            ? `${scanErrors.length} music folder item(s) could not be read. Check that the folders are accessible.`
            : null
        );
        if (repairItems.length > 0) {
          setUnavailableTrackForFix(null);
          showPlaybackNotice(
            `${repairItems.length} music folder item(s) could not be read. Use Fix to unlink them from the library.`
          );
        }
      }
    });
    return unsubscribe;
  }, [showPlaybackNotice]);

  useEffect(() => {
    if (isAndroidPreviewMode) return;
    if (initialLoadStarted.current || (!window.electronAPI && !isAndroidApp)) return;
    initialLoadStarted.current = true;
    setIsLibraryLoading(true);
    if (isAndroidApp) {
      let active = true;
      let backgroundScanTimeout: number | null = null;
      void (async () => {
        try {
          let cachedLibrary: Awaited<ReturnType<typeof loadAndroidMusicLibraryCache>> = null;
          let cacheWarning: string | null = null;
          try {
            cachedLibrary = await loadAndroidMusicLibraryCache();
          } catch (error) {
            console.error('Could not read the Android music library cache:', error);
            cacheWarning =
              'Luna could not read its saved library and is scanning your device again.';
          }
          if (!active) return;
          if (cachedLibrary?.tracks.length) {
            const cachedTracks = cachedLibrary.tracks;
            applyLibraryResponse(cachedLibrary);
            setInitialLibraryLoaded(true);
            setLibraryReconciled(true);
            setIsLibraryLoading(false);
            backgroundScanTimeout = window.setTimeout(() => {
              if (!active) return;
              void scanAndroidMusicLibrary()
                .then(async (freshLibrary) => {
                  if (!active) return;
                  const mergedLibrary = {
                    ...freshLibrary,
                    tracks: mergeAndroidTracks(cachedTracks, freshLibrary.tracks),
                  };
                  applyLibraryResponse(mergedLibrary);
                  setLibraryReconciled(true);
                  await saveAndroidMusicLibraryCache(mergedLibrary);
                })
                .catch((error: unknown) => {
                  console.error('Could not refresh the cached Android music library:', error);
                  if (active) {
                    setLibraryError(
                      'Luna could not check for newly added music in the background. Rescan from Settings to retry.'
                    );
                  }
                });
            }, 60000);
            return;
          }

          const response = await scanAndroidMusicLibrary();
          if (!active) return;
          applyLibraryResponse(response);
          if (cacheWarning) setLibraryError(cacheWarning);
          setInitialLibraryLoaded(true);
          setLibraryReconciled(true);
          try {
            await saveAndroidMusicLibraryCache(response);
          } catch (error) {
            console.error('Could not save the Android music library cache:', error);
            setLibraryError(
              'Your music was scanned, but Luna could not save the library for faster startup.'
            );
          }
        } catch (error: unknown) {
          if (!active) return;
          console.error('Could not load or scan the Android music library:', error);
          setLibraryError(
            error instanceof Error
              ? error.message
              : 'Could not scan the Android music library. Check Luna’s audio permission.'
          );
          setInitialLibraryLoaded(true);
          setLibraryReconciled(true);
        } finally {
          if (active) setIsLibraryLoading(false);
        }
      })();
      return () => {
        active = false;
        if (backgroundScanTimeout !== null) window.clearTimeout(backgroundScanTimeout);
      };
    }
    if (!window.electronAPI) return;
    window.electronAPI
      .loadMusicLibrary()
      .then((response) => {
        applyLibraryResponse(response);
        setInitialLibraryLoaded(true);
        setLibraryReconciled(Boolean(response.initialScan) || response.folders.length === 0);
        if (!response.initialScan && response.folders.length > 0) {
          window.setTimeout(() => {
            window.electronAPI
              ?.rescanMusicLibrary()
              .then((updatedLibrary) => {
                applyLibraryResponse(updatedLibrary);
                setLibraryReconciled(true);
              })
              .catch((error: unknown) => {
                console.error('Could not refresh the saved music library:', error);
                setLibraryError(
                  'Could not refresh your saved music library. Try rescanning from Settings.'
                );
                setLibraryReconciled(true);
              });
          }, 0);
        }
      })
      .catch((error: unknown) => {
        console.error('Could not load the local music library:', error);
        setLibraryError(
          'Could not load your local music library. Please try rescanning your folders.'
        );
        setInitialLibraryLoaded(true);
        setLibraryReconciled(true);
      })
      .finally(() => setIsLibraryLoading(false));
  }, [applyLibraryResponse, isAndroidApp, isAndroidPreviewMode]);

  useEffect(() => {
    if (!settingsLoaded || !initialLibraryLoaded || !lastPlayedTrackPath) return;
    const restoredTrack = libraryTracks.find((track) => track.path === lastPlayedTrackPath);
    if (restoredTrack) {
      setCurrentTrack(restoredTrack);
      return;
    }
    if (libraryReconciled) {
      setCurrentTrack(null);
      setLastPlayedTrackPath(null);
    }
  }, [initialLibraryLoaded, lastPlayedTrackPath, libraryReconciled, libraryTracks, settingsLoaded]);

  useEffect(() => {
    if (!settingsLoaded || (isAndroidApp && !androidAppearanceLoaded)) return;
    window.localStorage.setItem('luna-theme', themeMode);
    if (isAndroidApp) {
      window.localStorage.setItem('luna-android-material-you', String(androidMaterialYouEnabled));
      window.localStorage.setItem(
        'luna-android-background-playback',
        String(androidBackgroundPlaybackEnabled)
      );
      window.localStorage.setItem(
        'luna-android-lock-screen-controls',
        String(androidLockScreenControlsEnabled)
      );
    }
    window.localStorage.setItem('luna-window-material', windowMaterial);
    window.localStorage.setItem('luna-accent', accentColor);
    window.localStorage.setItem('luna-use-system-accent', String(useSystemAccentColor));
    window.localStorage.setItem('luna-always-on-top', String(alwaysOnTop));
    window.localStorage.setItem('luna-lyrics-offset-steps', String(lyricOffsetSteps));
    window.localStorage.setItem(
      'luna-crossfade-seconds',
      String(normalizeCrossfadeSeconds(crossfadeSeconds))
    );
    window.localStorage.setItem('luna-volume-normalization', String(volumeNormalization));
    window.localStorage.setItem('luna-gapless-playback', String(gaplessPlayback));
    window.localStorage.setItem('luna-icon-style', iconStyle);
    window.localStorage.setItem('luna-seekbar-style', seekbarStyle);
    if (window.electronAPI && !isAndroidApp) {
      window.localStorage.setItem('luna-desktop-playbar-style', desktopPlayBarStyle);
      window.localStorage.setItem('luna-desktop-titlebar-style', desktopTitleBarStyle);
    }
    window.localStorage.setItem('luna-visualizer-style', visualizerStyle);
    window.localStorage.setItem('luna-show-visualizer', String(showVisualizer));
    window.localStorage.setItem(
      'luna-auto-download-artist-images',
      String(autoDownloadArtistImages)
    );
    window.localStorage.setItem('luna-show-artist-background', String(showArtistImageBackground));
    window.localStorage.setItem('luna-show-lyrics', String(showLyrics));
    window.localStorage.setItem(
      'luna-show-synced-lyrics-on-playbar',
      String(showSyncedLyricsOnPlayBar)
    );
    window.localStorage.setItem('luna-sync-lyrics-display', String(syncLyricsDisplay));
    window.localStorage.setItem('luna-shuffled', String(isShuffled));
    window.localStorage.setItem('luna-repeat-mode', repeatMode);
    window.localStorage.setItem('luna-show-browse', String(showBrowseSection));
    window.localStorage.setItem('luna-show-radio', String(showRadioSection));
    if (window.electronAPI) {
      window.electronAPI
        .saveAppSettings({
          themeMode,
          windowMaterial,
          accentColor,
          useSystemAccentColor,
          alwaysOnTop,
          lastPlayedTrackPath,
          crossfadeSeconds: normalizeCrossfadeSeconds(crossfadeSeconds),
          volumeNormalization,
          gaplessPlayback,
          iconStyle,
          seekbarStyle,
          desktopPlayBarStyle,
          desktopTitleBarStyle,
          visualizerStyle,
          showVisualizer,
          autoDownloadArtistImages,
          showArtistImageBackground,
          showLyrics,
          showSyncedLyricsOnPlayBar,
          syncLyricsDisplay,
          isShuffled,
          repeatMode,
          showBrowseSection,
          showRadioSection,
        })
        .catch((error: unknown) => {
          console.error('Could not save app settings:', error);
          setLibraryError('Could not save your app settings.');
        });
    }
  }, [
    accentColor,
    androidAppearanceLoaded,
    androidMaterialYouEnabled,
    isAndroidApp,
    useSystemAccentColor,
    alwaysOnTop,
    lyricOffsetSteps,
    windowMaterial,
    crossfadeSeconds,
    gaplessPlayback,
    volumeNormalization,
    iconStyle,
    desktopPlayBarStyle,
    desktopTitleBarStyle,
    isShuffled,
    lastPlayedTrackPath,
    repeatMode,
    seekbarStyle,
    settingsLoaded,
    showBrowseSection,
    showRadioSection,
    showLyrics,
    showSyncedLyricsOnPlayBar,
    syncLyricsDisplay,
    androidBackgroundPlaybackEnabled,
    androidLockScreenControlsEnabled,
    showVisualizer,
    autoDownloadArtistImages,
    showArtistImageBackground,
    themeMode,
    visualizerStyle,
  ]);

  useEffect(() => {
    if (!isAndroidApp) return;
    window.localStorage.setItem('luna-android-dock-compact', String(androidDockCompact));
    window.localStorage.setItem('luna-android-playbar-style', androidPlayBarStyle);
  }, [androidDockCompact, androidPlayBarStyle, isAndroidApp]);

  useEffect(() => {
    setAndroidLibrarySearchQuery('');
  }, [location.pathname]);

  useEffect(() => {
    if (!window.electronAPI) return;
    window.localStorage.setItem('luna-zoom-steps', String(zoomSteps));
    void window.electronAPI.setZoomFactor(1 + zoomSteps * 0.05).catch((error: unknown) => {
      console.error('Could not update app zoom:', error);
      setLibraryError('Could not update the app zoom.');
    });
  }, [zoomSteps]);

  useEffect(() => {
    if (!window.electronAPI) return undefined;
    const handleZoomShortcut = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key === '+' || event.key === '=' || event.key === 'Add') {
        event.preventDefault();
        setZoomSteps((steps) => Math.min(5, steps + 1));
      } else if (event.key === '-' || event.key === 'Subtract') {
        event.preventDefault();
        setZoomSteps((steps) => Math.max(-5, steps - 1));
      } else if (event.key === '0' || event.key === 'Numpad0') {
        event.preventDefault();
        setZoomSteps(0);
      }
    };
    window.addEventListener('keydown', handleZoomShortcut);
    return () => window.removeEventListener('keydown', handleZoomShortcut);
  }, []);

  useEffect(() => {
    let isCurrent = true;
    if (!currentTrack?.albumArt) {
      return () => {
        isCurrent = false;
      };
    }

    const fallbackAccent = accentColor || '#ff4444';
    void getDominantImageColor(currentTrack.albumArt, fallbackAccent)
      .then((dominantColor) => {
        if (isCurrent) setTrackAccentColor(dominantColor);
      })
      .catch((error: unknown) => {
        console.error('Could not derive an accent color from the track artwork:', error);
        if (isCurrent) setTrackAccentColor(fallbackAccent);
      });
    return () => {
      isCurrent = false;
    };
  }, [accentColor, currentTrack?.albumArt]);

  useEffect(() => {
    volumeRef.current = clampVolume(volume);
    window.localStorage.setItem('luna-volume', String(clampVolume(volume)));
    if (crossfadeFrameRef.current !== null) return;
    [audioARef.current, audioBRef.current, audiomackAudioRef.current].forEach((audio) => {
      if (audio) audio.volume = audio === activeAudioRef.current ? volume : 0;
    });
  }, [volume]);

  const scanBrowserPreviewLibrary = useCallback(
    async (files: File[]) => {
      setIsLibraryLoading(true);
      setLibraryError(null);
      const scanId = `browser-${Date.now()}`;
      activeLibraryScanIdRef.current = scanId;
      try {
        const result = await scanBrowserMusicFiles(
          files,
          libraryTracksRef.current,
          (scanned, total) => {
            if (activeLibraryScanIdRef.current !== scanId) return;
            setLibraryScanProgress({
              scanId,
              phase: 'reading',
              folders: [],
              tracks: [],
              scanned,
              total,
            });
          }
        );
        const retainedSources = new Set(
          result.tracks.map((track) => track.src).filter((source): source is string => !!source)
        );
        const obsoleteTracks = libraryTracksRef.current.filter(
          (track) => !track.src || !retainedSources.has(track.src)
        );
        const obsoleteSources = new Set(
          obsoleteTracks.map((track) => track.src).filter((source): source is string => !!source)
        );
        if (currentTrack?.src && obsoleteSources.has(currentTrack.src)) {
          if (activeAudioRef.current) {
            activeAudioRef.current.pause();
            activeAudioRef.current.removeAttribute('src');
            activeAudioRef.current.load();
            activeAudioRef.current = null;
          }
          setIsPlaying(false);
        }
        const preloadedTrack = preloadedTrackRef.current;
        if (preloadedTrack && obsoleteTracks.some((track) => track.id === preloadedTrack.trackId)) {
          preloadedTrack.audio.pause();
          preloadedTrack.audio.removeAttribute('src');
          preloadedTrack.audio.load();
          preloadedTrackRef.current = null;
        }
        releaseBrowserMusicTracks(obsoleteTracks);
        applyLibraryResponse(result);
        setLibraryReconciled(true);
        try {
          await saveBrowserMusicLibraryCache(result, files);
        } catch (error: unknown) {
          console.error('Could not persist the browser preview music library:', error);
          setLibraryError(
            'The library was scanned, but Luna could not save it for the next browser session.'
          );
        }
        if (!result.tracks.length && !result.errors.length) {
          setLibraryError('No supported audio files were found in the selected folder.');
        }
        return result;
      } catch (error: unknown) {
        console.error('Could not scan music files in the browser preview:', error);
        const message =
          error instanceof Error
            ? error.message
            : 'Could not scan music files in the browser preview.';
        setLibraryError(message);
        return { folders: [], tracks: [], errors: [message] };
      } finally {
        activeLibraryScanIdRef.current = null;
        setLibraryScanProgress(null);
        setIsLibraryLoading(false);
      }
    },
    [applyLibraryResponse, currentTrack]
  );

  useEffect(() => {
    if (!isAndroidPreviewMode) return undefined;
    let active = true;
    void loadBrowserMusicLibraryCache()
      .then((cachedLibrary) => {
        if (!active) {
          if (cachedLibrary) releaseBrowserMusicTracks(cachedLibrary.tracks);
          return;
        }
        if (cachedLibrary) {
          previewFilesRef.current = cachedLibrary.files;
          applyLibraryResponse(cachedLibrary);
          if (
            cachedLibrary.tracks.some(
              (track) => track.metadataVersion !== BROWSER_MUSIC_METADATA_VERSION
            )
          ) {
            void scanBrowserMusicFiles(cachedLibrary.files, cachedLibrary.tracks)
              .then(async (refreshedLibrary) => {
                if (!active) {
                  releaseBrowserMusicTracks(refreshedLibrary.tracks);
                  return;
                }
                const refreshedByPath = new Map(
                  refreshedLibrary.tracks.map((track) => [track.path, track])
                );
                const updatedTracks = cachedLibrary.tracks.map(
                  (track) => refreshedByPath.get(track.path) ?? track
                );
                const retainedSources = new Set(
                  updatedTracks
                    .map((track) => track.src)
                    .filter((source): source is string => Boolean(source))
                );
                releaseBrowserMusicTracks(
                  cachedLibrary.tracks.filter(
                    (track) => !track.src || !retainedSources.has(track.src)
                  )
                );
                const updatedLibrary = {
                  folders: cachedLibrary.folders,
                  tracks: updatedTracks,
                  errors: refreshedLibrary.errors,
                };
                applyLibraryResponse(updatedLibrary);
                try {
                  await saveBrowserMusicLibraryCache(updatedLibrary, cachedLibrary.files);
                } catch (error: unknown) {
                  console.error('Could not save refreshed browser preview metadata:', error);
                  setLibraryError(
                    'Track metadata was refreshed, but Luna could not update the saved browser library.'
                  );
                }
              })
              .catch((error: unknown) => {
                console.error('Could not refresh metadata for the saved browser library:', error);
                if (active) {
                  setLibraryError('Luna could not refresh metadata for the saved browser library.');
                }
              });
          }
        }
        setLibraryReconciled(true);
      })
      .catch((error: unknown) => {
        console.error('Could not restore the browser preview music library:', error);
        if (active) {
          setLibraryError(
            error instanceof Error
              ? `Could not restore the saved browser preview library: ${error.message}`
              : 'Could not restore the saved browser preview library.'
          );
        }
      })
      .finally(() => {
        if (active) {
          setInitialLibraryLoaded(true);
          setIsLibraryLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [applyLibraryResponse, isAndroidPreviewMode]);

  const handleRescanMusicLibrary = useCallback(
    async (background = false) => {
      if (isAndroidPreviewMode) {
        if (!previewFilesRef.current.length) {
          const message = 'Select a music folder before scanning the browser preview library.';
          setLibraryError(message);
          return { folders: [], tracks: [], errors: [message] };
        }
        return scanBrowserPreviewLibrary(previewFilesRef.current);
      }
      if (isAndroidNative) {
        try {
          if (!background) setIsLibraryLoading(true);
          setLibraryError(null);
          const response = await scanAndroidMusicLibrary();
          const mergedResponse = {
            ...response,
            tracks: mergeAndroidTracks(libraryTracksRef.current, response.tracks),
          };
          applyLibraryResponse(mergedResponse);
          setLibraryReconciled(true);
          try {
            await saveAndroidMusicLibraryCache(mergedResponse);
          } catch (error) {
            console.error('Could not update the Android music library cache:', error);
            setLibraryError(
              'The music library was refreshed, but Luna could not update its startup cache.'
            );
          }
          return mergedResponse;
        } catch (error) {
          console.error('Could not scan the Android music library:', error);
          const message =
            error instanceof Error
              ? error.message
              : 'Could not scan the Android music library. Check Luna’s audio permission.';
          setLibraryError(message);
          return { folders: [], tracks: [], errors: [message] };
        } finally {
          if (!background) setIsLibraryLoading(false);
        }
      }
      if (!window.electronAPI) {
        setLibraryError('Library scanning is available in the Luna desktop app.');
        return { folders: [], tracks: [], errors: [] };
      }
      try {
        setIsLibraryLoading(true);
        setLibraryError(null);
        const response = await window.electronAPI.rescanMusicLibrary();
        applyLibraryResponse(response);
        setLibraryReconciled(true);
        return response;
      } catch (error) {
        console.error('Could not rescan the local music library:', error);
        activeLibraryScanIdRef.current = null;
        setLibraryScanProgress(null);
        setLibraryError('Could not rescan your music folders.');
        return { folders: [], tracks: [], errors: ['Could not rescan your music folders.'] };
      } finally {
        setIsLibraryLoading(false);
      }
    },
    [applyLibraryResponse, isAndroidNative, isAndroidPreviewMode, scanBrowserPreviewLibrary]
  );

  useEffect(() => {
    if (!isAndroidNative || !initialLibraryLoaded) return undefined;
    const timeoutId = window.setTimeout(() => {
      void handleRescanMusicLibrary(true);
    }, 60_000);
    return () => window.clearTimeout(timeoutId);
  }, [handleRescanMusicLibrary, initialLibraryLoaded, isAndroidNative]);

  const handleBrowserPreviewFolderFiles = useCallback(
    (files: File[]) => {
      const mergedFiles = new Map(
        previewFilesRef.current.map((file) => [getBrowserMusicFilePath(file), file])
      );
      files.forEach((file) => mergedFiles.set(getBrowserMusicFilePath(file), file));
      previewFilesRef.current = [...mergedFiles.values()];
      void scanBrowserPreviewLibrary(previewFilesRef.current);
    },
    [scanBrowserPreviewLibrary]
  );

  const handleSelectMusicFolders = useCallback(async () => {
    if (isAndroidPreviewMode) {
      const input = previewFolderInputRef.current;
      if (!input) {
        setLibraryError('The browser folder picker is unavailable.');
        return null;
      }
      input.setAttribute('webkitdirectory', '');
      input.click();
      return null;
    }
    if (isAndroidNative) return handleRescanMusicLibrary();
    if (!window.electronAPI) {
      setLibraryError('Folder selection is available in the Luna desktop app.');
      return null;
    }
    try {
      setIsLibraryLoading(true);
      setLibraryError(null);
      const response = await window.electronAPI.selectMusicFolders();
      if (response) {
        applyLibraryResponse(response);
        setLibraryReconciled(true);
      }
      return response;
    } catch (error) {
      console.error('Could not add music folders:', error);
      activeLibraryScanIdRef.current = null;
      setLibraryScanProgress(null);
      setLibraryError('Could not add the selected music folders.');
      return null;
    } finally {
      setIsLibraryLoading(false);
    }
  }, [applyLibraryResponse, handleRescanMusicLibrary, isAndroidNative, isAndroidPreviewMode]);

  const handleRemoveMusicFolder = useCallback(
    async (folder: string) => {
      if (isAndroidPreviewMode) {
        setLibraryError(null);
        const folderPrefix = `${folder}/`;
        const isInFolder = (path: string) => path === folder || path.startsWith(folderPrefix);
        const remainingFiles = previewFilesRef.current.filter(
          (file) => !isInFolder(getBrowserMusicFilePath(file))
        );
        const removedTracks = libraryTracksRef.current.filter((track) => isInFolder(track.path));
        const remainingTracks = libraryTracksRef.current.filter((track) => !isInFolder(track.path));
        const remainingTrackIds = new Set(remainingTracks.map((track) => track.id));
        const preloadedTrack = preloadedTrackRef.current;
        if (preloadedTrack && removedTracks.some((track) => track.id === preloadedTrack.trackId)) {
          preloadedTrack.audio.pause();
          preloadedTrack.audio.removeAttribute('src');
          preloadedTrack.audio.load();
          preloadedTrackRef.current = null;
        }
        const removedBeforeCurrent = playQueue
          .slice(0, playQueueIndex)
          .filter((track) => isInFolder(track.path)).length;
        previewFilesRef.current = remainingFiles;
        setLibraryTracks(remainingTracks);
        setMusicFolders(musicFolders.filter((item) => item !== folder));
        setPlayQueue((queue) => queue.filter((track) => !isInFolder(track.path)));
        playQueueBaseRef.current = playQueueBaseRef.current.filter(
          (track) => !isInFolder(track.path)
        );
        if (removedBeforeCurrent > 0) {
          setPlayQueueIndex((index) => Math.max(0, index - removedBeforeCurrent));
        }
        if (currentTrack && isInFolder(currentTrack.path)) {
          crossfadeRequestIdRef.current += 1;
          if (crossfadeFrameRef.current !== null) {
            window.cancelAnimationFrame(crossfadeFrameRef.current);
            crossfadeFrameRef.current = null;
          }
          if (crossfadeOutgoingRef.current) {
            crossfadeOutgoingRef.current.pause();
            crossfadeOutgoingRef.current.removeAttribute('src');
            crossfadeOutgoingRef.current.load();
            crossfadeOutgoingRef.current = null;
          }
          crossfadeStartedRef.current = false;
          setCurrentTrack(null);
          setLastPlayedTrackPath(null);
          setIsPlaying(false);
          if (activeAudioRef.current) {
            activeAudioRef.current.pause();
            activeAudioRef.current.removeAttribute('src');
            activeAudioRef.current.load();
          }
        }
        releaseBrowserMusicTracks(removedTracks);
        const updatedPlaylists = playlists.map((playlist) => ({
          ...playlist,
          trackIds: playlist.trackIds.filter((trackId) => remainingTrackIds.has(trackId)),
          coverTrackIds: playlist.coverTrackIds?.filter((trackId) =>
            remainingTrackIds.has(trackId)
          ),
        }));
        setPlaylists(updatedPlaylists);
        try {
          window.localStorage.setItem('luna-playlists', JSON.stringify(updatedPlaylists));
        } catch (error) {
          console.error('Could not save playlists after removing a preview folder:', error);
          setLibraryError('The folder was removed, but Luna could not save the updated playlists.');
        }
        try {
          await saveBrowserMusicLibraryCache(
            { folders: musicFolders.filter((item) => item !== folder), tracks: remainingTracks },
            remainingFiles
          );
        } catch (error: unknown) {
          console.error(
            'Could not persist the browser preview library after removing a folder:',
            error
          );
          setLibraryError(
            'The folder was removed for this session, but Luna could not save the updated library.'
          );
        }
        setLibraryReconciled(true);
        return;
      }
      if (!window.electronAPI) return;
      try {
        setIsLibraryLoading(true);
        setLibraryError(null);
        const response = await window.electronAPI.removeMusicFolder(folder);
        applyLibraryResponse(response);
        setLibraryReconciled(true);
      } catch (error) {
        console.error(`Could not remove music folder "${folder}":`, error);
        activeLibraryScanIdRef.current = null;
        setLibraryScanProgress(null);
        setLibraryError('Could not remove that music folder.');
      } finally {
        setIsLibraryLoading(false);
      }
    },
    [
      applyLibraryResponse,
      currentTrack,
      isAndroidPreviewMode,
      musicFolders,
      playQueue,
      playQueueIndex,
      playlists,
    ]
  );

  const handleAutoDownloadArtistImagesChange = useCallback((enabled: boolean) => {
    setAutoDownloadArtistImages(enabled);
    if (!enabled) setShowArtistImageBackground(false);
  }, []);

  const cancelCrossfade = useCallback(() => {
    crossfadeRequestIdRef.current += 1;
    if (crossfadeFrameRef.current !== null) {
      window.cancelAnimationFrame(crossfadeFrameRef.current);
      crossfadeFrameRef.current = null;
    }
    if (crossfadeOutgoingRef.current) {
      crossfadeOutgoingRef.current.pause();
      crossfadeOutgoingRef.current.removeAttribute('src');
      crossfadeOutgoingRef.current.load();
      crossfadeOutgoingRef.current = null;
    }
    crossfadeStartedRef.current = false;
  }, []);

  const isLocalTrackAvailable = useCallback(async (track: Track) => {
    if (track.streamingProvider || !window.electronAPI) return true;
    try {
      return await window.electronAPI.isLocalTrackAvailable(track.path);
    } catch (error) {
      console.error(`Could not verify the music file "${track.path}":`, error);
      setLibraryError(`Could not verify whether “${track.name}” is available.`);
      return true;
    }
  }, []);

  const clearPreloadedTrack = useCallback(() => {
    const preloaded = preloadedTrackRef.current;
    if (!preloaded) return;
    preloaded.audio.pause();
    preloaded.audio.removeAttribute('src');
    preloaded.audio.load();
    preloadedTrackRef.current = null;
  }, []);

  const preloadNextTrack = useCallback(
    (track: Track | null) => {
      if (!gaplessPlayback || !track || track.streamingProvider || !track.src) {
        clearPreloadedTrack();
        return;
      }
      if (preloadedTrackRef.current?.trackId === track.id) return;
      clearPreloadedTrack();
      const currentAudio = activeAudioRef.current;
      const preloadAudio =
        currentAudio === audioARef.current ? audioBRef.current : audioARef.current;
      if (!preloadAudio || preloadAudio === currentAudio) return;
      preloadAudio.pause();
      preloadAudio.preload = 'auto';
      preloadAudio.volume = 0;
      preloadAudio.src = track.src;
      preloadAudio.load();
      preloadedTrackRef.current = { trackId: track.id, audio: preloadAudio };
    },
    [clearPreloadedTrack, gaplessPlayback]
  );

  useEffect(() => {
    if (!gaplessPlayback) clearPreloadedTrack();
    return () => clearPreloadedTrack();
  }, [clearPreloadedTrack, gaplessPlayback]);

  const playAudioTrack = useCallback(
    async (track: Track, shouldPlay = true) => {
      const preloaded =
        preloadedTrackRef.current?.trackId === track.id ? preloadedTrackRef.current : null;
      const audio =
        preloaded?.audio ??
        (track.streamingProvider === 'audiomack'
          ? audiomackAudioRef.current
          : activeAudioRef.current !== audiomackAudioRef.current
            ? (activeAudioRef.current ?? audioARef.current ?? audioBRef.current)
            : (audioARef.current ?? audioBRef.current));
      if (!audio) {
        setLibraryError('Could not start playback because the audio player is unavailable.');
        return false;
      }
      let source = track.src;
      try {
        if (track.streamingProvider === 'audiomack') {
          if (!track.streamingId) throw new Error('This Audiomack track is missing its music ID.');
          source = await getAudiomackPlaybackUrl(track.streamingId);
        }
      } catch (error) {
        console.error(`Could not prepare "${track.name}" for playback:`, error);
        setLibraryError(
          error instanceof Error ? error.message : `Could not prepare "${track.name}" for playback.`
        );
        return false;
      }
      if (!source) {
        setLibraryError('This track is missing a playable audio file.');
        return false;
      }
      cancelCrossfade();
      [audioARef.current, audioBRef.current, audiomackAudioRef.current].forEach((otherAudio) => {
        if (!otherAudio || otherAudio === audio) return;
        otherAudio.pause();
        if (preloaded?.audio !== otherAudio) {
          otherAudio.removeAttribute('src');
          otherAudio.load();
        }
        otherAudio.volume = 0;
      });
      if (preloaded) preloadedTrackRef.current = null;
      activeAudioRef.current = audio;
      unavailableTrackHandlingRef.current = null;
      audio.volume = volumeRef.current;
      const playableTrack = { ...track, src: source };
      window.dispatchEvent(new Event('luna-track-changed'));
      setCurrentTrack(playableTrack);
      setLastPlayedTrackPath(track.streamingProvider ? null : track.path);
      setLibraryError(null);
      if (audio.getAttribute('src') !== source) audio.src = source;
      audio.preload = 'auto';
      if (track.streamingProvider !== 'audiomack') prepareVisualizerAudio(audio);
      if (!shouldPlay) {
        audio.pause();
        setIsPlaying(false);
        return true;
      }
      try {
        await audio.play();
        unavailableTrackHandlingRef.current = null;
        setIsPlaying(true);
        return true;
      } catch (error) {
        console.error(`Could not play "${track.name}":`, error);
        setIsPlaying(false);
        if (!track.streamingProvider) return false;
        setLibraryError(
          track.streamingProvider === 'audiomack'
            ? `Could not play "${track.name}" from Audiomack. The stream may be unavailable.`
            : track.streamingProvider === 'jamendo'
              ? `Could not play "${track.name}" from Jamendo. The stream may be unavailable.`
              : `Could not play "${track.name}". The file may be unavailable or use an unsupported format.`
        );
        return false;
      }
    },
    [cancelCrossfade, prepareVisualizerAudio]
  );

  const playQueueFrom = useCallback(
    async (queue: Track[], startIndex: number, shouldPlay = true) => {
      for (let offset = 0; offset < queue.length; offset += 1) {
        const index = startIndex + offset;
        if (index >= queue.length && repeatMode !== 'all') break;
        const queueIndex = index % queue.length;
        const track = queue[queueIndex];

        if (!(await isLocalTrackAvailable(track))) {
          notifyUnavailableTrack(track);
          setLibraryError(null);
          activeAudioRef.current?.pause();
          continue;
        }

        setPlayQueueIndex(queueIndex);
        const didPlay = await playAudioTrack(track, shouldPlay);
        if (didPlay) {
          if (rememberRecentMedia) {
            recordPlayedTrack(track, queue, queueIndex);
            setRecentPlayCounts(loadRecentMediaHistory().playCounts);
            setRecentMediaRevision((revision) => revision + 1);
          }
          const nextTrack =
            queue[queueIndex + 1] ?? (repeatMode === 'all' ? (queue[0] ?? null) : null);
          preloadNextTrack(nextTrack ?? null);
          return true;
        }

        if (!(await isLocalTrackAvailable(track))) {
          notifyUnavailableTrack(track);
          setLibraryError(null);
          continue;
        }
        activeAudioRef.current?.pause();
        setLibraryError(
          `Could not play “${track.name}”. The file may be unavailable or use an unsupported format.`
        );
        return false;
      }
      activeAudioRef.current?.pause();
      setIsPlaying(false);
      return false;
    },
    [
      isLocalTrackAvailable,
      notifyUnavailableTrack,
      playAudioTrack,
      preloadNextTrack,
      rememberRecentMedia,
      repeatMode,
    ]
  );

  const playTrack = useCallback(
    async (track: Track, sourceTracks: Track[] = libraryTracks) => {
      const sourceIndex = sourceTracks.findIndex((item) => item.id === track.id);
      const sourceQueue =
        sourceIndex >= 0 ? sourceTracks.slice(sourceIndex) : [track, ...sourceTracks];
      const autoplayMix = isAutoplayEnabled
        ? createMusicMix(
            track,
            libraryTracks,
            new Set([track.id]),
            {
              lovedTrackIds: new Set(lovedTrackIds),
              playCounts: rememberRecentMedia ? loadRecentMediaHistory().playCounts : {},
            },
            24,
            { requireSimilarity: true }
          )
        : [];
      const orderedTracks = isAutoplayEnabled ? [track, ...autoplayMix] : sourceQueue;
      autoplayPlayedTrackIdsRef.current = new Set(
        isAutoplayEnabled ? orderedTracks.map((queuedTrack) => queuedTrack.id) : []
      );
      playQueueBaseRef.current = orderedTracks;
      const nextQueue =
        orderedTracks.length > 1 && isShuffled
          ? [orderedTracks[0], ...shuffleTracks(orderedTracks.slice(1))]
          : orderedTracks;
      setPlayQueue(nextQueue);
      await playQueueFrom(nextQueue, 0);
    },
    [
      isAutoplayEnabled,
      isShuffled,
      libraryTracks,
      lovedTrackIds,
      playQueueFrom,
      rememberRecentMedia,
    ]
  );

  const playTrackRef = useRef(playTrack);
  playTrackRef.current = playTrack;
  const openAudioFilesQueueRef = useRef(Promise.resolve());

  const handleOpenAudioFiles = useCallback((filePaths: string[]) => {
    const processFiles = async () => {
      const api = window.electronAPI;
      if (!api || filePaths.length === 0) return;
      try {
        const response = await api.loadOpenAudioFiles(filePaths);
        if (response.tracks.length > 0) {
          await playTrackRef.current(response.tracks[0], response.tracks);
        }
        if (response.errors.length > 0) {
          setLibraryError(
            `${response.errors.length} opened file(s) could not be played. ${response.errors[0]}`
          );
        }
      } catch (error) {
        console.error('Could not open audio files:', error);
        setLibraryError(
          error instanceof Error ? error.message : 'Could not open the selected audio files.'
        );
      }
    };
    openAudioFilesQueueRef.current = openAudioFilesQueueRef.current.then(processFiles);
  }, []);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api || !initialLibraryLoaded) return;
    let isActive = true;
    const unsubscribe = api.onOpenAudioFiles((filePaths) => {
      void handleOpenAudioFiles(filePaths);
    });
    api
      .activateOpenAudioFiles()
      .then((filePaths) => {
        if (isActive && filePaths.length > 0) void handleOpenAudioFiles(filePaths);
      })
      .catch((error: unknown) => {
        console.error('Could not activate audio-file opening:', error);
        setLibraryError('Could not receive audio files opened through Windows.');
      });
    return () => {
      isActive = false;
      unsubscribe();
    };
  }, [handleOpenAudioFiles, initialLibraryLoaded]);

  const shufflePlayTracks = useCallback(
    (tracks: Track[]) => {
      if (tracks.length === 0) return;
      const shuffledTracks = shuffleTracks(tracks);
      autoplayPlayedTrackIdsRef.current = new Set(
        isAutoplayEnabled ? shuffledTracks.map((track) => track.id) : []
      );
      playQueueBaseRef.current = shuffledTracks;
      setPlayQueue(shuffledTracks);
      void playQueueFrom(shuffledTracks, 0);
    },
    [isAutoplayEnabled, playQueueFrom]
  );

  const playQueueAt = useCallback(
    (index: number, shouldPlay = true) => {
      const queuedTrack = playQueue[index];
      if (!queuedTrack) return;
      void playQueueFrom(playQueue, index, shouldPlay);
    },
    [playQueue, playQueueFrom]
  );

  const buildAutoplayMix = useCallback(
    (seedTrack: Track, excludedTrackIds: ReadonlySet<string>) => {
      const preferences = {
        lovedTrackIds: new Set(lovedTrackIds),
        playCounts: rememberRecentMedia ? loadRecentMediaHistory().playCounts : {},
      };
      const recommendations = createMusicMix(
        seedTrack,
        libraryTracks,
        excludedTrackIds,
        preferences,
        24,
        {
          requireSimilarity: true,
        }
      );
      if (recommendations.length > 0) return recommendations;
      return createMusicMix(seedTrack, libraryTracks, new Set([seedTrack.id]), preferences, 24, {
        requireSimilarity: true,
      });
    },
    [libraryTracks, lovedTrackIds, rememberRecentMedia]
  );

  const appendAutoplayMix = useCallback(
    (queue: Track[], seedTrack: Track, shouldPlay: boolean) => {
      const recommendations = buildAutoplayMix(seedTrack, autoplayPlayedTrackIdsRef.current);
      if (recommendations.length === 0) {
        setIsAutoplayEnabled(false);
        setIsPlaying(false);
        showPlaybackNotice('AutoPlay stopped because no similar local tracks are available.');
        return false;
      }

      const nextQueue = [...queue, ...recommendations];
      const playedTrackIds = new Set(autoplayPlayedTrackIdsRef.current);
      playedTrackIds.add(seedTrack.id);
      recommendations.forEach((track) => playedTrackIds.add(track.id));
      autoplayPlayedTrackIdsRef.current = playedTrackIds;
      playQueueBaseRef.current = nextQueue;
      setPlayQueue(nextQueue);
      void playQueueFrom(nextQueue, queue.length, shouldPlay);
      return true;
    },
    [buildAutoplayMix, playQueueFrom, showPlaybackNotice]
  );

  const handleToggleAutoplay = useCallback(() => {
    if (isAutoplayEnabled) {
      setIsAutoplayEnabled(false);
      showPlaybackNotice('AutoPlay is off. Tracks already in the queue will still play.');
      return;
    }

    if (!currentTrack) {
      showPlaybackNotice('Play a track before turning on AutoPlay.');
      return;
    }

    const currentIndex = playQueue.findIndex((queuedTrack) => queuedTrack.id === currentTrack.id);
    const queueIndex =
      currentIndex >= 0 ? currentIndex : Math.max(0, Math.min(playQueueIndex, playQueue.length));
    const currentQueue =
      currentIndex >= 0
        ? playQueue.slice(0, currentIndex + 1)
        : [...playQueue.slice(0, queueIndex), currentTrack];
    const playedTrackIds = new Set(currentQueue.map((queuedTrack) => queuedTrack.id));
    const recommendations = buildAutoplayMix(currentTrack, playedTrackIds);
    if (recommendations.length === 0) {
      showPlaybackNotice('There are no similar local tracks for AutoPlay.');
      return;
    }

    const nextQueue = [...currentQueue, ...recommendations];
    recommendations.forEach((track) => playedTrackIds.add(track.id));
    autoplayPlayedTrackIdsRef.current = playedTrackIds;
    playQueueBaseRef.current = nextQueue;
    setPlayQueue(nextQueue);
    setPlayQueueIndex(currentQueue.length - 1);
    setIsAutoplayEnabled(true);
    showPlaybackNotice(`AutoPlay added ${recommendations.length} similar tracks to the queue.`);
  }, [
    buildAutoplayMix,
    currentTrack,
    isAutoplayEnabled,
    playQueue,
    playQueueIndex,
    showPlaybackNotice,
  ]);

  const playRelativeTrack = useCallback(
    (offset: number) => {
      if (playQueue.length === 0) return;
      const nextIndex = playQueueIndex + offset;
      if (nextIndex >= 0 && nextIndex < playQueue.length) {
        playQueueAt(nextIndex, isPlaying);
      } else if (offset > 0 && isAutoplayEnabled && currentTrack) {
        appendAutoplayMix(playQueue, currentTrack, isPlaying);
      } else if (offset > 0 && repeatMode === 'all') {
        playQueueAt(0, isPlaying);
      } else if (offset < 0 && repeatMode === 'all') {
        playQueueAt(playQueue.length - 1, isPlaying);
      }
    },
    [
      appendAutoplayMix,
      currentTrack,
      isAutoplayEnabled,
      isPlaying,
      playQueue,
      playQueueAt,
      playQueueIndex,
      repeatMode,
    ]
  );

  const handleQueueTracks = useCallback(
    (tracks: Track[], playNext: boolean) => {
      if (tracks.length === 0) return;
      const insertionIndex = playNext
        ? playQueue.length === 0
          ? 0
          : playQueueIndex + 1
        : playQueue.length;
      const nextBase = [...playQueueBaseRef.current];
      const baseInsertionIndex =
        playNext && playQueue[playQueueIndex]
          ? nextBase.indexOf(playQueue[playQueueIndex]) + 1
          : nextBase.length;
      nextBase.splice(Math.max(0, Math.min(baseInsertionIndex, nextBase.length)), 0, ...tracks);
      playQueueBaseRef.current = nextBase;
      if (isAutoplayEnabled) {
        tracks.forEach((track) => autoplayPlayedTrackIdsRef.current.add(track.id));
      }
      setPlayQueue((currentQueue) => {
        const nextQueue = [...currentQueue];
        nextQueue.splice(Math.min(insertionIndex, nextQueue.length), 0, ...tracks);
        return nextQueue;
      });
    },
    [isAutoplayEnabled, playQueue, playQueueIndex]
  );

  const handleStartMusicMix = useCallback(
    (seedTrack: Track) => {
      const currentQueueTrack = playQueue[playQueueIndex];
      const isCurrentQueueTrack = currentQueueTrack?.id === seedTrack.id;
      const excludedTrackIds = new Set(
        isCurrentQueueTrack ? playQueue.slice(playQueueIndex + 1).map((track) => track.id) : []
      );
      const recentPlayCounts = rememberRecentMedia ? loadRecentMediaHistory().playCounts : {};
      const mix = createMusicMix(seedTrack, libraryTracks, excludedTrackIds, {
        lovedTrackIds: new Set(lovedTrackIds),
        playCounts: recentPlayCounts,
      });
      if (mix.length === 0) {
        showPlaybackNotice('There are no other local tracks available for a Music Mix.');
        return;
      }

      if (isCurrentQueueTrack) {
        handleQueueTracks(mix, true);
        showPlaybackNotice(`Music Mix queued: ${mix.length} tracks will play next.`);
        return;
      }

      playQueueBaseRef.current = mix;
      autoplayPlayedTrackIdsRef.current = new Set(
        isAutoplayEnabled ? mix.map((track) => track.id) : []
      );
      setPlayQueue(mix);
      void playQueueFrom(mix, 0);
      showPlaybackNotice(`Starting a Music Mix with ${mix.length} local tracks.`);
    },
    [
      handleQueueTracks,
      isAutoplayEnabled,
      libraryTracks,
      lovedTrackIds,
      playQueue,
      playQueueFrom,
      playQueueIndex,
      rememberRecentMedia,
      showPlaybackNotice,
    ]
  );

  const handleQueueReorder = useCallback(
    (from: number, to: number) => {
      if (from === to || from < 0 || to < 0) return;
      setPlayQueue((currentQueue) => {
        if (from >= currentQueue.length || to >= currentQueue.length) return currentQueue;
        const nextQueue = [...currentQueue];
        const [moved] = nextQueue.splice(from, 1);
        nextQueue.splice(to, 0, moved);
        // Keep playQueueIndex pointing at the same track after the reorder.
        const currentId = currentQueue[playQueueIndex]?.id;
        if (currentId) {
          const newIndex = nextQueue.findIndex((t) => t.id === currentId);
          if (newIndex >= 0 && newIndex !== playQueueIndex) {
            setPlayQueueIndex(newIndex);
          }
        }
        const baseCurrent = playQueueBaseRef.current[playQueueIndex];
        if (baseCurrent) {
          const nextBase = [...playQueueBaseRef.current];
          const baseFrom = nextBase.indexOf(currentQueue[from]);
          const baseTo = nextBase.indexOf(currentQueue[to]);
          if (baseFrom >= 0 && baseTo >= 0) {
            const [movedBase] = nextBase.splice(baseFrom, 1);
            nextBase.splice(baseTo, 0, movedBase);
            playQueueBaseRef.current = nextBase;
          }
        }
        return nextQueue;
      });
    },
    [playQueueIndex]
  );

  const handleShareTrack = useCallback(
    async (
      track: { id: string; name: string; artist: string; album: string; path?: string } | null
    ) => {
      if (!track) return;
      const shareData = {
        title: track.name,
        text: `${track.name} — ${track.artist}`,
      };
      try {
        if (navigator.share) {
          await navigator.share(shareData);
        } else if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(shareData.text);
        }
      } catch {
        // User cancelled the share sheet; nothing to do.
      }
    },
    []
  );

  const handlePlayPause = useCallback(() => {
    const audio = activeAudioRef.current ?? audioARef.current;
    if (!audio || !currentTrack) return;
    activeAudioRef.current = audio;
    if (audio.paused) {
      if (currentTrack.streamingProvider === 'audiomack') {
        void playAudioTrack(currentTrack);
        return;
      }
      const source = currentTrack.src;
      if (!source) return;
      if (audio.getAttribute('src') !== source) audio.src = source;
      audio.volume = volumeRef.current;
      prepareVisualizerAudio(audio);
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch((error: unknown) => {
          console.error('Could not resume audio playback:', error);
          setIsPlaying(false);
          setLibraryError(
            currentTrack.streamingProvider === 'jamendo'
              ? `Could not resume "${currentTrack.name}" from Jamendo. The stream may no longer be available.`
              : 'Could not resume playback. The audio file may no longer be available.'
          );
        });
    } else {
      cancelCrossfade();
      audio.volume = volumeRef.current;
      audio.pause();
      const otherAudio = audio === audioARef.current ? audioBRef.current : audioARef.current;
      otherAudio?.pause();
      setIsPlaying(false);
    }
  }, [cancelCrossfade, currentTrack, playAudioTrack, prepareVisualizerAudio]);
  const handlePrevious = useCallback(() => {
    const audio = activeAudioRef.current;
    const playhead = audio?.currentTime ?? 0;
    if (currentTrack && playhead > 6) {
      if (audio) audio.currentTime = 0;
      return;
    }
    playRelativeTrack(-1);
  }, [currentTrack, playRelativeTrack]);
  const handleNext = useCallback(() => playRelativeTrack(1), [playRelativeTrack]);

  useEffect(() => {
    const api = window.electronAPI;
    if (api?.platform !== 'win32') return;

    const unsubscribe = [
      api.onTaskbarPrevious(handlePrevious),
      api.onTaskbarPlayPause(handlePlayPause),
      api.onTaskbarNext(handleNext),
    ];
    return () => unsubscribe.forEach((removeListener) => removeListener());
  }, [handleNext, handlePlayPause, handlePrevious]);

  useEffect(() => {
    if (window.electronAPI?.platform === 'win32') {
      window.electronAPI.setTaskbarPlaybackState(isPlaying);
    }
  }, [isPlaying]);

  const handleVolumeChange = (newVolume: number) => setVolume(newVolume);
  const handleAudioOutputDeviceChange = useCallback(async (deviceId: string) => {
    const audioElements = [audioARef.current, audioBRef.current, audiomackAudioRef.current].filter(
      (audio): audio is HTMLAudioElement => audio !== null
    );
    await setAudioOutputForElements(audioElements, deviceId, audioContextRef.current);
    setAudioOutputDeviceId(deviceId);
  }, []);
  const handleSeek = useCallback(
    (time: number) => {
      if (!Number.isFinite(time)) return;
      const audio = activeAudioRef.current;
      const duration =
        audio && Number.isFinite(audio.duration) ? audio.duration : (currentTrack?.duration ?? 0);
      if (audio) {
        audio.currentTime = Math.max(0, Math.min(duration, time));
        setPlaybackSeekRevision((revision) => revision + 1);
      }
    },
    [currentTrack?.duration]
  );

  const beginCrossfade = useCallback(
    async (outgoing: HTMLAudioElement, nextTrack: Track) => {
      if (crossfadeStartedRef.current || !nextTrack.src) return;
      const fadeDuration = Math.min(crossfadeSeconds, outgoing.duration / 2);
      const preloaded =
        preloadedTrackRef.current?.trackId === nextTrack.id ? preloadedTrackRef.current : null;
      const incoming =
        preloaded?.audio ??
        (outgoing === audioARef.current ? audioBRef.current : audioARef.current);
      if (!incoming || !Number.isFinite(fadeDuration) || fadeDuration <= 0) return;

      if (preloaded) preloadedTrackRef.current = null;
      crossfadeStartedRef.current = true;
      const requestId = crossfadeRequestIdRef.current + 1;
      crossfadeRequestIdRef.current = requestId;
      if (incoming.getAttribute('src') !== nextTrack.src) incoming.src = nextTrack.src;
      incoming.currentTime = 0;
      incoming.volume = 0;
      prepareVisualizerAudio(incoming);
      try {
        await incoming.play();
      } catch (error) {
        if (crossfadeRequestIdRef.current !== requestId) return;
        console.error(`Could not start crossfade to "${nextTrack.name}":`, error);
        incoming.pause();
        incoming.removeAttribute('src');
        incoming.load();
        outgoing.volume = volumeRef.current;
        crossfadeStartedRef.current = false;
        setLibraryError(
          `Could not crossfade to "${nextTrack.name}". Playback will continue with the current track.`
        );
        return;
      }

      if (crossfadeRequestIdRef.current !== requestId) {
        incoming.pause();
        incoming.removeAttribute('src');
        incoming.load();
        return;
      }

      activeAudioRef.current = incoming;
      crossfadeOutgoingRef.current = outgoing;
      const nextQueueIndex = playQueue[playQueueIndex + 1] === nextTrack ? playQueueIndex + 1 : 0;
      setPlayQueueIndex(nextQueueIndex);
      window.dispatchEvent(new Event('luna-track-changed'));
      setCurrentTrack(nextTrack);
      setLastPlayedTrackPath(nextTrack.streamingProvider ? null : nextTrack.path);
      setLibraryError(null);
      if (rememberRecentMedia) {
        recordPlayedTrack(nextTrack, playQueue, nextQueueIndex);
        setRecentPlayCounts(loadRecentMediaHistory().playCounts);
        setRecentMediaRevision((revision) => revision + 1);
      }

      const startedAt = performance.now();
      const fadeDurationMs = fadeDuration * 1000;
      const updateFade = (now: number) => {
        const progress = Math.max(0, Math.min(1, (now - startedAt) / fadeDurationMs));
        const targetVolume = clampVolume(volumeRef.current);
        incoming.volume = clampVolume(targetVolume * progress);
        outgoing.volume = clampVolume(targetVolume * (1 - progress));

        if (progress >= 1) {
          outgoing.pause();
          outgoing.removeAttribute('src');
          outgoing.load();
          outgoing.volume = 0;
          crossfadeOutgoingRef.current = null;
          crossfadeFrameRef.current = null;
          crossfadeStartedRef.current = false;
          return;
        }
        crossfadeFrameRef.current = window.requestAnimationFrame(updateFade);
      };
      crossfadeFrameRef.current = window.requestAnimationFrame(updateFade);
    },
    [crossfadeSeconds, playQueue, playQueueIndex, prepareVisualizerAudio, rememberRecentMedia]
  );

  const handleAudioTimeUpdate = useCallback(
    (audio: HTMLAudioElement) => {
      if (
        audio !== activeAudioRef.current ||
        audio.paused ||
        repeatMode === 'one' ||
        crossfadeSeconds <= 0 ||
        !Number.isFinite(audio.duration)
      ) {
        return;
      }
      const nextTrack =
        playQueue[playQueueIndex + 1] ?? (repeatMode === 'all' ? playQueue[0] : null);
      const fadeDuration = Math.min(crossfadeSeconds, audio.duration / 2);
      if (
        nextTrack &&
        !nextTrack.streamingProvider &&
        nextTrack.src &&
        !(playQueue.length === 1 && nextTrack.id === currentTrack?.id) &&
        audio.duration - audio.currentTime <= fadeDuration
      ) {
        void beginCrossfade(audio, nextTrack);
      }
    },
    [beginCrossfade, crossfadeSeconds, currentTrack?.id, playQueue, playQueueIndex, repeatMode]
  );

  const handleAudioEnded = useCallback(
    (audio: HTMLAudioElement) => {
      if (audio !== activeAudioRef.current || crossfadeOutgoingRef.current === audio) return;
      if (repeatMode === 'one') {
        if (currentTrack?.streamingProvider === 'audiomack') {
          void playAudioTrack(currentTrack);
          return;
        }
        if (currentTrack) {
          void (async () => {
            if (!(await isLocalTrackAvailable(currentTrack))) {
              notifyUnavailableTrack(currentTrack);
              setLibraryError(null);
              audio.pause();
              setIsPlaying(false);
              const currentIndex = playQueue.findIndex((track) => track.id === currentTrack.id);
              const nextIndex = (currentIndex >= 0 ? currentIndex : playQueueIndex) + 1;
              if (nextIndex < playQueue.length) {
                playQueueAt(nextIndex, true);
              }
              return;
            }
            audio.currentTime = 0;
            audio.play().catch((error: unknown) => {
              console.error('Could not repeat the current track:', error);
              setIsPlaying(false);
              setLibraryError('Could not repeat the current track.');
            });
          })();
        }
        return;
      }
      if (playQueueIndex + 1 < playQueue.length) {
        playQueueAt(playQueueIndex + 1, true);
      } else if (isAutoplayEnabled && currentTrack) {
        appendAutoplayMix(playQueue, currentTrack, true);
      } else if (repeatMode === 'all' && playQueue.length > 0) {
        playQueueAt(0, true);
      } else {
        setIsPlaying(false);
      }
    },
    [
      currentTrack,
      appendAutoplayMix,
      isAutoplayEnabled,
      isLocalTrackAvailable,
      notifyUnavailableTrack,
      playAudioTrack,
      playQueue,
      playQueueAt,
      playQueueIndex,
      repeatMode,
    ]
  );

  const handleAudioError = useCallback(
    async (audio: HTMLAudioElement) => {
      const failedTrack = currentTrack;
      if (audio !== activeAudioRef.current || !failedTrack) return;
      setIsPlaying(false);
      if (failedTrack.streamingProvider) {
        setLibraryError(
          failedTrack.streamingProvider === 'audiomack'
            ? `Audiomack could not stream “${failedTrack.name}”. The stream may have expired or become unavailable.`
            : failedTrack.streamingProvider === 'jamendo'
              ? `Jamendo could not stream “${failedTrack.name}”. The track may no longer be available.`
              : `Could not play “${failedTrack.name}”. The stream may be unavailable.`
        );
        return;
      }

      audio.pause();
      if (unavailableTrackHandlingRef.current === failedTrack.id) return;
      unavailableTrackHandlingRef.current = failedTrack.id;

      if (!(await isLocalTrackAvailable(failedTrack))) {
        if (
          audio !== activeAudioRef.current ||
          unavailableTrackHandlingRef.current !== failedTrack.id
        ) {
          return;
        }
        notifyUnavailableTrack(failedTrack);
        setLibraryError(null);
        const currentIndex = playQueue.findIndex((track) => track.id === failedTrack.id);
        const nextIndex = (currentIndex >= 0 ? currentIndex : playQueueIndex) + 1;
        if (nextIndex < playQueue.length) {
          await playQueueFrom(playQueue, nextIndex);
        } else if (isAutoplayEnabled) {
          appendAutoplayMix(playQueue, failedTrack, true);
        } else if (repeatMode === 'all' && playQueue.length > 0) {
          await playQueueFrom(playQueue, 0);
        }
        return;
      }

      if (
        audio !== activeAudioRef.current ||
        unavailableTrackHandlingRef.current !== failedTrack.id
      ) {
        return;
      }
      unavailableTrackHandlingRef.current = null;
      setLibraryError(
        `Could not read “${failedTrack.name}”. The file may be damaged or use an unsupported format.`
      );
    },
    [
      appendAutoplayMix,
      currentTrack,
      isAutoplayEnabled,
      isLocalTrackAvailable,
      notifyUnavailableTrack,
      playQueue,
      playQueueFrom,
      playQueueIndex,
      repeatMode,
    ]
  );

  const handleToggleShuffle = useCallback(() => {
    const nextShuffle = !isShuffled;
    setIsShuffled(nextShuffle);
    if (playQueue.length > 1) {
      const currentQueue = playQueue.slice(0, playQueueIndex + 1);
      const upcoming = playQueue.slice(playQueueIndex + 1);
      if (nextShuffle) {
        setPlayQueue([...currentQueue, ...shuffleTracks(upcoming)]);
      } else {
        const currentTrackId = playQueue[playQueueIndex]?.id;
        const sourceIndex = playQueueBaseRef.current.findIndex(
          (track) => track.id === currentTrackId
        );
        const unshuffledUpcoming =
          sourceIndex < 0 ? upcoming : playQueueBaseRef.current.slice(sourceIndex + 1);
        setPlayQueue([...currentQueue, ...unshuffledUpcoming]);
      }
    }
  }, [isShuffled, playQueue, playQueueIndex]);
  const handleToggleRepeat = useCallback(() => {
    const modes: ('off' | 'one' | 'all')[] = ['off', 'one', 'all'];
    const currentIndex = modes.indexOf(repeatMode);
    setRepeatMode(modes[(currentIndex + 1) % modes.length]);
  }, [repeatMode]);

  useEffect(() => {
    if (!isAndroidNative) return undefined;
    let active = true;
    let removeListener: (() => Promise<void>) | undefined;
    listenForAndroidMediaControls((event) => {
      if (!active) return;
      if (event.control === 'play') {
        if (!isPlaying) handlePlayPause();
      } else if (event.control === 'pause') {
        if (isPlaying) handlePlayPause();
      } else if (event.control === 'next') {
        handleNext();
      } else if (event.control === 'previous') {
        handlePrevious();
      } else if (event.control === 'seek' && Number.isFinite(event.position)) {
        handleSeek(event.position ?? 0);
      } else if (event.control === 'shuffle') {
        handleToggleShuffle();
      } else if (event.control === 'repeat') {
        handleToggleRepeat();
      }
    })
      .then((listener) => {
        if (!active) {
          void listener.remove();
          return;
        }
        removeListener = () => listener.remove();
      })
      .catch((error: unknown) => {
        console.error('Could not listen for Android playback controls:', error);
      });
    return () => {
      active = false;
      if (removeListener) void removeListener();
    };
  }, [
    handleNext,
    handlePlayPause,
    handlePrevious,
    handleSeek,
    handleToggleRepeat,
    handleToggleShuffle,
    isAndroidNative,
    isPlaying,
  ]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditable =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest('input, textarea, select, [role="textbox"], [contenteditable="true"]') !==
            null);
      if (isEditable || event.repeat) return;

      if (
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        !event.metaKey &&
        event.key === ' '
      ) {
        event.preventDefault();
        handlePlayPause();
        return;
      }

      if (!event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;

      switch (event.key.toLowerCase()) {
        case 'n':
          event.preventDefault();
          handleNext();
          break;
        case 'b':
          event.preventDefault();
          handlePrevious();
          break;
        case 'm':
          event.preventDefault();
          handleToggleShuffle();
          break;
        case 'r':
          event.preventDefault();
          handleToggleRepeat();
          break;
        case 'p':
          event.preventDefault();
          window.dispatchEvent(new Event('luna-open-now-playing'));
          break;
        case 'l':
          event.preventDefault();
          window.dispatchEvent(new Event('luna-toggle-lyrics'));
          break;
        default:
          break;
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleNext, handlePlayPause, handlePrevious, handleToggleRepeat, handleToggleShuffle]);

  const handleDeleteTrackFromLibrary = (
    track: { id: string; name: string; artist: string; album: string; path?: string } | null
  ) => {
    if (!track || !track.path) return;
    const libraryTrack = libraryTracksRef.current.find((item) => item.path === track.path);
    const remainingTracks = libraryTracksRef.current.filter((item) => item.path !== track.path);
    setLibraryTracks(remainingTracks);
    const removedBeforeCurrent = playQueue
      .slice(0, playQueueIndex)
      .filter((item) => item.path === track.path).length;
    if (removedBeforeCurrent > 0) {
      setPlayQueueIndex((index) => Math.max(0, index - removedBeforeCurrent));
    }
    setPlayQueue((queue) => queue.filter((item) => item.path !== track.path));
    playQueueBaseRef.current = playQueueBaseRef.current.filter((item) => item.path !== track.path);
    if (currentTrack?.path === track.path) {
      setCurrentTrack(null);
      setLastPlayedTrackPath(null);
      setIsPlaying(false);
      cancelCrossfade();
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
      }
    }
    if (isAndroidPreviewMode) {
      previewFilesRef.current = previewFilesRef.current.filter(
        (file) => getBrowserMusicFilePath(file) !== track.path
      );
      if (libraryTrack) releaseBrowserMusicTracks([libraryTrack]);
      void saveBrowserMusicLibraryCache(
        { tracks: remainingTracks, folders: musicFolders },
        previewFilesRef.current
      ).catch((error: unknown) => {
        console.error(
          'Could not persist the browser preview library after deleting a track:',
          error
        );
        setLibraryError(
          'The track was removed for this session, but Luna could not save the updated library.'
        );
      });
    }
  };

  const handleUnlinkUnavailableTrack = async () => {
    if (libraryReadIssues.length > 0) {
      const api = window.electronAPI;
      if (!api) {
        setLibraryError('Unlinking unreadable library items is available in the desktop app.');
        return;
      }
      try {
        const response = await api.unlinkLibraryItems({
          folders: libraryReadIssues
            .filter((issue) => issue.type === 'folder')
            .map((issue) => issue.path),
          trackPaths: libraryReadIssues
            .filter((issue) => issue.type === 'track')
            .map((issue) => issue.path),
        });
        applyLibraryResponse(response);
        const remainingTrackIds = new Set(response.tracks.map((track) => track.id));
        persistPlaylists(
          playlists.map((playlist) => ({
            ...playlist,
            trackIds: playlist.trackIds.filter((trackId) => remainingTrackIds.has(trackId)),
            coverTrackIds: playlist.coverTrackIds?.filter((trackId) =>
              remainingTrackIds.has(trackId)
            ),
          }))
        );
        setLibraryReadIssues([]);
        setPlaybackNotice(null);
        setPlaybackNoticeExiting(false);
        if (playbackNoticeTimeoutRef.current !== null) {
          window.clearTimeout(playbackNoticeTimeoutRef.current);
          playbackNoticeTimeoutRef.current = null;
        }
        return;
      } catch (error) {
        console.error('Could not unlink unreadable music library items:', error);
        setLibraryError('Could not unlink the unreadable music library items.');
        return;
      }
    }
    const track = unavailableTrackForFix;
    if (!track) return;
    try {
      if (window.electronAPI && track.path) {
        const response = await window.electronAPI.removeLibraryTrack(track.path);
        applyLibraryResponse(response);
      } else {
        const updatedTracks = libraryTracks.filter((item) => item.path !== track.path);
        setLibraryTracks(updatedTracks);
        if (isAndroidPreviewMode) {
          previewFilesRef.current = previewFilesRef.current.filter(
            (file) => getBrowserMusicFilePath(file) !== track.path
          );
          releaseBrowserMusicTracks([track]);
        }
        if (isAndroidNative) {
          await saveAndroidMusicLibraryCache({ tracks: updatedTracks, folders: musicFolders });
        }
      }
      const updatedPlaylists = playlists.map((playlist) => ({
        ...playlist,
        trackIds: playlist.trackIds.filter((trackId) => trackId !== track.id),
        coverTrackIds: playlist.coverTrackIds?.filter((trackId) => trackId !== track.id),
      }));
      persistPlaylists(updatedPlaylists);
      setPlaybackNotice(null);
      setPlaybackNoticeExiting(false);
      setUnavailableTrackForFix(null);
      if (playbackNoticeTimeoutRef.current !== null) {
        window.clearTimeout(playbackNoticeTimeoutRef.current);
        playbackNoticeTimeoutRef.current = null;
      }
    } catch (error) {
      console.error(`Could not unlink unavailable track "${track.name}":`, error);
      setLibraryError(`Could not unlink “${track.name}” from the library.`);
    }
  };
  const persistPlaylists = useCallback((updatedPlaylists: Playlist[]) => {
    setPlaylists(updatedPlaylists);
    if (window.electronAPI) {
      void window.electronAPI.savePlaylists(updatedPlaylists).catch((error: unknown) => {
        console.error('Could not save playlists:', error);
        setLibraryError(
          'Could not save your playlists. Your changes are still visible until the app closes.'
        );
      });
      return;
    }
    try {
      window.localStorage.setItem('luna-playlists', JSON.stringify(updatedPlaylists));
    } catch (error) {
      console.error('Could not save playlists to local storage:', error);
      setLibraryError('Could not save your playlists in this browser.');
    }
  }, []);

  const handleCreatePlaylist = useCallback(
    (name: string): string | null => {
      const normalizedName = name.trim();
      if (!normalizedName) return null;
      if (
        playlists.some(
          (playlist) => playlist.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase()
        )
      ) {
        setLibraryError(`A playlist named “${normalizedName}” already exists.`);
        return null;
      }
      const id =
        typeof window.crypto?.randomUUID === 'function'
          ? window.crypto.randomUUID()
          : `playlist-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const updatedPlaylists = [
        ...playlists,
        { id, name: normalizedName, trackIds: [], createdAt: Date.now() },
      ];
      persistPlaylists(updatedPlaylists);
      return id;
    },
    [persistPlaylists, playlists]
  );

  const handleCreateArtistPlaylist = useCallback(
    (track: { id: string; name: string; artist: string; album: string; path?: string } | null) => {
      if (!track) return;
      const fullTrack = libraryTracks.find((libraryTrack) => libraryTrack.id === track.id);
      if (!fullTrack) return;
      const artistName = fullTrack.albumArtist || fullTrack.artist;
      if (!artistName) return;
      const artistTracks = libraryTracks.filter(
        (libraryTrack) => (libraryTrack.albumArtist || libraryTrack.artist) === artistName
      );
      const playlistId = handleCreatePlaylist(`${artistName} Mix`);
      if (!playlistId) return;
      const updatedPlaylists = playlists.map((playlist) =>
        playlist.id === playlistId
          ? { ...playlist, trackIds: artistTracks.map((artistTrack) => artistTrack.id) }
          : playlist
      );
      persistPlaylists(updatedPlaylists);
    },
    [handleCreatePlaylist, libraryTracks, persistPlaylists, playlists]
  );

  const handleDeletePlaylist = useCallback(
    (playlistId: string) => {
      persistPlaylists(playlists.filter((playlist) => playlist.id !== playlistId));
    },
    [persistPlaylists, playlists]
  );

  const handlePlaylistAction = useCallback(
    (playlist: Playlist, action: PlaylistAction) => {
      const playlistTracks = playlist.trackIds
        .map((trackId) => libraryTracks.find((track) => track.id === trackId))
        .filter((track): track is Track => Boolean(track));
      switch (action) {
        case 'rename': {
          setPlaylistDialog({ type: 'rename', playlist });
          break;
        }
        case 'mix-cover-art': {
          const coverTrackIds = shuffleTracks(playlistTracks.filter((item) => item.albumArt))
            .filter(
              (item, index, candidates) =>
                candidates.findIndex((candidate) => candidate.albumArt === item.albumArt) === index
            )
            .slice(0, 4)
            .map((item) => item.id);
          persistPlaylists(
            playlists.map((item) => (item.id === playlist.id ? { ...item, coverTrackIds } : item))
          );
          break;
        }
        case 'delete':
          setPlaylistDialog({ type: 'delete', playlist });
          break;
        case 'play-now':
          if (playlistTracks.length > 0) {
            void playTrack(playlistTracks[0], playlistTracks);
          } else {
            setLibraryError(`“${playlist.name}” has no available tracks to play.`);
          }
          break;
        case 'add-to-queue':
          if (playlistTracks.length > 0) {
            handleQueueTracks(playlistTracks, false);
            setLibraryError(
              `Added ${playlistTracks.length} track${playlistTracks.length === 1 ? '' : 's'} from “${playlist.name}” to the play queue.`
            );
          } else {
            setLibraryError(`“${playlist.name}” has no available tracks to queue.`);
          }
          break;
        case 'sync-to-device':
          if (window.electronAPI) {
            navigate('/sync', {
              state: {
                syncTrackIds: playlistTracks.map((track) => track.id),
                syncPlaylistIds: [playlist.id],
              },
            });
          }
          break;
        default:
          break;
      }
    },
    [handleQueueTracks, libraryTracks, navigate, persistPlaylists, playTrack, playlists]
  );

  const handleAddTracksToPlaylist = useCallback(
    (playlistId: string, tracks: Track[]) => {
      let addedCount = 0;
      const updatedPlaylists = playlists.map((playlist) => {
        if (playlist.id !== playlistId) return playlist;
        const trackIds = new Set(playlist.trackIds);
        const addedTrackIds = tracks
          .map((track) => track.id)
          .filter((id) => {
            if (trackIds.has(id)) return false;
            trackIds.add(id);
            addedCount += 1;
            return true;
          });
        return { ...playlist, trackIds: [...playlist.trackIds, ...addedTrackIds] };
      });

      persistPlaylists(updatedPlaylists);
      const playlistName =
        playlists.find((playlist) => playlist.id === playlistId)?.name ?? 'playlist';
      setLibraryError(
        addedCount
          ? `Added ${addedCount} track${addedCount === 1 ? '' : 's'} to “${playlistName}”.`
          : null
      );
    },
    [persistPlaylists, playlists]
  );

  const handleSaveQueueAsNewPlaylist = useCallback(
    (name: string, tracks: Track[]) => {
      const normalizedName = name.trim();
      if (!normalizedName || tracks.length === 0) return false;
      if (
        playlists.some(
          (playlist) => playlist.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase()
        )
      ) {
        setLibraryError(`A playlist named “${normalizedName}” already exists.`);
        return false;
      }
      const id =
        typeof window.crypto?.randomUUID === 'function'
          ? window.crypto.randomUUID()
          : `playlist-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      persistPlaylists([
        ...playlists,
        {
          id,
          name: normalizedName,
          trackIds: tracks.map((track) => track.id),
          createdAt: Date.now(),
        },
      ]);
      return true;
    },
    [persistPlaylists, playlists]
  );

  const handleClearPlayQueue = useCallback(() => {
    cancelCrossfade();
    [audioARef.current, audioBRef.current, audiomackAudioRef.current].forEach((audio) => {
      if (!audio) return;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    });
    activeAudioRef.current = null;
    preloadedTrackRef.current = null;
    playQueueBaseRef.current = [];
    autoplayPlayedTrackIdsRef.current = new Set();
    setIsAutoplayEnabled(false);
    setPlayQueue([]);
    setPlayQueueIndex(0);
    setCurrentTrack(null);
    setLastPlayedTrackPath(null);
    setIsPlaying(false);
    if (rememberRecentMedia) clearRecentQueue();
  }, [cancelCrossfade, rememberRecentMedia]);

  const handleRemoveTrackFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      persistPlaylists(
        playlists.map((playlist) =>
          playlist.id === playlistId
            ? { ...playlist, trackIds: playlist.trackIds.filter((id) => id !== trackId) }
            : playlist
        )
      );
    },
    [persistPlaylists, playlists]
  );

  const handleAddTrackToPlaylist = (
    track: { id: string; name: string; artist: string; album: string; path?: string } | null,
    playlistId?: string
  ) => {
    if (!track) return;
    const fullTrack = libraryTracks.find((libraryTrack) => libraryTrack.id === track.id);
    if (!fullTrack) {
      setLibraryError(`Could not add “${track.name}” because it is not in your library.`);
      return;
    }
    if (playlistId) {
      handleAddTracksToPlaylist(playlistId, [fullTrack]);
      return;
    }
    setPlaylistDialog({ type: 'add-track', track: fullTrack });
  };

  const handleRenamePlaylist = useCallback(
    (playlist: Playlist, name: string) => {
      const normalizedName = name.trim();
      if (!normalizedName) return 'Enter a playlist name.';
      if (
        playlists.some(
          (item) =>
            item.id !== playlist.id &&
            item.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase()
        )
      ) {
        return `A playlist named “${normalizedName}” already exists.`;
      }
      if (normalizedName !== playlist.name) {
        persistPlaylists(
          playlists.map((item) =>
            item.id === playlist.id ? { ...item, name: normalizedName } : item
          )
        );
      }
      return null;
    },
    [persistPlaylists, playlists]
  );

  const handleAddTrackFromDialog = useCallback(
    (track: Track, playlistId: string | null, newPlaylistName: string) => {
      if (playlistId) {
        handleAddTracksToPlaylist(playlistId, [track]);
        return null;
      }
      const normalizedName = newPlaylistName.trim();
      if (!normalizedName) return 'Enter a playlist name.';
      const existingPlaylist = playlists.find(
        (playlist) => playlist.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase()
      );
      if (existingPlaylist) return `A playlist named “${normalizedName}” already exists.`;
      const id =
        typeof window.crypto?.randomUUID === 'function'
          ? window.crypto.randomUUID()
          : `playlist-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      persistPlaylists([
        ...playlists,
        { id, name: normalizedName, trackIds: [track.id], createdAt: Date.now() },
      ]);
      setLibraryError(`Created “${normalizedName}” and added “${track.name}”.`);
      return null;
    },
    [handleAddTracksToPlaylist, persistPlaylists, playlists]
  );
  const handleAddTracksFromDialog = useCallback(
    (tracks: Track[], label: string, playlistId: string | null, newPlaylistName: string) => {
      if (!tracks.length) return 'There are no tracks to add.';
      if (playlistId) {
        handleAddTracksToPlaylist(playlistId, tracks);
        return null;
      }

      const normalizedName = newPlaylistName.trim();
      if (!normalizedName) return 'Enter a playlist name.';
      if (
        playlists.some(
          (playlist) => playlist.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase()
        )
      ) {
        return `A playlist named “${normalizedName}” already exists.`;
      }

      const id =
        typeof window.crypto?.randomUUID === 'function'
          ? window.crypto.randomUUID()
          : `playlist-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const uniqueTrackIds = [...new Set(tracks.map((track) => track.id))];
      persistPlaylists([
        ...playlists,
        { id, name: normalizedName, trackIds: uniqueTrackIds, createdAt: Date.now() },
      ]);
      setLibraryError(
        `Created “${normalizedName}” and added ${uniqueTrackIds.length} tracks from “${label}”.`
      );
      return null;
    },
    [handleAddTracksToPlaylist, persistPlaylists, playlists]
  );
  const handleShowAlbum = (
    track: {
      id: string;
      name: string;
      artist: string;
      album: string;
      albumArtist?: string;
      path?: string;
    } | null
  ) => {
    if (!track) return;
    navigate(
      getLibraryItemPath('album', track.album, getAlbumArtistName(track.artist, track.albumArtist))
    );
  };
  const handleShowArtist = (
    track: {
      id: string;
      name: string;
      artist: string;
      album: string;
      albumArtist?: string;
      path?: string;
    } | null
  ) => {
    if (!track) return;
    const artist = getArtistGroupNames(track.artist, track.albumArtist)[0];
    if (artist) navigate(getLibraryItemPath('artist', artist));
  };
  const handleToggleLove = (
    track: { id: string; name: string; artist: string; album: string; path?: string } | null
  ) => {
    if (!track) return;
    setLovedTrackIds((current) =>
      current.includes(track.id) ? current.filter((id) => id !== track.id) : [...current, track.id]
    );
  };
  const handleToggleFavoriteCollection = (type: 'album' | 'artist', key: string) => {
    const value = type === 'artist' ? key.trim().toLocaleLowerCase() : key;
    const updateFavorites = (current: string[]) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
    if (type === 'album') {
      setFavoriteAlbumKeys(updateFavorites);
    } else {
      setFavoriteArtistNames(updateFavorites);
    }
  };
  const handleSyncTracks = (tracksToSync: Track[] | Track) => {
    if (!window.electronAPI) return;
    const selectedTracks = Array.isArray(tracksToSync) ? tracksToSync : [tracksToSync];
    navigate('/sync', { state: { syncTrackIds: selectedTracks.map((track) => track.id) } });
  };
  const handleSuggestTrackLess = (
    track: { id: string; name: string; artist: string; album: string; path?: string } | null
  ) => {
    if (!track) return;
    setLibraryError(`“${track.name}” will be suggested less often.`);
  };
  const handleCloseReleaseNotes = useCallback(() => {
    window.localStorage.setItem(`luna-release-notes-seen-${packageJson.version}`, 'true');
    setHasSeenReleaseNotes(true);
  }, []);
  const handleRestartForWindowMaterial = useCallback(() => {
    if (!window.electronAPI) return;
    void window.electronAPI.restartApp(windowMaterial).catch((error: unknown) => {
      console.error('Could not restart Luna:', error);
      setLibraryError('Could not restart Luna to apply the window appearance setting.');
    });
  }, [windowMaterial]);
  const handleOpenWindowsDefaultApps = useCallback(() => {
    if (!window.electronAPI) return;
    void window.electronAPI.openWindowsDefaultApps().catch((error: unknown) => {
      console.error('Could not open Windows Default apps settings:', error);
      setLibraryError('Could not open Windows Default apps settings.');
    });
  }, []);
  const handleAlwaysOnTopChange = useCallback((enabled: boolean) => {
    setAlwaysOnTop(enabled);
    void window.electronAPI?.setAlwaysOnTop(enabled).catch((error: unknown) => {
      console.error('Could not update always-on-top behavior:', error);
      setLibraryError('Could not update the always-on-top setting.');
    });
  }, []);
  const enterPlayerMode = useCallback(async (mode: 'mini' | 'fullscreen') => {
    const api = window.electronAPI;
    if (!api) return;
    try {
      if (mode === 'mini') await api.enterMiniPlayer();
      else await api.enterFullscreenPlayer();
      setPlayerWindowMode(mode);
      window.dispatchEvent(new Event('luna-open-now-playing'));
    } catch (error) {
      console.error(`Could not enter ${mode} player mode:`, error);
      setLibraryError(`Could not enter ${mode} player mode.`);
    }
  }, []);
  const exitPlayerMode = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return;
    try {
      await api.exitPlayerMode();
      setPlayerWindowMode('normal');
      window.dispatchEvent(new Event('luna-collapse-now-playing'));
    } catch (error) {
      console.error('Could not exit the player mode:', error);
      setLibraryError('Could not return to the normal player window.');
    }
  }, []);

  useLayoutEffect(() => {
    const resolvedTheme = themeMode === 'system' ? systemTheme : themeMode;
    const root = document.documentElement;
    root.setAttribute('data-android-app', String(isAndroidApp));
    root.setAttribute('data-native-titlebar', String(window.electronAPI?.platform === 'win32'));
    root.setAttribute(
      'data-amoled',
      String(isAndroidApp && androidAmoledDarkMode && resolvedTheme === 'dark')
    );
    const materialColors =
      isAndroidApp && androidMaterialYouEnabled && androidAppearance?.supportsMaterialYou
        ? androidAppearance.colors
        : undefined;
    const activeAccent =
      materialColors?.primary ??
      (useSystemAccentColor && systemAccentColor ? systemAccentColor : accentColor);
    const rgbString = colorToRgbString(activeAccent);
    const [red, green, blue] = rgbString.split(',').map((part) => Number.parseInt(part.trim(), 10));

    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-window-material', windowMaterialAppliedAtLaunch);
    root.setAttribute('data-icon-style', iconStyle);
    root.setAttribute('data-seekbar-style', seekbarStyle);
    root.setAttribute(
      'data-desktop-playbar-style',
      window.electronAPI && !isAndroidApp ? desktopPlayBarStyle : 'none'
    );
    root.setAttribute(
      'data-desktop-titlebar-style',
      window.electronAPI && !isAndroidApp ? desktopTitleBarStyle : 'windows'
    );
    root.setAttribute('data-player-window-mode', playerWindowMode);
    root.style.setProperty('--accent', activeAccent);
    root.style.setProperty('--accent-rgb', `${red}, ${green}, ${blue}`);
    root.style.setProperty('--accent-muted', `rgba(${red}, ${green}, ${blue}, 0.12)`);
    const appliedSystemAccent =
      useSystemAccentColor && systemAccentColor ? systemAccentColor : activeAccent;
    const systemRgb = colorToRgbString(appliedSystemAccent)
      .split(',')
      .slice(0, 3)
      .map((part) => Number.parseInt(part.trim(), 10));
    root.style.setProperty('--system-accent', appliedSystemAccent);
    root.style.setProperty('--system-accent-rgb', systemRgb.join(', '));

    const playerAccent = currentTrack?.albumArt ? (trackAccentColor ?? activeAccent) : activeAccent;
    const playerRgbString = colorToRgbString(playerAccent);
    const [playerRed, playerGreen, playerBlue] = playerRgbString
      .split(',')
      .map((part) => Number.parseInt(part.trim(), 10));

    root.style.setProperty('--player-accent', `rgb(${playerRed}, ${playerGreen}, ${playerBlue})`);
    root.style.setProperty('--player-accent-rgb', `${playerRed}, ${playerGreen}, ${playerBlue}`);
    root.style.setProperty(
      '--player-accent-soft',
      `rgba(${playerRed}, ${playerGreen}, ${playerBlue}, 0.16)`
    );
    root.style.setProperty(
      '--player-accent-strong',
      `rgba(${playerRed}, ${playerGreen}, ${playerBlue}, 0.38)`
    );
    root.style.setProperty(
      '--player-accent-muted',
      `rgba(${playerRed}, ${playerGreen}, ${playerBlue}, 0.12)`
    );

    const [buttonRed, buttonGreen, buttonBlue] = getPlayButtonAccent(playerAccent, resolvedTheme);
    root.style.setProperty(
      '--play-button-accent',
      `rgb(${buttonRed}, ${buttonGreen}, ${buttonBlue})`
    );
    root.style.setProperty(
      '--play-button-accent-rgb',
      `${buttonRed}, ${buttonGreen}, ${buttonBlue}`
    );
    if (materialColors?.primary) {
      const materialRgb = colorToRgbString(materialColors.primary)
        .split(',')
        .map((part) => Number.parseInt(part.trim(), 10));
      const onSurfaceRgb = materialColors.onSurface
        ? colorToRgbString(materialColors.onSurface)
        : null;
      const onSurfaceVariantRgb = materialColors.onSurfaceVariant
        ? colorToRgbString(materialColors.onSurfaceVariant)
        : null;
      const materialOutline = materialColors.outlineVariant ?? materialColors.outline;
      root.setAttribute('data-android-material-you', 'true');
      root.style.setProperty('--accent', materialColors.primary);
      root.style.setProperty('--accent-rgb', materialRgb.join(', '));
      root.style.setProperty('--accent-muted', `rgba(${materialRgb.join(', ')}, 0.12)`);
      root.style.setProperty('--system-accent', materialColors.primary);
      root.style.setProperty('--system-accent-rgb', materialRgb.join(', '));
      root.style.setProperty('--play-button-accent', materialColors.primary);
      root.style.setProperty('--play-button-accent-rgb', materialRgb.join(', '));
      if (materialColors.surface) {
        root.style.setProperty('--bg-primary', materialColors.surface);
        root.style.setProperty(
          '--bg-secondary',
          materialColors.surfaceVariant ?? materialColors.surface
        );
        root.style.setProperty(
          '--bg-tertiary',
          materialColors.surfaceVariant ?? materialColors.surface
        );
      }
      if (materialColors.onSurface) {
        root.style.setProperty('--text-primary', materialColors.onSurface);
      }
      if (materialColors.onSurfaceVariant) {
        root.style.setProperty('--text-secondary', materialColors.onSurfaceVariant);
        root.style.setProperty('--text-tertiary', `rgba(${onSurfaceVariantRgb}, 0.72)`);
      }
      if (materialOutline) {
        root.style.setProperty('--border', materialOutline);
      }
      if (materialColors.onSurface) {
        root.style.setProperty('--hover', `rgba(${onSurfaceRgb}, 0.08)`);
        root.style.setProperty('--active', `rgba(${onSurfaceRgb}, 0.12)`);
        root.style.setProperty('--surface-subtle', `rgba(${onSurfaceRgb}, 0.04)`);
        root.style.setProperty('--surface-muted', `rgba(${onSurfaceRgb}, 0.08)`);
        root.style.setProperty('--surface-strong', `rgba(${onSurfaceRgb}, 0.12)`);
      }
      if (materialColors.onPrimary) {
        root.style.setProperty('--text-on-accent', materialColors.onPrimary);
      }
    } else {
      root.removeAttribute('data-android-material-you');
      [
        '--bg-primary',
        '--bg-secondary',
        '--bg-tertiary',
        '--border',
        '--hover',
        '--active',
        '--surface-subtle',
        '--surface-muted',
        '--surface-strong',
        '--text-primary',
        '--text-secondary',
        '--text-tertiary',
        '--text-on-accent',
      ].forEach((property) => root.style.removeProperty(property));
    }
    if (isAndroidApp && androidAmoledDarkMode && resolvedTheme === 'dark') {
      root.style.setProperty('--bg-primary', '#000000');
      root.style.setProperty('--bg-secondary', '#000000');
      root.style.setProperty('--bg-tertiary', '#050505');
    }
    if (isAndroidNative) {
      void setAndroidStatusBarStyle(resolvedTheme === 'light').catch((error: unknown) => {
        console.error('Could not update the Android status bar:', error);
      });
    }
  }, [
    accentColor,
    androidAppearance,
    androidMaterialYouEnabled,
    useSystemAccentColor,
    isAndroidApp,
    isAndroidNative,
    androidAmoledDarkMode,
    iconStyle,
    desktopPlayBarStyle,
    desktopTitleBarStyle,
    seekbarStyle,
    systemAccentColor,
    systemTheme,
    themeMode,
    trackAccentColor,
    currentTrack?.albumArt,
    windowMaterialAppliedAtLaunch,
    playerWindowMode,
  ]);

  // Toggle sidebar
  const toggleSidebar = useCallback(() => setSidebarCollapsed((collapsed) => !collapsed), []);
  const handleDesktopMainAreaClick = useCallback(() => {
    if (window.electronAPI && !isAndroidApp && window.innerWidth <= 769 && !sidebarCollapsed) {
      setSidebarCollapsed(true);
    }
  }, [isAndroidApp, sidebarCollapsed]);
  useEffect(() => {
    const mainArea = mainAreaRef.current;
    if (!mainArea) return undefined;
    mainArea.addEventListener('click', handleDesktopMainAreaClick);
    return () => mainArea.removeEventListener('click', handleDesktopMainAreaClick);
  }, [handleDesktopMainAreaClick]);
  const clearLibrarySwipeStyle = () => {
    const el = pageTransitionRef.current;
    if (!el) return;
    el.style.transition = '';
    el.style.transform = '';
    el.style.opacity = '';
  };

  const springLibrarySwipeBack = (duration = 260) => {
    const el = pageTransitionRef.current;
    if (!el) return;
    el.style.transition = `transform ${duration}ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity ${duration}ms ease`;
    el.style.transform = 'translateX(0) scale(1)';
    el.style.opacity = '1';
    if (androidLibrarySwipeCleanupRef.current !== null) {
      window.clearTimeout(androidLibrarySwipeCleanupRef.current);
    }
    androidLibrarySwipeCleanupRef.current = window.setTimeout(() => {
      androidLibrarySwipeCleanupRef.current = null;
      clearLibrarySwipeStyle();
    }, duration + 40);
  };

  const handleLibraryTouchStart = (event: ReactTouchEvent<HTMLElement>) => {
    if (androidLibrarySwipeCleanupRef.current !== null) {
      window.clearTimeout(androidLibrarySwipeCleanupRef.current);
      androidLibrarySwipeCleanupRef.current = null;
      clearLibrarySwipeStyle();
    }
    if (!isAndroidApp || !ANDROID_LIBRARY_ROUTES.includes(location.pathname)) {
      androidLibraryTouchRef.current = null;
      return;
    }

    const target = event.target;
    if (
      target instanceof Element &&
      target.closest(
        'button, a, input, textarea, select, [role="button"], .alpha-numeric-index, .track-menu-popover, .play-bar, .sidebar'
      )
    ) {
      androidLibraryTouchRef.current = null;
      return;
    }

    const touch = event.changedTouches[0];
    androidLibraryTouchRef.current = touch
      ? {
          x: touch.clientX,
          y: touch.clientY,
          t: Date.now(),
          width: window.innerWidth || 1,
          axis: 'undecided',
        }
      : null;
  };
  const handleLibraryTouchMove = (event: ReactTouchEvent<HTMLElement>) => {
    const start = androidLibraryTouchRef.current;
    if (!start || start.axis === 'vertical') return;

    const touch = event.touches[0];
    if (!touch) return;

    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (start.axis === 'undecided') {
      if (Math.abs(deltaX) < 10 && Math.abs(deltaY) < 10) return;
      start.axis = Math.abs(deltaX) > Math.abs(deltaY) * 1.2 ? 'horizontal' : 'vertical';
      if (start.axis === 'vertical') return;
    }

    const currentIndex = ANDROID_LIBRARY_ROUTES.indexOf(location.pathname);
    const el = pageTransitionRef.current;
    if (!el || currentIndex < 0) return;

    let dx = deltaX;
    // Rubber-band resistance at the first and last tabs
    if (
      (currentIndex === 0 && dx > 0) ||
      (currentIndex === ANDROID_LIBRARY_ROUTES.length - 1 && dx < 0)
    ) {
      dx *= 0.32;
    }

    const progress = Math.min(1, Math.abs(dx) / start.width);
    el.style.transition = 'none';
    el.style.transform = `translateX(${dx}px) scale(${1 - progress * 0.05})`;
    el.style.opacity = `${1 - progress * 0.3}`;
  };
  const handleLibraryTouchEnd = (event: ReactTouchEvent<HTMLElement>) => {
    const start = androidLibraryTouchRef.current;
    androidLibraryTouchRef.current = null;
    const el = pageTransitionRef.current;
    if (!start || start.axis !== 'horizontal') {
      if (start && start.axis === 'horizontal') springLibrarySwipeBack();
      return;
    }
    if (!el) return;

    const touch = event.changedTouches[0];
    if (!touch) return;

    const currentIndex = ANDROID_LIBRARY_ROUTES.indexOf(location.pathname);
    if (currentIndex < 0) return;

    const deltaX = touch.clientX - start.x;
    const elapsed = Math.max(1, Date.now() - start.t);
    const velocity = deltaX / elapsed; // px per ms
    const width = start.width;

    const direction: 'next' | 'prev' = deltaX < 0 ? 'next' : 'prev';
    const nextIndex = currentIndex + (direction === 'next' ? 1 : -1);
    const atEdge = nextIndex < 0 || nextIndex >= ANDROID_LIBRARY_ROUTES.length;

    // Commit on a long drag or a fast flick, in either direction
    const shouldCommit =
      !atEdge &&
      (Math.abs(deltaX) > width * 0.28 || (Math.abs(velocity) > 0.55 && Math.abs(deltaX) > 40));

    if (!shouldCommit) {
      springLibrarySwipeBack();
      return;
    }

    // Faster flicks get a snappier page-in animation
    const speed = Math.min(1, Math.abs(velocity) / 2);
    const enterDuration = Math.round(320 - speed * 150);
    const outDuration = Math.round(enterDuration * 0.7);
    const outOffset = direction === 'next' ? -width * 0.55 : width * 0.55;

    el.style.transition = `transform ${outDuration}ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity ${outDuration}ms ease`;
    el.style.transform = `translateX(${outOffset}px) scale(0.96)`;
    el.style.opacity = '0';
    setLibrarySwipeEnter({ dir: direction, duration: enterDuration });

    if (androidLibrarySwipeCleanupRef.current !== null) {
      window.clearTimeout(androidLibrarySwipeCleanupRef.current);
    }
    androidLibrarySwipeCleanupRef.current = window.setTimeout(() => {
      androidLibrarySwipeCleanupRef.current = null;
      navigate(ANDROID_LIBRARY_ROUTES[nextIndex]);
      window.setTimeout(() => {
        setLibrarySwipeEnter(null);
        clearLibrarySwipeStyle();
      }, enterDuration + 80);
    }, outDuration);
  };

  return (
    <div
      className={`app ${sidebarCollapsed ? 'sidebar-collapsed' : ''}${isAndroidApp ? ' android-app-shell' : ''}${isAndroidApp && androidDockCompact ? ' android-dock-compact' : ''}${isAndroidApp && androidDockMenuOpen ? ' android-dock-menu-open' : ''}`}
    >
      {isAndroidApp && !sidebarCollapsed && (
        <button
          type='button'
          className='android-sidebar-backdrop'
          aria-label='Close navigation menu'
          onClick={toggleSidebar}
        />
      )}
      {isAndroidApp && androidStartupSplashVisible && (
        <AndroidStartupSplash
          apiLevel={androidAppearance?.apiLevel ?? null}
          exiting={initialLibraryLoaded && androidAppearanceLoaded}
        />
      )}
      {window.electronAPI?.platform === 'win32' &&
        (windowMaterialAppliedAtLaunch === 'default' || playerWindowMode !== 'normal') && (
          <WindowTitleBar desktopTitleBarStyle={desktopTitleBarStyle} />
        )}
      <div className='app-container'>
        {/* Sidebar */}
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggle={toggleSidebar}
          playlists={playlists}
          tracks={libraryTracks}
          showBrowseSection={showBrowseSection}
          showRadioSection={showRadioSection}
          isAndroidApp={isAndroidApp}
          isDesktopApp={Boolean(window.electronAPI)}
        />

        {/* Main Content Area */}
        <div ref={mainAreaRef} className='main-area'>
          {/* Top Navigation */}
          <TopNavbar
            tracks={libraryTracks}
            isDesktopApp={Boolean(window.electronAPI)}
            isAndroidApp={isAndroidApp}
            isAndroidPreview={isAndroidPreviewMode}
            androidLibrarySearchQuery={androidLibrarySearchQuery}
            onAndroidLibrarySearchQueryChange={setAndroidLibrarySearchQuery}
            sidebarOpen={!sidebarCollapsed}
            onToggleSidebar={toggleSidebar}
            onSelectMusicFolders={handleSelectMusicFolders}
            onRescanMusicLibrary={handleRescanMusicLibrary}
          />

          {/* Page Content */}
          <main
            className={`page-content${location.pathname.startsWith('/settings') ? ' settings-route-content' : ''}`}
            data-swipe-direction={librarySwipeEnter?.dir ?? undefined}
            onTouchStart={handleLibraryTouchStart}
            onTouchMove={handleLibraryTouchMove}
            onTouchEnd={handleLibraryTouchEnd}
            onTouchCancel={handleLibraryTouchEnd}
          >
            <div
              key={location.pathname}
              ref={pageTransitionRef}
              className='page-transition'
              style={
                librarySwipeEnter
                  ? { animationDuration: `${librarySwipeEnter.duration}ms` }
                  : undefined
              }
            >
              <Suspense
                fallback={
                  <div className='page-loading' role='status'>
                    Loading page…
                  </div>
                }
              >
                <RouteErrorBoundary>
                  <Routes>
                    <Route
                      path='/'
                      element={
                        <HomePage
                          tracks={libraryTracks}
                          lovedTrackIds={lovedTrackIds}
                          favoriteAlbumKeys={favoriteAlbumKeys}
                          favoriteArtistNames={favoriteArtistNames}
                          autoDownloadArtistImages={autoDownloadArtistImages}
                          persistTopPickColors={Boolean(window.electronAPI)}
                          onPlayTrack={playTrack}
                          onQueueTracks={handleQueueTracks}
                          onAddToPlaylist={(collectionTracks, label) =>
                            setPlaylistDialog({
                              type: 'add-tracks',
                              tracks: collectionTracks,
                              label,
                            })
                          }
                          onToggleLove={(track) => handleToggleLove(track)}
                          onToggleFavoriteCollection={handleToggleFavoriteCollection}
                          onShufflePlay={
                            rememberRecentMedia
                              ? shufflePlayTracks
                              : () => {
                                  setLibraryError(
                                    'Enable Remember recent media in Settings to shuffle recent tracks.'
                                  );
                                }
                          }
                        />
                      }
                    />
                    <Route
                      path='/tracks'
                      element={
                        <Tracks
                          tracks={displayedLibraryTracks}
                          selectedTrackId={currentTrack?.id ?? null}
                          isPlaying={isPlaying}
                          isLoading={isLibraryLoading}
                          scanProgress={libraryScanProgress}
                          libraryError={libraryError}
                          isDesktopApp={Boolean(window.electronAPI)}
                          isAndroidApp={isAndroidApp}
                          onPlayTrack={playTrack}
                          onShufflePlay={shufflePlayTracks}
                          onQueueTracks={handleQueueTracks}
                          playlists={playlists}
                          onAddTracksToPlaylist={handleAddTracksToPlaylist}
                          onEditTrack={handleOpenTrackMetadata}
                          onSyncTrack={handleSyncTracks}
                          onAddMusicFolder={handleSelectMusicFolders}
                        />
                      }
                    />
                    <Route
                      path='/queue'
                      element={
                        <PlayQueuePage
                          queue={playQueue}
                          currentIndex={playQueueIndex}
                          isPlaying={isPlaying}
                          isAndroidApp={isAndroidApp}
                          playlists={playlists}
                          onSelectTrack={playQueueAt}
                          onReorderTracks={handleQueueReorder}
                          onClearQueue={handleClearPlayQueue}
                          onAddTracksToPlaylist={handleAddTracksToPlaylist}
                          onSaveAsNewPlaylist={handleSaveQueueAsNewPlaylist}
                        />
                      }
                    />
                    <Route
                      path='/albums'
                      element={
                        <Albums
                          tracks={displayedLibraryTracks}
                          onPlayTrack={playTrack}
                          onShufflePlay={shufflePlayTracks}
                          onQueueTracks={handleQueueTracks}
                          favoriteAlbumKeys={favoriteAlbumKeys}
                          onToggleFavoriteCollection={handleToggleFavoriteCollection}
                          onAddToPlaylist={(collectionTracks, label) =>
                            setPlaylistDialog({
                              type: 'add-tracks',
                              tracks: collectionTracks,
                              label,
                            })
                          }
                          onSyncTracks={handleSyncTracks}
                        />
                      }
                    />
                    <Route
                      path='/albums/detail'
                      element={
                        <CollectionDetails
                          type='album'
                          tracks={libraryTracks}
                          onPlayTrack={playTrack}
                          onQueueTracks={handleQueueTracks}
                          lovedTrackIds={lovedTrackIds}
                          onToggleLove={handleToggleLove}
                          favoriteAlbumKeys={favoriteAlbumKeys}
                          favoriteArtistNames={favoriteArtistNames}
                          onToggleFavoriteCollection={handleToggleFavoriteCollection}
                          onAddToPlaylist={(collectionTracks, label) =>
                            setPlaylistDialog({
                              type: 'add-tracks',
                              tracks: collectionTracks,
                              label,
                            })
                          }
                        />
                      }
                    />
                    <Route
                      path='/artists'
                      element={
                        <Artists
                          tracks={displayedLibraryTracks}
                          autoDownloadArtistImages={autoDownloadArtistImages}
                          onPlayTrack={playTrack}
                          onShufflePlay={shufflePlayTracks}
                          onQueueTracks={handleQueueTracks}
                          favoriteArtistNames={favoriteArtistNames}
                          onToggleFavoriteCollection={handleToggleFavoriteCollection}
                          onAddToPlaylist={(collectionTracks, label) =>
                            setPlaylistDialog({
                              type: 'add-tracks',
                              tracks: collectionTracks,
                              label,
                            })
                          }
                          onSyncTracks={handleSyncTracks}
                        />
                      }
                    />
                    <Route
                      path='/artists/detail'
                      element={
                        <CollectionDetails
                          type='artist'
                          tracks={libraryTracks}
                          onPlayTrack={playTrack}
                          onQueueTracks={handleQueueTracks}
                          lovedTrackIds={lovedTrackIds}
                          onToggleLove={handleToggleLove}
                          favoriteAlbumKeys={favoriteAlbumKeys}
                          favoriteArtistNames={favoriteArtistNames}
                          onToggleFavoriteCollection={handleToggleFavoriteCollection}
                          playCounts={recentPlayCounts}
                          playHistoryEnabled={rememberRecentMedia}
                          onAddToPlaylist={(collectionTracks, label) =>
                            setPlaylistDialog({
                              type: 'add-tracks',
                              tracks: collectionTracks,
                              label,
                            })
                          }
                        />
                      }
                    />
                    <Route
                      path='/genres'
                      element={
                        <Genres
                          tracks={displayedLibraryTracks}
                          onPlayTrack={playTrack}
                          onShufflePlay={shufflePlayTracks}
                          onQueueTracks={handleQueueTracks}
                        />
                      }
                    />
                    <Route
                      path='/genres/detail'
                      element={
                        <CollectionDetails
                          type='genre'
                          tracks={libraryTracks}
                          onPlayTrack={playTrack}
                          onQueueTracks={handleQueueTracks}
                          lovedTrackIds={lovedTrackIds}
                          onToggleLove={handleToggleLove}
                        />
                      }
                    />
                    <Route
                      path='/composer'
                      element={
                        <Composer
                          tracks={displayedLibraryTracks}
                          onPlayTrack={playTrack}
                          onShufflePlay={shufflePlayTracks}
                          onQueueTracks={handleQueueTracks}
                        />
                      }
                    />
                    <Route
                      path='/playlists/:playlistId?'
                      element={
                        <PlaylistsPage
                          playlists={playlists}
                          tracks={libraryTracks}
                          onCreatePlaylist={handleCreatePlaylist}
                          onDeletePlaylist={handleDeletePlaylist}
                          onAddTracks={handleAddTracksToPlaylist}
                          onRemoveTrack={handleRemoveTrackFromPlaylist}
                          onPlayTrack={playTrack}
                          onShufflePlay={shufflePlayTracks}
                          onPlaylistAction={handlePlaylistAction}
                          isDesktopApp={Boolean(window.electronAPI)}
                          message={libraryError}
                        />
                      }
                    />
                    <Route
                      path='/sync'
                      element={
                        window.electronAPI ? (
                          <SyncPage
                            tracks={libraryTracks}
                            playlists={playlists}
                            lovedTrackIds={lovedTrackIds}
                          />
                        ) : (
                          <Navigate to='/' replace />
                        )
                      }
                    />
                    <Route
                      path='/browse'
                      element={
                        <div className='section-placeholder'>
                          <h2>Browse</h2>
                          <p>Browse features are not available yet.</p>
                        </div>
                      }
                    />
                    <Route
                      path='/radio'
                      element={
                        <RadioPage
                          currentTrack={currentTrack}
                          isPlaying={isPlaying}
                          onPlayTrack={playTrack}
                          onPlayPause={handlePlayPause}
                        />
                      }
                    />
                    <Route path='/jamendo' element={<Navigate to='/radio?tab=jamendo' replace />} />
                    <Route
                      path='/audiomack'
                      element={<Navigate to='/radio?tab=audiomack' replace />}
                    />
                    <Route
                      path='/search'
                      element={
                        <Search
                          tracks={libraryTracks}
                          onPlayTrack={playTrack}
                          onQueueTracks={handleQueueTracks}
                          favoriteAlbumKeys={favoriteAlbumKeys}
                          favoriteArtistNames={favoriteArtistNames}
                          onToggleFavoriteCollection={handleToggleFavoriteCollection}
                          onAddToPlaylist={(collectionTracks, label) =>
                            setPlaylistDialog({
                              type: 'add-tracks',
                              tracks: collectionTracks,
                              label,
                            })
                          }
                        />
                      }
                    />
                    <Route
                      path='/settings'
                      element={
                        <Settings
                          androidPlayBarStyle={androidPlayBarStyle}
                          onAndroidPlayBarStyleChange={setAndroidPlayBarStyle}
                          nowPlayingLayout={nowPlayingLayout}
                          onNowPlayingLayoutChange={setNowPlayingLayout}
                          desktopPlayBarStyle={desktopPlayBarStyle}
                          onDesktopPlayBarStyleChange={setDesktopPlayBarStyle}
                          desktopTitleBarStyle={desktopTitleBarStyle}
                          onDesktopTitleBarStyleChange={setDesktopTitleBarStyle}
                          customTitleBarAvailable={
                            window.electronAPI?.platform === 'win32' &&
                            windowMaterialAppliedAtLaunch === 'default'
                          }
                          themeMode={themeMode}
                          onThemeChange={setThemeMode}
                          accentColor={
                            useSystemAccentColor && systemAccentColor
                              ? systemAccentColor
                              : accentColor
                          }
                          onAccentColorChange={setAccentColor}
                          useSystemAccentColor={useSystemAccentColor}
                          onUseSystemAccentColorChange={setUseSystemAccentColor}
                          iconStyle={iconStyle}
                          onIconStyleChange={setIconStyle}
                          seekbarStyle={seekbarStyle}
                          onSeekbarStyleChange={setSeekbarStyle}
                          visualizerStyle={visualizerStyle}
                          onVisualizerStyleChange={setVisualizerStyle}
                          showVisualizer={showVisualizer}
                          onShowVisualizerChange={setShowVisualizer}
                          showArtistImageBackground={showArtistImageBackground}
                          onShowArtistImageBackgroundChange={setShowArtistImageBackground}
                          autoDownloadArtistImages={autoDownloadArtistImages}
                          onAutoDownloadArtistImagesChange={handleAutoDownloadArtistImagesChange}
                          showLyrics={showLyrics}
                          onShowLyricsChange={setShowLyrics}
                          syncLyricsDisplay={syncLyricsDisplay}
                          onSyncLyricsDisplayChange={setSyncLyricsDisplay}
                          showSyncedLyricsOnPlayBar={showSyncedLyricsOnPlayBar}
                          onShowSyncedLyricsOnPlayBarChange={setShowSyncedLyricsOnPlayBar}
                          crossfadeSeconds={crossfadeSeconds}
                          onCrossfadeChange={setCrossfadeSeconds}
                          volumeNormalization={volumeNormalization}
                          onVolumeNormalizationChange={setVolumeNormalization}
                          gaplessPlayback={gaplessPlayback}
                          onGaplessPlaybackChange={setGaplessPlayback}
                          systemAccentColor={systemAccentColor}
                          musicFolders={musicFolders}
                          trackCount={libraryTracks.length}
                          isDesktopApp={Boolean(window.electronAPI)}
                          isAndroidPreview={isAndroidPreviewMode}
                          alwaysOnTop={alwaysOnTop}
                          onAlwaysOnTopChange={handleAlwaysOnTopChange}
                          isAndroidApp={isAndroidApp}
                          androidBackgroundPlaybackEnabled={androidBackgroundPlaybackEnabled}
                          onAndroidBackgroundPlaybackChange={setAndroidBackgroundPlaybackEnabled}
                          androidLockScreenControlsEnabled={androidLockScreenControlsEnabled}
                          onAndroidLockScreenControlsChange={setAndroidLockScreenControlsEnabled}
                          androidDeviceInfo={androidDeviceInfo}
                          androidMaterialYouEnabled={androidMaterialYouEnabled}
                          androidMaterialYouAvailable={
                            androidAppearance?.supportsMaterialYou ?? false
                          }
                          androidMaterialYouLoading={!androidAppearanceLoaded}
                          androidMaterialYouError={androidAppearanceError}
                          onAndroidMaterialYouChange={setAndroidMaterialYouEnabled}
                          androidAmoledDarkMode={androidAmoledDarkMode}
                          onAndroidAmoledDarkModeChange={setAndroidAmoledDarkMode}
                          rememberRecentMedia={rememberRecentMedia}
                          onRememberRecentMediaChange={handleRememberRecentMediaChange}
                          onAddMusicFolder={() => {
                            void handleSelectMusicFolders();
                          }}
                          onRescanMusicLibrary={handleRescanMusicLibrary}
                          onRemoveMusicFolder={handleRemoveMusicFolder}
                          showBrowseSection={showBrowseSection}
                          onShowBrowseSectionChange={setShowBrowseSection}
                          showRadioSection={showRadioSection}
                          onShowRadioSectionChange={setShowRadioSection}
                          isWindowsDesktopApp={window.electronAPI?.platform === 'win32'}
                          supportsWindowMaterial={supportsWindowMaterial}
                          windowMaterial={windowMaterial}
                          onWindowMaterialChange={setWindowMaterial}
                          materialRestartRequired={windowMaterial !== windowMaterialAppliedAtLaunch}
                          onRestartApp={handleRestartForWindowMaterial}
                          onOpenWindowsDefaultApps={handleOpenWindowsDefaultApps}
                        />
                      }
                    />
                    <Route
                      path='/settings/*'
                      element={
                        <Settings
                          androidPlayBarStyle={androidPlayBarStyle}
                          onAndroidPlayBarStyleChange={setAndroidPlayBarStyle}
                          nowPlayingLayout={nowPlayingLayout}
                          onNowPlayingLayoutChange={setNowPlayingLayout}
                          desktopPlayBarStyle={desktopPlayBarStyle}
                          onDesktopPlayBarStyleChange={setDesktopPlayBarStyle}
                          desktopTitleBarStyle={desktopTitleBarStyle}
                          onDesktopTitleBarStyleChange={setDesktopTitleBarStyle}
                          customTitleBarAvailable={
                            window.electronAPI?.platform === 'win32' &&
                            windowMaterialAppliedAtLaunch === 'default'
                          }
                          themeMode={themeMode}
                          onThemeChange={setThemeMode}
                          accentColor={
                            useSystemAccentColor && systemAccentColor
                              ? systemAccentColor
                              : accentColor
                          }
                          onAccentColorChange={setAccentColor}
                          useSystemAccentColor={useSystemAccentColor}
                          onUseSystemAccentColorChange={setUseSystemAccentColor}
                          iconStyle={iconStyle}
                          onIconStyleChange={setIconStyle}
                          seekbarStyle={seekbarStyle}
                          onSeekbarStyleChange={setSeekbarStyle}
                          visualizerStyle={visualizerStyle}
                          onVisualizerStyleChange={setVisualizerStyle}
                          showVisualizer={showVisualizer}
                          onShowVisualizerChange={setShowVisualizer}
                          showArtistImageBackground={showArtistImageBackground}
                          onShowArtistImageBackgroundChange={setShowArtistImageBackground}
                          autoDownloadArtistImages={autoDownloadArtistImages}
                          onAutoDownloadArtistImagesChange={(enabled) => {
                            setAutoDownloadArtistImages(enabled);
                            if (!enabled) setShowArtistImageBackground(false);
                          }}
                          showLyrics={showLyrics}
                          onShowLyricsChange={setShowLyrics}
                          syncLyricsDisplay={syncLyricsDisplay}
                          onSyncLyricsDisplayChange={setSyncLyricsDisplay}
                          showSyncedLyricsOnPlayBar={showSyncedLyricsOnPlayBar}
                          onShowSyncedLyricsOnPlayBarChange={setShowSyncedLyricsOnPlayBar}
                          crossfadeSeconds={crossfadeSeconds}
                          onCrossfadeChange={setCrossfadeSeconds}
                          volumeNormalization={volumeNormalization}
                          onVolumeNormalizationChange={setVolumeNormalization}
                          gaplessPlayback={gaplessPlayback}
                          onGaplessPlaybackChange={setGaplessPlayback}
                          systemAccentColor={systemAccentColor}
                          musicFolders={musicFolders}
                          trackCount={libraryTracks.length}
                          isDesktopApp={Boolean(window.electronAPI)}
                          isAndroidPreview={isAndroidPreviewMode}
                          alwaysOnTop={alwaysOnTop}
                          onAlwaysOnTopChange={handleAlwaysOnTopChange}
                          isAndroidApp={isAndroidApp}
                          androidBackgroundPlaybackEnabled={androidBackgroundPlaybackEnabled}
                          onAndroidBackgroundPlaybackChange={setAndroidBackgroundPlaybackEnabled}
                          androidLockScreenControlsEnabled={androidLockScreenControlsEnabled}
                          onAndroidLockScreenControlsChange={setAndroidLockScreenControlsEnabled}
                          androidDeviceInfo={androidDeviceInfo}
                          androidMaterialYouEnabled={androidMaterialYouEnabled}
                          androidMaterialYouAvailable={
                            androidAppearance?.supportsMaterialYou ?? false
                          }
                          androidMaterialYouLoading={!androidAppearanceLoaded}
                          androidMaterialYouError={androidAppearanceError}
                          onAndroidMaterialYouChange={setAndroidMaterialYouEnabled}
                          androidAmoledDarkMode={androidAmoledDarkMode}
                          onAndroidAmoledDarkModeChange={setAndroidAmoledDarkMode}
                          rememberRecentMedia={rememberRecentMedia}
                          onRememberRecentMediaChange={handleRememberRecentMediaChange}
                          onAddMusicFolder={() => {
                            void handleSelectMusicFolders();
                          }}
                          onRescanMusicLibrary={() => {
                            void handleRescanMusicLibrary();
                          }}
                          onRemoveMusicFolder={(folder) => {
                            void handleRemoveMusicFolder(folder);
                          }}
                          showBrowseSection={showBrowseSection}
                          onShowBrowseSectionChange={setShowBrowseSection}
                          showRadioSection={showRadioSection}
                          onShowRadioSectionChange={setShowRadioSection}
                          isWindowsDesktopApp={window.electronAPI?.platform === 'win32'}
                          supportsWindowMaterial={supportsWindowMaterial}
                          windowMaterial={windowMaterial}
                          onWindowMaterialChange={setWindowMaterial}
                          materialRestartRequired={windowMaterial !== windowMaterialAppliedAtLaunch}
                          onRestartApp={handleRestartForWindowMaterial}
                          onOpenWindowsDefaultApps={handleOpenWindowsDefaultApps}
                        />
                      }
                    />
                    <Route path='*' element={<Navigate to='/tracks' replace />} />
                  </Routes>
                </RouteErrorBoundary>
              </Suspense>
            </div>
          </main>
        </div>
      </div>
      {isAndroidApp && (
        <AndroidDock
          compact={androidDockCompact}
          menuOpen={androidDockMenuOpen}
          playBarStyle={androidPlayBarStyle}
          tracks={libraryTracks}
          onClearLibrarySearchQuery={() => setAndroidLibrarySearchQuery('')}
          onCompactChange={(compact) => {
            setAndroidDockCompact(compact);
            if (!compact) setAndroidDockMenuOpen(false);
          }}
          onMenuOpenChange={setAndroidDockMenuOpen}
        />
      )}

      {/* PlayBar */}
      {isAndroidPreviewMode && (
        <input
          ref={previewFolderInputRef}
          type='file'
          name='preview-music-files'
          accept='.mp3,.m4a,.wav,.flac,.ogg,.oga,.aac,.mp4,.m4b,.m4p,.mpg,.mp2,.mpe,.mpeg,.wma,.wmv,.asf,.aif,.aiff,.aifc'
          multiple
          aria-label='Select a local music folder'
          hidden
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            handleBrowserPreviewFolderFiles(files);
          }}
        />
      )}
      <audio
        ref={audioARef}
        onTimeUpdate={(event) => handleAudioTimeUpdate(event.currentTarget)}
        onEnded={(event) => handleAudioEnded(event.currentTarget)}
        onPause={(event) => {
          if (event.currentTarget === activeAudioRef.current) setIsPlaying(false);
        }}
        onPlay={(event) => {
          if (event.currentTarget === activeAudioRef.current) setIsPlaying(true);
        }}
        onError={(event) => void handleAudioError(event.currentTarget)}
        hidden
      />
      <audio
        ref={audioBRef}
        onTimeUpdate={(event) => handleAudioTimeUpdate(event.currentTarget)}
        onEnded={(event) => handleAudioEnded(event.currentTarget)}
        onPause={(event) => {
          if (event.currentTarget === activeAudioRef.current) setIsPlaying(false);
        }}
        onPlay={(event) => {
          if (event.currentTarget === activeAudioRef.current) setIsPlaying(true);
        }}
        onError={(event) => void handleAudioError(event.currentTarget)}
        hidden
      />
      <audio
        ref={audiomackAudioRef}
        onTimeUpdate={(event) => handleAudioTimeUpdate(event.currentTarget)}
        onEnded={(event) => handleAudioEnded(event.currentTarget)}
        onPause={(event) => {
          if (event.currentTarget === activeAudioRef.current) setIsPlaying(false);
        }}
        onPlay={(event) => {
          if (event.currentTarget === activeAudioRef.current) setIsPlaying(true);
        }}
        onError={(event) => {
          if (event.currentTarget === activeAudioRef.current && currentTrack) {
            setIsPlaying(false);
            setLibraryError(
              `Audiomack could not stream "${currentTrack.name}". The stream may have expired or become unavailable.`
            );
          }
        }}
        hidden
      />
      {playbackNotice && (
        <div
          className={`playback-notice${playbackNoticeExiting ? ' exiting' : ''}`}
          role='status'
          aria-live='polite'
        >
          <span>{playbackNotice}</span>
          {(unavailableTrackForFix || libraryReadIssues.length > 0) && (
            <button
              type='button'
              className='playback-notice-fix'
              onClick={() => void handleUnlinkUnavailableTrack()}
            >
              Fix
            </button>
          )}
          <button
            type='button'
            aria-label='Dismiss playback notice'
            onClick={() => {
              setPlaybackNotice(null);
              setPlaybackNoticeExiting(false);
              setUnavailableTrackForFix(null);
              setLibraryReadIssues([]);
              if (playbackNoticeTimeoutRef.current !== null) {
                window.clearTimeout(playbackNoticeTimeoutRef.current);
                playbackNoticeTimeoutRef.current = null;
              }
            }}
          >
            <span className='material-symbols-outlined' aria-hidden='true'>
              close
            </span>
          </button>
        </div>
      )}
      {currentTrack?.streamingProvider ? (
        <StreamingPlayBar
          track={currentTrack}
          activeAudio={activeAudioRef.current}
          isPlaying={isPlaying}
          volume={volume}
          onPlayPause={handlePlayPause}
          onPrevious={handlePrevious}
          onNext={handleNext}
          onVolumeChange={handleVolumeChange}
          onSeek={handleSeek}
          isDesktopApp={Boolean(window.electronAPI)}
          playerWindowMode={playerWindowMode}
          onEnterMiniPlayer={() => void enterPlayerMode('mini')}
          onEnterFullscreenPlayer={() => void enterPlayerMode('fullscreen')}
          onExitPlayerMode={() => void exitPlayerMode()}
          isShuffled={isShuffled}
          onToggleShuffle={handleToggleShuffle}
          repeatMode={repeatMode}
          onToggleRepeat={handleToggleRepeat}
          isAutoplayEnabled={isAutoplayEnabled}
          onToggleAutoplay={handleToggleAutoplay}
          onStartMusicMix={handleStartMusicMix}
          audioOutputDeviceId={audioOutputDeviceId}
          onAudioOutputDeviceChange={handleAudioOutputDeviceChange}
        />
      ) : (
        <PlayBar
          isAndroidApp={isAndroidApp}
          track={currentTrack}
          activeAudio={activeAudioRef.current}
          isPlaying={isPlaying}
          isLoved={currentTrack ? lovedTrackIds.includes(currentTrack.id) : false}
          onPlayPause={handlePlayPause}
          onPrevious={handlePrevious}
          onNext={handleNext}
          onDeleteTrackFromLibrary={handleDeleteTrackFromLibrary}
          onAddTrackToPlaylist={handleAddTrackToPlaylist}
          playlists={playlists}
          onShowAlbum={handleShowAlbum}
          onShowArtist={handleShowArtist}
          onToggleLove={handleToggleLove}
          onSuggestTrackLess={handleSuggestTrackLess}
          volume={volume}
          onVolumeChange={handleVolumeChange}
          onSeek={handleSeek}
          isShuffled={isShuffled}
          onToggleShuffle={handleToggleShuffle}
          repeatMode={repeatMode}
          onToggleRepeat={handleToggleRepeat}
          isAutoplayEnabled={isAutoplayEnabled}
          onToggleAutoplay={handleToggleAutoplay}
          visualizerAnalyser={visualizerAnalyser}
          visualizerStyle={visualizerStyle}
          showVisualizer={showVisualizer}
          showArtistImageBackground={autoDownloadArtistImages && showArtistImageBackground}
          showLyrics={showLyrics}
          showSyncedLyricsOnPlayBar={showSyncedLyricsOnPlayBar}
          syncLyricsDisplay={syncLyricsDisplay}
          playQueue={playQueue}
          playQueueIndex={playQueueIndex}
          onQueueSelect={playQueueAt}
          onClearQueue={handleClearPlayQueue}
          onAddSongsToQueue={() => navigate('/tracks')}
          onQueueTracks={handleQueueTracks}
          onStartMusicMix={handleStartMusicMix}
          onQueueReorder={handleQueueReorder}
          onShareTrack={handleShareTrack}
          onCreateArtistPlaylist={handleCreateArtistPlaylist}
          trackIsDesktopSynced={Boolean(
            isAndroidApp &&
            currentTrack &&
            !currentTrack.androidAlbumId &&
            !currentTrack.streamingProvider
          )}
          isDesktopApp={Boolean(window.electronAPI)}
          androidPlayBarStyle={androidPlayBarStyle}
          nowPlayingLayout={nowPlayingLayout}
          audioOutputDeviceId={audioOutputDeviceId}
          onAudioOutputDeviceChange={handleAudioOutputDeviceChange}
          desktopPlayBarStyle={desktopPlayBarStyle}
          playerWindowMode={playerWindowMode}
          lyricOffsetSteps={lyricOffsetSteps}
          onLyricOffsetStepsChange={setLyricOffsetSteps}
          onEnterMiniPlayer={() => void enterPlayerMode('mini')}
          onEnterFullscreenPlayer={() => void enterPlayerMode('fullscreen')}
          onExitPlayerMode={() => void exitPlayerMode()}
        />
      )}
      {playlistDialog && (
        <PlaylistDialog
          dialog={playlistDialog}
          playlists={playlists}
          onClose={closePlaylistDialog}
          onRename={handleRenamePlaylist}
          onAddTrack={handleAddTrackFromDialog}
          onAddTracks={handleAddTracksFromDialog}
          onDelete={(playlist) => handleDeletePlaylist(playlist.id)}
        />
      )}
      {trackMetadataDialog && (
        <TrackMetadataEditor
          key={trackMetadataDialog.path}
          track={trackMetadataDialog}
          onClose={closeTrackMetadataDialog}
          onSave={handleSaveTrackMetadata}
        />
      )}
      {!hasSeenReleaseNotes && settingsLoaded && (
        <ReleaseNotesDialog version={packageJson.version} onClose={handleCloseReleaseNotes} />
      )}
      {window.electronAPI &&
        window.electronAPI.platform !== 'win32' &&
        hasSeenReleaseNotes &&
        settingsLoaded && <PlatformToolsSetupPrompt enabled />}
    </div>
  );
};

export default App;
