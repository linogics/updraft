import { parseSavedPlan } from '../plan/saved';
import { read, SYNC_PREF_KEYS, write } from '../sync/prefs';
import { flightRepository } from './index';
import type { Backup } from './repository';
import { isCameraPath, isFlight, isManual, isObj } from './validate';

// Page layouts never sync but belong in a backup.
const PREF_KEYS = [...SYNC_PREF_KEYS, 'studioLayout', 'logbookLayout', 'planLayout', 'updraft.planSidebar'];
const TOKEN_KEY = 'cesiumIonToken';
const OPENAIP_KEY = 'openaipKey';

export async function buildBackup(includeToken: boolean): Promise<Backup> {
  const backup = await flightRepository.exportAll();
  for (const key of PREF_KEYS) {
    const raw = read(key);
    if (raw === null) continue;

    try {
      backup.prefs[key] = JSON.parse(raw);
    } catch {
      // Broken value, skip.
    }
  }

  const token = read(TOKEN_KEY);
  if (includeToken && token) backup.ionToken = token;
  const openaip = read(OPENAIP_KEY);
  if (includeToken && openaip) backup.openaipKey = openaip;
  return backup;
}

import { m } from '../paraglide/messages';

export async function restoreBackup(raw: unknown, mode: 'merge' | 'replace') {
  if (!isObj(raw) || raw.app !== 'updraft') throw new Error(m.backup_not_backup());
  if (raw.version !== 1) throw new Error(m.backup_version({ version: String(raw.version) }));

  if (!Array.isArray(raw.flights) || !Array.isArray(raw.manual) || !Array.isArray(raw.cameraPaths)) {
    throw new Error(m.backup_incomplete());
  }

  for (const f of raw.flights) {
    if (!isFlight(f)) throw new Error(m.backup_bad_flight());
  }

  for (const entry of raw.manual) {
    if (!isManual(entry)) throw new Error(m.backup_bad_manual());
  }

  for (const c of raw.cameraPaths) {
    if (!isCameraPath(c)) throw new Error(m.backup_bad_camera());
  }

  if (raw.routes !== undefined && (!Array.isArray(raw.routes) || raw.routes.some((p) => !parseSavedPlan(p)))) {
    throw new Error(m.backup_bad_route());
  }

  const backup = raw as unknown as Backup;
  await flightRepository.importAll(backup, mode);

  const prefs = isObj(backup.prefs) ? backup.prefs : {};
  if (mode === 'replace') for (const key of PREF_KEYS) write(key, null);
  for (const key of PREF_KEYS) if (key in prefs) write(key, JSON.stringify(prefs[key]));
  if (typeof backup.ionToken === 'string') write(TOKEN_KEY, backup.ionToken);
  if (typeof backup.openaipKey === 'string') write(OPENAIP_KEY, backup.openaipKey);

  return { flights: backup.flights.length, manual: backup.manual.length, cameraPaths: backup.cameraPaths.length };
}
