import { importOpenAir, isOpenAirRecord, listOpenAir } from '../airspace/openairDb';
import { openAirFiles } from '../airspace/openairFiles.svelte';
import { localDate } from '../domain/formats/common';
import { parseGlider } from '../gliders/glider';
import { parseSavedPlan } from '../plan/saved';
import { pluginUrl } from '../plugins/core';
import { parsePlugins } from '../plugins/entries';
import { flightRepository } from './index';
import type { Backup } from './repository';
import { isCameraPath, isFlight, isManual, isObj } from './validate';

// Preferences stay per device and never sync, a backup is the way to move them.
const PREF_KEYS = [
  'units',
  'thermalPrefs',
  'airspacePrefs',
  'thermalOverlayPrefs',
  'xcLeague',
  'xcEnabled',
  'altRef',
  'updraft.glide',
  'studioLayout',
  'logbookLayout',
  'planLayout',
  'updraft.planSidebar'
];
const TOKEN_KEY = 'cesiumIonToken';
const OPENAIP_KEY = 'openaipKey';

// Storage can throw (private mode, blocked site data) or be missing (node), so every access is guarded.
function read(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Not persisted.
  }
}

function installedPlugins() {
  try {
    return parsePlugins(JSON.parse(read('plugins') ?? 'null'));
  } catch {
    return [];
  }
}

/** Saves a backup file through the browser. Returns the number of flights in it. */
export async function downloadBackup(includeToken: boolean): Promise<number> {
  const backup = await buildBackup(includeToken);
  saveJson(new Blob([JSON.stringify(backup)], { type: 'application/json' }), 'backup');
  return backup.flights.length + backup.manual.length;
}

/** Saves a JSON file through the browser as `updraft-<kind>-<date>.json`. */
export function saveJson(blob: Blob, kind: string) {
  saveFile(blob, `updraft-${kind}-${localDate(Date.now())}.json`);
}

/** Saves a file through the browser. */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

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

  backup.airspaceFiles = await listOpenAir();
  backup.plugins = installedPlugins().map(({ id, name, url }) => ({ id, name, url }));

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

  if (raw.gliders !== undefined && (!Array.isArray(raw.gliders) || raw.gliders.some((g) => !parseGlider(g)))) {
    throw new Error(m.backup_bad_glider());
  }

  if (raw.plugins !== undefined && !Array.isArray(raw.plugins)) throw new Error(m.backup_bad_plugins());

  if (
    raw.airspaceFiles !== undefined &&
    (!Array.isArray(raw.airspaceFiles) || !raw.airspaceFiles.every(isOpenAirRecord))
  ) {
    throw new Error(m.backup_bad_airspace_files());
  }

  const backup = raw as unknown as Backup;
  await flightRepository.importAll(backup, mode);
  if (backup.airspaceFiles) {
    await importOpenAir(backup.airspaceFiles, mode);
    await openAirFiles.reload();
  }

  const prefs = isObj(backup.prefs) ? backup.prefs : {};
  if (mode === 'replace') for (const key of PREF_KEYS) write(key, null);
  for (const key of PREF_KEYS) if (key in prefs) write(key, JSON.stringify(prefs[key]));
  if (typeof backup.ionToken === 'string') write(TOKEN_KEY, backup.ionToken);
  if (typeof backup.openaipKey === 'string') write(OPENAIP_KEY, backup.openaipKey);

  // Plugins run with full trust, so restore only offers them and never installs or writes the list.
  const installed = new Set(installedPlugins().map((e) => e.url));
  const plugins: { id: string; name: string; url: string }[] = [];
  for (const e of (backup.plugins ?? []) as unknown[]) {
    const url = isObj(e) ? pluginUrl(e.url) : null;
    if (!isObj(e) || !url || typeof e.id !== 'string' || typeof e.name !== 'string' || installed.has(url)) continue;
    installed.add(url);
    plugins.push({ id: e.id, name: e.name, url });
  }

  return {
    flights: backup.flights.length,
    manual: backup.manual.length,
    cameraPaths: backup.cameraPaths.length,
    plugins
  };
}
