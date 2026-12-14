import { flightRepository } from '#lib/storage';

import { type Glider, sameGlider } from './glider';

/** Glider profiles of this browser, shared by the logbook panel and the planner. */
class Gliders {
  list = $state.raw<Glider[]>([]);

  async load() {
    try {
      this.list = await flightRepository.listGliders();
    } catch {
      this.list = [];
    }
  }

  byName(name: string): Glider | undefined {
    return this.list.find((g) => sameGlider(name, g.name));
  }

  async save(glider: Glider) {
    await flightRepository.saveGlider(glider);
    await this.load();
  }

  async remove(id: string) {
    await flightRepository.deleteGlider(id);
    await this.load();
  }
}

export const gliders = new Gliders();
