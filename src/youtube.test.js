import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asLongVideo, durationSeconds } from './youtube.js';

const item = {
  id: 'YE7VzlLtp-4',
  snippet: { title: 'A film', channelTitle: 'A channel', liveBroadcastContent: 'none' },
  status: { embeddable: true },
};

function withDuration(duration) {
  return { ...item, contentDetails: { duration } };
}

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
