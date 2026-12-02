import { m } from '../paraglide/messages';
import { toast } from '../state/toast.svelte';
import { type OpenAirError, parseOpenAir } from './openair';
import { deleteOpenAir, listOpenAir, MAX_OPENAIR_TEXT, type OpenAirRecord, putOpenAir } from './openairDb';
import type { AirspaceFeature } from './tiles';

export interface OpenAirFile extends OpenAirRecord {
  features: AirspaceFeature[];
  errors: OpenAirError[];
}

export const OPENAIR_PALETTE = ['#e91e63', '#ff9800', '#009688', '#3f51b5', '#795548', '#cddc39'];

const withParsed = (r: OpenAirRecord): OpenAirFile => ({ ...r, ...parseOpenAir(r.text) });
const toRecord = ({ features: _f, errors: _e, ...r }: OpenAirFile): OpenAirRecord => r;

/** Own OpenAir files. Parsed in memory, only the raw record is stored (IndexedDB, this browser only). */
class OpenAirFiles {
  #files: OpenAirFile[] = $state.raw([]);
  #loading?: Promise<void>;

  /** Visible features carry the file colour in `color`, which also marks them as exempt from the openAIP filters. */
  #visible: AirspaceFeature[] = $derived(
    this.#files
      .filter((f) => f.visible)
      .flatMap((f) => f.features.map((x) => ({ ...x, properties: { ...x.properties, color: f.color } })))
  );

  get visibleFeatures() {
    void this.#load();
    return this.#visible;
  }

  get files() {
    void this.#load();
    return this.#files;
  }

  #load() {
    this.#loading ??= listOpenAir().then((list) => {
      // Files added while loading stay in front of the stored ones.
      const known = new Set(this.#files.map((f) => f.id));
      this.#files = [...list.filter((r) => !known.has(r.id)).map(withParsed), ...this.#files];
    });
    return this.#loading;
  }

  /** Rereads the stored files, after a backup restore. */
  reload() {
    this.#files = [];
    this.#loading = undefined;
    return this.#load();
  }

  async add(file: File) {
    if (file.size > MAX_OPENAIR_TEXT) return toast(m.airspace_own_too_large({ name: file.name }));
    const text = await file.text();
    await this.#load();
    const record: OpenAirRecord = {
      id: crypto.randomUUID(),
      name: file.name,
      text,
      color: OPENAIR_PALETTE[this.#files.length % OPENAIR_PALETTE.length],
      visible: true,
      addedAt: Date.now()
    };
    this.#files = [...this.#files, withParsed(record)];
    await putOpenAir(record);
  }

  async remove(id: string) {
    this.#files = this.#files.filter((f) => f.id !== id);
    await deleteOpenAir(id);
  }

  setVisible(id: string, visible: boolean) {
    return this.#patch(id, { visible });
  }

  setColor(id: string, color: string) {
    return this.#patch(id, { color });
  }

  async #patch(id: string, patch: Partial<OpenAirRecord>) {
    this.#files = this.#files.map((f) => (f.id === id ? { ...f, ...patch } : f));
    const f = this.#files.find((x) => x.id === id);
    if (f) await putOpenAir(toRecord(f));
  }
}

export const openAirFiles = new OpenAirFiles();
