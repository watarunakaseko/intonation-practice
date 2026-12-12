export function createQrCamera(video, {onRead, onStatus, onStop}) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', {willReadFrequently: true});
  let scan = null;

  function stop(message = '') {
    const current = scan;
    if (!current) return;
    scan = null;
    clearTimeout(current.next);
    clearTimeout(current.timeout);
    current.worker?.terminate();
    current.stream?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    canvas.width = canvas.height = 0;
    onStop(message);
  }

  async function start() {
    stop();
    const current = {};
    scan = current;
    onStatus('カメラの許可を確認しています…');
    current.timeout = setTimeout(() => stop('読み取り時間が過ぎました。もう一度読み取るか、リンク・コードを使ってください。'), 45_000);
    try {
      if (!navigator.mediaDevices?.getUserMedia || !context || typeof Worker !== 'function') throw Error();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 1280}}
      });
      if (scan !== current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      current.stream = stream;
      stream.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
        if (scan === current) stop('カメラが停止しました。もう一度読み取るか、リンク・コードを使ってください。');
      }));
      current.worker = new Worker(new URL('./qr-worker.js', import.meta.url));
      current.worker.onerror = () => {
        if (scan === current) stop('QRの読み取りを開始できません。リンク・コードを使ってください。');
      };
      video.srcObject = stream;
      await video.play();
      if (scan !== current) return;
      onStatus('QRコード全体を枠に入れてください。');
      function capture() {
        if (scan !== current) return;
        if (video.readyState < 2 || !video.videoWidth) return schedule();
        const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data.buffer;
        current.worker.postMessage({pixels, width: canvas.width, height: canvas.height}, [pixels]);
      }
      function schedule() {
        if (scan === current) current.next = setTimeout(() => {
          try { capture(); }
          catch { stop('画像を読み取れません。カメラを開き直すか、リンク・コードを使ってください。'); }
        }, 220);
      }
      current.worker.onmessage = async ({data: value}) => {
        if (scan !== current) return;
        if (value && value !== current.rejected) {
          try {
            // Validate before using the text. An unrelated QR does not navigate.
            const apply = await onRead(value);
            if (scan !== current) return;
            if (apply) {
              stop();
              apply();
              return;
            }
          } catch { if (scan !== current) return; }
          current.rejected = value;
          onStatus('このQRコードは使えません。接続相手が表示した有効なQRコードを枠に入れてください。');
        }
        schedule();
      };
      schedule();
    } catch {
      if (scan === current) stop('カメラを利用できません。許可を確認するか、リンク・コードを使ってください。');
    }
  }

  return {start, stop, active: () => Boolean(scan)};
}
