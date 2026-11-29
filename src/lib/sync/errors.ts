import { m } from '../paraglide/messages';

/** The server cannot be reached, so a write was refused and nothing changed. */
export class OfflineError extends Error {
  constructor() {
    super(m.sync_offline_error());
  }
}

/** The server holds a newer version. It is loaded into the cache, the user applies the change again. */
export class ConflictError extends Error {
  constructor() {
    super(m.sync_conflict());
  }
}
