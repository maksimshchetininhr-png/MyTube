const apiOrigin = 'https://www.googleapis.com/youtube/v3';
const clientId = import.meta.env?.VITE_GOOGLE_CLIENT_ID?.trim();

export const googleConfigured = Boolean(clientId);

export const validVideoId = (id) => typeof id === 'string' && /^[\w-]{11}$/.test(id);

export function durationSeconds(duration = '') {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(duration);
  if (!match) return 0;
  const [, hours = 0, minutes = 0, seconds = 0] = match;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const remainder = String(seconds % 60).padStart(2, '0');
  if (hours) return `${hours}:${String(minutes % 60).padStart(2, '0')}:${remainder}`;
  return `${minutes}:${remainder}`;
}

export function asLongVideo(item) {
  const duration = durationSeconds(item.contentDetails?.duration);
  const snippet = item.snippet;
  if (!validVideoId(item.id) || !snippet || duration <= 180 ||
      snippet.liveBroadcastContent !== 'none' || item.status?.embeddable !== true) return null;
  const thumbnail = snippet.thumbnails?.maxres ?? snippet.thumbnails?.high ?? snippet.thumbnails?.medium;
  return {
    id: item.id,
    title: snippet.title,
    channel: snippet.channelTitle,
    description: snippet.description,
    duration: formatDuration(duration),
    thumbnail: thumbnail?.url,
    category: 'YouTube',
    publishedAt: snippet.publishedAt,
  };
}

async function request(path, params, token, signal) {
  const response = await fetch(`${apiOrigin}/${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (response.status === 401) throw new Error('Your Google session expired. Disconnect and reconnect to continue.');
  if (response.status === 403) throw new Error('YouTube access is unavailable. Check your account permissions and the project’s API quota.');
  if (!response.ok) throw new Error('YouTube could not load this request. Try again in a moment.');
  return response.json();
}

export async function videoDetails(ids, token, signal) {
  const unique = [...new Set(ids.filter(validVideoId))];
  const requests = [];
  for (let index = 0; index < unique.length; index += 50) {
    requests.push(request('videos', {
      part: 'snippet,contentDetails,status',
      id: unique.slice(index, index + 50).join(','),
    }, token, signal));
  }
  const pages = await Promise.all(requests);
  const lookup = new Map(pages.flatMap((page) => page.items ?? [])
    .map(asLongVideo).filter(Boolean).map((video) => [video.id, video]));
  return unique.flatMap((id) => lookup.has(id) ? [lookup.get(id)] : []);
}

export async function searchYouTube(query, token, signal, pageToken) {
  const page = await request('search', {
    part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '30', q: query,
    ...(pageToken && { pageToken }),
  }, token, signal);
  const videos = await videoDetails((page.items ?? []).map((item) => item.id?.videoId), token, signal);
  return { videos, nextPage: page.nextPageToken };
}

export async function subscriptionVideos(token, signal, pageToken) {
  const page = await request('subscriptions', {
    part: 'snippet', mine: 'true', maxResults: '12', ...(pageToken && { pageToken }),
  }, token, signal);
  const ids = (page.items ?? []).map((item) => item.snippet?.resourceId?.channelId).filter(Boolean);
  if (!ids.length) return { videos: [], nextPage: page.nextPageToken };
  const channels = await request('channels', { part: 'contentDetails', id: ids.join(',') }, token, signal);
  const playlists = (channels.items ?? []).map((item) => item.contentDetails?.relatedPlaylists?.uploads).filter(Boolean);
  const uploads = await Promise.allSettled(playlists.map((playlistId) => request('playlistItems', {
    part: 'contentDetails', playlistId, maxResults: '8',
  }, token, signal)));
  if (signal?.aborted) throw signal.reason;
  const available = uploads.filter((result) => result.status === 'fulfilled');
  if (uploads.length && !available.length) throw uploads[0].reason;
  const videoIds = available.flatMap(({ value }) => (value.items ?? [])
    .map((item) => item.contentDetails?.videoId));
  const videos = await videoDetails(videoIds, token, signal);
  videos.sort((left, right) => (right.publishedAt ?? '').localeCompare(left.publishedAt ?? ''));
  return { videos, nextPage: page.nextPageToken };
}

export function loadGoogle(onReady, onError) {
  if (!googleConfigured) return;
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.async = true;
  script.onload = onReady;
  script.onerror = onError;
  document.head.append(script);
  return () => script.remove();
}

export function authorizeGoogle(onSuccess, onError) {
  const client = window.google?.accounts?.oauth2?.initTokenClient({
    client_id: clientId,
    scope: 'https://www.googleapis.com/auth/youtube.readonly',
    callback: (response) => {
      if (response.access_token) onSuccess(response.access_token);
      else onError('Google did not grant permission to read YouTube.');
    },
    error_callback: () => onError('The Google sign-in window could not complete. Try again.'),
  });
  if (!client) return onError('Google sign-in is still loading or is unavailable on this network.');
  client.requestAccessToken();
}

export function revokeGoogle(token) {
  window.google?.accounts?.oauth2?.revoke(token, () => {});
}
