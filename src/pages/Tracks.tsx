import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Playlist, Track } from '../services/MusicLibrary';
import TrackQueueContextMenu from '../components/TrackQueueContextMenu';
import ShufflePlayButton from '../components/ShufflePlayButton';
import AlphaNumericIndex, {
  buildAlphaNumericIndex,
  getAdaptiveIndexRailLayout,
  getAlphaNumericLabel,
  type AlphaNumericIndexEntry,
} from '../components/AlphaNumericIndex';
import { getAlbumArtistName, getArtistGroupNames } from '../utils/artistCredits';
import { getLibraryItemHash } from '../utils/libraryNavigation';
import { compareAlphaNumericFirst, sortByTrackTitle } from '../utils/alphaNumericSort';
import { useAndroidAlbumArtwork } from '../hooks/useAndroidAlbumArtwork';
import type { MusicLibraryScanProgress } from '../types/electron';
import './Tracks.css';

const TRACK_ROW_HEIGHT = 56;
const TRACK_LIST_OVERSCAN = 12;

type SortField = 'name' | 'artist' | 'album' | 'genre' | 'year' | 'duration';

const formatDuration = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

interface TrackRowProps {
  track: Track;
  index: number;
  isPlaying: boolean;
  isSearchTarget: boolean;
  onPlayTrack: (track: Track, queueTracks?: Track[]) => void;
  queueTracks: Track[];
  style?: CSSProperties;
}

const TrackRow = memo(
  ({ track, index, isPlaying, isSearchTarget, onPlayTrack, queueTracks, style }: TrackRowProps) => {
    const navigate = useNavigate();
    const { elementRef, imageUrl } = useAndroidAlbumArtwork(track);
    const primaryArtist = getArtistGroupNames(track.artist, track.albumArtist)[0] ?? track.artist;
    return (
      <div
        data-track-id={track.id}
        id={`track-row-${track.id}`}
        className={`track-item ${index % 2 === 0 ? 'track-item-odd' : 'track-item-even'} ${isPlaying ? 'playing' : ''}${isSearchTarget ? ' search-target' : ''}`}
        style={style}
      >
        <span className='track-number' aria-hidden='true'>
          {index + 1}
        </span>
        <div className='track-title-cell'>
          <div ref={elementRef} className='track-art-thumb'>
            {imageUrl ? (
              <img src={imageUrl} alt='' loading='lazy' decoding='async' width={38} height={38} />
            ) : (
              <span className='material-symbols-outlined' aria-hidden='true'>
                music_note
              </span>
            )}
            <button
              className='track-art-play'
              type='button'
              aria-label={`Play ${track.name}`}
              onClick={() => onPlayTrack(track, queueTracks)}
            >
              <span className='material-symbols-outlined' aria-hidden='true'>
                play_arrow
              </span>
            </button>
          </div>
          <button
            className='track-name track-play-button'
            type='button'
            title={`Play ${track.name}`}
            onClick={() => onPlayTrack(track, queueTracks)}
          >
            {track.name}
          </button>
        </div>
        <div className='track-artist' title={track.artist}>
          <span className='track-artist-credit'>
            <button
              className='track-library-link'
              type='button'
              title={`View artist ${primaryArtist}`}
              onClick={() => navigate(`/artists${getLibraryItemHash('artist', primaryArtist)}`)}
            >
              {track.artist}
            </button>
          </span>
        </div>
        <button
          className='track-album track-library-link'
          type='button'
          title={`View album ${track.album}`}
          onClick={() =>
            navigate(
              `/albums${getLibraryItemHash(
                'album',
                track.album,
                getAlbumArtistName(track.artist, track.albumArtist)
              )}`
            )
          }
        >
          {track.album}
        </button>
        {track.genre ? (
          <button
            className='track-genre track-library-link'
            type='button'
            title={`View genre ${track.genre}`}
            onClick={() => navigate(`/genres${getLibraryItemHash('genre', track.genre ?? '')}`)}
          >
            {track.genre}
          </button>
        ) : (
          <div className='track-genre' title=''>
            —
          </div>
        )}
        <div className='track-year'>{track.year || '—'}</div>
        <div className='track-duration'>{formatDuration(track.duration)}</div>
      </div>
    );
  }
);

interface VirtualizedTrackRowsProps {
  tracks: Track[];
  selectedTrackId: string | null;
  searchTargetTrackId: string | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, queueTracks?: Track[]) => void;
  onVisibleIndexChange: (index: number) => void;
}

const VirtualizedTrackRows = memo(
  ({
    tracks,
    selectedTrackId,
    searchTargetTrackId,
    isPlaying,
    onPlayTrack,
    onVisibleIndexChange,
  }: VirtualizedTrackRowsProps) => {
    const [visibleRange, setVisibleRange] = useState({ start: 0, end: 40 });

    useEffect(() => {
      const scrollContainer = document.querySelector<HTMLElement>('.page-content');
      if (!scrollContainer) return undefined;

      let animationFrame = 0;
      const updateVisibleRange = () => {
        window.cancelAnimationFrame(animationFrame);
        animationFrame = window.requestAnimationFrame(() => {
          const list = document.getElementById('virtualized-track-list');
          if (!list) return;
          const scrollContainerRect = scrollContainer.getBoundingClientRect();
          const listRect = list.getBoundingClientRect();
          const listTop =
            scrollContainer.scrollTop +
            listRect.top -
            scrollContainerRect.top -
            scrollContainer.clientTop;
          const scrollportTop = scrollContainerRect.top + scrollContainer.clientTop;
          const navbarBottom =
            document.querySelector<HTMLElement>('.top-navbar')?.getBoundingClientRect().bottom ??
            scrollportTop;
          const visibleTop = Math.max(0, navbarBottom - scrollportTop);
          const firstVisibleIndex = Math.max(
            0,
            Math.min(
              tracks.length - 1,
              Math.floor((scrollContainer.scrollTop + visibleTop - listTop) / TRACK_ROW_HEIGHT)
            )
          );
          const visibleCount = Math.ceil(scrollContainer.clientHeight / TRACK_ROW_HEIGHT);
          const start = Math.max(0, firstVisibleIndex - TRACK_LIST_OVERSCAN);
          const end = Math.min(
            tracks.length,
            firstVisibleIndex + visibleCount + TRACK_LIST_OVERSCAN
          );
          setVisibleRange((current) =>
            current.start === start && current.end === end ? current : { start, end }
          );
          onVisibleIndexChange(firstVisibleIndex);
        });
      };

      updateVisibleRange();
      scrollContainer.addEventListener('scroll', updateVisibleRange, { passive: true });
      window.addEventListener('resize', updateVisibleRange);
      return () => {
        window.cancelAnimationFrame(animationFrame);
        scrollContainer.removeEventListener('scroll', updateVisibleRange);
        window.removeEventListener('resize', updateVisibleRange);
      };
    }, [onVisibleIndexChange, tracks.length]);

    return (
      <div
        id='virtualized-track-list'
        className='track-list track-list-virtualized'
        style={{ height: Math.max(0, tracks.length * TRACK_ROW_HEIGHT - 4) }}
      >
        {tracks.slice(visibleRange.start, visibleRange.end).map((track, offset) => {
          const index = visibleRange.start + offset;
          return (
            <TrackRow
              key={track.id}
              track={track}
              index={index}
              isPlaying={selectedTrackId === track.id && isPlaying}
              isSearchTarget={track.id === searchTargetTrackId}
              onPlayTrack={onPlayTrack}
              queueTracks={tracks}
              style={{
                position: 'absolute',
                top: index * TRACK_ROW_HEIGHT,
                left: 0,
                right: 0,
                height: TRACK_ROW_HEIGHT - 4,
              }}
            />
          );
        })}
      </div>
    );
  }
);

interface TracksPageProps {
  tracks: Track[];
  selectedTrackId: string | null;
  isPlaying: boolean;
  isLoading: boolean;
  scanProgress: MusicLibraryScanProgress | null;
  libraryError: string | null;
  isDesktopApp: boolean;
  isAndroidApp: boolean;
  onPlayTrack: (track: Track, queueTracks?: Track[]) => void;
  onShufflePlay: (tracks: Track[]) => void;
  onQueueTracks: (tracks: Track[], playNext: boolean) => void;
  playlists: Playlist[];
  onAddTracksToPlaylist: (playlistId: string, tracks: Track[]) => void;
  onEditTrack?: (track: Track) => void;
  onSyncTrack?: (track: Track) => void;
  onAddMusicFolder: () => void;
}

const TracksPage = ({
  tracks,
  selectedTrackId,
  isPlaying,
  isLoading,
  scanProgress,
  libraryError,
  isDesktopApp,
  isAndroidApp,
  onPlayTrack,
  onShufflePlay,
  onQueueTracks,
  playlists,
  onAddTracksToPlaylist,
  onEditTrack,
  onSyncTrack,
  onAddMusicFolder,
}: TracksPageProps) => {
  const [searchParams] = useSearchParams();
  const requestedTrackId = searchParams.get('track');
  const [sortBy, setSortBy] = useState<SortField>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const sortedTracks = useMemo(() => {
    if (sortBy === 'name') return sortByTrackTitle(tracks, sortDirection);
    return [...tracks].sort((a, b) => {
      const aValue = a[sortBy] ?? '';
      const bValue = b[sortBy] ?? '';
      return compareAlphaNumericFirst(aValue, bValue, sortDirection);
    });
  }, [sortBy, sortDirection, tracks]);

  const trackIndexEntries = useMemo(() => {
    return buildAlphaNumericIndex(
      sortedTracks,
      (track) => (sortBy === 'name' ? track.name.trim() : track[sortBy]),
      (track) => `track-row-${track.id}`
    );
  }, [sortBy, sortedTracks]);
  const [activeIndexTargetId, setActiveIndexTargetId] = useState<string | null>(
    trackIndexEntries[0]?.targetId ?? null
  );
  const trackIndexById = useMemo(
    () => new Map(sortedTracks.map((track, index) => [track.id, index])),
    [sortedTracks]
  );
  const [trackIndexRailLayout, setTrackIndexRailLayout] = useState({ height: 0, top: 0 });

  useLayoutEffect(() => {
    let animationFrame = 0;
    const measureRail = () => {
      const list = document.getElementById('virtualized-track-list');
      if (!list) return;

      const scrollContainer = document.querySelector<HTMLElement>('.page-content');
      const topNavbar = document.querySelector<HTMLElement>('.top-navbar');
      const scrollContainerRect = scrollContainer?.getBoundingClientRect();
      const scrollContainerPaddingTop = scrollContainer
        ? Number.parseFloat(window.getComputedStyle(scrollContainer).paddingTop) || 0
        : 0;
      const contentTop =
        (scrollContainerRect?.top ?? 0) +
        (scrollContainer?.clientTop ?? 0) +
        scrollContainerPaddingTop;
      const viewportTop = Math.max(topNavbar?.getBoundingClientRect().bottom ?? 0, contentTop);
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      const overlayTops = ['.play-bar', '.android-dock'].flatMap((selector) => {
        const overlay = document.querySelector<HTMLElement>(selector);
        if (!overlay) return [];
        const styles = window.getComputedStyle(overlay);
        const { height, top } = overlay.getBoundingClientRect();
        return styles.display === 'none' || styles.visibility === 'hidden' || height <= 0
          ? []
          : [top];
      });
      const viewportBottom = Math.min(viewportHeight, ...overlayTops);
      const nextLayout = getAdaptiveIndexRailLayout(
        list.getBoundingClientRect().height,
        viewportTop,
        viewportBottom
      );
      const stickyTop =
        nextLayout.top -
        (scrollContainerRect?.top ?? 0) -
        (scrollContainer?.clientTop ?? 0) -
        scrollContainerPaddingTop;
      const nextRailLayout = { ...nextLayout, top: stickyTop };

      setTrackIndexRailLayout((current) =>
        Math.abs(current.height - nextRailLayout.height) < 0.5 &&
        Math.abs(current.top - nextRailLayout.top) < 0.5
          ? current
          : nextRailLayout
      );
    };
    const scheduleMeasure = () => {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(measureRail);
    };

    measureRail();
    window.addEventListener('resize', scheduleMeasure);
    window.visualViewport?.addEventListener('resize', scheduleMeasure);

    const resizeObserver = new ResizeObserver(scheduleMeasure);
    const observedElements = [
      document.getElementById('virtualized-track-list'),
      document.querySelector<HTMLElement>('.top-navbar'),
      document.querySelector<HTMLElement>('.page-content'),
      document.querySelector<HTMLElement>('.play-bar'),
      document.querySelector<HTMLElement>('.android-dock'),
    ];
    observedElements.forEach((element) => {
      if (element) resizeObserver.observe(element);
    });

    const overlays = observedElements
      .slice(3)
      .filter((element): element is HTMLElement => !!element);
    overlays.forEach((overlay) => {
      overlay.addEventListener('transitionend', scheduleMeasure);
    });
    const mutationObserver = new MutationObserver(scheduleMeasure);
    [document.querySelector<HTMLElement>('.app'), ...overlays].forEach((element) => {
      if (element) {
        mutationObserver.observe(element, {
          attributes: true,
          attributeFilter: ['class', 'style'],
        });
      }
    });

    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener('resize', scheduleMeasure);
      window.visualViewport?.removeEventListener('resize', scheduleMeasure);
      resizeObserver.disconnect();
      overlays.forEach((overlay) => {
        overlay.removeEventListener('transitionend', scheduleMeasure);
      });
      mutationObserver.disconnect();
    };
  }, [trackIndexEntries.length]);

  useEffect(() => {
    if (!requestedTrackId) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const trackIndex = trackIndexById.get(requestedTrackId);
      const scrollContainer = document.querySelector<HTMLElement>('.page-content');
      const list = document.getElementById('virtualized-track-list');
      if (trackIndex === undefined || !scrollContainer || !list) return;
      const listTop =
        scrollContainer.scrollTop +
        list.getBoundingClientRect().top -
        scrollContainer.getBoundingClientRect().top -
        scrollContainer.clientTop;
      const navbarHeight =
        document.querySelector<HTMLElement>('.top-navbar')?.getBoundingClientRect().height ?? 0;
      scrollContainer.scrollTo({
        top: listTop + trackIndex * TRACK_ROW_HEIGHT - navbarHeight,
        behavior: 'smooth',
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [requestedTrackId, trackIndexById]);

  const updateActiveIndex = useCallback(
    (visibleIndex: number) => {
      const visibleTrack = sortedTracks[visibleIndex];
      if (!visibleTrack) return;
      const label = getAlphaNumericLabel(
        sortBy === 'name' ? visibleTrack.name.trim() : visibleTrack[sortBy]
      );
      const targetId = trackIndexEntries.find((entry) => entry.label === label)?.targetId ?? null;
      setActiveIndexTargetId((current) => (current === targetId ? current : targetId));
    },
    [sortBy, sortedTracks, trackIndexEntries]
  );

  const jumpToTrackIndex = useCallback(
    (entry: AlphaNumericIndexEntry) => {
      const trackIndex = trackIndexById.get(entry.targetId.slice('track-row-'.length));
      const scrollContainer = document.querySelector<HTMLElement>('.page-content');
      const list = document.getElementById('virtualized-track-list');
      if (trackIndex === undefined || !scrollContainer || !list) return;
      setActiveIndexTargetId(entry.targetId);
      const listTop =
        scrollContainer.scrollTop +
        list.getBoundingClientRect().top -
        scrollContainer.getBoundingClientRect().top -
        scrollContainer.clientTop;
      const navbarHeight =
        document.querySelector<HTMLElement>('.top-navbar')?.getBoundingClientRect().height ?? 0;
      scrollContainer.scrollTo({
        top: listTop + trackIndex * TRACK_ROW_HEIGHT - navbarHeight,
        behavior: 'smooth',
      });
    },
    [trackIndexById]
  );

  const handleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(field);
      setSortDirection('asc');
    }
  };

  return (
    <div
      className={`tracks-page indexed-page-layout ${trackIndexEntries.length ? 'has-index' : ''}`}
    >
      <div className='indexed-page-content'>
        <header className='page-header'>
          <div>
            <h1>{isAndroidApp ? 'Songs' : 'Tracks'}</h1>
            <p className='track-count'>{tracks.length} tracks</p>
          </div>
          <ShufflePlayButton
            disabled={tracks.length === 0 || isLoading}
            onClick={() => onShufflePlay(sortedTracks)}
          />
        </header>

        {libraryError && (
          <p className='library-message library-error' role='alert'>
            {libraryError}
          </p>
        )}

        {isLoading && tracks.length > 0 && (
          <p className='library-message' role='status'>
            {scanProgress?.phase === 'discovering' || !scanProgress?.total
              ? 'Finding music files…'
              : `Reading music files: ${scanProgress.scanned.toLocaleString()} of ${scanProgress.total.toLocaleString()}…`}{' '}
            You can start listening while the scan continues.
          </p>
        )}

        {tracks.length === 0 && isLoading ? (
          <p className='library-message' role='status'>
            {scanProgress?.phase === 'reading' && scanProgress.total > 0
              ? `Reading music files: ${scanProgress.scanned.toLocaleString()} of ${scanProgress.total.toLocaleString()}…`
              : 'Finding music files…'}
          </p>
        ) : tracks.length === 0 ? (
          <section className='library-empty-state'>
            <span className='material-symbols-outlined' aria-hidden='true'>
              library_music
            </span>
            <h2>Your music library is empty</h2>
            <p>
              {isDesktopApp
                ? 'Choose a folder containing your music files to add them to Luna.'
                : isAndroidApp
                  ? 'Scan audio files available in your Android media library.'
                  : 'Local music folders can be indexed and played in the Luna desktop app.'}
            </p>
            {(isDesktopApp || isAndroidApp) && (
              <button className='add-music-folder-button' type='button' onClick={onAddMusicFolder}>
                <span className='material-symbols-outlined' aria-hidden='true'>
                  {isAndroidApp ? 'library_music' : 'folder_open'}
                </span>
                {isAndroidApp ? 'Scan Device Library' : 'Add Music Folder'}
              </button>
            )}
          </section>
        ) : (
          <>
            <div className='track-list-header'>
              <span aria-hidden='true' />
              {(
                [
                  ['name', 'Name'],
                  ['artist', 'Artist'],
                  ['album', 'Album'],
                  ['genre', 'Genre'],
                  ['year', 'Year'],
                  ['duration', 'Duration'],
                ] as Array<[SortField, string]>
              ).map(([field, label]) => (
                <button
                  key={field}
                  type='button'
                  className={`sort-button ${sortBy === field ? 'active' : ''}`}
                  aria-label={
                    sortBy === field
                      ? `${label}, sorted ${sortDirection === 'asc' ? 'ascending' : 'descending'}`
                      : label
                  }
                  onClick={() => handleSort(field)}
                >
                  <span>{label}</span>
                  {sortBy === field && (
                    <span className='material-symbols-outlined sort-icon' aria-hidden='true'>
                      {sortDirection === 'asc' ? 'arrow_upward' : 'arrow_downward'}
                    </span>
                  )}
                </button>
              ))}
              <span aria-hidden='true' />
            </div>

            <div className='track-list-index-region'>
              <TrackQueueContextMenu
                tracks={sortedTracks}
                onQueueTracks={onQueueTracks}
                playlists={playlists}
                onAddTracksToPlaylist={onAddTracksToPlaylist}
                onEditTrack={isDesktopApp ? onEditTrack : undefined}
                onSyncTrack={isDesktopApp ? onSyncTrack : undefined}
              >
                <VirtualizedTrackRows
                  tracks={sortedTracks}
                  selectedTrackId={selectedTrackId}
                  searchTargetTrackId={requestedTrackId}
                  isPlaying={isPlaying}
                  onPlayTrack={onPlayTrack}
                  onVisibleIndexChange={updateActiveIndex}
                />
              </TrackQueueContextMenu>
              {trackIndexEntries.length > 0 && (
                <AlphaNumericIndex
                  entries={trackIndexEntries}
                  ariaLabel='Track list index'
                  scrollContainerSelector='.page-content'
                  stickyWithinContainer
                  railHeight={trackIndexRailLayout.height}
                  stickyTop={trackIndexRailLayout.top}
                  activeTargetId={activeIndexTargetId}
                  onJumpToEntry={jumpToTrackIndex}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default memo(TracksPage);
