import type { AnalysisEvent, AnalysisService } from '#lib/plugins/api';
import { analysisSchema } from '#lib/plugins/coreSchemas';
import { eventsOf } from '#lib/plugins/events.svelte';
import { services } from '#lib/plugins/services';
import type { StudioState } from '#lib/state/studio.svelte';

export const ANALYSIS_SERVICE = 'updraft/flight-analysis@1';

export type { AnalysisService };

type Host = Pick<StudioState, 'flights' | 'efficiencies' | 'transitionSummary' | 'safety'>;

/** Provides `updraft/flight-analysis@1` for as long as the studio is open. Returns the unregister function. */
export function provideAnalysisService(studio: Host) {
  const find = (id: string) => studio.flights.find((lf) => lf.flight.id === id);

  return services.provide(
    ANALYSIS_SERVICE,
    () =>
      Object.freeze<AnalysisService>({
        // Flights are replaced on every change, ground heights arriving included.
        on: eventsOf<AnalysisEvent>(ANALYSIS_SERVICE, { changed: () => void studio.flights }),
        stats: (id) => find(id)?.analysis.stats ?? null,
        wind(id) {
          const lf = find(id);
          if (!lf) return null;
          // The analysis runs on the source track, the API speaks the studio clock.
          const samples = lf.analysis.wind.samples.map((s) => ({ ...s, t: s.t + lf.timeOffset }));
          return { ...lf.analysis.wind, samples };
        },
        circling: (id) => find(id)?.analysis.circling ?? null,
        safety(id) {
          const lf = find(id);
          return lf ? studio.safety(lf) : null;
        },
        efficiency: (id) => studio.efficiencies[id] ?? null,
        transitions(id, ref) {
          const lf = find(id);
          return lf ? studio.transitionSummary(lf, ref === 'agl') : null;
        }
      }),
    'updraft',
    analysisSchema
  );
}
