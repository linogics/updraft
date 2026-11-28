import * as Cesium from 'cesium';

import type { ThermalOverlayDraw } from '#lib/thermals/prefs';
import { THERMAL_ATTRIBUTION, THERMAL_MAX_ZOOM, thermalTileUrl } from '#lib/thermals/tiles';

/**
 * Thermal and skyway tiles draped on the globe as translucent imagery. Added above the basemap
 * imagery, so setBasemap (which replaces index 0) leaves them alone. Tracks and airspaces are
 * primitives and draw above them.
 */
export class ThermalLayer {
  private layers = new Map<string, { layer: Cesium.ImageryLayer; url: string }>();

  constructor(private viewer: Cesium.Viewer) {}

  set(p: ThermalOverlayDraw) {
    for (const kind of ['thermals', 'skyways'] as const) {
      let entry = this.layers.get(kind);
      const url = thermalTileUrl(kind, p.month, p.time);
      // Season or time changed, so drop the layer and add it again with the new URL.
      if (entry && (!p[kind] || entry.url !== url)) {
        this.remove(kind, entry.layer);
        entry = undefined;
      }

      if (!p[kind]) continue;

      if (!entry) {
        // Cesium's TMS placeholder is {reverseY}.
        const provider = new Cesium.UrlTemplateImageryProvider({
          url: url.replace('{y}', '{reverseY}'),
          maximumLevel: THERMAL_MAX_ZOOM,
          credit: new Cesium.Credit(THERMAL_ATTRIBUTION)
        });
        entry = { layer: this.viewer.imageryLayers.addImageryProvider(provider), url };
        this.layers.set(kind, entry);
      }

      entry.layer.alpha = kind === 'thermals' ? p.thermalsOpacity : p.skywaysOpacity;
    }

    this.viewer.scene.requestRender();
  }

  private remove(kind: string, layer: Cesium.ImageryLayer) {
    if (!this.viewer.isDestroyed()) this.viewer.imageryLayers.remove(layer, true);
    this.layers.delete(kind);
  }

  destroy() {
    for (const [kind, { layer }] of [...this.layers]) this.remove(kind, layer);
  }
}
