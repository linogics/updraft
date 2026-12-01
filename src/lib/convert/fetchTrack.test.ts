import { afterEach, expect, it, vi } from 'vitest';

import { fetchTrackFile } from './fetchTrack';

const reply = (init: ResponseInit = {}) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x', init)));

afterEach(() => vi.unstubAllGlobals());

it('names the file after the last path segment', async () => {
  reply();
  const file = await fetchTrackFile('https://host.test/dir/my%20flight.igc?x=1');
  expect(file.name).toBe('my flight.igc');
  expect(await file.text()).toBe('x');
});

it('falls back to track when the path has no name', async () => {
  reply();
  expect((await fetchTrackFile('https://host.test/')).name).toBe('track');
});

it('prefers the Content-Disposition filename', async () => {
  reply({ headers: { 'content-disposition': 'attachment; filename="real.gpx"' } });
  expect((await fetchTrackFile('https://host.test/download?id=3')).name).toBe('real.gpx');
});

it('reports the HTTP status', async () => {
  reply({ status: 404 });
  await expect(fetchTrackFile('https://host.test/a.igc')).rejects.toThrow('404');
});

it('explains a network or CORS failure', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  await expect(fetchTrackFile('https://host.test/a.igc')).rejects.toThrow(/drop/i);
});

it('rejects other schemes without fetching', async () => {
  const spy = vi.fn();
  vi.stubGlobal('fetch', spy);
  await expect(fetchTrackFile('file:///etc/passwd')).rejects.toThrow(/http/i);
  await expect(fetchTrackFile('not a url')).rejects.toThrow(/http/i);
  expect(spy).not.toHaveBeenCalled();
});
