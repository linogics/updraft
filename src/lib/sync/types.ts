export type SyncCollection = 'flights' | 'camera-paths' | 'routes' | 'gliders';

export const SYNC_COLLECTIONS: readonly SyncCollection[] = ['flights', 'camera-paths', 'routes', 'gliders'];

/** What this device knows about the server copy of one item. Only kept while a server is in use. */
export interface SyncMeta {
  /** `${collection}:${id}`. */
  key: string;
  collection: SyncCollection;
  id: string;
  /** The server version this device last saw, empty when the server has no copy yet. */
  version: string;
  /** Client clock in ms per changed top level field. */
  times: Record<string, number>;
  /** Set when the server refused the last write (quota or offline). Time it was queued, oldest is pushed first. */
  pending?: number;
  /** A delete the server did not take yet. The item is gone locally, this record keeps its version for the retry. */
  deleted?: true;
  /** Flights with a track only. The files are uploaded once. */
  tracksPushed?: { original: boolean; json: boolean };
}

export interface SyncState {
  /** Where the feed of each collection continues. */
  cursors: Partial<Record<SyncCollection, string | null>>;
  /** `url|user` the local data was last synced with. */
  account?: string;
}

export const EMPTY_SYNC_STATE: SyncState = { cursors: {} };

/** MIME types of original files by extension. */
export const ORIGINAL_TYPES: Record<string, string> = {
  igc: 'application/vnd.fai.igc',
  gpx: 'application/gpx+xml',
  kml: 'application/vnd.google-earth.kml+xml',
  csv: 'text/csv'
};

/** The original file of an imported track. */
export interface Original {
  id: string;
  /** MIME type. */
  type: string;
  bytes: ArrayBuffer;
}

/** How a user can sign in to the server, as the capabilities offer it. */
export type AuthMethod = { kind: 'password' } | { kind: 'redirect'; id: string; label: string };
