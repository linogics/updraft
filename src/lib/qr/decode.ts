/** The part of the BarcodeDetector API used here. Not in the TypeScript DOM types yet. */
interface Detector {
  detect(source: ImageBitmapSource): Promise<{ rawValue: string }[]>;
}
declare const BarcodeDetector: (new (opts: { formats: string[] }) => Detector) | undefined;

let native: Detector | undefined;

/** Text of the first QR code in a video frame or an image, or null when there is none. Loads jsQR only when the browser has no BarcodeDetector. */
export async function decodeQr(source: HTMLVideoElement | ImageBitmap): Promise<string | null> {
  if (typeof BarcodeDetector !== 'undefined') {
    native ??= new BarcodeDetector({ formats: ['qr_code'] });
    try {
      return (await native.detect(source))[0]?.rawValue ?? null;
    } catch {
      // The detector can reject a frame that is not ready yet or a format the platform lacks. Fall through to jsQR.
    }
  }

  const w = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const h = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!w || !h) return null;

  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(source, 0, 0);
  const { default: jsQR } = await import('jsqr');

  return jsQR(ctx.getImageData(0, 0, w, h).data, w, h)?.data ?? null;
}
