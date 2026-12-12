import {
  memo,
  useState,
  useRef,
  useEffect,
  useMemo,
  useLayoutEffect,
  useCallback,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import AudioVisualizer from './AudioVisualizer';
import AudioOutputSelector from './AudioOutputSelector';
import AndroidNowPlaying from './AndroidNowPlaying';
import type { AndroidTrackMenuAction } from './AndroidNowPlaying';
import AlphaNumericIndex, { buildAlphaNumericIndex } from '../AlphaNumericIndex';
import { useArtistImage } from '../../services/artistImages';
import { getArtistGroupNames } from '../../utils/artistCredits';
import { useAndroidAlbumArtwork } from '../../hooks/useAndroidAlbumArtwork';
import { useArtworkContrastTargets } from '../../hooks/useArtworkContrastTargets';
import { parseLyricsText } from '../../utils/lyricsParser';
import {
  ANDROID_QUEUE_HANDLE_HOLD_MS,
  ANDROID_QUEUE_PRESS_MOVE_THRESHOLD,
  ANDROID_QUEUE_ROW_HOLD_MS,
} from '../../utils/queueReorderTiming';
import { PlayPauseIcon, TransportIcon } from './PlaybackControlIcons';
import './PlayBar.css';
import '../../styles/android-app.css';
import type { DesktopPlayBarStyle, PlayerWindowMode, VisualizerStyle } from '../../types/electron';
import type { AndroidPlayBarStyle, NowPlayingLayout } from '../../types/android';
import type { Playlist, Track } from '../../services/MusicLibrary';

const COLLAPSED_HEIGHT = 126.4;
const FLOATING_DESKTOP_PLAYBAR_HEIGHT = 74;
const FLOATING_TRANSITION_EXIT_MS = 240;
const FLOATING_TRANSITION_ENTER_MS = 480;
const FLOATING_TRANSITION_RETURN_MS = 420;
const ANDROID_FLOATING_PLAYBAR_QUERY = '(min-width: 600px), (orientation: landscape)';
const getExpandedHeight = () => Math.max(COLLAPSED_HEIGHT, window.innerHeight);
const getExpandProgress = (currentHeight: number) =>
  Math.max(
    0,
    Math.min(
      1,
      (currentHeight - COLLAPSED_HEIGHT) / Math.max(1, getExpandedHeight() - COLLAPSED_HEIGHT)
    )
  );

interface PlayBarProps {
  isAndroidApp: boolean;
  track?: Track | null;
  activeAudio: HTMLAudioElement | null;
  isPlaying: boolean;
  isLoved?: boolean;
  onPlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onDeleteTrackFromLibrary?: (
    track: { id: string; name: string; artist: string; album: string; path?: string } | null
  ) => void;
  onAddTrackToPlaylist?: (
    track: { id: string; name: string; artist: string; album: string; path?: string } | null,
    playlistId?: string
  ) => void;
  playlists?: Playlist[];
  onShowAlbum?: (
    track: {
      id: string;
      name: string;
      artist: string;
      album: string;
      albumArtist?: string;
      path?: string;
    } | null
  ) => void;
  onShowArtist?: (
    track: {
      id: string;
      name: string;
      artist: string;
      album: string;
      albumArtist?: string;
      path?: string;
    } | null
  ) => void;
  onToggleLove?: (
    track: { id: string; name: string; artist: string; album: string; path?: string } | null
  ) => void;
  onSuggestTrackLess?: (
    track: { id: string; name: string; artist: string; album: string; path?: string } | null
  ) => void;
  volume: number;
  onVolumeChange: (volume: number) => void;
  onSeek: (time: number) => void;
  isShuffled: boolean;
  onToggleShuffle: () => void;
  repeatMode: 'off' | 'one' | 'all';
  onToggleRepeat: () => void;
  isAutoplayEnabled: boolean;
  onToggleAutoplay: () => void;
  visualizerAnalyser: AnalyserNode | null;
  visualizerStyle: VisualizerStyle;
  showVisualizer: boolean;
  showArtistImageBackground: boolean;
  showLyrics: boolean;
  showSyncedLyricsOnPlayBar: boolean;
  syncLyricsDisplay: boolean;
  playQueue: Track[];
  playQueueIndex: number;
  onQueueSelect: (index: number) => void;
  onClearQueue: () => void;
  onAddSongsToQueue: () => void;
  onQueueTracks: (tracks: Track[], playNext: boolean) => void;
  onQueueReorder?: (fromIndex: number, toIndex: number) => void;
  onShareTrack?: (
    track: { id: string; name: string; artist: string; album: string; path?: string } | null
  ) => void;
  onCreateArtistPlaylist?: (
    track: { id: string; name: string; artist: string; album: string; path?: string } | null
  ) => void;
  onStartMusicMix?: (track: Track) => void;
  trackIsDesktopSynced?: boolean;
  isDesktopApp: boolean;
  androidPlayBarStyle: AndroidPlayBarStyle;
  desktopPlayBarStyle: DesktopPlayBarStyle;
  nowPlayingLayout: NowPlayingLayout;
  audioOutputDeviceId: string;
  onAudioOutputDeviceChange: (deviceId: string) => Promise<void>;
  playerWindowMode: PlayerWindowMode;
  lyricOffsetSteps: number;
  onLyricOffsetStepsChange: (steps: number) => void;
  onEnterMiniPlayer: () => void;
  onEnterFullscreenPlayer: () => void;
  onExitPlayerMode: () => void;
}

const DEFAULT_ALBUM_ART = (
  <span className='material-symbols-outlined' aria-hidden='true'>
    album
  </span>
);

const TrackImageCrossfade: React.FC<{
  src: string | null;
  alt: string;
  className?: string;
  fallback?: ReactNode;
}> = ({ src, alt, className = '', fallback }) => {
  const [images, setImages] = useState<{
    current: string | null;
    previous: { src: string | null } | null;
  }>({ current: src, previous: null });

  if (images.current !== src) {
    setImages({ current: src, previous: { src: images.current } });
  }

  useEffect(() => {
    if (!images.previous) return undefined;
    const previousImage = images.previous;
    const timeout = window.setTimeout(() => {
      setImages((current) =>
        current.current === src && current.previous === previousImage
          ? { ...current, previous: null }
          : current
      );
    }, 560);
    return () => window.clearTimeout(timeout);
  }, [images.previous, src]);

  return (
    <div className={`track-image-crossfade ${className}`}>
      {images.previous &&
        (images.previous.src ? (
          <img className='track-image-previous' src={images.previous.src} alt='' />
        ) : (
          fallback && <div className='track-image-previous track-image-fallback'>{fallback}</div>
        ))}
      {images.current && (
        <img className='track-image-current' src={images.current} alt={alt} key={images.current} />
      )}
      {!images.current && fallback && (
        <div className='track-image-current track-image-fallback'>{fallback}</div>
      )}
    </div>
  );
};

interface SyncedLyricCaptionProps {
  lineKey: string;
  text: string;
  lines: { time: number; text: string }[];
  currentIndex: number;
  onSeek: (time: number) => void;
  isVisible: boolean;
}

const SyncedLyricCaption = memo<SyncedLyricCaptionProps>(
  ({ lineKey, text, lines, currentIndex, onSeek, isVisible }) => {
    const viewportRef = useRef<HTMLDivElement>(null);
    const activeGroupRef = useRef<HTMLButtonElement>(null);
    const [displayedLine, setDisplayedLine] = useState({
      key: lineKey,
      text,
      phase: 'enter' as 'enter' | 'exit',
    });
    const lyricGroups = useMemo(() => {
      const groups: Array<{ key: string; time: number; lines: string[]; firstIndex: number }> = [];

      lines.forEach((line, index) => {
        const currentGroup = groups[groups.length - 1];
        if (currentGroup && Math.abs(currentGroup.time - line.time) < 0.001) {
          currentGroup.lines.push(line.text);
          return;
        }
        groups.push({
          key: `${line.time}:${line.text}`,
          time: line.time,
          lines: [line.text],
          firstIndex: index,
        });
      });

      return groups;
    }, [lines]);
    let low = 0;
    let high = lyricGroups.length - 1;
    let currentGroupIndex = 0;
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      if (lyricGroups[middle].firstIndex <= currentIndex) {
        currentGroupIndex = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }

    useEffect(() => {
      const viewport = viewportRef.current;
      const activeGroup = activeGroupRef.current;
      if (!viewport || !activeGroup) return;

      const viewportBounds = viewport.getBoundingClientRect();
      const activeBounds = activeGroup.getBoundingClientRect();
      const nextScrollTop =
        viewport.scrollTop +
        activeBounds.top -
        viewportBounds.top -
        (viewport.clientHeight - activeBounds.height) / 2;
      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      viewport.scrollTo({
        top: Math.max(0, nextScrollTop),
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    }, [currentGroupIndex, lyricGroups]);

    useEffect(() => {
      if (lineKey === displayedLine.key) return undefined;

      let timeout: number | undefined;
      const frame = window.requestAnimationFrame(() => {
        setDisplayedLine((current) => ({ ...current, phase: 'exit' }));
        timeout = window.setTimeout(() => {
          setDisplayedLine({ key: lineKey, text, phase: 'enter' });
        }, 110);
      });

      return () => {
        window.cancelAnimationFrame(frame);
        if (timeout !== undefined) window.clearTimeout(timeout);
      };
    }, [displayedLine.key, lineKey, text]);

    if (!text) return null;

    return (
      <div
        className={`synced-lyric-caption ${isVisible ? 'is-visible' : 'is-hidden'}`}
        aria-label='Current synchronized lyric'
        aria-hidden={!isVisible}
      >
        <span
          className={`synced-lyric-caption-line synced-lyric-caption-current ${displayedLine.phase}`}
          dir='auto'
          aria-live='off'
        >
          {displayedLine.text}
        </span>
        <div
          className='synced-lyric-viewport'
          ref={viewportRef}
          role='region'
          aria-label='Synchronized lyrics. Select a line to seek to its timestamp.'
        >
          <div className='synced-lyric-stack'>
            {lyricGroups.map((group, groupIndex) => {
              const isActive = groupIndex === currentGroupIndex;
              const positionClass = isActive
                ? 'active'
                : groupIndex < currentGroupIndex
                  ? 'past'
                  : 'upcoming';

              return (
                <button
                  type='button'
                  className={`synced-lyric-group ${positionClass}`}
                  key={group.key}
                  dir='auto'
                  aria-current={isActive ? 'true' : undefined}
                  tabIndex={isVisible ? 0 : -1}
                  ref={isActive ? activeGroupRef : null}
                  onClick={() => onSeek(group.time)}
                >
                  {group.lines.map((lyricLine, lyricIndex) => (
                    <span className='synced-lyric-group-line' key={`${group.key}-${lyricIndex}`}>
                      {lyricLine}
                    </span>
                  ))}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }
);

const MiniSyncedLyrics = memo<{ text: string }>(({ text }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const lyricLines = useMemo(
    () =>
      text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    [text]
  );

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    let frame = 0;
    const fitText = () => {
      frame = 0;
      const availableWidth = container.clientWidth;
      const availableHeight = container.clientHeight;
      if (!availableWidth || !availableHeight) return;

      let minimumSize = 6;
      let maximumSize = 32;
      let fittedSize = minimumSize;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const candidate = (minimumSize + maximumSize) / 2;
        container.style.setProperty('--mini-lyric-font-size', `${candidate}px`);
        if (
          container.scrollWidth <= availableWidth + 1 &&
          container.scrollHeight <= availableHeight + 1
        ) {
          fittedSize = candidate;
          minimumSize = candidate;
        } else {
          maximumSize = candidate;
        }
      }
      container.style.setProperty('--mini-lyric-font-size', `${fittedSize}px`);
    };

    const scheduleFitText = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(fitText);
    };

    scheduleFitText();
    const observer = new ResizeObserver(scheduleFitText);
    observer.observe(container);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [text]);

  return (
    <div
      className='mini-synced-lyrics'
      ref={containerRef}
      role='status'
      aria-label='Current synchronized lyrics'
      aria-live='polite'
      aria-atomic='true'
    >
      <div className='mini-synced-lyrics-lines' key={text}>
        {lyricLines.map((line, index) => (
          <span dir='auto' key={`${index}:${line}`}>
            {line}
          </span>
        ))}
      </div>
    </div>
  );
});

const PlayerModeMarquee: React.FC<{
  text: string;
  className: string;
  isHeading?: boolean;
  onDoubleClick?: () => void;
}> = ({ text, className, isHeading = false, onDoubleClick }) => {
  const elementRef = useRef<HTMLDivElement>(null);
  const isOverflowingRef = useRef(false);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return undefined;
    let updateFrame = 0;
    const updateOverflow = () => {
      updateFrame = 0;
      const textContent = element.firstElementChild;
      if (!(textContent instanceof HTMLElement)) return;
      const nextIsOverflowing = textContent.getBoundingClientRect().width > element.clientWidth + 1;
      if (nextIsOverflowing === isOverflowingRef.current) return;
      isOverflowingRef.current = nextIsOverflowing;
      setIsOverflowing(nextIsOverflowing);
    };
    const scheduleOverflowUpdate = () => {
      if (updateFrame) return;
      updateFrame = window.requestAnimationFrame(updateOverflow);
    };
    scheduleOverflowUpdate();
    const observer = new ResizeObserver(scheduleOverflowUpdate);
    observer.observe(element);
    return () => {
      window.cancelAnimationFrame(updateFrame);
      observer.disconnect();
    };
  }, [text]);

  return (
    <div
      ref={elementRef}
      className={`player-mode-marquee ${className} ${isOverflowing ? 'is-overflowing' : ''}`}
      role={isHeading ? 'heading' : undefined}
      aria-level={isHeading ? 2 : undefined}
      title={text}
      onDoubleClick={onDoubleClick}
    >
      <span>{text}</span>
      {isOverflowing && <span aria-hidden='true'>{text}</span>}
    </div>
  );
};

const PlayBar: React.FC<PlayBarProps> = ({
  isAndroidApp: androidApp,
  track,
  activeAudio,
  isPlaying,
  isLoved = false,
  onPlayPause,
  onPrevious,
  onNext,
  onDeleteTrackFromLibrary,
  onAddTrackToPlaylist,
  playlists = [],
  onShowAlbum,
  onShowArtist,
  onToggleLove,
  onSuggestTrackLess,
  volume,
  onVolumeChange,
  onSeek,
  isShuffled = false,
  onToggleShuffle,
  repeatMode = 'off',
  onToggleRepeat,
  isAutoplayEnabled,
  onToggleAutoplay,
  visualizerAnalyser,
  visualizerStyle,
  showVisualizer,
  showArtistImageBackground,
  showLyrics: lyricsEnabled,
  showSyncedLyricsOnPlayBar,
  syncLyricsDisplay,
  playQueue,
  playQueueIndex,
  onQueueSelect,
  onClearQueue,
  onAddSongsToQueue,
  onQueueTracks,
  onQueueReorder,
  onShareTrack,
  onCreateArtistPlaylist,
  onStartMusicMix,
  trackIsDesktopSynced = false,
  isDesktopApp,
  androidPlayBarStyle,
  desktopPlayBarStyle,
  nowPlayingLayout,
  audioOutputDeviceId,
  onAudioOutputDeviceChange,
  playerWindowMode,
  lyricOffsetSteps,
  onLyricOffsetStepsChange,
  onEnterMiniPlayer,
  onEnterFullscreenPlayer,
  onExitPlayerMode,
}) => {
  const primaryArtist = getArtistGroupNames(track?.artist ?? '', track?.albumArtist)[0] ?? '';
  const { imageUrl: trackArtworkUrl } = useAndroidAlbumArtwork(track, true);
  const compactAndroidLayoutQuery = '(max-width: 820px)';
  const [useCompactAndroidLayout, setUseCompactAndroidLayout] = useState(
    () => androidApp && window.matchMedia(compactAndroidLayoutQuery).matches
  );
  const [isAndroidWideViewport, setIsAndroidWideViewport] = useState(
    () => androidApp && window.matchMedia(ANDROID_FLOATING_PLAYBAR_QUERY).matches
  );
  const useAndroidLayout = androidApp;
  useEffect(() => {
    if (!androidApp) return undefined;
    const query = window.matchMedia(compactAndroidLayoutQuery);
    const update = () => setUseCompactAndroidLayout(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [androidApp]);
  useEffect(() => {
    if (!androidApp) return undefined;
    const query = window.matchMedia(ANDROID_FLOATING_PLAYBAR_QUERY);
    const update = (event: MediaQueryListEvent) => setIsAndroidWideViewport(event.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [androidApp]);
  const useAndroidFloatingLayout =
    androidApp && androidPlayBarStyle === 'floating' && isAndroidWideViewport;
  const { imageUrl: artistBackgroundImage } = useArtistImage(primaryArtist, {
    enabled: showArtistImageBackground || playerWindowMode !== 'normal',
    allowDownload: showArtistImageBackground,
  });
  const currentTrackId = track?.id;
  const artistArtworkDelayCycle = useMemo(
    () => ({ trackId: currentTrackId, enabled: showArtistImageBackground }),
    [currentTrackId, showArtistImageBackground]
  );
  const [artistArtworkDelayPassedCycle, setArtistArtworkDelayPassedCycle] = useState<
    typeof artistArtworkDelayCycle | null
  >(null);
  useEffect(() => {
    if (!artistArtworkDelayCycle.enabled || !artistArtworkDelayCycle.trackId) return undefined;
    const timeout = window.setTimeout(() => {
      setArtistArtworkDelayPassedCycle(artistArtworkDelayCycle);
    }, 3000);
    return () => window.clearTimeout(timeout);
  }, [artistArtworkDelayCycle]);
  const artistArtworkDelayElapsed =
    !showArtistImageBackground ||
    (Boolean(currentTrackId) && artistArtworkDelayPassedCycle === artistArtworkDelayCycle);
  const visibleArtistBackgroundImage = artistArtworkDelayElapsed ? artistBackgroundImage : null;
  const fullArtworkUrl =
    showArtistImageBackground && visibleArtistBackgroundImage
      ? visibleArtistBackgroundImage
      : trackArtworkUrl;
  const desktopFullArtEnabled = Boolean(
    isDesktopApp && !androidApp && playerWindowMode === 'normal' && nowPlayingLayout === 'full-art'
  );
  const desktopTheatreEnabled = Boolean(
    isDesktopApp && !androidApp && playerWindowMode === 'normal' && nowPlayingLayout === 'theatre'
  );
  const desktopArtworkLayoutEnabled = desktopFullArtEnabled || desktopTheatreEnabled;
  const androidTheatreEnabled = Boolean(
    androidApp && playerWindowMode === 'normal' && nowPlayingLayout === 'theatre'
  );
  const usePreferredArtworkBackground = Boolean(
    desktopArtworkLayoutEnabled ||
    (androidApp &&
      playerWindowMode === 'normal' &&
      (nowPlayingLayout === 'full-art' || nowPlayingLayout === 'theatre'))
  );
  const nowPlayingArtworkUrl =
    playerWindowMode !== 'normal'
      ? visibleArtistBackgroundImage || trackArtworkUrl || null
      : visibleArtistBackgroundImage ||
        (useCompactAndroidLayout ||
        (androidApp && (nowPlayingLayout === 'full-art' || nowPlayingLayout === 'theatre')) ||
        desktopArtworkLayoutEnabled
          ? ((usePreferredArtworkBackground ? fullArtworkUrl : trackArtworkUrl) ?? null)
          : null);
  const useFloatingDesktopPlayBar = Boolean(
    isDesktopApp && !androidApp && desktopPlayBarStyle === 'floating'
  );
  const useDesktopAlbumArtOnlyOpen = Boolean(isDesktopApp && !androidApp);
  const canOpenNowPlayingFromAlbumArt = androidApp || useDesktopAlbumArtOnlyOpen;
  const [state, setState] = useState<'collapsed' | 'expanded'>('collapsed');
  const [desktopFloatingTransition, setDesktopFloatingTransition] = useState<
    | 'idle'
    | 'opening-out'
    | 'opening-expand'
    | 'opening-in'
    | 'closing-out'
    | 'closing-shrink'
    | 'closing-in'
  >('idle');
  const floatingTransitionTimeoutRef = useRef<number | null>(null);
  const floatingTransitionFrameRef = useRef<number | null>(null);
  const [height, setHeight] = useState(COLLAPSED_HEIGHT);
  const [isDragging, setIsDragging] = useState(false);
  const [isDragTracking, setIsDragTracking] = useState(false);
  const [showVolumeSlider, setShowVolumeSlider] = useState(false);
  const [miniLyricsVisibility, setMiniLyricsVisibility] = useState<{
    trackId: string | null;
    visible: boolean;
  }>({ trackId: null, visible: false });
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);
  const [showTrackMenu, setShowTrackMenu] = useState(false);
  const [isTrackMenuMounted, setIsTrackMenuMounted] = useState(false);
  const [showPlaylistSubmenu, setShowPlaylistSubmenu] = useState(false);
  const [confirmTrackDeletion, setConfirmTrackDeletion] = useState<Track | null>(null);
  const [trackMenuPosition, setTrackMenuPosition] = useState<{ top: number; left: number } | null>(
    null
  );
  const [playlistSubmenuSide, setPlaylistSubmenuSide] = useState<'left' | 'right'>('right');
  const [lyricsVisibility, setLyricsVisibility] = useState<{
    trackId: string | null;
    visible: boolean;
  }>({ trackId: null, visible: false });
  const [showPlayQueue, setShowPlayQueue] = useState(false);
  const [queueDragIndex, setQueueDragIndex] = useState<number | null>(null);
  const [queueDragOverIndex, setQueueDragOverIndex] = useState<number | null>(null);
  const [queueDragItemHeight, setQueueDragItemHeight] = useState<number | null>(null);
  const [queueDragTrack, setQueueDragTrack] = useState<Track | null>(null);
  const [queueDragPosition, setQueueDragPosition] = useState<{
    left: number;
    top: number;
    width: number;
  } | null>(null);
  const queueDragRef = useRef<{
    pointerId: number;
    startIndex: number;
    lastIndex: number;
    startY: number;
    itemHeight: number;
    grabOffsetX: number;
    grabOffsetY: number;
    width: number;
  } | null>(null);
  const queueLongPressRef = useRef<number | null>(null);
  const queueLongPressPointerRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const suppressQueueClickRef = useRef(false);
  const [isMiniDockVisible, setIsMiniDockVisible] = useState(true);
  const [celebratingFavoriteTrackId, setCelebratingFavoriteTrackId] = useState<string | null>(null);
  const [playBarWidth, setPlayBarWidth] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  const [plainLyricsFontStep, setPlainLyricsFontStep] = useState(0);
  const [desktopLyricsAlignment, setDesktopLyricsAlignment] = useState<'left' | 'center' | 'right'>(
    'center'
  );
  const [syncedLyricsMode, setSyncedLyricsMode] = useState<{
    trackId: string | null;
    visible: boolean;
  }>({ trackId: null, visible: true });
  const [playbackPosition, setPlaybackPosition] = useState({ currentTime: 0, duration: 0 });
  const [showRemainingTime, setShowRemainingTime] = useState(false);
  const seekbarFillRefs = useRef<Array<HTMLDivElement | null>>([]);
  const seekbarInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const progressDragPointerRef = useRef<number | null>(null);
  const miniPlayerRef = useRef<HTMLDivElement>(null);
  const trackMenuRef = useRef<HTMLDivElement>(null);
  const trackMenuToggleRef = useRef<HTMLButtonElement>(null);
  const trackMenuPopoverRef = useRef<HTMLDivElement>(null);
  const trackMenuCloseTimeoutRef = useRef<number | null>(null);
  const favoriteCelebrationTimeoutRef = useRef<number | null>(null);
  const lastNonZeroVolumeRef = useRef(volume > 0 ? volume : 0.5);
  const trackDeletionBackdropRef = useRef<HTMLDivElement>(null);
  const deleteConfirmationCancelRef = useRef<HTMLButtonElement>(null);
  const currentTime = playbackPosition.currentTime;
  const duration = playbackPosition.duration || track?.duration || 0;
  const handleAndroidVolumeChange = (nextVolume: number) => {
    if (nextVolume > 0) lastNonZeroVolumeRef.current = nextVolume;
    onVolumeChange(nextVolume);
  };
  const handleAndroidMuteToggle = () => {
    if (volume > 0) {
      lastNonZeroVolumeRef.current = volume;
      onVolumeChange(0);
    } else {
      onVolumeChange(lastNonZeroVolumeRef.current);
    }
  };
  const lyricsPlaybackTime = Math.max(0, currentTime - lyricOffsetSteps * 0.1);
  const playBarRef = useRef<HTMLDivElement>(null);
  useArtworkContrastTargets(playBarRef, nowPlayingArtworkUrl ?? trackArtworkUrl ?? null);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartHeightRef = useRef(COLLAPSED_HEIGHT);
  const currentHeightRef = useRef(COLLAPSED_HEIGHT);
  const dragFrameRef = useRef<number | null>(null);
  const didDragRef = useRef(false);
  const dragVelocityRef = useRef(0);
  const lastDragSampleRef = useRef<{ y: number; t: number } | null>(null);
  const commitDurationClearRef = useRef<number | null>(null);
  const visualizerLocationRef = useRef<string | null>(null);
  const visualizerRelocationFrameRef = useRef<number | null>(null);
  const [isVisualizerRelocating, setIsVisualizerRelocating] = useState(false);
  const [commitDuration, setCommitDuration] = useState<number | null>(null);

  useEffect(
    () => () => {
      if (favoriteCelebrationTimeoutRef.current !== null) {
        window.clearTimeout(favoriteCelebrationTimeoutRef.current);
      }
      if (commitDurationClearRef.current !== null) {
        window.clearTimeout(commitDurationClearRef.current);
      }
    },
    []
  );

  const parsedTrackLyrics = useMemo(() => parseLyricsText(track?.lyrics ?? ''), [track?.lyrics]);
  const plainLyrics =
    parsedTrackLyrics.syncedLyrics.length > 0 ? parsedTrackLyrics.lyrics : (track?.lyrics ?? '');
  const syncedLyrics = track?.syncedLyrics?.length
    ? track.syncedLyrics
    : parsedTrackLyrics.syncedLyrics;
  const hasSyncedLyrics = syncedLyrics.length > 0;
  const canToggleLyrics = Boolean(plainLyrics.trim() || hasSyncedLyrics);
  const showLyrics = Boolean(
    lyricsEnabled &&
    canToggleLyrics &&
    lyricsVisibility.trackId === track?.id &&
    lyricsVisibility.visible
  );
  const showSyncedLyrics =
    syncedLyricsMode.trackId === track?.id ? syncedLyricsMode.visible : hasSyncedLyrics;
  const showMiniSyncedLyrics = syncLyricsDisplay
    ? showLyrics
    : miniLyricsVisibility.trackId === track?.id && miniLyricsVisibility.visible;
  const queueIndexEntries = useMemo(
    () =>
      buildAlphaNumericIndex(
        playQueue,
        (queuedTrack) => queuedTrack.name,
        (_queuedTrack, index) => `play-queue-row-${index}`
      ),
    [playQueue]
  );
  const showSyncedLyricCaption = Boolean(
    lyricsEnabled && showLyrics && showSyncedLyrics && hasSyncedLyrics
  );
  const showPlainLyricsPanel = Boolean(
    lyricsEnabled && showLyrics && plainLyrics.trim() && (!hasSyncedLyrics || !showSyncedLyrics)
  );
  const isPlainLyricsVisible = showPlainLyricsPanel && !showPlayQueue;
  const isMiniSyncedLyricsVisible = Boolean(
    lyricsEnabled &&
    hasSyncedLyrics &&
    showSyncedLyrics &&
    (androidApp ? showLyrics : showSyncedLyricsOnPlayBar && showMiniSyncedLyrics)
  );
  const showMiniLyricsInline = isMiniSyncedLyricsVisible && !useFloatingDesktopPlayBar;
  const plainLyricsFontSize = `${0.95 + plainLyricsFontStep * 0.15}rem`;
  const visualizerLocation =
    showSyncedLyricCaption || showPlainLyricsPanel
      ? 'below-art'
      : hasSyncedLyrics
        ? 'default'
        : 'lyrics-slot';
  const updateLyricsVisibility = (visible: boolean) => {
    setLyricsVisibility({ trackId: track?.id ?? null, visible });
  };

  const setShowSyncedLyrics = (visible: boolean) => {
    setSyncedLyricsMode({ trackId: track?.id ?? null, visible });
  };

  const closeTrackMenu = useCallback(() => {
    setShowTrackMenu(false);
    setShowPlaylistSubmenu(false);
    if (trackMenuCloseTimeoutRef.current !== null) {
      window.clearTimeout(trackMenuCloseTimeoutRef.current);
    }
    trackMenuCloseTimeoutRef.current = window.setTimeout(() => {
      setIsTrackMenuMounted(false);
      trackMenuCloseTimeoutRef.current = null;
    }, 240);
  }, []);

  const toggleTrackMenu = useCallback(() => {
    if (showTrackMenu) {
      closeTrackMenu();
      return;
    }
    if (trackMenuCloseTimeoutRef.current !== null) {
      window.clearTimeout(trackMenuCloseTimeoutRef.current);
      trackMenuCloseTimeoutRef.current = null;
    }
    setIsTrackMenuMounted(true);
    setShowTrackMenu(true);
  }, [closeTrackMenu, showTrackMenu]);

  const openPlaylistSubmenu = () => {
    const menuRect = trackMenuPopoverRef.current?.getBoundingClientRect();
    if (menuRect) {
      const availableRight = window.innerWidth - menuRect.right;
      const availableLeft = menuRect.left;
      setPlaylistSubmenuSide(
        availableRight >= 300 || availableRight >= availableLeft ? 'right' : 'left'
      );
    }
    setShowPlaylistSubmenu(true);
  };

  useEffect(() => {
    if (!showTrackMenu) return undefined;

    const handleMenuClick = (event: MouseEvent) => {
      if (!(event.target instanceof Node)) return;
      const clickedInsideMenu =
        trackMenuRef.current?.contains(event.target) ||
        trackMenuToggleRef.current?.contains(event.target) ||
        trackMenuPopoverRef.current?.contains(event.target);
      if (!clickedInsideMenu) {
        closeTrackMenu();
      }
    };
    const handleMenuKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeTrackMenu();
    };

    document.addEventListener('click', handleMenuClick);
    document.addEventListener('keydown', handleMenuKeyDown);
    return () => {
      document.removeEventListener('click', handleMenuClick);
      document.removeEventListener('keydown', handleMenuKeyDown);
    };
  }, [closeTrackMenu, showTrackMenu]);

  useEffect(
    () => () => {
      if (trackMenuCloseTimeoutRef.current !== null) {
        window.clearTimeout(trackMenuCloseTimeoutRef.current);
      }
    },
    []
  );

  useEffect(() => {
    if (!confirmTrackDeletion) return undefined;
    deleteConfirmationCancelRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setConfirmTrackDeletion(null);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [confirmTrackDeletion]);

  useLayoutEffect(() => {
    if (!isTrackMenuMounted || !showTrackMenu) return undefined;

    const updateMenuPosition = () => {
      const wrapper = trackMenuRef.current;
      const toggle = trackMenuToggleRef.current;
      const menu = trackMenuPopoverRef.current;
      if (!wrapper || !toggle || !menu) return;

      const wrapperRect = wrapper.getBoundingClientRect();
      const toggleRect = toggle.getBoundingClientRect();
      const menuWidth = menu.offsetWidth;
      const menuHeight = Math.min(menu.offsetHeight, window.innerHeight - 24);
      const spaceBelow = window.innerHeight - toggleRect.bottom;
      const spaceAbove = toggleRect.top;
      const placeAbove = spaceBelow < menuHeight + 16 && spaceAbove > spaceBelow;
      const viewportLeft = Math.min(
        Math.max(12, toggleRect.right - menuWidth),
        Math.max(12, window.innerWidth - menuWidth - 12)
      );
      const viewportTop = placeAbove
        ? Math.max(12, toggleRect.top - menuHeight - 8)
        : Math.min(toggleRect.bottom + 8, window.innerHeight - menuHeight - 12);

      setTrackMenuPosition({
        left: viewportLeft - wrapperRect.left,
        top: viewportTop - wrapperRect.top,
      });
    };

    const frame = window.requestAnimationFrame(updateMenuPosition);
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [isTrackMenuMounted, showTrackMenu, showPlaylistSubmenu]);
  const clearFloatingTransitionTimeout = useCallback(() => {
    if (floatingTransitionTimeoutRef.current !== null) {
      window.clearTimeout(floatingTransitionTimeoutRef.current);
      floatingTransitionTimeoutRef.current = null;
    }
    if (floatingTransitionFrameRef.current !== null) {
      window.cancelAnimationFrame(floatingTransitionFrameRef.current);
      floatingTransitionFrameRef.current = null;
    }
  }, []);

  const startFloatingTransitionPhase = useCallback(
    (phase: 'opening-in' | 'closing-in', duration: number) => {
      floatingTransitionFrameRef.current = window.requestAnimationFrame(() => {
        floatingTransitionFrameRef.current = window.requestAnimationFrame(() => {
          floatingTransitionFrameRef.current = null;
          setDesktopFloatingTransition(phase);
          floatingTransitionTimeoutRef.current = window.setTimeout(() => {
            floatingTransitionTimeoutRef.current = null;
            setDesktopFloatingTransition('idle');
          }, duration);
        });
      });
    },
    []
  );

  const handleExpand = useCallback(() => {
    if (!useFloatingDesktopPlayBar) {
      setState('expanded');
      return;
    }
    if (desktopFloatingTransition !== 'idle' || state !== 'collapsed') return;

    clearFloatingTransitionTimeout();
    setDesktopFloatingTransition('opening-out');
    const exitDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 0
      : FLOATING_TRANSITION_EXIT_MS;
    floatingTransitionTimeoutRef.current = window.setTimeout(() => {
      floatingTransitionTimeoutRef.current = null;
      currentHeightRef.current = getExpandedHeight();
      setHeight(currentHeightRef.current);
      setState('expanded');
      setDesktopFloatingTransition('opening-expand');
      const enterDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 0
        : FLOATING_TRANSITION_ENTER_MS;
      startFloatingTransitionPhase('opening-in', enterDuration);
    }, exitDuration);
  }, [
    clearFloatingTransitionTimeout,
    desktopFloatingTransition,
    startFloatingTransitionPhase,
    state,
    useFloatingDesktopPlayBar,
  ]);

  const handleCollapse = useCallback(() => {
    currentHeightRef.current = getExpandedHeight();
    setIsDragging(false);
    if (
      useFloatingDesktopPlayBar &&
      state === 'expanded' &&
      (desktopFloatingTransition === 'idle' || desktopFloatingTransition === 'opening-in')
    ) {
      clearFloatingTransitionTimeout();
      setDesktopFloatingTransition('closing-out');
      const exitDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 0
        : FLOATING_TRANSITION_EXIT_MS;
      floatingTransitionTimeoutRef.current = window.setTimeout(() => {
        floatingTransitionTimeoutRef.current = null;
        setState('collapsed');
        setDesktopFloatingTransition('closing-shrink');
        const returnDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 0
          : FLOATING_TRANSITION_RETURN_MS;
        startFloatingTransitionPhase('closing-in', returnDuration);
      }, exitDuration);
      return;
    }
    clearFloatingTransitionTimeout();
    setDesktopFloatingTransition('idle');
    setState('collapsed');
  }, [
    clearFloatingTransitionTimeout,
    desktopFloatingTransition,
    startFloatingTransitionPhase,
    state,
    useFloatingDesktopPlayBar,
  ]);

  useEffect(
    () => () => {
      clearFloatingTransitionTimeout();
    },
    [clearFloatingTransitionTimeout]
  );

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-now-playing-open', String(state === 'expanded'));
    window.dispatchEvent(new Event('luna-now-playing-state-change'));
    return () => {
      root.removeAttribute('data-now-playing-open');
      window.dispatchEvent(new Event('luna-now-playing-state-change'));
    };
  }, [state]);

  useEffect(() => {
    const activeTrackId = track?.id;
    const openNowPlaying = () => handleExpand();
    const toggleLyrics = () => {
      if (!lyricsEnabled || !canToggleLyrics || !activeTrackId) return;
      setLyricsVisibility({ trackId: activeTrackId, visible: !showLyrics });
    };

    window.addEventListener('luna-open-now-playing', openNowPlaying);
    window.addEventListener('luna-toggle-lyrics', toggleLyrics);
    return () => {
      window.removeEventListener('luna-open-now-playing', openNowPlaying);
      window.removeEventListener('luna-toggle-lyrics', toggleLyrics);
    };
  }, [canToggleLyrics, handleExpand, lyricsEnabled, showLyrics, track?.id]);

  useEffect(() => {
    if (playerWindowMode !== 'mini' || !isPlaying) return undefined;

    let hideTimeout = 0;
    let revealFrame = 0;
    const revealDock = () => {
      setIsMiniDockVisible(true);
      window.clearTimeout(hideTimeout);
      hideTimeout = window.setTimeout(() => setIsMiniDockVisible(false), 3000);
    };
    const activityEvents: Array<keyof WindowEventMap> = [
      'pointermove',
      'pointerdown',
      'keydown',
      'wheel',
      'touchstart',
    ];
    activityEvents.forEach((eventName) => window.addEventListener(eventName, revealDock));
    document.addEventListener('focusin', revealDock);
    revealFrame = window.requestAnimationFrame(revealDock);

    return () => {
      window.cancelAnimationFrame(revealFrame);
      window.clearTimeout(hideTimeout);
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, revealDock));
      document.removeEventListener('focusin', revealDock);
    };
  }, [isPlaying, playerWindowMode]);

  useEffect(() => {
    const collapseNowPlaying = () => {
      if (state === 'expanded') handleCollapse();
    };
    window.addEventListener('luna-android-collapse-now-playing', collapseNowPlaying);
    window.addEventListener('luna-collapse-now-playing', collapseNowPlaying);
    return () => {
      window.removeEventListener('luna-android-collapse-now-playing', collapseNowPlaying);
      window.removeEventListener('luna-collapse-now-playing', collapseNowPlaying);
    };
  }, [handleCollapse, state]);

  useEffect(() => {
    window.addEventListener('luna-track-changed', closeTrackMenu);
    return () => window.removeEventListener('luna-track-changed', closeTrackMenu);
  }, [closeTrackMenu]);

  useEffect(() => {
    const syncPlaybackPosition = () => {
      setPlaybackPosition({
        currentTime: activeAudio?.currentTime ?? 0,
        duration:
          activeAudio && Number.isFinite(activeAudio.duration)
            ? activeAudio.duration
            : (track?.duration ?? 0),
      });
    };
    const initialSyncFrame = window.requestAnimationFrame(syncPlaybackPosition);
    if (!activeAudio) {
      return () => window.cancelAnimationFrame(initialSyncFrame);
    }
    activeAudio.addEventListener('timeupdate', syncPlaybackPosition);
    activeAudio.addEventListener('durationchange', syncPlaybackPosition);
    activeAudio.addEventListener('loadedmetadata', syncPlaybackPosition);
    activeAudio.addEventListener('seeking', syncPlaybackPosition);
    activeAudio.addEventListener('seeked', syncPlaybackPosition);
    activeAudio.addEventListener('emptied', syncPlaybackPosition);

    return () => {
      window.cancelAnimationFrame(initialSyncFrame);
      activeAudio.removeEventListener('timeupdate', syncPlaybackPosition);
      activeAudio.removeEventListener('durationchange', syncPlaybackPosition);
      activeAudio.removeEventListener('loadedmetadata', syncPlaybackPosition);
      activeAudio.removeEventListener('seeking', syncPlaybackPosition);
      activeAudio.removeEventListener('seeked', syncPlaybackPosition);
      activeAudio.removeEventListener('emptied', syncPlaybackPosition);
    };
  }, [activeAudio, track?.duration, track?.id]);

  useEffect(() => {
    if (!activeAudio) return undefined;
    let frame = 0;
    const updateProgressFills = () => {
      const actualDuration =
        Number.isFinite(activeAudio.duration) && activeAudio.duration > 0
          ? activeAudio.duration
          : duration;
      const progress =
        actualDuration > 0
          ? `${(Math.min(activeAudio.currentTime, actualDuration) / actualDuration) * 100}%`
          : '0%';
      seekbarFillRefs.current.forEach((fill) => {
        if (fill) fill.style.width = progress;
      });
      const playbackTime = Math.min(activeAudio.currentTime, actualDuration);
      seekbarInputRefs.current.forEach((input) => {
        if (input) input.value = String(playbackTime);
      });
      if (isPlaying && !activeAudio.paused && !activeAudio.ended) {
        frame = window.requestAnimationFrame(updateProgressFills);
      }
    };

    updateProgressFills();
    return () => window.cancelAnimationFrame(frame);
  }, [activeAudio, duration, isPlaying, track?.id]);

  const seekTo = (time: number) => {
    onSeek(time);
    setPlaybackPosition((position) => ({
      ...position,
      currentTime: Math.max(0, Math.min(duration, time)),
    }));
  };

  const seekToPointerPosition = (element: HTMLDivElement, clientX: number) => {
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || duration <= 0) return;

    const progress = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    seekTo(progress * duration);
  };

  const finishProgressDrag = (pointerId: number) => {
    if (progressDragPointerRef.current === pointerId) {
      progressDragPointerRef.current = null;
    }
  };

  useLayoutEffect(() => {
    if (visualizerLocationRef.current === null) {
      visualizerLocationRef.current = visualizerLocation;
      return;
    }
    if (visualizerLocationRef.current === visualizerLocation) return;

    visualizerLocationRef.current = visualizerLocation;
    setIsVisualizerRelocating(true);
    if (visualizerRelocationFrameRef.current !== null) {
      window.cancelAnimationFrame(visualizerRelocationFrameRef.current);
    }
    visualizerRelocationFrameRef.current = window.requestAnimationFrame(() => {
      setIsVisualizerRelocating(false);
      visualizerRelocationFrameRef.current = null;
    });
  }, [visualizerLocation]);

  useEffect(
    () => () => {
      if (visualizerRelocationFrameRef.current !== null) {
        window.cancelAnimationFrame(visualizerRelocationFrameRef.current);
      }
    },
    []
  );

  const currentSyncedLyricIndex = useMemo(() => {
    const lines = syncedLyrics;
    if (!lines?.length) return 0;
    let low = 0;
    let high = lines.length - 1;
    let currentIndex = 0;
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      if (lines[middle].time <= lyricsPlaybackTime) {
        currentIndex = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }

    const currentTimestamp = lines[currentIndex].time;
    while (currentIndex > 0 && Math.abs(lines[currentIndex - 1].time - currentTimestamp) < 0.001) {
      currentIndex -= 1;
    }
    return currentIndex;
  }, [lyricsPlaybackTime, syncedLyrics]);

  const currentSyncedLyric = syncedLyrics[currentSyncedLyricIndex];
  const currentSyncedLyricText = useMemo(() => {
    const lines = syncedLyrics;
    const currentLine = lines?.[currentSyncedLyricIndex];
    if (!currentLine || !lines) return '';

    const texts: string[] = [];
    for (let index = currentSyncedLyricIndex; index < lines.length; index += 1) {
      const line = lines[index];
      if (Math.abs(line.time - currentLine.time) >= 0.001) break;
      if (line.text) texts.push(line.text);
    }
    return texts.join('\n');
  }, [currentSyncedLyricIndex, syncedLyrics]);
  const showFloatingLyricsPopup = Boolean(
    useFloatingDesktopPlayBar &&
    state === 'collapsed' &&
    desktopFloatingTransition !== 'closing-shrink' &&
    !isDragging &&
    isMiniSyncedLyricsVisible &&
    currentSyncedLyricText.trim()
  );
  const currentSyncedLyricKey = `${currentSyncedLyric?.time ?? ''}:${currentSyncedLyricText}`;

  const visibleLyrics = () => {
    if (!track) return '';
    if (syncedLyrics.length > 0 && showSyncedLyrics) {
      const lyric = syncedLyrics[currentSyncedLyricIndex];
      if (lyric?.text) return lyric.text;
      return syncedLyrics[0]?.text || plainLyrics;
    }
    return plainLyrics;
  };

  useEffect(() => {
    const handleResize = () => {
      setViewportWidth(window.innerWidth);
      if (state !== 'expanded' || isDragging) return;
      const nextHeight = getExpandedHeight();
      currentHeightRef.current = nextHeight;
      setHeight(nextHeight);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isDragging, state]);

  useEffect(() => {
    if (!isDragTracking) return undefined;

    const handlePointerMove = (event: PointerEvent) => {
      if (dragStartYRef.current === null) return;
      const deltaY = dragStartYRef.current - event.clientY;
      if (!didDragRef.current) {
        if (Math.abs(deltaY) <= 4) return;
        didDragRef.current = true;
        setIsDragging(true);
      }
      const sampleTime = event.timeStamp;
      const previousSample = lastDragSampleRef.current;
      if (previousSample) {
        const elapsed = sampleTime - previousSample.t;
        if (elapsed > 0) {
          // Positive velocity = dragging upward = expanding (px per ms)
          const instantVelocity = (previousSample.y - event.clientY) / elapsed;
          dragVelocityRef.current = dragVelocityRef.current * 0.6 + instantVelocity * 0.4;
        }
      }
      lastDragSampleRef.current = { y: event.clientY, t: sampleTime };
      const nextHeight = Math.max(
        COLLAPSED_HEIGHT,
        Math.min(getExpandedHeight(), dragStartHeightRef.current + deltaY)
      );
      currentHeightRef.current = nextHeight;
      if (dragFrameRef.current === null) {
        dragFrameRef.current = window.requestAnimationFrame(() => {
          dragFrameRef.current = null;
          if (playBarRef.current) {
            playBarRef.current.style.height = `${currentHeightRef.current}px`;
            playBarRef.current.style.setProperty(
              '--expand-progress',
              String(getExpandProgress(currentHeightRef.current))
            );
          }
        });
      }
    };

    const handlePointerEnd = () => {
      if (dragStartYRef.current === null) return;
      const didDrag = didDragRef.current;
      dragStartYRef.current = null;
      lastDragSampleRef.current = null;
      setIsDragTracking(false);
      if (!didDrag) {
        dragVelocityRef.current = 0;
        return;
      }
      if (dragFrameRef.current !== null) {
        window.cancelAnimationFrame(dragFrameRef.current);
        dragFrameRef.current = null;
      }
      // Velocity-aware commit: a fast flick (>= 0.55 px/ms) decides the
      // direction regardless of how far the bar was dragged.
      const velocity = dragVelocityRef.current;
      dragVelocityRef.current = 0;
      const midpoint = (COLLAPSED_HEIGHT + getExpandedHeight()) / 2;
      const shouldExpand =
        Math.abs(velocity) >= 0.55 ? velocity > 0 : currentHeightRef.current > midpoint;
      const remainingDistance = shouldExpand
        ? getExpandedHeight() - currentHeightRef.current
        : currentHeightRef.current - COLLAPSED_HEIGHT;
      // Faster flicks (or short remaining distances) produce a snappier
      // commit animation: 420ms base down to ~180ms.
      const speedFactor = Math.min(1, Math.max(Math.abs(velocity), remainingDistance / 420) / 1.6);
      const nextCommitDuration = Math.round(420 - speedFactor * 240);
      if (commitDurationClearRef.current !== null) {
        window.clearTimeout(commitDurationClearRef.current);
      }
      setCommitDuration(nextCommitDuration);
      commitDurationClearRef.current = window.setTimeout(() => {
        commitDurationClearRef.current = null;
        setCommitDuration(null);
      }, nextCommitDuration + 60);
      if (!shouldExpand && useFloatingDesktopPlayBar && state === 'expanded') {
        handleCollapse();
      } else {
        setState(shouldExpand ? 'expanded' : 'collapsed');
      }
      setHeight(currentHeightRef.current);
      setIsDragging(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, [handleCollapse, isDragTracking, state, useFloatingDesktopPlayBar]);

  const handleDragStart = (event: React.PointerEvent<HTMLDivElement>) => {
    if (playerWindowMode !== 'normal') return;
    const target = event.target as HTMLElement;
    if (
      target.closest('button, input, select, textarea, a, .progress-bar, .lyrics-panel') ||
      (!androidApp && target.closest('.album-art-mini'))
    )
      return;
    if (state === 'collapsed' && isDesktopApp && !androidApp) return;
    // When the Now Playing screen is already open, only allow the
    // collapse drag to begin from the top region of the screen so that
    // interacting with lyrics, sliders or the artwork never drags it shut.
    if (state === 'expanded') {
      const barRect = playBarRef.current?.getBoundingClientRect();
      if (barRect) {
        const topZoneHeight = Math.max(48, Math.min(barRect.height * 0.16, 120));
        if (event.clientY - barRect.top > topZoneHeight && !target.closest('.drag-handle')) {
          return;
        }
      }
    }
    dragStartYRef.current = event.clientY;
    dragStartHeightRef.current = currentHeightRef.current;
    didDragRef.current = false;
    dragVelocityRef.current = 0;
    lastDragSampleRef.current = { y: event.clientY, t: event.timeStamp };
    setIsDragTracking(true);
  };

  const handleAlbumArtClick = () => {
    if (didDragRef.current) {
      didDragRef.current = false;
      if (!useDesktopAlbumArtOnlyOpen) return;
    }
    handleExpand();
  };

  const handleLyricsToggle = () => {
    if (lyricsEnabled && canToggleLyrics && track) {
      updateLyricsVisibility(!showLyrics);
    }
  };

  const handleAndroidLyricsCycle = () => {
    if (!lyricsEnabled || !canToggleLyrics || !track) return;

    if (!showLyrics) {
      if (hasSyncedLyrics) setShowSyncedLyrics(true);
      updateLyricsVisibility(true);
      return;
    }

    if (hasSyncedLyrics && plainLyrics.trim() && showSyncedLyrics) {
      setShowSyncedLyrics(false);
      return;
    }

    updateLyricsVisibility(false);
  };

  const handleMiniLyricsToggle = () => {
    const nextVisible = !isMiniSyncedLyricsVisible;
    if (syncLyricsDisplay) updateLyricsVisibility(nextVisible);
    else setMiniLyricsVisibility({ trackId: track?.id ?? null, visible: nextVisible });
    setShowVolumeSlider(false);
    setShowOptionsMenu(false);
  };

  useEffect(() => {
    if (!confirmTrackDeletion) return undefined;
    const handleBackdropPointerDown = (event: PointerEvent) => {
      if (event.target === trackDeletionBackdropRef.current) {
        setConfirmTrackDeletion(null);
      }
    };
    document.addEventListener('pointerdown', handleBackdropPointerDown);
    return () => document.removeEventListener('pointerdown', handleBackdropPointerDown);
  }, [confirmTrackDeletion]);

  useLayoutEffect(() => {
    const miniPlayer = miniPlayerRef.current;
    if (!miniPlayer) return undefined;

    const updatePlayBarWidth = () => {
      const nextWidth = miniPlayer.clientWidth;
      setPlayBarWidth((currentWidth) => (currentWidth === nextWidth ? currentWidth : nextWidth));
    };

    const initialMeasure = window.requestAnimationFrame(updatePlayBarWidth);
    const observer = new ResizeObserver(updatePlayBarWidth);
    observer.observe(miniPlayer);
    return () => {
      window.cancelAnimationFrame(initialMeasure);
      observer.disconnect();
    };
  }, []);

  const handleLyricsToggleFromArtwork = (event?: React.MouseEvent | React.PointerEvent) => {
    if (event) {
      event.stopPropagation();
    }
    handleLyricsToggle();
  };

  const isLongTrackTitle = (track?.name?.length ?? 0) > 28;
  const isCompactPlayBar = playBarWidth <= 768;
  const showInlineMiniPlayerControl = playBarWidth > 720;
  const showInlineFullscreenPlayerControl = playBarWidth > 640;
  const showInlineVolumeControl = playBarWidth > 560 && !useFloatingDesktopPlayBar;
  const showInlineLyricsControl = playBarWidth > 480;
  const hasOverflowControls =
    isCompactPlayBar ||
    (lyricsEnabled && showSyncedLyricsOnPlayBar && hasSyncedLyrics && !showInlineLyricsControl) ||
    !showInlineVolumeControl ||
    (isDesktopApp && (!showInlineMiniPlayerControl || !showInlineFullscreenPlayerControl));

  type TrackMenuAction =
    | 'delete'
    | 'playlist'
    | 'album'
    | 'artist'
    | 'love'
    | 'less'
    | 'queue'
    | 'next'
    | 'share'
    | 'artistPlaylist';

  const handleTrackMenuAction = (action: TrackMenuAction) => {
    if (!track) return;
    switch (action) {
      case 'delete':
        setConfirmTrackDeletion(track);
        closeTrackMenu();
        break;
      case 'playlist':
        onAddTrackToPlaylist?.(track);
        closeTrackMenu();
        break;
      case 'album':
        handleCollapse();
        onShowAlbum?.(track);
        closeTrackMenu();
        break;
      case 'artist':
        handleCollapse();
        onShowArtist?.(track);
        closeTrackMenu();
        break;
      case 'love':
        if (isLoved) {
          setCelebratingFavoriteTrackId(null);
          if (favoriteCelebrationTimeoutRef.current !== null) {
            window.clearTimeout(favoriteCelebrationTimeoutRef.current);
            favoriteCelebrationTimeoutRef.current = null;
          }
        } else if (onToggleLove) {
          setCelebratingFavoriteTrackId(track.id);
          if (favoriteCelebrationTimeoutRef.current !== null) {
            window.clearTimeout(favoriteCelebrationTimeoutRef.current);
          }
          favoriteCelebrationTimeoutRef.current = window.setTimeout(() => {
            setCelebratingFavoriteTrackId(null);
            favoriteCelebrationTimeoutRef.current = null;
          }, 3_000);
        }
        onToggleLove?.(track);
        closeTrackMenu();
        break;
      case 'less':
        onSuggestTrackLess?.(track);
        closeTrackMenu();
        break;
      case 'share':
        onShareTrack?.(track);
        closeTrackMenu();
        break;
      case 'artistPlaylist':
        onCreateArtistPlaylist?.(track);
        closeTrackMenu();
        break;
      case 'queue':
        onQueueTracks([track], false);
        closeTrackMenu();
        break;
      case 'next':
        onQueueTracks([track], true);
        closeTrackMenu();
        break;
      default:
        break;
    }
  };

  const allTrackMenuItems: Array<{ label: string; icon: string; action: TrackMenuAction }> = [
    {
      label: androidApp && trackIsDesktopSynced ? 'Remove download' : 'Delete from library',
      icon: androidApp && trackIsDesktopSynced ? 'cloud_off' : 'delete_forever',
      action: 'delete',
    },
    { label: 'Add to playlist', icon: 'playlist_add', action: 'playlist' },
    { label: 'Add to play queue', icon: 'queue_music', action: 'queue' },
    { label: 'Play next', icon: 'next_plan', action: 'next' },
    ...(androidApp
      ? ([
          { label: 'Share Song', icon: 'share', action: 'share' },
          { label: 'Create Playlist', icon: 'library_add', action: 'artistPlaylist' },
        ] as Array<{ label: string; icon: string; action: TrackMenuAction }>)
      : []),
    { label: primaryArtist || 'Unknown Artist', icon: 'person', action: 'artist' },
    { label: 'Show Album', icon: 'album', action: 'album' },
    {
      label: isLoved ? 'Remove from favorites' : 'Add to favorites',
      icon: isLoved ? 'favorite' : 'favorite_border',
      action: 'love',
    },
    { label: 'Suggest the track less', icon: 'thumb_down', action: 'less' },
  ];
  const trackMenuItems = allTrackMenuItems.filter(
    (item) =>
      !track?.streamingProvider ||
      item.action === 'queue' ||
      item.action === 'next' ||
      (item.action === 'artist' && Boolean(primaryArtist)) ||
      (item.action === 'album' && Boolean(track?.album?.trim()))
  );

  // Format time display
  const formatTime = (seconds: number): string => {
    if (!seconds || isNaN(seconds)) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const durationTimeLabel = showRemainingTime
    ? `-${formatTime(Math.max(0, duration - currentTime))}`
    : formatTime(duration);
  const durationTimeAction = showRemainingTime
    ? 'Show total track duration'
    : 'Show remaining track duration';

  // Calculate progress percentage
  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const volumeSliderStyle: React.CSSProperties & { '--volume-level': string } = {
    '--volume-level': `${volume * 100}%`,
  };

  // Handle shuffle toggle
  const handleShuffle = () => {
    onToggleShuffle?.();
  };

  // Handle repeat toggle
  const handleRepeat = () => {
    onToggleRepeat?.();
  };

  // Get repeat icon based on mode
  const getRepeatIcon = () => {
    switch (repeatMode) {
      case 'off':
        return 'repeat';
      case 'one':
        return 'repeat_one';
      case 'all':
        return 'repeat';
      default:
        return 'repeat';
    }
  };

  // ===== Play queue drag-to-reorder =====
  const ANP_QUEUE_ITEM_HEIGHT = 56;

  const cancelQueueLongPress = () => {
    if (queueLongPressRef.current !== null) {
      window.clearTimeout(queueLongPressRef.current);
      queueLongPressRef.current = null;
    }
    queueLongPressPointerRef.current = null;
  };

  useEffect(
    () => () => {
      if (queueLongPressRef.current !== null) {
        window.clearTimeout(queueLongPressRef.current);
      }
      queueLongPressPointerRef.current = null;
    },
    []
  );

  const beginQueueDrag = (
    index: number,
    pointerId: number,
    clientX: number,
    clientY: number,
    row: HTMLElement
  ) => {
    if (!onQueueReorder || (!useAndroidLayout && !isDesktopApp)) return;
    const queuedTrack = playQueue[index];
    if (!queuedTrack) return;
    cancelQueueLongPress();
    const rect = row.getBoundingClientRect();
    const rowGap = row.parentElement
      ? Number.parseFloat(window.getComputedStyle(row.parentElement).rowGap) || 0
      : 0;
    const itemHeight = rect.height + rowGap || ANP_QUEUE_ITEM_HEIGHT;
    queueDragRef.current = {
      pointerId,
      startIndex: index,
      lastIndex: index,
      startY: clientY,
      itemHeight,
      grabOffsetX: clientX - rect.left,
      grabOffsetY: clientY - rect.top,
      width: rect.width,
    };
    setQueueDragItemHeight(itemHeight);
    setQueueDragTrack(queuedTrack);
    setQueueDragPosition({ left: rect.left, top: rect.top, width: rect.width });
    setQueueDragIndex(index);
    setQueueDragOverIndex(index);
  };

  const scheduleQueueLongPress = (
    index: number,
    pointerId: number,
    clientX: number,
    clientY: number,
    row: HTMLElement,
    delay: number
  ) => {
    if (!onQueueReorder || !useAndroidLayout) return;
    cancelQueueLongPress();
    queueLongPressPointerRef.current = { pointerId, clientX, clientY };
    queueLongPressRef.current = window.setTimeout(() => {
      queueLongPressRef.current = null;
      queueLongPressPointerRef.current = null;
      beginQueueDrag(index, pointerId, clientX, clientY, row);
    }, delay);
  };

  const handleQueuePressMove = (event: ReactPointerEvent<HTMLElement>) => {
    const press = queueLongPressPointerRef.current;
    if (
      press &&
      press.pointerId === event.pointerId &&
      Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) >
        ANDROID_QUEUE_PRESS_MOVE_THRESHOLD
    ) {
      cancelQueueLongPress();
    }
  };

  useEffect(() => {
    if (queueDragIndex === null) return undefined;
    const handleMove = (event: PointerEvent) => {
      const state = queueDragRef.current;
      if (!state || event.pointerId !== state.pointerId) return;
      if (event.cancelable) event.preventDefault();
      const offset = Math.round((event.clientY - state.startY) / state.itemHeight);
      const target = Math.max(0, Math.min(playQueue.length - 1, state.startIndex + offset));
      state.lastIndex = target;
      setQueueDragOverIndex(target);
      setQueueDragPosition({
        left: event.clientX - state.grabOffsetX,
        top: event.clientY - state.grabOffsetY,
        width: state.width,
      });
    };
    const resetDrag = () => {
      queueDragRef.current = null;
      setQueueDragIndex(null);
      setQueueDragOverIndex(null);
      setQueueDragItemHeight(null);
      setQueueDragTrack(null);
      setQueueDragPosition(null);
    };
    const handleEnd = (event: PointerEvent) => {
      const state = queueDragRef.current;
      if (!state || event.pointerId !== state.pointerId) return;
      if (state && onQueueReorder && state.lastIndex !== state.startIndex) {
        onQueueReorder(state.startIndex, state.lastIndex);
      }
      suppressQueueClickRef.current = true;
      window.setTimeout(() => {
        suppressQueueClickRef.current = false;
      }, 0);
      resetDrag();
    };
    const handleCancel = (event: PointerEvent) => {
      const state = queueDragRef.current;
      if (!state || event.pointerId !== state.pointerId) return;
      resetDrag();
    };
    const preventActiveTouchScroll = (event: TouchEvent) => {
      if (queueDragRef.current && event.cancelable) event.preventDefault();
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleEnd);
    window.addEventListener('pointercancel', handleCancel);
    window.addEventListener('touchmove', preventActiveTouchScroll, { passive: false });
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleEnd);
      window.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('touchmove', preventActiveTouchScroll);
    };
  }, [queueDragIndex, playQueue.length, onQueueReorder]);

  const renderAnpQueueItem = (queuedTrack: Track, index: number) => {
    const isDragging = queueDragIndex === index;
    const isDragOver = queueDragOverIndex === index && queueDragIndex !== null && !isDragging;
    const shiftsUp =
      queueDragIndex !== null &&
      queueDragOverIndex !== null &&
      queueDragIndex < queueDragOverIndex &&
      index > queueDragIndex &&
      index <= queueDragOverIndex;
    const shiftsDown =
      queueDragIndex !== null &&
      queueDragOverIndex !== null &&
      queueDragIndex > queueDragOverIndex &&
      index >= queueDragOverIndex &&
      index < queueDragIndex;
    return (
      <li
        key={`${queuedTrack.id}-${index}`}
        id={`play-queue-row-${index}`}
        data-queue-index={index}
        className={['anp-queue-item', isDragging ? 'dragging' : '', isDragOver ? 'drag-over' : '']
          .filter(Boolean)
          .join(' ')}
        style={{
          transform: shiftsUp
            ? `translateY(-${queueDragItemHeight ?? ANP_QUEUE_ITEM_HEIGHT}px)`
            : shiftsDown
              ? `translateY(${queueDragItemHeight ?? ANP_QUEUE_ITEM_HEIGHT}px)`
              : undefined,
        }}
        onPointerDown={(event) => {
          if (event.pointerType === 'mouse' && event.button !== 0) return;
          scheduleQueueLongPress(
            index,
            event.pointerId,
            event.clientX,
            event.clientY,
            event.currentTarget,
            ANDROID_QUEUE_ROW_HOLD_MS
          );
        }}
        onPointerMove={handleQueuePressMove}
        onPointerUp={cancelQueueLongPress}
        onPointerCancel={cancelQueueLongPress}
        onContextMenu={(event) => event.preventDefault()}
      >
        <button
          type='button'
          className='anp-queue-item-main'
          tabIndex={showPlayQueue ? 0 : -1}
          onClick={(event) => {
            if (suppressQueueClickRef.current) {
              event.preventDefault();
              suppressQueueClickRef.current = false;
              return;
            }
            onQueueSelect(index);
          }}
        >
          {queuedTrack.albumArt ? (
            <img className='anp-queue-art' src={queuedTrack.albumArt} alt='' />
          ) : (
            <span className='anp-queue-art anp-queue-art-empty'>
              <span className='material-symbols-outlined' aria-hidden='true'>
                music_note
              </span>
            </span>
          )}
          <span className='anp-queue-copy'>
            <strong>{queuedTrack.name}</strong>
            <small>{queuedTrack.artist}</small>
          </span>
        </button>
        <button
          type='button'
          className='anp-queue-drag-handle'
          aria-label={`Reorder ${queuedTrack.name}`}
          tabIndex={showPlayQueue ? 0 : -1}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const row = event.currentTarget.closest<HTMLElement>('.anp-queue-item');
            if (row) {
              if (useAndroidLayout) {
                scheduleQueueLongPress(
                  index,
                  event.pointerId,
                  event.clientX,
                  event.clientY,
                  row,
                  ANDROID_QUEUE_HANDLE_HOLD_MS
                );
              } else {
                beginQueueDrag(index, event.pointerId, event.clientX, event.clientY, row);
              }
            }
          }}
          onPointerMove={handleQueuePressMove}
          onPointerUp={cancelQueueLongPress}
          onPointerCancel={cancelQueueLongPress}
        >
          <span className='material-symbols-outlined' aria-hidden='true'>
            drag_indicator
          </span>
        </button>
      </li>
    );
  };

  const shuffleControl = (
    <button
      aria-label='Shuffle'
      aria-pressed={isShuffled}
      className={`${isCompactPlayBar && !useAndroidFloatingLayout ? 'more-options-item' : 'control-btn'} shuffle-btn ${isShuffled ? 'active' : ''}`}
      onClick={handleShuffle}
      disabled={!track}
    >
      <TransportIcon name='shuffle' />
    </button>
  );
  const repeatControl = (
    <button
      aria-label={`Repeat ${repeatMode === 'off' ? 'off' : repeatMode === 'one' ? 'one' : 'all'}`}
      aria-pressed={repeatMode !== 'off'}
      className={`${isCompactPlayBar && !useAndroidFloatingLayout ? 'more-options-item' : 'control-btn'} repeat-btn ${repeatMode !== 'off' ? 'active' : ''}`}
      onClick={handleRepeat}
      disabled={!track}
    >
      <TransportIcon name={getRepeatIcon()} />
    </button>
  );
  const renderVolumeControl = (inOptionsMenu: boolean) => (
    <div className={`volume-control${inOptionsMenu ? ' overflow-volume-control' : ''}`}>
      {showVolumeSlider && (
        <div className='volume-popover'>
          <input
            aria-label='Volume'
            name={`playbar-volume-${inOptionsMenu ? 'options' : 'main'}`}
            type='range'
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(event) => onVolumeChange(event.currentTarget.valueAsNumber)}
            className='volume-slider'
            style={volumeSliderStyle}
          />
        </div>
      )}
      <button
        aria-label='Volume'
        aria-expanded={showVolumeSlider}
        className={inOptionsMenu ? 'more-options-item volume-menu-button' : 'control-btn mute-btn'}
        onClick={() => {
          setShowVolumeSlider(!showVolumeSlider);
          if (!inOptionsMenu) setShowOptionsMenu(false);
        }}
      >
        <svg className='apple-volume-icon' viewBox='0 0 24 24' aria-hidden='true'>
          <path className='volume-speaker' d='M3 9v6h4l5 4V5L7 9H3Z' />
          {volume === 0 ? (
            <path className='volume-mute-mark' d='m16 9 5 6m0-6-5 6' />
          ) : volume < 0.5 ? (
            <path className='volume-wave' d='M15.5 9.5a4 4 0 0 1 0 5' />
          ) : (
            <>
              <path className='volume-wave' d='M15.5 9.5a4 4 0 0 1 0 5' />
              <path className='volume-wave' d='M18.5 6.5a8 8 0 0 1 0 11' />
            </>
          )}
        </svg>
        <span className='material-symbols-outlined' aria-hidden='true'>
          {volume === 0 ? 'volume_off' : volume < 0.5 ? 'volume_down' : 'volume_up'}
        </span>
        {inOptionsMenu && <span>Volume</span>}
      </button>
    </div>
  );
  const renderLyricsControl = (inOptionsMenu: boolean) => (
    <button
      type='button'
      className={
        inOptionsMenu
          ? 'more-options-item'
          : `control-btn mini-synced-lyrics-toggle ${isMiniSyncedLyricsVisible ? 'active' : ''}`
      }
      aria-label={
        isMiniSyncedLyricsVisible ? 'Hide synchronized lyrics' : 'Show synchronized lyrics'
      }
      title={isMiniSyncedLyricsVisible ? 'Hide synchronized lyrics' : 'Show synchronized lyrics'}
      aria-pressed={isMiniSyncedLyricsVisible}
      onClick={handleMiniLyricsToggle}
    >
      <span className='material-symbols-outlined' aria-hidden='true'>
        lyrics
      </span>
      {inOptionsMenu && <span>Synchronized lyrics</span>}
    </button>
  );
  const lyricOffsetLabel = `${lyricOffsetSteps > 0 ? '+' : ''}${(lyricOffsetSteps * 0.1).toFixed(1)}s`;

  const isCompactAndroidLayout = androidApp && viewportWidth <= 800;
  useEffect(() => {
    const root = document.documentElement;
    if (!androidApp) {
      delete root.dataset.androidMiniLyrics;
      return undefined;
    }
    root.dataset.androidMiniLyrics = String(
      isCompactAndroidLayout && state !== 'expanded' && isMiniSyncedLyricsVisible
    );
    return () => {
      delete root.dataset.androidMiniLyrics;
    };
  }, [androidApp, isCompactAndroidLayout, isMiniSyncedLyricsVisible, state]);

  const displayHeight = isDragging
    ? height
    : useFloatingDesktopPlayBar && state === 'collapsed'
      ? FLOATING_DESKTOP_PLAYBAR_HEIGHT
      : androidApp && state === 'collapsed'
        ? androidPlayBarStyle === 'trace'
          ? 16
          : androidPlayBarStyle === 'control'
            ? 62
            : 58
        : state === 'expanded'
          ? getExpandedHeight()
          : isCompactAndroidLayout
            ? isMiniSyncedLyricsVisible
              ? COLLAPSED_HEIGHT
              : 88
            : COLLAPSED_HEIGHT;
  const expandProgress = isDragging ? getExpandProgress(height) : state === 'expanded' ? 1 : 0;
  const playBarStyle: React.CSSProperties & {
    '--expand-progress': number;
    '--android-progress': string;
    '--android-progress-angle': string;
  } = {
    height: `${displayHeight}px`,
    '--expand-progress': expandProgress,
    '--android-progress': `${progressPercent}%`,
    '--android-progress-angle': `${progressPercent * 3.6}deg`,
    ...(commitDuration !== null ? { transitionDuration: `${commitDuration}ms` } : {}),
  };

  return (
    <>
      {showFloatingLyricsPopup &&
        createPortal(
          <div
            className={`desktop-floating-lyrics-popup${desktopFloatingTransition === 'opening-out' ? ' is-exiting' : ''}${desktopFloatingTransition === 'closing-in' ? ' is-returning' : ''}`}
            aria-live='polite'
            style={{ height: `${FLOATING_DESKTOP_PLAYBAR_HEIGHT + 26}px` }}
          >
            <MiniSyncedLyrics text={currentSyncedLyricText} />
          </div>,
          document.body
        )}
      {queueDragTrack &&
        queueDragPosition &&
        createPortal(
          useAndroidLayout ? (
            <div
              className='anp-queue-item anp-queue-drag-preview'
              aria-hidden='true'
              style={{
                left: queueDragPosition.left,
                top: queueDragPosition.top,
                width: queueDragPosition.width,
              }}
            >
              <div className='anp-queue-item-main'>
                {queueDragTrack.albumArt ? (
                  <img className='anp-queue-art' src={queueDragTrack.albumArt} alt='' />
                ) : (
                  <span className='anp-queue-art anp-queue-art-empty'>
                    <span className='material-symbols-outlined' aria-hidden='true'>
                      music_note
                    </span>
                  </span>
                )}
                <span className='anp-queue-copy'>
                  <strong>{queueDragTrack.name}</strong>
                  <small>{queueDragTrack.artist}</small>
                </span>
              </div>
              <span className='anp-queue-drag-handle'>
                <span className='material-symbols-outlined' aria-hidden='true'>
                  drag_indicator
                </span>
              </span>
            </div>
          ) : (
            <div
              className={`play-queue-item play-queue-desktop-drag-preview${queueDragIndex === playQueueIndex ? ' current' : ''}`}
              aria-hidden='true'
              style={{
                left: queueDragPosition.left,
                top: queueDragPosition.top,
                width: queueDragPosition.width,
              }}
            >
              <span className='material-symbols-outlined' aria-hidden='true'>
                {queueDragIndex === playQueueIndex ? 'equalizer' : 'music_note'}
              </span>
              <span className='play-queue-track-copy'>
                <strong>{queueDragTrack.name}</strong>
                <small>{queueDragTrack.artist}</small>
              </span>
              <span className='play-queue-drag-handle' aria-hidden='true'>
                <span className='material-symbols-outlined' aria-hidden='true'>
                  drag_indicator
                </span>
              </span>
            </div>
          ),
          document.body
        )}
      <div
        ref={playBarRef}
        className={`play-bar ${state}${useFloatingDesktopPlayBar ? ' desktop-floating-playbar' : ''}${useFloatingDesktopPlayBar && desktopFloatingTransition !== 'idle' ? ` desktop-floating-${desktopFloatingTransition}` : ''}${androidApp ? ` android-playbar android-playbar-${androidPlayBarStyle}` : ''}${androidApp && !track ? ' android-no-track' : ''}${androidApp && androidPlayBarStyle === 'trace' && showVisualizer ? ' android-trace-visualizer-active' : ''} ${isDragging ? 'dragging' : ''} ${
          playerWindowMode === 'mini' && isPlaying && !isMiniDockVisible ? 'mini-dock-hidden' : ''
        }`}
        style={playBarStyle}
      >
        {/* Drag handle */}
        <div className='drag-handle' onPointerDown={handleDragStart}>
          <div className='drag-indicator' />
        </div>

        {/* Expanded View - Now Playing */}
        <div
          className={`now-playing ${state === 'expanded' || isDragging ? 'visible' : 'hidden'} ${showArtistImageBackground ? 'artist-background-enabled' : ''}${androidApp ? ' android-now-playing' : ''}${desktopArtworkLayoutEnabled ? ' desktop-full-art-mode' : ''}${desktopTheatreEnabled || androidTheatreEnabled ? ' theatre-mode' : ''}${desktopTheatreEnabled ? ' desktop-theatre-mode' : ''}`}
          onPointerDown={handleDragStart}
        >
          {!androidApp && playerWindowMode !== 'normal' && (
            <div className='player-mode-background' aria-hidden='true'>
              {(visibleArtistBackgroundImage || trackArtworkUrl) && (
                <TrackImageCrossfade
                  src={visibleArtistBackgroundImage || trackArtworkUrl || null}
                  alt=''
                  className='player-mode-background-image'
                />
              )}
              <div className='player-mode-background-overlay' />
            </div>
          )}
          {!androidApp && visibleArtistBackgroundImage && playerWindowMode === 'normal' && (
            <div className='now-playing-artist-background' aria-hidden='true'>
              <TrackImageCrossfade src={visibleArtistBackgroundImage} alt='' />
              <div className='now-playing-artist-background-overlay' />
            </div>
          )}
          {!androidApp && desktopArtworkLayoutEnabled && (
            <div className='np-android-artwork-background' aria-hidden='true'>
              <TrackImageCrossfade
                src={
                  usePreferredArtworkBackground
                    ? (fullArtworkUrl ?? null)
                    : (trackArtworkUrl ?? null)
                }
                alt=''
              />
              {desktopArtworkLayoutEnabled && !fullArtworkUrl && (
                <div className='np-desktop-default-art'>{DEFAULT_ALBUM_ART}</div>
              )}
              <div className='np-android-artwork-background-overlay' />
            </div>
          )}
          {!androidApp && (
            <div className='now-playing-header'>
              <button
                type='button'
                className='now-playing-close'
                aria-label={
                  playerWindowMode === 'normal' ? 'Close Now Playing' : 'Exit player mode'
                }
                onClick={playerWindowMode === 'normal' ? handleCollapse : onExitPlayerMode}
              >
                <span className='material-symbols-outlined' aria-hidden='true'>
                  {playerWindowMode === 'normal' ? 'keyboard_arrow_down' : 'close_fullscreen'}
                </span>
              </button>
              <span>Now Playing</span>
              {isDesktopApp && playerWindowMode === 'normal' && (
                <div className='now-playing-mode-actions'>
                  <button
                    type='button'
                    className='now-playing-mode-button'
                    aria-label='Enter mini player mode'
                    title='Enter mini player mode'
                    onClick={onEnterMiniPlayer}
                  >
                    <span className='material-symbols-outlined' aria-hidden='true'>
                      picture_in_picture_alt
                    </span>
                  </button>
                  <button
                    type='button'
                    className='now-playing-mode-button'
                    aria-label='Enter fullscreen player mode'
                    title='Enter fullscreen player mode'
                    onClick={onEnterFullscreenPlayer}
                  >
                    <span className='material-symbols-outlined' aria-hidden='true'>
                      fullscreen
                    </span>
                  </button>
                </div>
              )}
              {isDesktopApp && !androidApp && (
                <AudioOutputSelector
                  selectedDeviceId={audioOutputDeviceId}
                  onSelectDevice={onAudioOutputDeviceChange}
                />
              )}
              {!androidApp && (
                <button
                  type='button'
                  className={`now-playing-queue-toggle ${showPlayQueue ? 'active' : ''}`}
                  aria-label={showPlayQueue ? 'Close play queue' : 'Open play queue'}
                  aria-expanded={showPlayQueue}
                  onClick={() => setShowPlayQueue((visible) => !visible)}
                >
                  <span className='material-symbols-outlined' aria-hidden='true'>
                    chevron_left
                  </span>
                </button>
              )}
            </div>
          )}
          {androidApp ? (
            <AndroidNowPlaying
              track={track}
              hasArtwork={Boolean(fullArtworkUrl || trackArtworkUrl)}
              artwork={
                <TrackImageCrossfade
                  src={fullArtworkUrl || trackArtworkUrl || null}
                  alt=''
                  className='android-now-playing-background-image'
                  fallback={
                    <div className='android-now-playing-default-art'>
                      <span className='material-symbols-outlined'>album</span>
                    </div>
                  }
                />
              }
              isPlaying={isPlaying}
              isLoved={Boolean(isLoved)}
              canToggleLove={Boolean(onToggleLove)}
              onToggleLove={() => handleTrackMenuAction('love')}
              onPlayPause={onPlayPause}
              onPrevious={onPrevious}
              onNext={onNext}
              currentTime={currentTime}
              duration={duration}
              progressPercent={progressPercent}
              formatTime={formatTime}
              durationTimeLabel={durationTimeLabel}
              durationTimeAction={durationTimeAction}
              onSeek={seekTo}
              onToggleDuration={() => setShowRemainingTime((showing) => !showing)}
              volume={volume}
              onVolumeChange={handleAndroidVolumeChange}
              onMuteToggle={handleAndroidMuteToggle}
              isShuffled={isShuffled}
              onToggleShuffle={handleShuffle}
              repeatMode={repeatMode}
              onToggleRepeat={handleRepeat}
              isAutoplayEnabled={isAutoplayEnabled}
              onToggleAutoplay={onToggleAutoplay}
              lyricsAvailable={lyricsEnabled && canToggleLyrics}
              showLyrics={showLyrics}
              lyricsText={visibleLyrics()}
              plainLyricsText={plainLyrics}
              syncedLyrics={syncedLyrics}
              currentSyncedLyricIndex={currentSyncedLyricIndex}
              showSyncedLyrics={showSyncedLyrics}
              onToggleLyrics={handleAndroidLyricsCycle}
              onToggleSyncedLyrics={() => {
                const nextSynced = !showSyncedLyrics;
                setShowSyncedLyrics(nextSynced);
                if (!showLyrics) updateLyricsVisibility(true);
              }}
              showPlayQueue={showPlayQueue}
              playQueue={playQueue}
              playQueueIndex={playQueueIndex}
              onTogglePlayQueue={() => setShowPlayQueue((visible) => !visible)}
              onClosePlayQueue={() => setShowPlayQueue(false)}
              renderQueueItem={renderAnpQueueItem}
              onClearQueue={onClearQueue}
              onAddSongsToQueue={() => {
                handleCollapse();
                onAddSongsToQueue();
              }}
              trackMenuItems={trackMenuItems}
              playlists={playlists ?? []}
              onAddTrackToPlaylist={(playlistId) => {
                if (track) onAddTrackToPlaylist?.(track, playlistId);
              }}
              onTrackMenuAction={(action: AndroidTrackMenuAction) => handleTrackMenuAction(action)}
              audioOutputDeviceId={audioOutputDeviceId}
              onAudioOutputDeviceChange={onAudioOutputDeviceChange}
            />
          ) : (
            <div
              className={[
                'now-playing-container',
                showSyncedLyricCaption ? 'has-synced-lyric' : '',
                isPlainLyricsVisible ? 'has-plain-lyric' : '',
                hasSyncedLyrics ? 'has-synced-lyrics' : '',
                showVisualizer && !hasSyncedLyrics ? 'visualizer-in-lyrics-slot' : '',
                showVisualizer && visualizerLocation === 'below-art' ? 'visualizer-below-art' : '',
                showPlayQueue ? 'queue-open' : '',
                showPlainLyricsPanel || showSyncedLyricCaption ? 'lyrics-open' : '',
                androidApp && (nowPlayingLayout === 'full-art' || nowPlayingLayout === 'theatre')
                  ? 'np-full-art'
                  : '',
                androidTheatreEnabled ? 'np-theatre' : '',
                desktopArtworkLayoutEnabled ? 'desktop-full-art' : '',
                desktopArtworkLayoutEnabled
                  ? `desktop-full-art-align-${desktopLyricsAlignment}`
                  : '',
                desktopTheatreEnabled ? 'desktop-theatre' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              data-playback-state={isPlaying ? 'playing' : 'paused'}
              role='button'
              tabIndex={0}
              aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
              onClick={(event) => {
                const target = event.target as HTMLElement;
                const interactiveTarget = target.closest(
                  'button, input, select, textarea, a, [role="button"], .album-art, .track-info, .lyrics-panel, .synced-lyric-caption, .progress-bar-container, .expanded-controls, .np-android-volume, .np-android-bottom-actions, .now-playing-header, .drag-handle, .track-menu-popover, .audio-output-selector-menu'
                );
                if (!track || (interactiveTarget && interactiveTarget !== event.currentTarget)) {
                  return;
                }
                if (didDragRef.current) {
                  didDragRef.current = false;
                  return;
                }
                onPlayPause();
              }}
              onKeyDown={(event) => {
                if (
                  event.target !== event.currentTarget ||
                  (event.key !== 'Enter' && event.key !== ' ')
                ) {
                  return;
                }
                event.preventDefault();
                onPlayPause();
              }}
            >
              {/* Album Art */}
              <div
                className='album-art'
                role={playerWindowMode === 'mini' ? 'button' : undefined}
                tabIndex={playerWindowMode === 'mini' ? 0 : undefined}
                aria-label={
                  playerWindowMode === 'mini'
                    ? `${isPlaying ? 'Pause' : 'Play'} ${track?.name || 'track'}`
                    : undefined
                }
                onClick={() => {
                  if (playerWindowMode === 'mini' && track) onPlayPause();
                }}
                onKeyDown={(event) => {
                  if (
                    playerWindowMode === 'mini' &&
                    track &&
                    (event.key === 'Enter' || event.key === ' ')
                  ) {
                    event.preventDefault();
                    onPlayPause();
                  }
                }}
                onDoubleClick={(event) => {
                  if (playerWindowMode === 'normal' && lyricsEnabled && canToggleLyrics) {
                    handleLyricsToggleFromArtwork(event);
                  }
                }}
              >
                {!trackArtworkUrl && <div className='default-art'>{DEFAULT_ALBUM_ART}</div>}
                <TrackImageCrossfade src={trackArtworkUrl ?? null} alt={track?.album ?? ''} />
              </div>

              {showVisualizer && !androidApp && (
                <AudioVisualizer
                  analyser={visualizerAnalyser}
                  isPlaying={isPlaying}
                  isVisible={state === 'expanded'}
                  volume={volume}
                  style={visualizerStyle}
                  className={isVisualizerRelocating ? 'relocating' : ''}
                />
              )}

              {/* Track Info */}
              <div className='track-info'>
                <div className='track-title-row'>
                  {androidApp ? (
                    <PlayerModeMarquee
                      className='android-now-playing-title'
                      text={track?.name || 'No Track Selected'}
                    />
                  ) : desktopArtworkLayoutEnabled ? (
                    <PlayerModeMarquee
                      key={track?.id ?? 'no-track'}
                      className='track-name desktop-full-art-song-title'
                      text={track?.name || 'No Track Selected'}
                      isHeading
                      onDoubleClick={() => {
                        if (lyricsEnabled && canToggleLyrics) {
                          updateLyricsVisibility(!showLyrics);
                        }
                      }}
                    />
                  ) : (
                    <h2
                      className={`track-name ${isLongTrackTitle ? 'marquee-title' : ''}`}
                      key={track?.id ?? 'no-track'}
                      onDoubleClick={() => {
                        if (lyricsEnabled && canToggleLyrics) {
                          updateLyricsVisibility(!showLyrics);
                        }
                      }}
                    >
                      <span>{track?.name || 'No Track Selected'}</span>
                    </h2>
                  )}
                  {track && (
                    <div className='track-title-menu-wrap' ref={trackMenuRef}>
                      {onStartMusicMix && (
                        <button
                          type='button'
                          className='track-mix-toggle'
                          aria-label='Create a Music Mix from this track'
                          title='Create a Music Mix from this track'
                          onClick={() => onStartMusicMix(track)}
                        >
                          <span className='material-symbols-outlined' aria-hidden='true'>
                            graphic_eq
                          </span>
                        </button>
                      )}
                      <button
                        type='button'
                        className={`track-love-toggle${isLoved ? ' is-loved' : ''}${celebratingFavoriteTrackId === track.id ? ' celebrating' : ''}`}
                        aria-label={isLoved ? 'Remove from favorites' : 'Add to favorites'}
                        aria-pressed={isLoved}
                        title={isLoved ? 'Remove from favorites' : 'Add to favorites'}
                        onClick={() => handleTrackMenuAction('love')}
                      >
                        <span className='material-symbols-outlined' aria-hidden='true'>
                          {isLoved || celebratingFavoriteTrackId === track.id
                            ? 'favorite'
                            : 'favorite_border'}
                        </span>
                        {celebratingFavoriteTrackId === track.id && (
                          <span className='favorite-heart-burst' aria-hidden='true'>
                            {[0, 1, 2, 3, 4].map((heart) => (
                              <span
                                key={heart}
                                className={`material-symbols-outlined favorite-heart-${heart + 1}`}
                              >
                                favorite
                              </span>
                            ))}
                          </span>
                        )}
                      </button>
                      <button
                        type='button'
                        className='track-title-menu'
                        ref={trackMenuToggleRef}
                        aria-label={`More options for ${track.name}`}
                        aria-expanded={showTrackMenu}
                        onClick={toggleTrackMenu}
                      >
                        <span className='material-symbols-outlined' aria-hidden='true'>
                          {useCompactAndroidLayout ? 'more_horiz' : 'more_vert'}
                        </span>
                      </button>
                      {isTrackMenuMounted && (
                        <div
                          ref={trackMenuPopoverRef}
                          className={`track-menu-popover${showTrackMenu ? ' is-open' : ' is-closing'}`}
                          role='menu'
                          tabIndex={-1}
                          aria-label='Track options'
                          aria-hidden={!showTrackMenu}
                          style={
                            trackMenuPosition
                              ? {
                                  top: `${trackMenuPosition.top}px`,
                                  left: `${trackMenuPosition.left}px`,
                                  right: 'auto',
                                }
                              : undefined
                          }
                        >
                          {trackMenuItems.map((item) =>
                            item.action === 'playlist' ? (
                              <div
                                className={`track-menu-submenu side-${playlistSubmenuSide}`}
                                key={item.action}
                                onMouseEnter={openPlaylistSubmenu}
                                onMouseLeave={() => setShowPlaylistSubmenu(false)}
                                onFocus={openPlaylistSubmenu}
                              >
                                <button
                                  type='button'
                                  className='track-menu-item track-menu-submenu-toggle'
                                  role='menuitem'
                                  aria-expanded={showPlaylistSubmenu}
                                  aria-haspopup='menu'
                                  onClick={() => {
                                    if (showPlaylistSubmenu) {
                                      setShowPlaylistSubmenu(false);
                                    } else {
                                      openPlaylistSubmenu();
                                    }
                                  }}
                                >
                                  <span className='material-symbols-outlined' aria-hidden='true'>
                                    {item.icon}
                                  </span>
                                  <span>{item.label}</span>
                                  <span
                                    className='material-symbols-outlined track-menu-submenu-arrow'
                                    aria-hidden='true'
                                  >
                                    {showPlaylistSubmenu ? 'expand_less' : 'chevron_right'}
                                  </span>
                                </button>
                                <div
                                  className={`track-menu-submenu-items${showPlaylistSubmenu ? ' is-open' : ''}`}
                                  role='menu'
                                  aria-label='Select playlist'
                                  aria-hidden={!showPlaylistSubmenu}
                                >
                                  {playlists.map((playlist) => (
                                    <button
                                      key={playlist.id}
                                      type='button'
                                      className='track-menu-item track-menu-playlist-item'
                                      role='menuitem'
                                      tabIndex={showPlaylistSubmenu ? 0 : -1}
                                      onClick={() => {
                                        onAddTrackToPlaylist?.(track, playlist.id);
                                        closeTrackMenu();
                                      }}
                                    >
                                      <span
                                        className='material-symbols-outlined'
                                        aria-hidden='true'
                                      >
                                        queue_music
                                      </span>
                                      <span>{playlist.name}</span>
                                    </button>
                                  ))}
                                  <button
                                    type='button'
                                    className='track-menu-item track-menu-create-playlist'
                                    role='menuitem'
                                    tabIndex={showPlaylistSubmenu ? 0 : -1}
                                    onClick={() => handleTrackMenuAction('playlist')}
                                  >
                                    <span className='material-symbols-outlined' aria-hidden='true'>
                                      add
                                    </span>
                                    <span>Create new playlist…</span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                key={item.label}
                                type='button'
                                className={`track-menu-item${item.action === 'love' ? ' is-favorite' : ''}${item.action === 'delete' ? ' is-destructive' : ''}`}
                                role='menuitem'
                                aria-pressed={item.action === 'love' ? isLoved : undefined}
                                onClick={() => handleTrackMenuAction(item.action)}
                              >
                                <span className='material-symbols-outlined' aria-hidden='true'>
                                  {item.icon}
                                </span>
                                <span>{item.label}</span>
                              </button>
                            )
                          )}
                          {/* Android: lyrics mode and synced timing controls in the "..." menu */}
                          {androidApp && hasSyncedLyrics && (
                            <div
                              className='track-menu-lyrics-section'
                              role='group'
                              aria-label='Lyrics options'
                            >
                              <button
                                type='button'
                                className='track-menu-item'
                                role='menuitemcheckbox'
                                aria-checked={showSyncedLyrics}
                                onClick={() => setShowSyncedLyrics(!showSyncedLyrics)}
                              >
                                <span className='material-symbols-outlined' aria-hidden='true'>
                                  timelapse
                                </span>
                                <span>
                                  {showSyncedLyrics ? 'Synced lyrics on' : 'Synced lyrics off'}
                                </span>
                              </button>
                              {showSyncedLyrics && (
                                <div
                                  className='track-menu-item track-menu-timing-row'
                                  aria-label='Synchronized lyrics timing'
                                >
                                  <button
                                    type='button'
                                    className='lyrics-delay-button'
                                    aria-label='Show synchronized lyrics 0.1 seconds earlier'
                                    title='Show lyrics earlier'
                                    disabled={lyricOffsetSteps <= -5}
                                    onClick={() =>
                                      onLyricOffsetStepsChange(Math.max(-5, lyricOffsetSteps - 1))
                                    }
                                  >
                                    <span className='material-symbols-outlined' aria-hidden='true'>
                                      fast_rewind
                                    </span>
                                  </button>
                                  <span
                                    className='track-menu-timing-label'
                                    aria-live='polite'
                                    title='Positive values delay lyrics'
                                  >
                                    {lyricOffsetLabel}
                                  </span>
                                  <button
                                    type='button'
                                    className='lyrics-delay-button'
                                    aria-label='Delay synchronized lyrics by 0.1 seconds'
                                    title='Delay lyrics'
                                    disabled={lyricOffsetSteps >= 5}
                                    onClick={() =>
                                      onLyricOffsetStepsChange(Math.min(5, lyricOffsetSteps + 1))
                                    }
                                  >
                                    <span className='material-symbols-outlined' aria-hidden='true'>
                                      fast_forward
                                    </span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {desktopArtworkLayoutEnabled ? (
                  <div className='desktop-full-art-track-meta'>
                    <PlayerModeMarquee
                      className='desktop-full-art-meta-item desktop-full-art-artist'
                      text={track?.artist || 'Unknown Artist'}
                    />
                    <span className='desktop-full-art-meta-separator' aria-hidden='true'>
                      •
                    </span>
                    <PlayerModeMarquee
                      className='desktop-full-art-meta-item desktop-full-art-album'
                      text={track?.album || 'Unknown Album'}
                    />
                  </div>
                ) : (
                  <>
                    <p className='artist-name' key={`artist-${track?.id ?? 'none'}`}>
                      {track?.artist || 'Unknown Artist'}
                    </p>
                    <p className='album-name' key={`album-${track?.id ?? 'none'}`}>
                      {track?.album || 'Unknown Album'}
                    </p>
                  </>
                )}
                {!desktopArtworkLayoutEnabled && lyricsEnabled && canToggleLyrics && (
                  <div className='lyrics-actions'>
                    <button type='button' className='lyrics-toggle' onClick={handleLyricsToggle}>
                      <span className='material-symbols-outlined' aria-hidden='true'>
                        lyrics
                      </span>
                      {showLyrics ? 'Hide lyrics' : 'Show lyrics'}
                    </button>
                    {hasSyncedLyrics && (
                      <button
                        type='button'
                        className='lyrics-mode-toggle'
                        onClick={() => setShowSyncedLyrics(!showSyncedLyrics)}
                      >
                        <span className='material-symbols-outlined' aria-hidden='true'>
                          timelapse
                        </span>
                        {showSyncedLyrics ? 'Synced' : 'Plain'}
                      </button>
                    )}
                    {showSyncedLyrics && hasSyncedLyrics && (
                      <div
                        className='lyrics-delay-controls'
                        aria-label='Synchronized lyrics timing'
                      >
                        <button
                          type='button'
                          className='lyrics-delay-button'
                          aria-label='Show synchronized lyrics 0.1 seconds earlier'
                          title='Show lyrics earlier'
                          disabled={lyricOffsetSteps <= -5}
                          onClick={() =>
                            onLyricOffsetStepsChange(Math.max(-5, lyricOffsetSteps - 1))
                          }
                        >
                          <span className='material-symbols-outlined' aria-hidden='true'>
                            fast_rewind
                          </span>
                        </button>
                        <span aria-live='polite' title='Positive values delay lyrics'>
                          {lyricOffsetLabel}
                        </span>
                        <button
                          type='button'
                          className='lyrics-delay-button'
                          aria-label='Delay synchronized lyrics by 0.1 seconds'
                          title='Delay lyrics'
                          disabled={lyricOffsetSteps >= 5}
                          onClick={() =>
                            onLyricOffsetStepsChange(Math.min(5, lyricOffsetSteps + 1))
                          }
                        >
                          <span className='material-symbols-outlined' aria-hidden='true'>
                            fast_forward
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {desktopArtworkLayoutEnabled && lyricsEnabled && canToggleLyrics && (
                <div className='lyrics-actions desktop-full-art-lyrics-actions'>
                  <div className='desktop-full-art-lyrics-actions-side left'>
                    <button type='button' className='lyrics-toggle' onClick={handleLyricsToggle}>
                      <span className='material-symbols-outlined' aria-hidden='true'>
                        lyrics
                      </span>
                      {showLyrics ? 'Hide lyrics' : 'Show lyrics'}
                    </button>
                    {hasSyncedLyrics && (
                      <button
                        type='button'
                        className='lyrics-mode-toggle'
                        onClick={() => setShowSyncedLyrics(!showSyncedLyrics)}
                      >
                        <span className='material-symbols-outlined' aria-hidden='true'>
                          timelapse
                        </span>
                        {showSyncedLyrics ? 'Synced' : 'Plain'}
                      </button>
                    )}
                  </div>
                  <div className='desktop-full-art-lyrics-actions-side right'>
                    <button
                      type='button'
                      className='lyrics-alignment-button'
                      aria-label={`Lyrics alignment: ${desktopLyricsAlignment}. Change alignment`}
                      title={`Lyrics alignment: ${desktopLyricsAlignment}`}
                      onClick={() =>
                        setDesktopLyricsAlignment((alignment) =>
                          alignment === 'center'
                            ? 'left'
                            : alignment === 'left'
                              ? 'right'
                              : 'center'
                        )
                      }
                    >
                      <span className='material-symbols-outlined' aria-hidden='true'>
                        {desktopLyricsAlignment === 'center'
                          ? 'format_align_center'
                          : desktopLyricsAlignment === 'left'
                            ? 'format_align_left'
                            : 'format_align_right'}
                      </span>
                    </button>
                    {showSyncedLyrics && hasSyncedLyrics && (
                      <div
                        className='lyrics-delay-controls'
                        aria-label='Synchronized lyrics timing'
                      >
                        <button
                          type='button'
                          className='lyrics-delay-button'
                          aria-label='Show synchronized lyrics 0.1 seconds earlier'
                          title='Show lyrics earlier'
                          disabled={lyricOffsetSteps <= -5}
                          onClick={() =>
                            onLyricOffsetStepsChange(Math.max(-5, lyricOffsetSteps - 1))
                          }
                        >
                          <span className='material-symbols-outlined' aria-hidden='true'>
                            fast_rewind
                          </span>
                        </button>
                        <span aria-live='polite' title='Positive values delay lyrics'>
                          {lyricOffsetLabel}
                        </span>
                        <button
                          type='button'
                          className='lyrics-delay-button'
                          aria-label='Delay synchronized lyrics by 0.1 seconds'
                          title='Delay lyrics'
                          disabled={lyricOffsetSteps >= 5}
                          onClick={() =>
                            onLyricOffsetStepsChange(Math.min(5, lyricOffsetSteps + 1))
                          }
                        >
                          <span className='material-symbols-outlined' aria-hidden='true'>
                            fast_forward
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {lyricsEnabled && canToggleLyrics && track && (
                <section
                  className={`lyrics-panel ${isPlainLyricsVisible ? 'is-visible' : 'is-hidden'}`}
                  aria-label={`Lyrics for ${track.name}`}
                  aria-hidden={!isPlainLyricsVisible}
                >
                  <div className='lyrics-panel-header'>
                    <div>
                      <h2>Lyrics</h2>
                      <p>
                        {track.name} · {track.artist}
                      </p>
                    </div>
                    <div className='lyrics-panel-actions'>
                      <div className='lyrics-font-controls' aria-label='Lyrics font size'>
                        <button
                          type='button'
                          className='lyrics-font-button'
                          aria-label='Decrease lyrics font size'
                          title='Decrease lyrics font size'
                          disabled={plainLyricsFontStep <= -3}
                          tabIndex={isPlainLyricsVisible ? 0 : -1}
                          onClick={() => setPlainLyricsFontStep((step) => Math.max(-3, step - 1))}
                        >
                          <span className='material-symbols-outlined' aria-hidden='true'>
                            text_decrease
                          </span>
                        </button>
                        <span className='lyrics-font-size' aria-live='polite'>
                          {Math.round((1 + (plainLyricsFontStep * 0.15) / 0.95) * 100)}%
                        </span>
                        <button
                          type='button'
                          className='lyrics-font-button'
                          aria-label='Increase lyrics font size'
                          title='Increase lyrics font size'
                          disabled={plainLyricsFontStep >= 3}
                          tabIndex={isPlainLyricsVisible ? 0 : -1}
                          onClick={() => setPlainLyricsFontStep((step) => Math.min(3, step + 1))}
                        >
                          <span className='material-symbols-outlined' aria-hidden='true'>
                            text_increase
                          </span>
                        </button>
                      </div>
                      <button
                        type='button'
                        className='lyrics-close'
                        aria-label='Close lyrics'
                        tabIndex={isPlainLyricsVisible ? 0 : -1}
                        onClick={() => updateLyricsVisibility(false)}
                      >
                        <span className='material-symbols-outlined' aria-hidden='true'>
                          close
                        </span>
                      </button>
                    </div>
                  </div>
                  <p className='lyrics-text' dir='auto' style={{ fontSize: plainLyricsFontSize }}>
                    {hasSyncedLyrics && showSyncedLyrics ? (
                      <span className='synced-lyrics-line' dir='auto'>
                        {visibleLyrics()}
                      </span>
                    ) : (
                      plainLyrics
                    )}
                  </p>
                </section>
              )}

              {useAndroidLayout ? (
                <div className='anp-queue' aria-label='Play queue' aria-hidden={!showPlayQueue}>
                  <header className='anp-queue-header'>
                    <div className='anp-queue-header-copy'>
                      <h2>Now playing</h2>
                      <p>{playQueue.length} tracks</p>
                    </div>
                    <button
                      type='button'
                      className='lyrics-close'
                      aria-label='Close play queue'
                      onClick={() => setShowPlayQueue(false)}
                      tabIndex={showPlayQueue ? 0 : -1}
                    >
                      <span className='material-symbols-outlined' aria-hidden='true'>
                        close
                      </span>
                    </button>
                  </header>
                  {playQueue.length === 0 ? (
                    <ol className='play-queue-list'>
                      <li className='play-queue-empty'>Play a track to start a queue.</li>
                    </ol>
                  ) : (
                    <div className='anp-queue-sections'>
                      {playQueueIndex > 0 && (
                        <section className='anp-queue-section'>
                          <h3>History</h3>
                          <ol className='anp-queue-list'>
                            {playQueue
                              .slice(0, playQueueIndex)
                              .map((queuedTrack, index) => renderAnpQueueItem(queuedTrack, index))}
                          </ol>
                        </section>
                      )}
                      {playQueueIndex + 1 < playQueue.length && (
                        <section className='anp-queue-section'>
                          <h3>Up next</h3>
                          <ol className='anp-queue-list'>
                            {renderAnpQueueItem(playQueue[playQueueIndex + 1], playQueueIndex + 1)}
                          </ol>
                        </section>
                      )}
                      {playQueueIndex + 2 < playQueue.length && (
                        <section className='anp-queue-section'>
                          <h3>Upcoming</h3>
                          <ol className='anp-queue-list'>
                            {playQueue
                              .slice(playQueueIndex + 2)
                              .map((queuedTrack, offset) =>
                                renderAnpQueueItem(queuedTrack, playQueueIndex + 2 + offset)
                              )}
                          </ol>
                        </section>
                      )}
                    </div>
                  )}
                  <div className='play-queue-autoplay'>
                    <div className='play-queue-autoplay-copy'>
                      <span className='material-symbols-outlined' aria-hidden='true'>
                        all_inclusive
                      </span>
                      <span>
                        <strong>AutoPlay</strong>
                        <small>Similar local tracks will keep playing</small>
                      </span>
                    </div>
                    <button
                      type='button'
                      className={`play-queue-autoplay-toggle${isAutoplayEnabled ? ' is-active' : ''}`}
                      aria-label={isAutoplayEnabled ? 'Turn AutoPlay off' : 'Turn AutoPlay on'}
                      aria-pressed={isAutoplayEnabled}
                      tabIndex={showPlayQueue ? 0 : -1}
                      onClick={onToggleAutoplay}
                    >
                      <span className='material-symbols-outlined' aria-hidden='true'>
                        {isAutoplayEnabled ? 'toggle_on' : 'toggle_off'}
                      </span>
                      {isAutoplayEnabled ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>
              ) : (
                <section
                  className={`play-queue-panel ${showPlayQueue ? 'is-visible' : 'is-hidden'}`}
                  aria-label='Play queue'
                  aria-hidden={!showPlayQueue}
                >
                  <header className='play-queue-header'>
                    <div>
                      <h2>Play queue</h2>
                      <p>{playQueue.length} tracks</p>
                    </div>
                    <button
                      type='button'
                      className='lyrics-close'
                      aria-label='Close play queue'
                      onClick={() => setShowPlayQueue(false)}
                      tabIndex={showPlayQueue ? 0 : -1}
                    >
                      <span className='material-symbols-outlined' aria-hidden='true'>
                        close
                      </span>
                    </button>
                  </header>
                  {playQueue.length > 0 ? (
                    <div
                      className={`play-queue-content indexed-list-layout${isDesktopApp ? ' desktop-app' : ''}`}
                    >
                      <ol className='play-queue-list'>
                        {playQueue.map((queuedTrack, index) => {
                          const isDragging = queueDragIndex === index;
                          const isDragOver =
                            queueDragOverIndex === index && queueDragIndex !== null && !isDragging;
                          const shiftsUp =
                            queueDragIndex !== null &&
                            queueDragOverIndex !== null &&
                            queueDragIndex < queueDragOverIndex &&
                            index > queueDragIndex &&
                            index <= queueDragOverIndex;
                          const shiftsDown =
                            queueDragIndex !== null &&
                            queueDragOverIndex !== null &&
                            queueDragIndex > queueDragOverIndex &&
                            index >= queueDragOverIndex &&
                            index < queueDragIndex;
                          return (
                            <li
                              id={`play-queue-row-${index}`}
                              key={`${queuedTrack.id}-${index}`}
                              data-queue-index={index}
                              className={
                                isDesktopApp
                                  ? `play-queue-row${isDragging ? ' dragging' : ''}${isDragOver ? ' drag-over' : ''}`
                                  : undefined
                              }
                              style={
                                isDesktopApp
                                  ? {
                                      transform: shiftsUp
                                        ? `translateY(-${queueDragItemHeight ?? ANP_QUEUE_ITEM_HEIGHT}px)`
                                        : shiftsDown
                                          ? `translateY(${queueDragItemHeight ?? ANP_QUEUE_ITEM_HEIGHT}px)`
                                          : undefined,
                                    }
                                  : undefined
                              }
                            >
                              <button
                                type='button'
                                className={`play-queue-item ${index === playQueueIndex ? 'current' : ''}`}
                                aria-current={index === playQueueIndex ? 'true' : undefined}
                                tabIndex={showPlayQueue ? 0 : -1}
                                onClick={(event) => {
                                  if (suppressQueueClickRef.current) {
                                    event.preventDefault();
                                    suppressQueueClickRef.current = false;
                                    return;
                                  }
                                  onQueueSelect(index);
                                }}
                              >
                                <span className='material-symbols-outlined' aria-hidden='true'>
                                  {index === playQueueIndex ? 'equalizer' : 'music_note'}
                                </span>
                                <span className='play-queue-track-copy'>
                                  <strong>{queuedTrack.name}</strong>
                                  <small>{queuedTrack.artist}</small>
                                </span>
                              </button>
                              {isDesktopApp && onQueueReorder && (
                                <button
                                  type='button'
                                  className='play-queue-drag-handle'
                                  aria-label={`Reorder ${queuedTrack.name}`}
                                  tabIndex={showPlayQueue ? 0 : -1}
                                  onPointerDown={(event) => {
                                    if (event.pointerType === 'mouse' && event.button !== 0) return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    const row =
                                      event.currentTarget.closest<HTMLElement>('.play-queue-row');
                                    if (row) {
                                      beginQueueDrag(
                                        index,
                                        event.pointerId,
                                        event.clientX,
                                        event.clientY,
                                        row
                                      );
                                    }
                                  }}
                                >
                                  <span className='material-symbols-outlined' aria-hidden='true'>
                                    drag_indicator
                                  </span>
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                      <AlphaNumericIndex
                        entries={queueIndexEntries}
                        ariaLabel='Play queue index'
                        scrollContainerSelector='.play-queue-list'
                      />
                    </div>
                  ) : (
                    <ol className='play-queue-list'>
                      <li className='play-queue-empty'>Play a track to start a queue.</li>
                    </ol>
                  )}
                  <div className='play-queue-autoplay'>
                    <div className='play-queue-autoplay-copy'>
                      <span className='material-symbols-outlined' aria-hidden='true'>
                        all_inclusive
                      </span>
                      <span>
                        <strong>AutoPlay</strong>
                        <small>Similar local tracks will keep playing</small>
                      </span>
                    </div>
                    <button
                      type='button'
                      className={`play-queue-autoplay-toggle${isAutoplayEnabled ? ' is-active' : ''}`}
                      aria-label={isAutoplayEnabled ? 'Turn AutoPlay off' : 'Turn AutoPlay on'}
                      aria-pressed={isAutoplayEnabled}
                      tabIndex={showPlayQueue ? 0 : -1}
                      onClick={onToggleAutoplay}
                    >
                      <span className='material-symbols-outlined' aria-hidden='true'>
                        {isAutoplayEnabled ? 'toggle_on' : 'toggle_off'}
                      </span>
                      {isAutoplayEnabled ? 'On' : 'Off'}
                    </button>
                  </div>
                </section>
              )}

              {/* Progress Bar */}
              {lyricsEnabled && hasSyncedLyrics && (
                <SyncedLyricCaption
                  lineKey={currentSyncedLyricKey}
                  text={currentSyncedLyricText}
                  lines={syncedLyrics}
                  currentIndex={currentSyncedLyricIndex}
                  onSeek={seekTo}
                  isVisible={showSyncedLyricCaption}
                />
              )}
              <div className='progress-bar-container'>
                <div
                  className='progress-bar'
                  role='slider'
                  tabIndex={track ? 0 : -1}
                  aria-label='Track progress'
                  aria-disabled={!track}
                  aria-valuemin={0}
                  aria-valuemax={duration}
                  aria-valuenow={currentTime}
                  onClick={(e) => {
                    if (!track) return;
                    seekToPointerPosition(e.currentTarget, e.clientX);
                  }}
                  onPointerDown={(event) => {
                    if (!track || duration <= 0 || event.button !== 0 || !event.isPrimary) return;
                    event.preventDefault();
                    progressDragPointerRef.current = event.pointerId;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    seekToPointerPosition(event.currentTarget, event.clientX);
                  }}
                  onPointerMove={(event) => {
                    if (progressDragPointerRef.current !== event.pointerId) return;
                    seekToPointerPosition(event.currentTarget, event.clientX);
                  }}
                  onPointerUp={(event) => finishProgressDrag(event.pointerId)}
                  onPointerCancel={(event) => finishProgressDrag(event.pointerId)}
                  onLostPointerCapture={(event) => finishProgressDrag(event.pointerId)}
                  onKeyDown={(event) => {
                    if (!track || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
                    event.preventDefault();
                    seekTo(currentTime + (event.key === 'ArrowRight' ? 5 : -5));
                  }}
                >
                  <div
                    className='progress-fill'
                    ref={(element) => {
                      seekbarFillRefs.current[0] = element;
                    }}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <div className='time-display'>
                  <span>{formatTime(currentTime)}</span>
                  <span>
                    <button
                      type='button'
                      className='duration-time-toggle'
                      aria-label={durationTimeAction}
                      aria-pressed={showRemainingTime}
                      title={durationTimeAction}
                      disabled={!track || duration <= 0}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => setShowRemainingTime((showing) => !showing)}
                    >
                      {durationTimeLabel}
                    </button>
                  </span>
                </div>
              </div>

              {androidApp && androidPlayBarStyle === 'trace' && showVisualizer && (
                <AudioVisualizer
                  analyser={visualizerAnalyser}
                  isPlaying={isPlaying}
                  isVisible={state === 'collapsed'}
                  volume={volume}
                  style={visualizerStyle}
                  className='android-trace-visualizer'
                />
              )}

              {/* Controls */}
              <div className='controls expanded-controls'>
                <button
                  className={`control-btn shuffle-btn ${isShuffled ? 'active' : ''}`}
                  onClick={handleShuffle}
                  disabled={!track}
                >
                  <TransportIcon name='shuffle' />
                </button>

                <button className='control-btn' onClick={onPrevious} disabled={!track}>
                  <TransportIcon name='previous' />
                </button>

                <button className='control-btn play-pause' onClick={onPlayPause} disabled={!track}>
                  <PlayPauseIcon isPlaying={isPlaying} />
                </button>

                <button className='control-btn' onClick={onNext} disabled={!track}>
                  <TransportIcon name='next' />
                </button>

                <button
                  className={`control-btn repeat-btn ${repeatMode !== 'off' ? 'active' : ''}`}
                  onClick={handleRepeat}
                  disabled={!track}
                >
                  <TransportIcon name={getRepeatIcon()} />
                </button>
              </div>

              {desktopArtworkLayoutEnabled && (
                <div className='desktop-full-art-volume'>
                  <button
                    type='button'
                    aria-label='Decrease volume'
                    title='Decrease volume'
                    disabled={volume <= 0}
                    onClick={() => onVolumeChange(Math.max(0, volume - 0.05))}
                  >
                    <span className='material-symbols-outlined' aria-hidden='true'>
                      volume_down
                    </span>
                  </button>
                  <input
                    aria-label='Volume'
                    name='playbar-full-art-volume'
                    type='range'
                    min={0}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(event) => onVolumeChange(event.currentTarget.valueAsNumber)}
                    className='desktop-full-art-volume-slider'
                    style={volumeSliderStyle}
                  />
                  <button
                    type='button'
                    aria-label='Increase volume'
                    title='Increase volume'
                    disabled={volume >= 1}
                    onClick={() => onVolumeChange(Math.min(1, volume + 0.05))}
                  >
                    <span className='material-symbols-outlined' aria-hidden='true'>
                      volume_up
                    </span>
                  </button>
                </div>
              )}

              {/* Android: Apple Music-style inline volume row */}
              {useAndroidLayout && (
                <div className='np-android-volume'>
                  <span
                    className='material-symbols-outlined np-android-volume-icon'
                    aria-hidden='true'
                  >
                    {volume === 0 ? 'volume_off' : volume < 0.5 ? 'volume_down' : 'volume_up'}
                  </span>
                  <input
                    aria-label='Volume'
                    name='playbar-android-inline-volume'
                    type='range'
                    min={0}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(event) => onVolumeChange(event.currentTarget.valueAsNumber)}
                    className='np-android-volume-slider'
                    style={volumeSliderStyle}
                  />
                  <span
                    className='material-symbols-outlined np-android-volume-icon'
                    aria-hidden='true'
                  >
                    volume_up
                  </span>
                </div>
              )}

              {/* Android: Apple Music-style bottom icon actions */}
              {useAndroidLayout && (
                <div className='np-android-bottom-actions'>
                  <button
                    type='button'
                    className={`np-android-action${showLyrics ? ' active' : ''}`}
                    aria-pressed={showLyrics}
                    aria-label={showLyrics ? 'Hide lyrics' : 'Show lyrics'}
                    disabled={!lyricsEnabled || !canToggleLyrics}
                    onClick={handleLyricsToggle}
                  >
                    <span className='material-symbols-outlined' aria-hidden='true'>
                      lyrics
                    </span>
                  </button>
                  <button
                    type='button'
                    className={`np-android-action${showSyncedLyrics ? ' active' : ''}`}
                    aria-pressed={showSyncedLyrics}
                    aria-label={
                      showSyncedLyrics ? 'Switch to plain lyrics' : 'Switch to synced lyrics'
                    }
                    disabled={!lyricsEnabled || !plainLyrics.trim() || !hasSyncedLyrics}
                    onClick={() => {
                      const nextSynced = !showSyncedLyrics;
                      setShowSyncedLyrics(nextSynced);
                      if (!showLyrics) updateLyricsVisibility(true);
                    }}
                  >
                    <span className='material-symbols-outlined' aria-hidden='true'>
                      {showSyncedLyrics ? 'music_note' : 'subject'}
                    </span>
                  </button>
                  <button
                    type='button'
                    className={`np-android-action${showPlayQueue ? ' active' : ''}`}
                    aria-pressed={showPlayQueue}
                    aria-label={showPlayQueue ? 'Close play queue' : 'Open play queue'}
                    onClick={() => setShowPlayQueue((visible) => !visible)}
                  >
                    <span className='material-symbols-outlined' aria-hidden='true'>
                      queue_music
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
          {playerWindowMode !== 'normal' && (
            <div className='player-mode-dock'>
              <div className='player-mode-dock-info'>
                <PlayerModeMarquee
                  className='player-mode-dock-title'
                  text={track?.name || 'No Track Selected'}
                />
                <PlayerModeMarquee
                  className='player-mode-dock-subtitle'
                  text={`${track?.artist || 'Unknown Artist'} · ${track?.album || 'Unknown Album'}`}
                />
              </div>
              <div className='player-mode-dock-controls'>
                {playerWindowMode !== 'mini' && (
                  <button
                    type='button'
                    className={`control-btn shuffle-btn ${isShuffled ? 'active' : ''}`}
                    aria-label='Toggle shuffle'
                    aria-pressed={isShuffled}
                    onClick={handleShuffle}
                    disabled={!track}
                  >
                    <TransportIcon name='shuffle' />
                  </button>
                )}
                <button
                  type='button'
                  className='control-btn'
                  aria-label='Previous track'
                  onClick={onPrevious}
                  disabled={!track}
                >
                  <TransportIcon name='previous' />
                </button>
                <button
                  type='button'
                  className='control-btn play-pause'
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  onClick={onPlayPause}
                  disabled={!track}
                >
                  <span className='material-symbols-outlined' aria-hidden='true'>
                    {isPlaying ? 'pause' : 'play_arrow'}
                  </span>
                </button>
                <button
                  type='button'
                  className='control-btn'
                  aria-label='Next track'
                  onClick={onNext}
                  disabled={!track}
                >
                  <TransportIcon name='next' />
                </button>
                {playerWindowMode !== 'mini' && (
                  <button
                    type='button'
                    className={`control-btn repeat-btn ${repeatMode !== 'off' ? 'active' : ''}`}
                    aria-label='Toggle repeat'
                    aria-pressed={repeatMode !== 'off'}
                    onClick={handleRepeat}
                    disabled={!track}
                  >
                    <TransportIcon name={getRepeatIcon()} />
                  </button>
                )}
                {lyricsEnabled && hasSyncedLyrics && (
                  <button
                    type='button'
                    className={`control-btn ${showLyrics ? 'active' : ''}`}
                    aria-label={showLyrics ? 'Hide lyrics' : 'Show lyrics'}
                    aria-pressed={showLyrics}
                    onClick={handleLyricsToggle}
                  >
                    <span className='material-symbols-outlined' aria-hidden='true'>
                      lyrics
                    </span>
                  </button>
                )}
              </div>
              <button type='button' className='player-mode-exit' onClick={onExitPlayerMode}>
                <span className='material-symbols-outlined' aria-hidden='true'>
                  close_fullscreen
                </span>
              </button>
              <div className='player-mode-dock-progress mini-progress-container'>
                <span className='mini-time'>{formatTime(currentTime)}</span>
                <div className='mini-progress-input-wrap'>
                  <div className='mini-progress-track' aria-hidden='true'>
                    <div
                      className='mini-progress-track-fill'
                      ref={(element) => {
                        seekbarFillRefs.current[1] = element;
                      }}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <input
                    aria-label='Track progress'
                    name='playbar-dock-track-progress'
                    className='mini-progress-bar'
                    ref={(element) => {
                      seekbarInputRefs.current[0] = element;
                    }}
                    type='range'
                    min={0}
                    max={duration || 0}
                    step={0.1}
                    value={Math.min(currentTime, duration)}
                    onChange={(event) => seekTo(event.currentTarget.valueAsNumber)}
                    disabled={!track}
                  />
                </div>
                <span className='mini-time'>
                  <button
                    type='button'
                    className='duration-time-toggle'
                    aria-label={durationTimeAction}
                    aria-pressed={showRemainingTime}
                    title={durationTimeAction}
                    disabled={!track || duration <= 0}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => setShowRemainingTime((showing) => !showing)}
                  >
                    {durationTimeLabel}
                  </button>
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Collapsed View - Mini Player */}
        <div
          ref={miniPlayerRef}
          className={`mini-player ${showMiniLyricsInline ? 'showing-mini-lyrics' : ''}`}
          onPointerDown={handleDragStart}
          aria-hidden={state === 'expanded'}
          data-playback-state={isPlaying ? 'playing' : 'paused'}
        >
          <div
            className={`track-info-mini ${showMiniLyricsInline ? 'showing-mini-lyrics' : ''}`}
            role={androidApp || useDesktopAlbumArtOnlyOpen ? undefined : 'button'}
            tabIndex={
              androidApp ? undefined : useDesktopAlbumArtOnlyOpen || state === 'expanded' ? -1 : 0
            }
            aria-label={androidApp || useDesktopAlbumArtOnlyOpen ? undefined : 'Expand player'}
            onClick={androidApp || useDesktopAlbumArtOnlyOpen ? undefined : handleAlbumArtClick}
            onKeyDown={
              androidApp || useDesktopAlbumArtOnlyOpen
                ? undefined
                : (event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    handleAlbumArtClick();
                  }
            }
          >
            <div
              className='album-art-mini'
              role={canOpenNowPlayingFromAlbumArt ? 'button' : undefined}
              tabIndex={canOpenNowPlayingFromAlbumArt && state !== 'expanded' ? 0 : -1}
              aria-label={canOpenNowPlayingFromAlbumArt ? 'Open Now Playing' : undefined}
              onClick={canOpenNowPlayingFromAlbumArt ? handleAlbumArtClick : undefined}
              onKeyDown={
                canOpenNowPlayingFromAlbumArt
                  ? (event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return;
                      event.preventDefault();
                      handleAlbumArtClick();
                    }
                  : undefined
              }
            >
              {!trackArtworkUrl && <div className='default-art-mini'>{DEFAULT_ALBUM_ART}</div>}
              <TrackImageCrossfade
                src={trackArtworkUrl ?? null}
                alt={track?.album ?? ''}
                className='album-art-mini-crossfade'
              />
            </div>
            <div className='mini-track-info-copy'>
              <div className='text-info'>
                <PlayerModeMarquee
                  className='track-name-mini android-mini-marquee'
                  text={track?.name || 'No Track'}
                />
                <PlayerModeMarquee
                  className='artist-name-mini android-mini-marquee'
                  text={track?.artist || 'Unknown'}
                />
              </div>
            </div>
          </div>

          {/* Mini Progress Bar */}
          <div className='mini-progress-container'>
            <span className='mini-time'>{formatTime(currentTime)}</span>
            <div className='mini-progress-input-wrap'>
              <div className='mini-progress-track' aria-hidden='true'>
                <div
                  className='mini-progress-track-fill'
                  ref={(element) => {
                    seekbarFillRefs.current[2] = element;
                  }}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <input
                aria-label='Track progress'
                name='playbar-mini-track-progress'
                className='mini-progress-bar'
                ref={(element) => {
                  seekbarInputRefs.current[1] = element;
                }}
                type='range'
                min={0}
                max={duration || 0}
                step={0.1}
                value={Math.min(currentTime, duration)}
                onChange={(e) => seekTo(e.currentTarget.valueAsNumber)}
                disabled={!track}
              />
            </div>
            <span className='mini-time'>
              <button
                type='button'
                className='duration-time-toggle'
                aria-label={durationTimeAction}
                aria-pressed={showRemainingTime}
                title={durationTimeAction}
                disabled={!track || duration <= 0}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => setShowRemainingTime((showing) => !showing)}
              >
                {durationTimeLabel}
              </button>
            </span>
          </div>

          {/* Controls */}
          <div
            className={`mini-player-control-cluster ${showMiniLyricsInline && !androidApp ? 'showing-mini-lyrics' : ''}`}
          >
            {showMiniLyricsInline && !androidApp ? (
              <MiniSyncedLyrics text={currentSyncedLyricText} />
            ) : (
              <div className='controls'>
                {(!isCompactPlayBar || useFloatingDesktopPlayBar || useAndroidFloatingLayout) &&
                  shuffleControl}
                <button
                  className='control-btn mini-previous-button'
                  onClick={onPrevious}
                  disabled={!track}
                >
                  <TransportIcon name='previous' />
                </button>
                <button className='control-btn play-pause' onClick={onPlayPause} disabled={!track}>
                  <PlayPauseIcon isPlaying={isPlaying} />
                </button>
                <button className='control-btn mini-next-button' onClick={onNext} disabled={!track}>
                  <TransportIcon name='next' />
                </button>
                {(!isCompactPlayBar || useFloatingDesktopPlayBar || useAndroidFloatingLayout) &&
                  repeatControl}
              </div>
            )}
          </div>

          {androidApp && isMiniSyncedLyricsVisible && (
            <div className='android-mini-synced-lyrics' aria-live='polite'>
              <MiniSyncedLyrics text={currentSyncedLyricText} />
            </div>
          )}

          <div className='mini-player-actions'>
            <div className='mini-lyrics-transport' aria-hidden={!isMiniSyncedLyricsVisible}>
              <button
                type='button'
                className='control-btn mini-lyrics-transport-btn'
                aria-label='Previous track'
                onClick={(event) => {
                  event.stopPropagation();
                  onPrevious();
                }}
                disabled={!track || !isMiniSyncedLyricsVisible}
                tabIndex={isMiniSyncedLyricsVisible ? 0 : -1}
              >
                <TransportIcon name='previous' />
              </button>
              <button
                type='button'
                className='control-btn mini-lyrics-transport-btn play-pause'
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={(event) => {
                  event.stopPropagation();
                  onPlayPause();
                }}
                disabled={!track || !isMiniSyncedLyricsVisible}
                tabIndex={isMiniSyncedLyricsVisible ? 0 : -1}
              >
                <PlayPauseIcon isPlaying={isPlaying} />
              </button>
              <button
                type='button'
                className='control-btn mini-lyrics-transport-btn'
                aria-label='Next track'
                onClick={(event) => {
                  event.stopPropagation();
                  onNext();
                }}
                disabled={!track || !isMiniSyncedLyricsVisible}
                tabIndex={isMiniSyncedLyricsVisible ? 0 : -1}
              >
                <TransportIcon name='next' />
              </button>
            </div>
            {lyricsEnabled &&
              showSyncedLyricsOnPlayBar &&
              hasSyncedLyrics &&
              (showInlineLyricsControl || useAndroidFloatingLayout) &&
              renderLyricsControl(false)}
            {useFloatingDesktopPlayBar && renderVolumeControl(false)}
            {!useFloatingDesktopPlayBar &&
              showInlineVolumeControl &&
              !useAndroidFloatingLayout &&
              renderVolumeControl(false)}
            {(hasOverflowControls || useAndroidFloatingLayout) && !useFloatingDesktopPlayBar && (
              <div className='more-options'>
                <button
                  aria-label='More options'
                  aria-expanded={showOptionsMenu}
                  className='control-btn more-options-button'
                  onClick={() => {
                    setShowOptionsMenu(!showOptionsMenu);
                    setShowVolumeSlider(false);
                  }}
                >
                  <span className='material-symbols-outlined'>
                    {useFloatingDesktopPlayBar || androidApp ? 'more_horiz' : 'menu'}
                  </span>
                </button>
                {showOptionsMenu && (
                  <div className='more-options-menu'>
                    {isCompactPlayBar && !useAndroidFloatingLayout && (
                      <>
                        <button
                          aria-pressed={isShuffled}
                          className='more-options-item'
                          onClick={handleShuffle}
                          disabled={!track}
                        >
                          <TransportIcon name='shuffle' />
                          <span>Shuffle</span>
                        </button>
                        <button
                          aria-pressed={repeatMode !== 'off'}
                          className='more-options-item'
                          onClick={handleRepeat}
                          disabled={!track}
                        >
                          <TransportIcon name={getRepeatIcon()} />
                          <span>
                            Repeat:{' '}
                            {repeatMode === 'off' ? 'Off' : repeatMode === 'one' ? 'One' : 'All'}
                          </span>
                        </button>
                      </>
                    )}
                    {lyricsEnabled &&
                      showSyncedLyricsOnPlayBar &&
                      hasSyncedLyrics &&
                      !showInlineLyricsControl &&
                      !useAndroidFloatingLayout &&
                      renderLyricsControl(true)}
                    {(!showInlineVolumeControl || useAndroidFloatingLayout) &&
                      renderVolumeControl(true)}
                    {isDesktopApp && !showInlineMiniPlayerControl && (
                      <button
                        type='button'
                        className='more-options-item'
                        aria-label='Enter mini player mode'
                        onClick={onEnterMiniPlayer}
                      >
                        <span className='material-symbols-outlined' aria-hidden='true'>
                          picture_in_picture_alt
                        </span>
                        <span>Mini player</span>
                      </button>
                    )}
                    {isDesktopApp && !showInlineFullscreenPlayerControl && (
                      <button
                        type='button'
                        className='more-options-item'
                        aria-label='Enter fullscreen player mode'
                        onClick={onEnterFullscreenPlayer}
                      >
                        <span className='material-symbols-outlined' aria-hidden='true'>
                          fullscreen
                        </span>
                        <span>Fullscreen player</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {androidApp && useAndroidFloatingLayout && (
              <button
                type='button'
                className='control-btn android-mini-queue-toggle'
                aria-label='Open play queue'
                title='Open play queue'
                onClick={(event) => {
                  event.stopPropagation();
                  setShowPlayQueue(true);
                  handleExpand();
                }}
              >
                <span className='material-symbols-outlined' aria-hidden='true'>
                  queue_music
                </span>
              </button>
            )}

            {isDesktopApp && (
              <>
                {showInlineMiniPlayerControl && (
                  <button
                    type='button'
                    className='control-btn player-mode-entry'
                    aria-label='Enter mini player mode'
                    title='Enter mini player mode'
                    onClick={onEnterMiniPlayer}
                  >
                    <span className='material-symbols-outlined' aria-hidden='true'>
                      picture_in_picture_alt
                    </span>
                  </button>
                )}
                {showInlineFullscreenPlayerControl && (
                  <button
                    type='button'
                    className='control-btn player-mode-entry'
                    aria-label='Enter fullscreen player mode'
                    title='Enter fullscreen player mode'
                    onClick={onEnterFullscreenPlayer}
                  >
                    <span className='material-symbols-outlined' aria-hidden='true'>
                      fullscreen
                    </span>
                  </button>
                )}
              </>
            )}
            <button
              className='control-btn expand-btn'
              onClick={handleAlbumArtClick}
              aria-label='Expand player'
            >
              <span className='material-symbols-outlined'>open_in_full</span>
            </button>
          </div>
        </div>
      </div>
      {confirmTrackDeletion &&
        createPortal(
          <div
            ref={trackDeletionBackdropRef}
            className='track-delete-confirm-backdrop'
            role='presentation'
          >
            <section
              className='track-delete-confirm-dialog'
              role='alertdialog'
              aria-modal='true'
              aria-labelledby='track-delete-confirm-title'
              aria-describedby='track-delete-confirm-description'
            >
              <span
                className='material-symbols-outlined track-delete-confirm-icon'
                aria-hidden='true'
              >
                delete_forever
              </span>
              <h2 id='track-delete-confirm-title'>Remove track from library?</h2>
              <p id='track-delete-confirm-description'>
                Remove <strong>{confirmTrackDeletion.name}</strong> from Luna’s library and active
                queue? The audio file itself will not be deleted.
              </p>
              <div className='track-delete-confirm-actions'>
                <button
                  type='button'
                  className='track-delete-confirm-cancel'
                  ref={deleteConfirmationCancelRef}
                  onClick={() => setConfirmTrackDeletion(null)}
                >
                  Cancel
                </button>
                <button
                  type='button'
                  className='track-delete-confirm-remove'
                  onClick={() => {
                    onDeleteTrackFromLibrary?.(confirmTrackDeletion);
                    setConfirmTrackDeletion(null);
                  }}
                >
                  Remove from library
                </button>
              </div>
            </section>
          </div>,
          document.body
        )}
    </>
  );
};

export default PlayBar;
