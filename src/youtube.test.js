import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asLongVideo, durationSeconds, latestSubscriptionVideos, parseYouTubeLink } from './youtube.js';

const item = {
  id: 'YE7VzlLtp-4',
  snippet: { title: 'A film', channelTitle: 'A channel', liveBroadcastContent: 'none' },
  status: { embeddable: true },
};

function withDuration(duration) {
  return { ...item, contentDetails: { duration } };
}

test('opens YouTube video links and rejects Shorts, channel links, and lookalike domains', () => {
  const id = item.id;
  for (const link of [
    `https://www.youtube.com/watch?list=PL123&v=${id}&t=20`,
    `m.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=share`,
    `https://www.youtube.com/live/${id}`,
  ]) assert.deepEqual(parseYouTubeLink(link), { id });
  assert.deepEqual(parseYouTubeLink(`https://www.youtube.com/shorts/${id}`), { error: 'shorts' });
  assert.deepEqual(parseYouTubeLink(`https://www.youtube.com/playlist?list=${id}`), { error: 'invalid' });
  assert.equal(parseYouTubeLink(`https://youtube.com.example.org/watch?v=${id}`), null);
  assert.equal(parseYouTubeLink('film titles'), null);
});

test('rejects videos at or below the three-minute Shorts limit', () => {
  for (const duration of ['PT30S', 'PT2M59S', 'PT3M', 'PT180S', '', 'unknown']) {
    assert.equal(asLongVideo(withDuration(duration)), null, duration);
  }
  assert.equal(asLongVideo(withDuration('PT3M1S')).duration, '3:01');
});

test('parses full-length videos and rejects videos the player cannot embed', () => {
  assert.equal(durationSeconds('PT1H2M3S'), 3723);
  assert.equal(asLongVideo(withDuration('PT1H2M3S')).duration, '1:02:03');
  assert.equal(asLongVideo({
    ...withDuration('PT9M'),
    status: { embeddable: false },
  }), null);
  assert.equal(asLongVideo({
    ...withDuration('PT9M'),
    snippet: { ...item.snippet, liveBroadcastContent: 'upcoming' },
  }), null);
});

test('Home merges subscription pages newest first and excludes Shorts', async (t) => {
  const first = 'OldUpload01';
  const newest = 'NewUpload01';
  const short = 'ShortClip01';
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(input);
    const second = url.searchParams.get('pageToken') === 'other';
    const channel = second ? 'recent' : 'older';
    const route = url.pathname.split('/').pop();
    if (route === 'subscriptions') return Response.json({
      items: [{ snippet: { resourceId: { channelId: channel } } }],
      nextPageToken: second ? undefined : 'other',
    });
    if (route === 'channels') return Response.json({
      items: [{ contentDetails: { relatedPlaylists: { uploads: url.searchParams.get('id') } } }],
    });
    if (route === 'playlistItems') return Response.json({
      items: (url.searchParams.get('playlistId') === 'older' ? [first] : [newest, short])
        .map((videoId) => ({ contentDetails: { videoId } })),
    });
    assert.equal(route, 'videos');
    return Response.json({
      items: url.searchParams.get('id').split(',').map((id) => ({
        ...withDuration(id === short ? 'PT1M' : 'PT8M'),
        id,
        snippet: { ...item.snippet, publishedAt: id === first ? '2026-10-01' : '2026-11-01' },
      })),
    });
  });
  const { videos } = await latestSubscriptionVideos('test-token');
  assert.deepEqual(videos.map((video) => video.id), [newest, first]);
});
