import { clubError } from './errors';

/** A list of one club, page by page. Another club gets another list, so a late page lands in the old one. */
export class PagedList<T extends { id: string }> {
  rows = $state.raw<T[]>([]);
  next = $state('');
  loaded = $state(false);
  busy = $state(false);
  error = $state('');

  constructor(
    private load: (token: string) => Promise<{ items: T[]; next: string }>,
    private drop: (id: string) => Promise<void>
  ) {}

  async more(token = '') {
    this.busy = true;
    this.error = '';

    try {
      const page = await this.load(token);
      // An entry added meanwhile can push one to the next page again, and the views key rows by id.
      this.rows = Object.values(Object.fromEntries([...this.rows, ...page.items].map((r) => [r.id, r])));
      this.next = page.next;
      this.loaded = true;
    } catch (e) {
      this.error = clubError(e);
    } finally {
      this.busy = false;
    }
  }

  async remove(id: string) {
    this.error = '';
    try {
      await this.drop(id);
      this.rows = this.rows.filter((r) => r.id !== id);
    } catch (e) {
      this.error = clubError(e);
    }
  }
}
