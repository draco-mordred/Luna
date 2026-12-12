import { memo, useState, useRef, useEffect, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { Provider, Session } from '@supabase/supabase-js';
import type { MusicLibraryResponse } from '../../types/electron';
import type { Track } from '../../services/MusicLibrary';
import { buildSearchGroups } from '../../services/search';
import {
  addNativeOAuthCallbackListener,
  getSupabaseClient,
  handleOAuthCallback,
  isSupabaseConfigured,
  signInWithOAuth,
} from '../../services/supabaseAuth';
import './TopNavbar.css';

interface TopNavbarProps {
  tracks: Track[];
  isDesktopApp: boolean;
  isAndroidApp: boolean;
  isAndroidPreview: boolean;
  androidLibrarySearchQuery: string;
  onAndroidLibrarySearchQueryChange: (query: string) => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSelectMusicFolders: () => Promise<MusicLibraryResponse | null>;
  onRescanMusicLibrary: () => Promise<MusicLibraryResponse>;
}

type Section =
  'home' | 'library' | 'browse' | 'radio' | 'search' | 'settings' | 'playlists' | 'queue';
type TabType = 'tracks' | 'albums' | 'artists' | 'composer' | 'genres';
type AndroidUsbSyncNotice = {
  phase: 'started' | 'preparing' | 'copying' | 'manifest' | 'completed' | 'failed';
  current: number;
  total: number;
  trackName: string;
};

const LIBRARY_TABS: Array<{ id: TabType; label: string; icon: string }> = [
  { id: 'tracks', label: 'Tracks', icon: 'music_note' },
  { id: 'albums', label: 'Albums', icon: 'album' },
  { id: 'artists', label: 'Artists', icon: 'person' },
  { id: 'composer', label: 'Composers', icon: 'edit_note' },
  { id: 'genres', label: 'Genres', icon: 'style' },
];

const SETTINGS_TABS = [
  { id: 'appearance', label: 'Appearance', icon: 'palette' },
  { id: 'library', label: 'Library', icon: 'library_music' },
  { id: 'playback', label: 'Playback', icon: 'graphic_eq' },
  { id: 'nowplaying', label: 'Now Playing', icon: 'lyrics' },
  { id: 'about', label: 'About', icon: 'info' },
];

const SECTION_TITLES: Record<Section, string> = {
  home: 'Home',
  library: 'Library',
  browse: 'Browse',
  radio: 'Radio',
  search: 'Search',
  settings: 'Settings',
  playlists: 'Playlists',
  queue: 'Play queue',
};

const TopNavbar = ({
  tracks,
  isDesktopApp,
  isAndroidApp,
  isAndroidPreview,
  androidLibrarySearchQuery,
  onAndroidLibrarySearchQueryChange,
  sidebarOpen,
  onToggleSidebar,
  onSelectMusicFolders,
  onRescanMusicLibrary,
}: TopNavbarProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const [isAndroidLibrarySearchVisible, setIsAndroidLibrarySearchVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [authBusy, setAuthBusy] = useState<Provider | 'signout' | 'finishing' | null>(null);
  const [authError, setAuthError] = useState('');
  const authTimeoutRef = useRef<number | null>(null);
  const processedAuthCallbacksRef = useRef(new Set<string>());
  const settingsMenuRef = useRef<HTMLDivElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const androidLibrarySearchInputRef = useRef<HTMLInputElement>(null);
  const [androidUsbSyncNotice, setAndroidUsbSyncNotice] = useState<AndroidUsbSyncNotice | null>(
    null
  );

  const searchGroups = useMemo(() => buildSearchGroups(tracks, searchQuery), [searchQuery, tracks]);

  useEffect(() => {
    if (isSearchExpanded) searchInputRef.current?.focus();
  }, [isSearchExpanded]);

  useEffect(() => {
    if (isAndroidLibrarySearchVisible) androidLibrarySearchInputRef.current?.focus();
  }, [isAndroidLibrarySearchVisible]);

  useEffect(() => {
    if (!isAndroidApp) return undefined;
    let clearNoticeTimeout = 0;
    const handleUsbSyncProgress = (event: Event) => {
      const notice = (event as CustomEvent<AndroidUsbSyncNotice>).detail;
      if (
        !notice ||
        !['started', 'preparing', 'copying', 'manifest', 'completed', 'failed'].includes(
          notice.phase
        ) ||
        !Number.isInteger(notice.current) ||
        !Number.isInteger(notice.total) ||
        typeof notice.trackName !== 'string' ||
        notice.current < 0 ||
        notice.total < 0 ||
        notice.current > notice.total ||
        notice.total > 2000 ||
        notice.trackName.length > 512
      ) {
        return;
      }

      window.clearTimeout(clearNoticeTimeout);
      setAndroidUsbSyncNotice(notice);
      if (notice.phase === 'completed' || notice.phase === 'failed') {
        clearNoticeTimeout = window.setTimeout(() => setAndroidUsbSyncNotice(null), 2800);
      }
    };
    window.addEventListener('luna-usb-sync-progress', handleUsbSyncProgress);
    return () => {
      window.clearTimeout(clearNoticeTimeout);
      window.removeEventListener('luna-usb-sync-progress', handleUsbSyncProgress);
    };
  }, [isAndroidApp]);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;

    let active = true;
    let authStateChanged = false;
    const { data: authListener } = client.auth.onAuthStateChange((event, session) => {
      authStateChanged = true;
      if (active) {
        setAuthSession(session);
        if (session || event === 'SIGNED_OUT') {
          setAuthBusy(null);
          setAuthError('');
          if (authTimeoutRef.current !== null) {
            window.clearTimeout(authTimeoutRef.current);
            authTimeoutRef.current = null;
          }
        }
      }
    });

    const processCallback = (url: string) => {
      if (processedAuthCallbacksRef.current.has(url)) return;
      processedAuthCallbacksRef.current.add(url);
      setAuthBusy('finishing');
      if (authTimeoutRef.current !== null) window.clearTimeout(authTimeoutRef.current);
      authTimeoutRef.current = window.setTimeout(() => {
        setAuthBusy(null);
        setAuthError(
          'Luna received the sign-in callback, but Supabase did not finish verifying it. Check your connection and Supabase project settings.'
        );
        authTimeoutRef.current = null;
      }, 60_000);
      void handleOAuthCallback(url)
        .then((session) => {
          if (active && session) {
            setAuthSession(session);
            setAuthBusy(null);
            setAuthError('');
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setAuthError(error instanceof Error ? error.message : String(error));
          }
        })
        .finally(() => {
          if (active) {
            setAuthBusy(null);
            if (authTimeoutRef.current !== null) {
              window.clearTimeout(authTimeoutRef.current);
              authTimeoutRef.current = null;
            }
          }
          if (window.electronAPI && url.startsWith('luna-auth://')) {
            window.electronAPI.acknowledgeAuthCallback();
          }
        });
    };
    const removeElectronListener = window.electronAPI?.onAuthCallback(processCallback);
    let removeNativeListener: (() => void) | undefined;
    void addNativeOAuthCallbackListener(processCallback)
      .then((removeListener) => {
        if (active) removeNativeListener = removeListener;
        else removeListener();
      })
      .catch((error: unknown) => {
        if (active) setAuthError(error instanceof Error ? error.message : String(error));
      });

    void client.auth
      .getSession()
      .then(({ data, error }) => {
        if (error) throw error;
        if (active && !authStateChanged) setAuthSession(data.session);
      })
      .catch((error: unknown) => {
        if (active) setAuthError(error instanceof Error ? error.message : String(error));
      });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
      removeElectronListener?.();
      removeNativeListener?.();
      if (authTimeoutRef.current !== null) {
        window.clearTimeout(authTimeoutRef.current);
        authTimeoutRef.current = null;
      }
    };
  }, []);

  const handleOAuthSignIn = async (provider: Provider) => {
    setAuthBusy(provider);
    setAuthError('');
    if (authTimeoutRef.current !== null) window.clearTimeout(authTimeoutRef.current);
    authTimeoutRef.current = window.setTimeout(() => {
      setAuthBusy(null);
      setAuthError(
        'Sign-in did not finish in time. In development, close all Luna/Electron windows, restart with npm run dev, and try again.'
      );
      authTimeoutRef.current = null;
    }, 60_000);
    try {
      await signInWithOAuth(provider);
    } catch (error) {
      if (authTimeoutRef.current !== null) {
        window.clearTimeout(authTimeoutRef.current);
        authTimeoutRef.current = null;
      }
      setAuthError(error instanceof Error ? error.message : String(error));
      setAuthBusy(null);
    }
  };

  const handleSignOut = async () => {
    const client = getSupabaseClient();
    if (!client) return;
    setAuthBusy('signout');
    setAuthError('');
    if (authTimeoutRef.current !== null) {
      window.clearTimeout(authTimeoutRef.current);
      authTimeoutRef.current = null;
    }
    try {
      const { error } = await client.auth.signOut();
      if (error) setAuthError(error.message);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : String(error));
    } finally {
      setAuthBusy(null);
    }
  };

  const path = location.pathname.split('/')[1] ?? '';
  const libraryTab = LIBRARY_TABS.find((tab) => tab.id === path);
  const section: Section | null = (() => {
    if (libraryTab || path === 'tracks') return 'library';
    if (!path) return 'home';
    if (path === 'queue') return 'queue';
    if (path.startsWith('settings')) return 'settings';
    if (path === 'playlists') return 'playlists';
    if (path === 'browse') return 'browse';
    if (path === 'radio') return 'radio';
    if (path === 'search') return 'search';
    return null;
  })();
  const pageTitle =
    (section && SECTION_TITLES[section]) ??
    (path === 'sync' ? 'USB Sync' : null) ??
    (path
      ? path
          .split(/[-_]/)
          .filter(Boolean)
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(' ')
      : SECTION_TITLES.home);
  const canNavigateBack = isAndroidApp && path !== '' && path !== 'tracks';
  const showSyncNotice = isAndroidApp && androidUsbSyncNotice !== null;
  const settingsTabsVisible = section === 'settings' && !showSyncNotice;
  const settingsSection = location.pathname.split('/')[2] ?? 'appearance';
  const isLibrarySectionRoute =
    ['/tracks', '/albums', '/artists', '/composer', '/genres'].includes(location.pathname) &&
    !location.pathname.endsWith('/detail');
  const libraryTabsVisible =
    section === 'library' && !showSyncNotice && (!isAndroidApp || isLibrarySectionRoute);
  const secondaryTabsVisible = libraryTabsVisible || settingsTabsVisible;
  const androidNavigationVisible =
    !isAndroidApp || libraryTabsVisible || settingsTabsVisible || showSyncNotice;
  useEffect(() => {
    if (!isAndroidApp) return undefined;
    const toggleDockSearch = () => {
      if (libraryTabsVisible) {
        setIsAndroidLibrarySearchVisible((visible) => !visible);
      } else {
        setIsSearchExpanded((expanded) => !expanded);
      }
    };
    window.addEventListener('luna-toggle-top-navbar-search', toggleDockSearch);
    return () => window.removeEventListener('luna-toggle-top-navbar-search', toggleDockSearch);
  }, [isAndroidApp, libraryTabsVisible]);
  const syncNoticeLabel =
    androidUsbSyncNotice?.phase === 'completed'
      ? 'Sync complete'
      : androidUsbSyncNotice?.phase === 'failed'
        ? 'Sync interrupted'
        : androidUsbSyncNotice?.phase === 'manifest'
          ? 'Updating playlists and favorites'
          : androidUsbSyncNotice?.trackName || 'Preparing USB sync';
  const syncNoticeProgress =
    androidUsbSyncNotice && androidUsbSyncNotice.total > 0
      ? `${Math.min(
          androidUsbSyncNotice.current + (androidUsbSyncNotice.phase === 'preparing' ? 1 : 0),
          androidUsbSyncNotice.total
        )} of ${androidUsbSyncNotice.total}`
      : 'Connecting to device';

  // Handle tab change
  const handleTabChange = (tabId: TabType) => {
    navigate(`/${tabId}`);
  };

  const handleNavigateBack = () => {
    const historyIndex = window.history.state?.idx;
    if (typeof historyIndex === 'number' && historyIndex > 0) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  // Close menus when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (settingsMenuRef.current && !settingsMenuRef.current.contains(event.target as Node)) {
        setShowSettingsMenu(false);
      }
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target as Node)) {
        setShowAccountMenu(false);
      }
      if (
        isAndroidApp &&
        event.target instanceof Element &&
        event.target.closest('.android-dock-search')
      ) {
        return;
      }
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setIsSearchExpanded(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isAndroidApp]);

  const handleSearchSubmit = (nextQuery: string) => {
    const trimmedQuery = nextQuery.trim();
    setSearchQuery(trimmedQuery);
    setIsSearchExpanded(false);
    if (trimmedQuery) {
      navigate(`/search?q=${encodeURIComponent(trimmedQuery)}`);
      return;
    }
    navigate('/search');
  };

  const handleSearchInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      handleSearchSubmit(event.currentTarget.value);
    }
  };

  const toggleSettingsMenu = () => {
    setShowSettingsMenu(!showSettingsMenu);
    setShowAccountMenu(false);
  };

  const toggleAccountMenu = () => {
    setShowAccountMenu(!showAccountMenu);
    setShowSettingsMenu(false);
  };

  const topNavbarRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const navbar = topNavbarRef.current;
    if (!navbar) return undefined;

    const handleTabsWheel = (event: WheelEvent) => {
      if (!(event.target instanceof Element)) return;
      const container = event.target.closest<HTMLElement>('.tabs-container');
      if (
        !container ||
        !navbar.contains(container) ||
        container.scrollWidth <= container.clientWidth
      ) {
        return;
      }

      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (delta === 0) return;

      const deltaMultiplier =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? container.clientWidth
            : 1;
      const maxScrollLeft = container.scrollWidth - container.clientWidth;
      const nextScrollLeft = Math.max(
        0,
        Math.min(maxScrollLeft, container.scrollLeft + delta * deltaMultiplier)
      );
      if (nextScrollLeft === container.scrollLeft) return;

      event.preventDefault();
      container.scrollLeft = nextScrollLeft;
    };

    navbar.addEventListener('wheel', handleTabsWheel, { passive: false });
    return () => navbar.removeEventListener('wheel', handleTabsWheel);
  }, []);

  return (
    <nav
      ref={topNavbarRef}
      className={`top-navbar${isAndroidApp ? ' android-top-navbar' : ''}${androidNavigationVisible ? ' android-navigation-visible' : ''}${secondaryTabsVisible ? ' has-secondary-tabs' : ''}${showSyncNotice ? ' has-sync-notice' : ''}${libraryTabsVisible && isAndroidApp && isAndroidLibrarySearchVisible ? ' has-library-search' : ''}`}
    >
      {isAndroidApp && (
        <button
          type='button'
          className='android-sidebar-toggle'
          aria-label={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
          aria-expanded={sidebarOpen}
          onClick={onToggleSidebar}
        >
          <span className='material-symbols-outlined' aria-hidden='true'>
            menu
          </span>
        </button>
      )}
      <div className='navbar-left'>
        {canNavigateBack && (
          <button
            type='button'
            className='navbar-back-button'
            aria-label='Go back'
            onClick={handleNavigateBack}
          >
            <span className='material-symbols-outlined' aria-hidden='true'>
              arrow_back
            </span>
          </button>
        )}
        {!settingsTabsVisible && <h1 className='navbar-title'>{pageTitle}</h1>}
        {libraryTabsVisible && (
          <div className='tabs-container' role='tablist' aria-label='Library views'>
            {LIBRARY_TABS.map((tab) => (
              <button
                key={tab.id}
                role='tab'
                aria-selected={libraryTab?.id === tab.id || (!libraryTab && tab.id === 'tracks')}
                className={`tab-button ${libraryTab?.id === tab.id || (!libraryTab && tab.id === 'tracks') ? 'active' : ''}`}
                onClick={() => handleTabChange(tab.id)}
              >
                <span className='material-symbols-outlined tab-icon'>{tab.icon}</span>
                <span className='tab-label'>{tab.label}</span>
              </button>
            ))}
          </div>
        )}
        {settingsTabsVisible && (
          <div
            className='tabs-container settings-tabs-container'
            role='tablist'
            aria-label='Settings sections'
          >
            {SETTINGS_TABS.map((tab) => (
              <button
                key={tab.id}
                type='button'
                role='tab'
                aria-selected={settingsSection === tab.id}
                className={`tab-button${settingsSection === tab.id ? ' active' : ''}`}
                onClick={() => navigate(`/settings/${tab.id}`)}
              >
                <span className='material-symbols-outlined tab-icon' aria-hidden='true'>
                  {tab.icon}
                </span>
                <span className='tab-label'>{tab.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {libraryTabsVisible && isAndroidApp && isAndroidLibrarySearchVisible && (
        <label className='android-library-search'>
          <span className='material-symbols-outlined' aria-hidden='true'>
            search
          </span>
          <input
            ref={androidLibrarySearchInputRef}
            type='search'
            name='top-navbar-library-search'
            value={androidLibrarySearchQuery}
            placeholder={`Search ${libraryTab?.label.toLocaleLowerCase() ?? 'tracks'}`}
            aria-label={`Search ${libraryTab?.label.toLocaleLowerCase() ?? 'tracks'}`}
            onChange={(event) => onAndroidLibrarySearchQueryChange(event.currentTarget.value)}
          />
        </label>
      )}

      {showSyncNotice && androidUsbSyncNotice && (
        <div
          className={`android-usb-sync-notice${androidUsbSyncNotice.phase === 'completed' ? ' is-complete' : ''}${androidUsbSyncNotice.phase === 'failed' ? ' is-failed' : ''}`}
          role='status'
          aria-live='polite'
          aria-atomic='true'
        >
          <span className='material-symbols-outlined' aria-hidden='true'>
            {androidUsbSyncNotice.phase === 'completed'
              ? 'check_circle'
              : androidUsbSyncNotice.phase === 'failed'
                ? 'error'
                : 'sync'}
          </span>
          <span className='android-usb-sync-copy'>
            <strong>{syncNoticeLabel}</strong>
            <small>
              {androidUsbSyncNotice.phase === 'completed' || androidUsbSyncNotice.phase === 'failed'
                ? 'USB music sync'
                : syncNoticeProgress}
            </small>
          </span>
          <span className='android-usb-sync-progress-track' aria-hidden='true'>
            <span
              style={{
                width: `${
                  androidUsbSyncNotice.phase === 'completed' ||
                  androidUsbSyncNotice.phase === 'manifest'
                    ? 100
                    : androidUsbSyncNotice.total > 0
                      ? Math.min(
                          ((androidUsbSyncNotice.current +
                            (androidUsbSyncNotice.phase === 'preparing' ? 1 : 0)) /
                            androidUsbSyncNotice.total) *
                            100,
                          100
                        )
                      : 0
                }%`,
              }}
            />
          </span>
        </div>
      )}

      <div className='navbar-right'>
        {!isDesktopApp && (
          <div className={`search-inline ${isSearchExpanded ? 'open' : ''}`} ref={searchRef}>
            <button
              type='button'
              className='navbar-button search-button'
              aria-label='Search'
              onClick={() => setIsSearchExpanded((current) => !current)}
            >
              <span className='material-symbols-outlined'>search</span>
            </button>

            {isSearchExpanded && (
              <div className='search-dropdown'>
                <div className='search-input-row'>
                  <span className='material-symbols-outlined'>search</span>
                  <input
                    type='text'
                    name='top-navbar-search'
                    ref={searchInputRef}
                    value={searchQuery}
                    placeholder='Search library'
                    aria-label='Search the library'
                    onChange={(event) => setSearchQuery(event.target.value)}
                    onKeyDown={handleSearchInputKeyDown}
                  />
                </div>

                <div className='search-results-panel'>
                  {searchQuery.trim() ? (
                    searchGroups.some((group) => group.items.length > 0) ? (
                      searchGroups.map((group) =>
                        group.items.length > 0 ? (
                          <div key={group.title} className='search-result-group'>
                            <div className='search-result-header'>{group.title}</div>
                            {group.items.slice(0, 4).map((item) => (
                              <button
                                key={`${group.title}-${item.id}`}
                                type='button'
                                className='search-result-item'
                                onClick={() => {
                                  if (item.type === 'track' && item.track) {
                                    navigate(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
                                    setIsSearchExpanded(false);
                                    return;
                                  }
                                  navigate(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
                                  setIsSearchExpanded(false);
                                }}
                              >
                                <span className='material-symbols-outlined'>
                                  {item.type === 'track'
                                    ? 'music_note'
                                    : item.type === 'album'
                                      ? 'album'
                                      : item.type === 'artist'
                                        ? 'person'
                                        : 'tag'}
                                </span>
                                <span className='search-result-copy'>
                                  <strong>{item.title}</strong>
                                  <small>{item.subtitle}</small>
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : null
                      )
                    ) : (
                      <div className='search-empty-state-inline'>No matches found.</div>
                    )
                  ) : (
                    <div className='search-empty-state-inline'>
                      Type a song, artist, album, or genre.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Account/Profile */}
        <div className='account-section' ref={accountMenuRef}>
          <button className='navbar-button account-button' onClick={toggleAccountMenu}>
            <span className='material-symbols-outlined'>account_circle</span>
          </button>

          {showAccountMenu && (
            <div className='account-menu'>
              <div className='menu-header'>
                <h3>Account</h3>
              </div>
              <ul className='menu-list'>
                {authSession ? (
                  <>
                    <li className='account-user'>
                      <strong>
                        {authSession.user.user_metadata?.full_name ||
                          authSession.user.email ||
                          'Signed in'}
                      </strong>
                      {authSession.user.email && <small>{authSession.user.email}</small>}
                    </li>
                    <li className='menu-item'>
                      <Link
                        className='menu-button'
                        to='/settings/profile'
                        onClick={() => setShowAccountMenu(false)}
                      >
                        <span className='material-symbols-outlined'>person</span>
                        <span>Profile</span>
                      </Link>
                    </li>
                    <li className='menu-item'>
                      <button
                        className='menu-button'
                        onClick={() => void handleSignOut()}
                        disabled={authBusy !== null}
                      >
                        <span className='material-symbols-outlined'>logout</span>
                        <span>{authBusy === 'signout' ? 'Signing out…' : 'Sign out'}</span>
                      </button>
                    </li>
                  </>
                ) : (
                  <>
                    <li className='account-auth-intro'>Sign in to your Luna account</li>
                    <li className='menu-item'>
                      <button
                        className='menu-button account-auth-button'
                        onClick={() => void handleOAuthSignIn('google')}
                        disabled={!isSupabaseConfigured || authBusy !== null}
                      >
                        <span className='material-symbols-outlined'>login</span>
                        <span>
                          {authBusy === 'google'
                            ? 'Connecting…'
                            : authBusy === 'finishing'
                              ? 'Finishing sign-in…'
                              : 'Continue with Google'}
                        </span>
                      </button>
                    </li>
                    <li className='menu-item'>
                      <button
                        className='menu-button account-auth-button'
                        onClick={() => void handleOAuthSignIn('github')}
                        disabled={!isSupabaseConfigured || authBusy !== null}
                      >
                        <span className='material-symbols-outlined'>code</span>
                        <span>
                          {authBusy === 'github'
                            ? 'Connecting…'
                            : authBusy === 'finishing'
                              ? 'Finishing sign-in…'
                              : 'Continue with GitHub'}
                        </span>
                      </button>
                    </li>
                    {!isSupabaseConfigured && (
                      <li className='account-auth-hint'>
                        Add the Supabase URL and public key to <code>.env.local</code> to enable
                        sign-in.
                      </li>
                    )}
                  </>
                )}
                {authError && (
                  <li className='account-auth-error' role='alert'>
                    {authError}
                  </li>
                )}
              </ul>
            </div>
          )}
        </div>

        {!isDesktopApp && (
          <div className='options-section' ref={settingsMenuRef}>
            <button className='navbar-button options-button' onClick={toggleSettingsMenu}>
              <span className='material-symbols-outlined'>more_vert</span>
            </button>

            {showSettingsMenu && (
              <div className='settings-menu'>
                <div className='menu-header'>
                  <h3>Options</h3>
                </div>
                <ul className='menu-list'>
                  <li className='menu-item'>
                    <Link
                      className='menu-button'
                      to='/settings'
                      onClick={() => setShowSettingsMenu(false)}
                    >
                      <span className='material-symbols-outlined'>settings</span>
                      <span>Settings</span>
                    </Link>
                  </li>
                  <li className='menu-item'>
                    <button
                      className='menu-button'
                      onClick={() => {
                        setShowSettingsMenu(false);
                        void onSelectMusicFolders();
                      }}
                    >
                      <span className='material-symbols-outlined'>
                        {isAndroidApp && !isAndroidPreview ? 'library_music' : 'folder_open'}
                      </span>
                      <span>
                        {isAndroidApp && !isAndroidPreview
                          ? 'Scan Device Library'
                          : 'Add Music Folder'}
                      </span>
                    </button>
                  </li>
                  <li className='menu-item'>
                    <button
                      className='menu-button'
                      onClick={() => {
                        setShowSettingsMenu(false);
                        void onRescanMusicLibrary();
                      }}
                    >
                      <span className='material-symbols-outlined'>refresh</span>
                      <span>
                        {isAndroidApp && !isAndroidPreview
                          ? 'Scan Device Library'
                          : 'Rescan Library'}
                      </span>
                    </button>
                  </li>
                  <li className='menu-item divider'>
                    <button className='menu-button'>
                      <span className='material-symbols-outlined'>help</span>
                      <span>Help</span>
                    </button>
                  </li>
                  <li className='menu-item'>
                    <button
                      className='menu-button'
                      onClick={() => {
                        setShowSettingsMenu(false);
                        navigate('/settings/about');
                      }}
                    >
                      <span className='material-symbols-outlined'>info</span>
                      <span>About</span>
                    </button>
                  </li>
                </ul>
              </div>
            )}
          </div>
        )}
        {isDesktopApp && (
          <button
            type='button'
            className='navbar-add-folder-button'
            aria-label='Add music folder'
            onClick={() => void onSelectMusicFolders()}
          >
            <span className='material-symbols-outlined' aria-hidden='true'>
              create_new_folder
            </span>
            <span>Add folder</span>
          </button>
        )}
      </div>
    </nav>
  );
};

export default memo(TopNavbar);
