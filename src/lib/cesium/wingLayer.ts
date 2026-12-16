import type { GliderDesign } from '@linogics/updraft-glider/design';
import { paintWithFonts } from '@linogics/updraft-glider/fonts';
import {
  canopyHeight,
  STOCK_SHAPE,
  type WingColors,
  type WingKind,
  wingModelUri,
  type WingPattern
} from '@linogics/updraft-glider/wingModel';
import * as Cesium from 'cesium';

import { type WingPose, wingPose } from '#lib/domain/wing';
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

/**
 * Model matrix of a wing whose pilot is at `position`. Heading and pitch turn about the pilot, the bank turns about the
 * canopy, `canopy` metres above the pilot at scale 1.
 */
export function wingMatrix(
  position: Cesium.Cartesian3,
  pose: WingPose,
  canopy: number,
  scale: number,
  result: Cesium.Matrix4
): Cesium.Matrix4 {
  // Cesium heading 0 faces east and grows clockwise, a compass bearing 0 faces north.
  const hpr = new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(pose.heading - 90), Cesium.Math.toRadians(pose.pitch));
  Cesium.Transforms.headingPitchRollToFixedFrame(position, hpr, undefined, undefined, result);
  const roll = Cesium.Math.toRadians(pose.bank);
  const h = canopy * scale;
  // T(c) * Rx(roll) * T(-c) is the roll plus this offset.
  const offset = new Cesium.Cartesian3(0, h * Math.sin(roll), h * (1 - Math.cos(roll)));
  return Cesium.Matrix4.multiply(
    result,
    Cesium.Matrix4.fromRotationTranslation(Cesium.Matrix3.fromRotationX(roll), offset),
    result
  );
}

/** A glider model that follows one flight. It is a scene primitive, so captures include it. */
export class WingLayer {
  private model?: Cesium.Model;
  private key = '';
  private request = 0;
  private visible = true;
  private style?: WingStyle;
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
    if (!style.design) {
      this.build(style);
      return;
    }

    // Text is painted into the atlas, so its fonts load first.
    void paintWithFonts(style.design, document.fonts, () => {
      if (key === this.key) this.build(style);
    });
  }

  private build(style: WingStyle) {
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
    const shape = style.design?.shape ?? STOCK_SHAPE;
    const kind = style.design?.kind ?? style.kind;
    wingMatrix(this.position(t, this.at), pose, canopyHeight(kind, shape), style.scale, model.modelMatrix);
    model.scale = style.scale;
    model.show = this.visible;
  }

  private remove() {
    if (this.model && !this.viewer.isDestroyed()) this.viewer.scene.primitives.remove(this.model);
    this.model = undefined;
  }

  destroy() {
    this.key = '';
    this.request++;
    this.drop();
    this.remove();
  }
}
