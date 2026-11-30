/** Pixels of one QR module and modules of quiet zone around the code. 4 is the minimum of the QR standard. */
const SCALE = 8;
const QUIET = 4;

/** Draws a QR code of `text` on the canvas, black on white, whatever the colour scheme. Throws when the text does not fit. Loads the encoder on first use. */
export async function drawQr(canvas: HTMLCanvasElement, text: string): Promise<void> {
  const { default: qrcode } = await import('qrcode-generator');
  // Type 0 picks the smallest size, level L keeps the code sparse so a laptop screen scans it easily.
  const qr = qrcode(0, 'L');
  qr.addData(text, 'Byte');
  qr.make();

  const n = qr.getModuleCount();
  canvas.width = canvas.height = (n + QUIET * 2) * SCALE;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) ctx.fillRect((c + QUIET) * SCALE, (r + QUIET) * SCALE, SCALE, SCALE);
    }
  }
}
