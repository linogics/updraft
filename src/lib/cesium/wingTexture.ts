import { type GliderDesign } from '@linogics/updraft-glider/design';
import { texturedWingUri } from '@linogics/updraft-glider/gltf';
import { ATLAS_HEIGHT, ATLAS_WIDTH, paintAtlas } from '@linogics/updraft-glider/painter';
import { wingModelUri } from '@linogics/updraft-glider/wingModel';

/** The glTF of a design with its painted texture. A canvas that cannot paint falls back to the plain vertex colour wing. */
export function designWingUri(design: GliderDesign): string {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_WIDTH;
  canvas.height = ATLAS_HEIGHT;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    return wingModelUri(design.kind, design.colors, design.pattern);
  }

  paintAtlas(ctx, design);

  return texturedWingUri(design, canvas.toDataURL('image/png'));
}
