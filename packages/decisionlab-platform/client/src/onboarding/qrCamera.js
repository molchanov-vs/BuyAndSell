import { parseAccessQr } from '../../../shared/accessLink.js';

const loadScanner = () => import('qr-scanner').then((module) => module.default);
const stopTracks = (video) => {
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
};

export function cameraErrorMessage(error) {
  const detail = `${error?.name || ''} ${error?.message || error || ''}`;
  if (/NotAllowed|Permission|denied/i.test(detail)) return 'Доступ к камере закрыт. Разрешите его в настройках браузера или сфотографируйте QR.';
  if (/NotFound|not found|no camera/i.test(detail)) return 'Камера недоступна. Проверьте разрешение в браузере или выберите фотографию QR-кода.';
  return 'Не удалось включить камеру. Попробуйте ещё раз или сфотографируйте QR.';
}

export function openQrCamera({ video, onCode, onError, onReady, load = loadScanner }) {
  let closed = false;
  let scanner;
  const stop = () => {
    if (!closed) { closed = true; scanner?.destroy(); }
    stopTracks(video);
  };
  const ready = (async () => {
    const QrScanner = await load();
    if (closed) return;
    scanner = new QrScanner(video, ({ data }) => {
      if (closed) return;
      const code = parseAccessQr(data);
      if (!code) { onError('Это не карточка DecisionLab. Наведите камеру на QR участника.'); return; }
      stop();
      onCode(code);
    }, {
      preferredCamera: 'environment', maxScansPerSecond: 8,
      highlightScanRegion: true, highlightCodeOutline: true,
      onDecodeError: () => {}, returnDetailedScanResult: true,
    });
    await scanner.start();
    // A camera permission request can finish after the player has left this screen.
    if (closed) { stopTracks(video); return; }
    onReady();
  })().catch((error) => {
    if (closed) return;
    stop();
    onError(cameraErrorMessage(error));
  });
  return { stop, ready };
}

export async function scanQrPhoto(file, load = loadScanner) {
  if (file.size > 20 * 1024 * 1024) throw new Error('Фото слишком большое. Сфотографируйте только карточку, до 20 МБ.');
  if (file.type && !file.type.startsWith('image/')) throw new Error('Выберите фотографию QR-кода.');
  const QrScanner = await load();
  let result;
  try { result = await QrScanner.scanImage(file, { returnDetailedScanResult: true }); }
  catch (_) { throw new Error('Не удалось прочитать QR. Сфотографируйте карточку ближе, целиком и без бликов.'); }
  const code = parseAccessQr(result.data);
  if (!code) throw new Error('На фото нет QR-карточки DecisionLab. Попробуйте другую фотографию.');
  return code;
}
