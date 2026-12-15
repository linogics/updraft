import type { GliderDesign } from '@linogics/updraft-glider/design';
import { type WingColors, type WingKind, wingModelUri, type WingPattern } from '@linogics/updraft-glider/wingModel';
import * as Cesium from 'cesium';

import { wingPose } from '#lib/domain/wing';
import type { LoadedFlight } from '#lib/state/studio.svelte';

import { designWingUri } from './wingTexture';

export interface WingStyle {
  kind: WingKind;
  colors: WingColors;
  pattern: WingPattern;
  /** A design from the club server. It replaces the vertex colour look. */
  design?: GliderDesign;
  /** Multiple of the real size. */
  scale: number;
}

/** The model of a style. A design that cannot be drawn falls back to the colours of the glider profile. */
function wingUri(style: WingStyle): string {
  if (style.design) {
    try {
      return designWingUri(style.design);
    } catch (err) {
      console.error('Could not draw the glider design', err);
    }
  }

  return wingModelUri(style.kind, style.colors, style.pattern);
}

/** A glider model that follows one flight. It is a scene primitive, so captures include it. */
export class WingLayer {
  private model?: Cesium.Model;
  private key = '';
  private request = 0;
  private visible = true;
  private style?: WingStyle;
  private readonly hpr = new Cesium.HeadingPitchRoll();
  private readonly drop: Cesium.Event.RemoveCallback;
  private readonly at = new Cesium.Cartesian3();

  constructor(
    private viewer: Cesium.Viewer,
    private getFixes: () => LoadedFlight['flight']['fixes'],
    private getTime: () => number,
    private position: (t: number, result: Cesium.Cartesian3) => Cesium.Cartesian3
  ) {
    this.drop = viewer.scene.preRender.addEventListener(() => this.place());
  }

  /** Shows the wing in this style, or removes it with null. Rebuilds the model only when the look changes. */
  set(style: WingStyle | null) {
    this.style = style ?? undefined;
    if (!style) {
      this.request++;
      this.key = '';
      this.remove();
      return;
    }

    const key = style.design
      ? JSON.stringify(style.design)
      : `${style.kind}|${style.colors.main}|${style.colors.accent}|${style.colors.detail}|${style.pattern}`;
    if (key === this.key) return;
    this.key = key;
    const request = ++this.request;
    Cesium.Model.fromGltfAsync({ url: wingUri(style) })
      .then((model) => {
        if (request !== this.request || this.viewer.isDestroyed()) {
          model.destroy();
          return;
        }

        this.remove();
        this.model = this.viewer.scene.primitives.add(model);
        this.place();
      })
      .catch((err) => console.error(err));
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    if (this.model) this.model.show = visible;
  }

  private place() {
    const { model, style } = this;
    if (!model || !style) return;
    const t = this.getTime();
    const pose = wingPose(this.getFixes(), t);
    // Cesium heading 0 faces east and grows clockwise, a compass bearing 0 faces north.
    this.hpr.heading = Cesium.Math.toRadians(pose.heading - 90);
    this.hpr.roll = Cesium.Math.toRadians(pose.bank);
    Cesium.Transforms.headingPitchRollToFixedFrame(
      this.position(t, this.at),
      this.hpr,
      undefined,
      undefined,
      model.modelMatrix
    );
    model.scale = style.scale;
    model.show = this.visible;
  }

  private remove() {
    if (this.model && !this.viewer.isDestroyed()) this.viewer.scene.primitives.remove(this.model);
    this.model = undefined;
  }

  destroy() {
    this.request++;
    this.drop();
    this.remove();
  }
}
