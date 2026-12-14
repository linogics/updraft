import { groundGlide } from '#lib/domain/glide';
import { paramsOnTrack } from '#lib/gliders/polar';
import type { GlideEvent, GlideInputs, GlideService } from '#lib/plugins/api';
import { glideSchema } from '#lib/plugins/coreSchemas';
import { eventsOf } from '#lib/plugins/events.svelte';
import { services } from '#lib/plugins/services';
import { glide } from '#lib/state/glide.svelte';

export const GLIDE_SERVICE = 'updraft/glide@1';

/** Provides `updraft/glide@1` for as long as the planner is open. Returns the unregister function. */
export function provideGlideService(state: Pick<typeof glide, 'inputs' | 'polar'> = glide) {
  return services.provide(
    GLIDE_SERVICE,
    (): GlideService => {
      let src: unknown;
      let inputs: Readonly<GlideInputs>;
      return Object.freeze<GlideService>({
        on: eventsOf<GlideEvent>(GLIDE_SERVICE, {
          change: () => {
            void state.inputs;
            void state.polar;
          }
        }),
        inputs() {
          if (src !== state.inputs) {
            src = state.inputs;
            const { altitude, ld, airspeed, windSpeed, windFrom, margin } = state.inputs;
            inputs = Object.freeze({ altitude, ld, airspeed, windSpeed, windFrom, margin });
          }

          return inputs;
        },
        ratio(track) {
          const p = state.polar ? paramsOnTrack(state.polar, track, state.inputs) : state.inputs;
          return groundGlide(track, p);
        }
      });
    },
    'updraft',
    glideSchema
  );
}
