import 'fake-indexeddb/auto';

import type { Flight } from '@linogics/updraft-analysis/domain/model';
import { DEFAULT_TASK } from '@linogics/updraft-analysis/task/model';
import type { XcScore } from '@linogics/updraft-analysis/xc/types';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';

import { noFigures } from '../coach/testData';
import { type CameraTracks, DEFAULT_TRACKS } from '../domain/cameraPath';
import type { Glider } from '../gliders/glider';
import type { SavedPlan } from '../plan/saved';
import { IndexedDbFlightRepository } from './indexeddb';
import { summarize } from './repository';

const tracks = (): CameraTracks => ({
  ...DEFAULT_TRACKS,
  heading: { animated: true, value: 0, keys: [{ t: 1000, v: 10, interp: 'linear' }] }
});

const flight = (id: string, date = '2026-07-15'): Flight => ({
  id,
  sourceName: `${id}.igc`,
  pilot: `Pilot ${id}`,
  glider: null,
  site: null,
  date,
  fixes: [{ t: 0, lat: 47, lon: 11, alt: 1000 }]
});

describe('IndexedDbFlightRepository', () => {
  it('saves and loads a flight', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    await repo.save(flight('a'));

    expect(await repo.get('a')).toEqual(flight('a'));
    expect(await repo.get('missing')).toBeUndefined();
  });

  it('keeps the club summary in step with edited pilot, site and glider but not notes', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    const club = {
      v: 1 as const,
      pilot: 'Old',
      date: '2026-07-15',
      site: null,
      glider: null,
      durationS: 60,
      freeDistanceKm: 1,
      maxAltMsl: 1000,
      maxGain: 10,
      bestClimb: 1,
      bestThermalGain: 10
    };
    await repo.save({ ...flight('a'), clubs: ['c1'], club });

    await repo.updateMeta('a', { pilot: 'New', notes: 'n' });

    const got = await repo.get('a');
    expect(got?.pilot).toBe('New');
    expect(got?.club?.pilot).toBe('New');
    expect(got?.club && 'notes' in got.club).toBe(false);
  });

  it('stores cleaned tags and removes the field when none are left', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    await repo.save(flight('a'));

    await repo.updateMeta('a', { tags: [' Thermik ', 'thermik', '', 'Soaring'] });
    expect((await repo.list())[0].tags).toEqual(['Thermik', 'Soaring']);

    await repo.updateMeta('a', { tags: [' '] });
    expect('tags' in (await repo.list())[0]).toBe(false);
  });

  it('lists summaries newest first without fixes', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    await repo.save(flight('old', '2025-05-01'));
    await repo.save(flight('new', '2026-08-01'));

    const list = await repo.list();

    expect(list.map((s) => s.id)).toEqual(['new', 'old']);
    expect(list[0]).not.toHaveProperty('fixes');
    expect(list[0]).toMatchObject({ pilot: 'Pilot new', fixCount: 1 });
  });

  it('drops the coach figures with the flight and keeps none for an unknown one', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    const record = { id: 'a', v: 1, sig: 's', figures: noFigures() };
    await repo.save(flight('a'));
    await repo.putCoachStats(record);
    await repo.putCoachStats({ ...record, id: 'gone' });
    expect(await repo.getCoachStats('a')).toEqual(record);
    expect(await repo.getCoachStats('gone')).toBeUndefined();

    await repo.delete('a');
    expect(await repo.getCoachStats('a')).toBeUndefined();
  });

  it('drops the figures of a flight when a longer track is saved, and keeps them for an edit', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    const base = flight('a');
    await repo.save(base);
    await repo.putCoachStats({ id: 'a', v: 1, sig: 's', figures: noFigures() });
    await repo.putXcScore('a', 'xc', null);

    await repo.save({ ...base, pilot: 'Other' });
    expect(await repo.getCoachStats('a')).toBeDefined();
    expect(await repo.getXcScore('a', 'xc')).toBeNull();

    await repo.save({ ...base, fixes: [...base.fixes, { t: 1000, lat: 47.1, lon: 11, alt: 1100 }] });
    expect(await repo.getCoachStats('a')).toBeUndefined();
    expect(await repo.getXcScore('a', 'xc')).toBeUndefined();
  });

  it('deletes a flight', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    await repo.save(flight('a'));
    await repo.delete('a');

    expect(await repo.get('a')).toBeUndefined();
    expect(await repo.list()).toEqual([]);
  });

  it('saves camera tracks and finds them whatever the order of the ids', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    await repo.saveCameraTracks(['a', 'b'], tracks());

    expect(await repo.getCameraTracks(['b', 'a'])).toEqual(tracks());
    expect(await repo.getCameraTracks(['a'])).toEqual(DEFAULT_TRACKS);
  });

  it('reads a record of the old keyframe format as the defaults', async () => {
    const name = `db-${crypto.randomUUID()}`;
    const repo = new IndexedDbFlightRepository(name);
    await repo.get('a');
    const raw = await openDB(name);
    await raw.put('cameraPaths', { key: 'a', keys: [{ t: 0, heading: 0, pitch: -30, range: 400 }] });
    raw.close();

    expect(await repo.getCameraTracks(['a'])).toEqual(DEFAULT_TRACKS);
  });

  it('recreates an older database instead of converting it', async () => {
    const name = `db-${crypto.randomUUID()}`;
    const old = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('flights', { keyPath: 'id' });
        db.createObjectStore('summaries', { keyPath: 'id' });
      }
    });
    await old.put('flights', flight('a'));
    old.close();

    const repo = new IndexedDbFlightRepository(name);
    expect(await repo.get('a')).toBeUndefined();
    await repo.save(flight('b'));
    expect(await repo.get('b')).toEqual(flight('b'));
    await repo.saveCameraTracks(['b'], tracks());
    expect(await repo.getCameraTracks(['b'])).toEqual(tracks());
  });

  it('keeps flights when a version 6 database gets the plans store', async () => {
    const name = `db-${crypto.randomUUID()}`;
    const old = await openDB(name, 6, {
      upgrade(db) {
        db.createObjectStore('summaries', { keyPath: 'id' });
        db.createObjectStore('tracks', { keyPath: 'id' });
      }
    });
    await old.put('summaries', summarize(flight('a')));
    await old.put('tracks', { id: 'a', fixes: flight('a').fixes });
    old.close();

    const repo = new IndexedDbFlightRepository(name);
    expect(await repo.get('a')).toEqual(flight('a'));
    expect(await repo.listPlans()).toEqual([]);
  });

  it('keeps the original file with the flight and drops it on delete', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    const bytes = new TextEncoder().encode('HFDTE').buffer;
    await repo.save(flight('a'), { id: 'a', type: 'application/vnd.fai.igc', bytes });

    expect((await repo.trackUpload('a'))?.original?.type).toBe('application/vnd.fai.igc');
    await repo.delete('a');
    expect(await repo.trackUpload('a')).toBeUndefined();
  });
});

describe('manual entries, meta and backup', () => {
  const fresh = () => new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
  const entry = { date: '2026-07-01', pilot: 'Ann', glider: null, site: 'Hill', durationMin: 90, notes: 'n' };

  it('saves a manual entry only as summary', async () => {
    const repo = fresh();
    await repo.saveManual({ ...entry, id: 'm' });
    const [s] = await repo.list();

    expect(s).toMatchObject({ id: 'm', manual: true, hasTrack: false, fixCount: 0, sourceName: '' });
    expect(s.endTime - s.startTime).toBe(90 * 60_000);
    expect(await repo.get('m')).toBeUndefined();
  });

  it('generates an id when missing and deletes manual entries', async () => {
    const repo = fresh();
    await repo.saveManual(entry);
    const [s] = await repo.list();
    expect(s.id).toBeTruthy();
    await repo.delete(s.id);
    expect(await repo.list()).toEqual([]);
  });

  it('updates meta on flight and manual', async () => {
    const repo = fresh();
    await repo.save(flight('a'));
    await repo.saveManual({ ...entry, id: 'm' });
    await repo.updateMeta('a', { site: 'Alps', notes: 'x' });
    await repo.updateMeta('m', { pilot: 'Bob' });

    expect((await repo.get('a'))?.site).toBe('Alps');
    const list = await repo.list();
    expect(list.find((s) => s.id === 'a')).toMatchObject({ site: 'Alps', notes: 'x' });
    expect(list.find((s) => s.id === 'm')?.pilot).toBe('Bob');
  });

  it('changes the date, also in club stats and manual times, and ignores a bad one', async () => {
    const repo = fresh();
    await repo.save(flight('a'));
    await repo.saveManual({ ...entry, id: 'm' });
    const before = (await repo.list()).find((x) => x.id === 'm');

    await repo.updateMeta('a', { date: '2026-08-01' });
    await repo.updateMeta('m', { date: '2026-08-02' });
    await repo.updateMeta('a', { date: 'nope' });

    expect((await repo.get('a'))?.date).toBe('2026-08-01');
    const m = (await repo.list()).find((x) => x.id === 'm');
    expect(m?.date).toBe('2026-08-02');
    expect(m!.endTime - m!.startTime).toBe(before!.endTime - before!.startTime);
    expect(m!.startTime).toBe(new Date('2026-08-02T12:00:00').getTime());
  });

  it('computes maxAlt and trackKm', async () => {
    const repo = fresh();
    await repo.save({
      ...flight('a'),
      fixes: [
        { t: 0, lat: 47, lon: 11, alt: 900 },
        { t: 1000, lat: 47.01, lon: 11, alt: 1200 }
      ]
    });
    const [s] = await repo.list();
    expect(s.maxAlt).toBe(1200);
    expect(s.trackKm).toBeGreaterThan(1);
  });

  it('round-trips a backup in merge and replace mode', async () => {
    const src = fresh();
    await src.save(flight('a'));
    await src.updateMeta('a', { notes: 'keep' });
    await src.saveManual({ ...entry, id: 'm' });
    await src.saveCameraTracks(['a'], tracks());
    const backup = await src.exportAll();

    const merged = fresh();
    await merged.save(flight('other'));
    await merged.importAll(backup, 'merge');
    expect((await merged.list()).map((s) => s.id).sort()).toEqual(['a', 'm', 'other']);
    expect((await merged.list()).find((s) => s.id === 'a')?.notes).toBe('keep');
    expect(await merged.getCameraTracks(['a'])).toEqual(tracks());

    const replaced = fresh();
    await replaced.save(flight('other'));
    await replaced.importAll(backup, 'replace');
    expect((await replaced.list()).map((s) => s.id).sort()).toEqual(['a', 'm']);
    expect(await replaced.get('other')).toBeUndefined();
  });

  it('exports a flight whose track is missing as manual', async () => {
    const name = `db-${crypto.randomUUID()}`;
    const repo = new IndexedDbFlightRepository(name);
    await repo.save(flight('a'));
    const raw = await openDB(name);
    await raw.delete('tracks', 'a');
    raw.close();

    const backup = await repo.exportAll();
    expect(backup.flights).toEqual([]);
    expect(backup.manual).toMatchObject([{ id: 'a', hasTrack: false, manual: true }]);
  });

  it('caches xc scores per league and drops them with the flight or on replace', async () => {
    const score: XcScore = { league: 'FFVL', type: 'free', distance: 1000, multiplier: 1, points: 1, turnpoints: [] };
    const repo = fresh();
    await repo.save(flight('a'));
    await repo.putXcScore('a', 'FFVL', score);
    await repo.putXcScore('a', 'FAI', null);

    expect(await repo.getXcScore('a', 'FFVL')).toEqual(score);
    expect(await repo.getXcScore('a', 'FAI')).toBeNull();
    expect(await repo.getXcScore('a', 'XContest')).toBeUndefined();

    await repo.importAll(await repo.exportAll(), 'replace');
    expect(await repo.getXcScore('a', 'FFVL')).toBeUndefined();

    await repo.putXcScore('a', 'FFVL', score);
    await repo.delete('a');
    expect(await repo.getXcScore('a', 'FFVL')).toBeUndefined();
  });

  it('caches badge stats per league and drops them with the flight or on replace', async () => {
    const stats = {
      v: 1 as const,
      pilot: 'P',
      date: '2026-07-15',
      site: null,
      glider: null,
      durationS: 60,
      freeDistanceKm: 1,
      maxAltMsl: 1000,
      maxGain: 10,
      bestClimb: 1,
      bestThermalGain: 10
    };
    const repo = fresh();
    await repo.save(flight('a'));
    await repo.putBadgeStats('a', 'FFVL', stats);

    expect(await repo.getBadgeStats('a', 'FFVL')).toEqual(stats);
    expect(await repo.getBadgeStats('a', 'FAI')).toBeUndefined();

    await repo.importAll(await repo.exportAll(), 'replace');
    expect(await repo.getBadgeStats('a', 'FFVL')).toBeUndefined();

    await repo.putBadgeStats('a', 'FFVL', stats);
    await repo.delete('a');
    expect(await repo.getBadgeStats('a', 'FFVL')).toBeUndefined();
  });
});

describe('gliders', () => {
  const glider = (id: string, name: string): Glider => ({
    id,
    name,
    brand: '',
    model: '',
    size: '',
    class: 'B',
    colors: { main: '#e63946', accent: '#f1faee', detail: '#1d3557' },
    polar: { vMinSink: 9.5, minSink: 1.1, vBestGlide: 11, bestGlide: 9, vTop: 15 },
    createdAt: 1,
    updatedAt: 1
  });

  it('saves, lists by name, exports, restores and skips invalid records', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    await repo.saveGlider(glider('b', 'Zeno'));
    await repo.saveGlider(glider('a', 'Aspen'));
    await repo.saveGlider({ ...glider('a', 'Aspen 2') });
    expect((await repo.listGliders()).map((g) => g.name)).toEqual(['Aspen 2', 'Zeno']);

    const backup = await repo.exportAll();
    expect(backup.gliders?.map((g) => g.id).sort()).toEqual(['a', 'b']);

    await repo.deleteGlider('b');
    await repo.importAll({ ...backup, gliders: [glider('c', 'New')] }, 'replace');
    expect((await repo.listGliders()).map((g) => g.id)).toEqual(['c']);

    await repo.importAll(backup, 'merge');
    expect((await repo.listGliders()).map((g) => g.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('keeps flights when a version 7 database gets the gliders store', async () => {
    const name = `db-${crypto.randomUUID()}`;
    const old = await openDB(name, 7, {
      upgrade(db) {
        db.createObjectStore('summaries', { keyPath: 'id' });
        db.createObjectStore('tracks', { keyPath: 'id' });
        db.createObjectStore('routes', { keyPath: 'id' });
      }
    });
    await old.put('summaries', summarize(flight('a')));
    await old.put('tracks', { id: 'a', fixes: flight('a').fixes });
    old.close();

    const repo = new IndexedDbFlightRepository(name);
    expect(await repo.get('a')).toEqual(flight('a'));
    expect(await repo.listGliders()).toEqual([]);
  });
});

describe('saved plans', () => {
  const plan = (id: string, updatedAt: number): SavedPlan => ({
    id,
    name: id,
    points: [{ lat: 47, lon: 8 }],
    task: DEFAULT_TASK,
    speed: 20,
    league: 'xcontest',
    glide: { altitude: 3000, ld: 30, airspeed: 10, windSpeed: 0, windFrom: 270, margin: 150 },
    start: null,
    note: '',
    date: '',
    createdAt: 1,
    updatedAt
  });

  it('saves, lists the newest first, reads and deletes', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    await repo.savePlan(plan('old', 1));
    await repo.savePlan(plan('new', 5));
    await repo.savePlan({ ...plan('old', 9), name: 'renamed' });

    expect((await repo.listPlans()).map((p) => p.id)).toEqual(['old', 'new']);
    expect((await repo.getPlan('old'))?.name).toBe('renamed');
    await repo.deletePlan('old');
    expect(await repo.getPlan('old')).toBeUndefined();
    expect((await repo.listPlans()).map((p) => p.id)).toEqual(['new']);
  });

  it('skips a stored plan that is not valid', async () => {
    const name = `db-${crypto.randomUUID()}`;
    const repo = new IndexedDbFlightRepository(name);
    await repo.savePlan(plan('ok', 1));
    const raw = await openDB(name);
    await raw.put('routes', { id: 'bad', points: 'x' });
    raw.close();

    expect((await repo.listPlans()).map((p) => p.id)).toEqual(['ok']);
    expect(await repo.getPlan('bad')).toBeUndefined();
  });
});
