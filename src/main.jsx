import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowLeft, Bookmark, Check, ChevronRight, CirclePlay, Compass, History, House,
  Layers, LoaderCircle, Menu, Play, RefreshCw, Search, UserRound, X,
} from 'lucide-react';
import { catalog, categories, featured } from './catalog.js';
import { automaticRenewal, useGoogleSession } from './google-session.js';
import {
  googleConfigured, latestSubscriptionVideos, parseYouTubeLink, searchYouTube,
  subscriptionVideos, validVideoId, videoDetails,
} from './youtube.js';
import './style.css';

const nav = [
  { path: 'home', title: 'Home', icon: House },
  { path: 'explore', title: 'Explore', icon: Compass },
  { path: 'subscriptions', title: 'Subscriptions', icon: Layers },
  { path: 'watch-later', title: 'Watch later', icon: Bookmark },
  { path: 'history', title: 'History', icon: History },
];

function getRoute() {
  const [path = '', argument = ''] = location.hash.slice(1).split('/', 2);
  if (path === 'search') {
    try { return { path, argument: decodeURIComponent(argument) }; }
    catch { return { path, argument: '' }; }
  }
  if (path === 'watch' || path === 'link' || nav.some((item) => item.path === path)) return { path, argument };
  return { path: 'home', argument: '' };
}

function go(path, argument) {
  location.hash = argument ? `${path}/${encodeURIComponent(argument)}` : path;
}

function openSharedVideo() {
  const url = new URL(location.href);
  if (!url.searchParams.has('url')) return;
  const link = parseYouTubeLink(url.searchParams.get('url'));
  url.searchParams.delete('url');
  url.hash = link?.id ? `watch/${link.id}` : `link/${link?.error ?? 'invalid'}`;
  history.replaceState(history.state, '', url);
}

function readIds(key) {
  try {
    const ids = JSON.parse(localStorage.getItem(`mytube-${key}`) ?? '[]');
    return Array.isArray(ids) ? ids.filter(validVideoId) : [];
  } catch {
    return [];
  }
}

function useLibrary(key) {
  const [ids, setIds] = useState(() => readIds(key));
  useEffect(() => {
    try { localStorage.setItem(`mytube-${key}`, JSON.stringify(ids)); }
    catch { /* The library still works for the current session when storage is disabled. */ }
  }, [key, ids]);
  return [ids, setIds];
}

function Brand() {
  return <a className="brand" href="#home" aria-label="MyTube home">
    <span className="brand-mark"><Play size={16} fill="currentColor" strokeWidth={2.5} /></span>
    <span>MyTube</span>
  </a>;
}

function Thumbnail({ video }) {
  const [failed, setFailed] = useState(false);
  const source = video.poster ?? video.thumbnail ?? `https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`;
  return <div className={`thumbnail tone-${catalog.findIndex((item) => item.id === video.id) + 1}`}>
    {failed ? <CirclePlay className="thumbnail-placeholder" size={38} strokeWidth={1.2} />
      : <img src={source} alt="" loading="lazy" onError={() => setFailed(true)} />}
    <span className="duration">{video.duration}</span>
  </div>;
}

function VideoCard({ video, saved, onSave }) {
  return <article className="video-card">
    <a className="video-link" href={`#watch/${video.id}`}>
      <Thumbnail video={video} />
      <div className="video-copy">
        <h3>{video.title}</h3>
        <p>{video.channel}</p>
      </div>
    </a>
    <button className="icon-button card-save" aria-label={saved ? 'Remove from Watch later' : 'Save to Watch later'}
      aria-pressed={saved} title={saved ? 'Remove from Watch later' : 'Watch later'}
      onClick={() => onSave(video.id)}>
      {saved ? <Check size={18} /> : <Bookmark size={18} />}
    </button>
  </article>;
}

function VideoGrid({ videos, saved, onSave }) {
  return <div className="video-grid">
    {videos.map((video) => <VideoCard key={video.id} video={video} saved={saved.includes(video.id)} onSave={onSave} />)}
  </div>;
}

function Empty({ icon: Icon = CirclePlay, title, description, children }) {
  return <section className="empty">
    <span className="empty-icon"><Icon size={28} strokeWidth={1.6} /></span>
    <h2>{title}</h2>
    <p>{description}</p>
    {children}
  </section>;
}

function Featured({ saved, onSave }) {
  return <section className="featured">
    <div className="featured-content">
      <span className="eyebrow"><span /> Featured film</span>
      <h1>{featured.title}</h1>
      <p>{featured.description}</p>
      <div className="featured-actions">
        <a className="button primary" href={`#watch/${featured.id}`}><Play size={17} fill="currentColor" /> Watch now</a>
        <button className="button over-image" onClick={() => onSave(featured.id)} aria-pressed={saved}>
          {saved ? <Check size={17} /> : <Bookmark size={17} />} {saved ? 'Saved' : 'Watch later'}
        </button>
      </div>
    </div>
  </section>;
}

function Watch({ video, saved, onSave, onWatch }) {
  const isSaved = saved.includes(video.id);
  const playerUrl = new URL(`https://www.youtube-nocookie.com/embed/${video.id}`);
  playerUrl.search = new URLSearchParams({ rel: '0', playsinline: '1' });
  useEffect(() => { onWatch(video.id); }, [video.id, onWatch]);
  const related = catalog.filter((item) => item.id !== video.id);
  return <div className="watch-layout">
    <section className="watch-main">
      <button className="back-button" onClick={() => history.length > 1 ? history.back() : go('home')}><ArrowLeft size={17} /> Back</button>
      <div className="player">
        {video.source ? <video src={video.source} controls playsInline preload="metadata" poster={video.poster} />
          : <iframe title={`Watch ${video.title}`} src={playerUrl.href}
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen />}
      </div>
      <div className="watch-heading">
        <div>
          <h1>{video.title}</h1>
          <p>{video.channel} <span aria-hidden="true">·</span> {video.duration}</p>
        </div>
        <button className="button secondary" onClick={() => onSave(video.id)} aria-pressed={isSaved}>
          {isSaved ? <Check size={17} /> : <Bookmark size={17} />} {isSaved ? 'Saved' : 'Watch later'}
        </button>
      </div>
      <aside className="video-description">
        {video.description && <p>{video.description}</p>}
        {video.source && <p className="attribution">© 2008 Blender Foundation, shared under <a className="text-button" href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>.</p>}
      </aside>
    </section>
    <aside className="related">
      <h2>More to watch</h2>
      <VideoGrid videos={related.slice(0, 4)} saved={saved} onSave={onSave} />
    </aside>
  </div>;
}

function App() {
  const [route, setRoute] = useState(getRoute);
  const [search, setSearch] = useState(route.path === 'search' ? route.argument : '');
  const [category, setCategory] = useState('All');
  const [sidebar, setSidebar] = useState(null);
  const [saved, setSaved] = useLibrary('saved');
  const [watched, setWatched] = useLibrary('history');
  const google = useGoogleSession();
  const { token, handleExpired } = google;
  const [accountOpen, setAccountOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [known, setKnown] = useState({});
  const [remote, setRemote] = useState({ items: [], nextPage: null, key: '', loading: false, error: '' });
  const [page, setPage] = useState({ key: '', value: null });
  const [homeVersion, setHomeVersion] = useState(0);
  const homeCache = useRef(null);
  const searchInput = useRef(null);
  const modal = useRef(null);
  const accountButton = useRef(null);
  const { path, argument } = route;

  useEffect(() => {
    function onRoute() {
      const current = getRoute();
      setRoute(current);
      if (current.path === 'search') setSearch(current.argument);
      if (current.path === 'home' || current.path === 'explore') {
        setCategory('All');
        setSearch('');
      }
      window.scrollTo(0, 0);
      if (matchMedia('(max-width: 760px)').matches) setSidebar(null);
    }
    function onKey(event) {
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey &&
          !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) &&
          !document.activeElement?.isContentEditable && !modal.current?.open) {
        event.preventDefault();
        searchInput.current?.focus();
      }
    }
    window.addEventListener('hashchange', onRoute);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('hashchange', onRoute);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (accountOpen && !modal.current?.open) modal.current?.showModal();
    else if (!accountOpen && modal.current?.open) modal.current?.close();
  }, [accountOpen]);

  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    if (google.connected) return;
    homeCache.current = null;
    setKnown({});
    setRemote({ items: [], nextPage: null, key: '', loading: false, error: '' });
    setPage({ key: '', value: null });
  }, [google.connected]);

  const feedKey = path === 'search' && argument ? `search:${argument}`
    : path === 'subscriptions' || path === 'home' ? path : '';
  const nextToken = page.key === feedKey ? page.value : null;
  useEffect(() => {
    if (!token || !feedKey) return;
    const cached = homeCache.current;
    if (feedKey === 'home' && cached?.token === token && Date.now() - cached.at < 5 * 60_000) {
      setRemote({ items: cached.videos, nextPage: null, key: feedKey, loading: false, error: '' });
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setRemote((previous) => ({
      items: (nextToken || feedKey === 'home') && previous.key === feedKey ? previous.items : [],
      nextPage: null, key: feedKey, loading: true, error: '',
    }));
    let result;
    if (feedKey === 'home') result = latestSubscriptionVideos(token, signal);
    else if (feedKey === 'subscriptions') result = subscriptionVideos(token, signal, nextToken);
    else result = searchYouTube(feedKey.slice('search:'.length), token, signal, nextToken);
    result.then(({ videos, nextPage }) => {
      if (signal.aborted) return;
      if (feedKey === 'home') homeCache.current = { token, videos, at: Date.now() };
      setKnown((previous) => ({ ...previous, ...Object.fromEntries(videos.map((video) => [video.id, video])) }));
      setRemote((previous) => ({
        items: nextToken ? [...new Map([...previous.items, ...videos].map((video) => [video.id, video])).values()]
          : videos,
        key: feedKey, nextPage, loading: false, error: '',
      }));
    }).catch((error) => {
      if (signal.aborted || handleExpired(error)) return;
      setRemote((previous) => ({ ...previous, loading: false, error: error.message, nextPage: nextToken }));
    });
    return () => controller.abort();
  }, [feedKey, token, nextToken, homeVersion, handleExpired]);

  const idsForRoute = path === 'watch-later' ? saved : path === 'history' ? watched : path === 'watch' ? [argument] : [];
  const missingIds = idsForRoute.filter((id) => validVideoId(id) && !Object.hasOwn(known, id) &&
    !catalog.some((video) => video.id === id)).join(',');
  const [lookup, setLookup] = useState({ key: '', status: 'idle' });
  useEffect(() => {
    if (!token || !missingIds) return;
    const controller = new AbortController();
    setLookup({ key: missingIds, status: 'loading' });
    videoDetails(missingIds.split(','), token, controller.signal).then((videos) => {
      if (controller.signal.aborted) return;
      setKnown((previous) => ({ ...previous, ...Object.fromEntries(videos.map((video) => [video.id, video])) }));
      setLookup({ key: missingIds, status: 'done' });
    }).catch((error) => {
      if (!controller.signal.aborted && !handleExpired(error)) setLookup({ key: missingIds, status: error.message });
    });
    return () => controller.abort();
  }, [missingIds, token, handleExpired]);

  function handleSave(id) {
    setSaved((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : [id, ...previous]);
    setToast(saved.includes(id) ? 'Removed from Watch later' : 'Saved to Watch later');
  }

  const recordWatch = React.useCallback((id) => {
    setWatched((previous) => previous[0] === id ? previous : [id, ...previous.filter((item) => item !== id)].slice(0, 100));
  }, [setWatched]);

  function submitSearch(event) {
    event.preventDefault();
    const text = search.trim();
    if (!text) return;
    const link = parseYouTubeLink(text);
    if (link) {
      if (link.id) go('watch', link.id);
      else go('link', link.error);
      setSearch('');
    } else {
      setPage({ key: '', value: null });
      go('search', text);
    }
    searchInput.current?.blur();
  }

  function disconnect() {
    google.disconnect();
    setAccountOpen(false);
    setToast('Google account disconnected');
  }

  function connect() {
    google.connect(() => {
      setAccountOpen(false);
      setToast('Google account connected');
    });
  }

  function getVideo(id) {
    return catalog.find((video) => video.id === id) ?? (Object.hasOwn(known, id) ? known[id] : undefined);
  }

  const selected = path === 'watch' ? getVideo(argument) : null;
  const library = idsForRoute.map(getVideo).filter(Boolean);
  const showFeed = remote.key === feedKey && Boolean(token);
  const subscriptionHome = path === 'home' && (google.connected || google.pending);
  const localResults = catalog.filter((video) => `${video.title} ${video.channel} ${video.category}`.toLowerCase().includes(argument.toLowerCase()));
  const searchResults = showFeed
    ? [...new Map([...localResults, ...remote.items].map((video) => [video.id, video])).values()]
    : localResults;
  const isLookingUp = Boolean(token && missingIds && (lookup.key !== missingIds || lookup.status === 'loading'));
  const loadMore = showFeed && remote.nextPage && <button className="button secondary load-more"
    onClick={() => setPage({ key: feedKey, value: remote.nextPage })}>Load more <ChevronRight size={17} /></button>;

  return <>
    <header className="topbar">
      <div className="header-brand">
        <button className="icon-button menu-button" aria-label="Toggle navigation" onClick={() => {
          const mobile = matchMedia('(max-width: 760px)').matches;
          setSidebar((previous) => !(previous ?? !mobile));
        }}><Menu size={23} strokeWidth={1.8} /></button>
        <Brand />
      </div>
      <form className="search" role="search" onSubmit={submitSearch}>
        <Search size={20} aria-hidden="true" />
        <input ref={searchInput} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search or paste a YouTube link" aria-label="Search videos" />
        {search ? <button className="clear-search" type="button" aria-label="Clear search" onClick={() => { setSearch(''); searchInput.current?.focus(); }}><X size={16} /></button>
          : <kbd aria-hidden="true">/</kbd>}
        <button className="search-submit" type="submit" aria-label="Search"><ChevronRight size={19} /></button>
      </form>
      <button ref={accountButton} className="button account-button" aria-label={google.connected ? 'Account' : 'Sign in'} onClick={() => setAccountOpen(true)}>
        <UserRound size={17} /> <span>{google.connected ? 'Account' : 'Sign in'}</span>
      </button>
    </header>

    <div className={`layout ${sidebar === false ? 'nav-hidden' : ''} ${sidebar === true ? 'nav-open' : ''}`}>
      {sidebar === true && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setSidebar(null)} />}
      <aside className="sidebar">
        <nav aria-label="Main navigation">
          {nav.map(({ path: target, title, icon: Icon }, index) => <React.Fragment key={target}>
            {index === 3 && <div className="nav-divider"><span>Library</span></div>}
            <a className={`nav-link ${path === target ? 'active' : ''}`} href={`#${target}`}
              onClick={() => { if (matchMedia('(max-width: 760px)').matches) setSidebar(null); }}
              aria-current={path === target ? 'page' : undefined}>
              <Icon size={20} strokeWidth={1.75} /><span>{title}</span>
            </a>
          </React.Fragment>)}
        </nav>
      </aside>
      <main className="content" id="content">
        {path === 'home' && automaticRenewal && !subscriptionHome && google.error &&
          <p className="inline-note" role="alert">{google.error}</p>}
        {subscriptionHome && <section aria-labelledby="latest-heading">
          <div className="section-heading library-heading">
            <h1 className="page-title" id="latest-heading">Latest from your subscriptions</h1>
            <button className="icon-button" aria-label="Refresh subscriptions" title="Refresh subscriptions"
              disabled={!token || (showFeed && remote.loading)} onClick={() => {
                homeCache.current = null;
                setHomeVersion((previous) => previous + 1);
              }}><RefreshCw size={18} /></button>
          </div>
          {google.pending && <p className="inline-note" role="status"><LoaderCircle className="spin" size={18} /> Connecting to YouTube…</p>}
          {google.error && <p className="inline-note" role="alert">{google.error}</p>}
          {showFeed && remote.items.length > 0 && <VideoGrid videos={remote.items} saved={saved} onSave={handleSave} />}
          {showFeed && !remote.loading && !remote.error && !remote.items.length && <Empty icon={Layers}
            title="No recent full-length uploads" description="New videos from channels you follow will appear here." />}
        </section>}
        {((path === 'home' && !subscriptionHome) || path === 'explore') && <>
          {path === 'home' && <Featured saved={saved.includes(featured.id)} onSave={handleSave} />}
          <section className="discovery" aria-labelledby="explore-heading">
            <div className="section-heading">
              <h2 id="explore-heading">{path === 'home' ? 'Discover' : 'Explore'}</h2>
              {path === 'home' && <a className="text-link" href="#explore">Explore all <ChevronRight size={17} /></a>}
            </div>
            <div className="categories" aria-label="Filter by topic">
              {categories.map((name) => <button key={name} className={`chip ${category === name ? 'selected' : ''}`}
                aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}
            </div>
            <VideoGrid videos={category === 'All' ? catalog : catalog.filter((video) => video.category === category)}
              saved={saved} onSave={handleSave} />
          </section>
        </>}
        {path === 'search' && <>
          <h1 className="page-title">Search results</h1>
          {argument && <p className="page-subtitle">Results for “{argument}”</p>}
          {searchResults.length > 0 && <VideoGrid videos={searchResults} saved={saved} onSave={handleSave} />}
          {!searchResults.length && !remote.loading && <Empty icon={Search} title="No videos found"
            description={token ? 'Try another search or load more results below.' : 'Try a different title, channel, or topic from the catalog.'} />}
          {!token && <p className="inline-note"><button className="text-button" onClick={() => setAccountOpen(true)}>Sign in with Google</button> to search YouTube’s catalog.</p>}
        </>}
        {path === 'subscriptions' && <>
          <h1 className="page-title">Subscriptions</h1>
          {google.pending ? <p className="inline-note" role="status"><LoaderCircle className="spin" size={18} /> Connecting to YouTube…</p>
            : !token ? <Empty icon={Layers} title="See your subscriptions" description="Connect your Google account to browse recent full-length uploads from channels you follow.">
            <button className="button primary" onClick={() => setAccountOpen(true)}>Sign in with Google</button>
          </Empty> : <>
            {showFeed && remote.items.length > 0 && <VideoGrid videos={remote.items} saved={saved} onSave={handleSave} />}
            {showFeed && !remote.loading && !remote.error && !remote.items.length && <Empty icon={Layers}
              title="No recent full-length uploads" description="Browse more of your channels if more results are available." />}
          </>}
        </>}
        {feedKey && showFeed && remote.loading && <p className="inline-note" role="status"><LoaderCircle className="spin" size={18} /> Loading videos…</p>}
        {feedKey && showFeed && remote.error && <p className="inline-note" role="alert">{remote.error}</p>}
        {loadMore}
        {(path === 'watch-later' || path === 'history') && <>
          <div className="section-heading library-heading">
            <h1 className="page-title">{path === 'watch-later' ? 'Watch later' : 'History'}</h1>
            {path === 'history' && watched.length > 0 && <button className="button secondary" onClick={() => {
              setWatched([]);
              setToast('Watch history cleared');
            }}>Clear history</button>}
          </div>
          {library.length ? <VideoGrid videos={library} saved={saved} onSave={handleSave} />
            : !isLookingUp && <Empty icon={path === 'watch-later' ? Bookmark : History}
              title={path === 'watch-later' ? 'Your list is empty' : 'No watch history yet'}
              description={path === 'watch-later' ? 'Save a video to find it here when you’re ready to watch.' : 'Videos you open will appear here.'}>
              <a className="button primary" href="#explore">Explore videos</a>
            </Empty>}
          {missingIds && !token && <p className="inline-note"><button className="text-button" onClick={() => setAccountOpen(true)}>
            Sign in with Google</button> to load YouTube videos from your library.</p>}
          {isLookingUp && <p className="inline-note" role="status"><LoaderCircle className="spin" size={18} /> Loading videos…</p>}
          {missingIds && token && lookup.key === missingIds && !['idle', 'loading', 'done'].includes(lookup.status)
            && <p className="inline-note" role="alert">{lookup.status}</p>}
        </>}
        {path === 'link' && <Empty
          title={argument === 'shorts' ? 'MyTube opens full-length videos' : 'Video link unavailable'}
          description="Paste a YouTube video link into the search bar." />}
        {path === 'watch' && (selected ? <Watch key={selected.id} video={selected} saved={saved}
          onSave={handleSave} onWatch={recordWatch} /> :
          missingIds && (isLookingUp || google.pending) ?
            <p className="inline-note" role="status"><LoaderCircle className="spin" size={18} /> Loading video…</p> :
          missingIds && !token && !google.connected ?
            <Empty title="Sign in to open this video" description="MyTube checks that YouTube videos are full-length and playable here.">
              <button className="button primary" onClick={() => setAccountOpen(true)}>Sign in with Google</button>
            </Empty> :
          <Empty title="Video unavailable" description={google.error ||
            (lookup.key === missingIds && !['idle', 'loading', 'done'].includes(lookup.status) ? lookup.status :
              'MyTube plays embeddable YouTube videos longer than three minutes.')}>
              <a className="button primary" href="#explore">Explore videos</a>
          </Empty>)}
      </main>
    </div>

    <dialog ref={modal} className="account-dialog" aria-labelledby="account-title" onClose={() => {
      setAccountOpen(false);
      accountButton.current?.focus();
    }}>
      <button className="icon-button dialog-close" aria-label="Close dialog" onClick={() => setAccountOpen(false)}><X size={22} /></button>
      <span className="empty-icon"><UserRound size={26} /></span>
      <h2 id="account-title">{google.connected ? 'Google account connected' : 'Connect your Google account'}</h2>
      <p>{google.connected ? (automaticRenewal ? 'Google sign-in is saved on this device.' : 'Google sign-in is active for this browser session.')
        : 'Browse your subscriptions and search for full-length videos. Google will ask you to grant MyTube read-only access to YouTube.'}</p>
      {!google.connected && !automaticRenewal && !googleConfigured && <p className="notice">Google sign-in needs an OAuth client ID for this app. Guest browsing is available.</p>}
      {google.error && <p className="notice" role="alert">{google.error}</p>}
      {google.connected ? <div className="account-actions">
        {google.error && automaticRenewal && <button className="button primary" onClick={connect}>Retry connection</button>}
        <button className="button secondary" onClick={disconnect}>Disconnect Google</button>
      </div> : google.signingIn ? <button className="button secondary" onClick={google.cancelLogin}>Cancel sign-in</button>
        : <button className="button primary" disabled={!google.ready || google.pending} onClick={connect}>Continue with Google</button>}
    </dialog>
    {toast && <div className="toast" role="status"><Check size={17} /> {toast}</div>}
  </>;
}

openSharedVideo();
createRoot(document.getElementById('root')).render(<App />);
