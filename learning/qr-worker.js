/* Images stay in this worker. The main thread receives only decoded text. */
importScripts('./vendor/jsQR.js');
self.onmessage = ({data: {pixels, width, height}}) => {
  const code = self.jsQR(new Uint8ClampedArray(pixels), width, height, {inversionAttempts: 'dontInvert'});
  self.postMessage(code?.data ?? null);
};
