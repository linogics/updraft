import type { GliderDesign } from './design';
import { buildWingMesh, type WingMesh } from './wingModel';

export const designMesh = (d: GliderDesign): WingMesh => buildWingMesh(d.kind, d.colors, d.pattern, d.shape);

/**
 * glTF 2.0 with the mesh as unlit triangles and one embedded texture, the painted atlas.
 * `textureUri` is the PNG as a data URI, for example `canvas.toDataURL('image/png')`.
 */
export function buildTexturedGltf(mesh: WingMesh, textureUri: string) {
  const n = mesh.positions.length / 3;
  const bytes = new Uint8Array(n * 20);
  bytes.set(new Uint8Array(mesh.positions.buffer, mesh.positions.byteOffset, n * 12), 0);
  bytes.set(new Uint8Array(mesh.uvs.buffer, mesh.uvs.byteOffset, n * 8), n * 12);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], mesh.positions[i * 3 + k]);
      max[k] = Math.max(max[k], mesh.positions[i * 3 + k]);
    }
  }

  return {
    asset: { version: '2.0', generator: 'updraft' },
    extensionsUsed: ['KHR_materials_unlit'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0, mode: 4 }] }],
    materials: [
      {
        doubleSided: true,
        pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0 },
        extensions: { KHR_materials_unlit: {} }
      }
    ],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    images: [{ uri: textureUri }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: n, type: 'VEC2' }
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: n * 12, target: 34962 },
      { buffer: 0, byteOffset: n * 12, byteLength: n * 8, target: 34962 }
    ],
    buffers: [{ byteLength: n * 20, uri: `data:application/octet-stream;base64,${btoa(bin)}` }]
  };
}

/** The textured glTF as a data URI that Cesium loads like a file. */
export const texturedWingUri = (d: GliderDesign, textureUri: string): string =>
  `data:model/gltf+json;base64,${btoa(JSON.stringify(buildTexturedGltf(designMesh(d), textureUri)))}`;
