import React, { useEffect, useRef, useState } from 'react';
import { openQrCamera, scanQrPhoto } from './qrCamera.js';

function CameraView({ onCode, onCancel }) {
  const videoRef = useRef(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const session = openQrCamera({ video: videoRef.current,
      onCode: (code) => onCodeRef.current(code), onError: setError, onReady: () => setReady(true),
    });
    return session.stop;
  }, []);
  return <section className="onboarding-scanner" aria-label="Сканирование QR-кода">
    <div className="onboarding-camera"><video ref={videoRef} muted playsInline autoPlay aria-label="Камера для сканирования карточки" />
      {!ready && <p className="onboarding-camera-wait" role="status">{error ? 'Камера недоступна' : 'Включаем камеру…'}</p>}
    </div>
    {error ? <p className="onboarding-error" role="alert">{error}</p> : <p className="onboarding-hint" role="status">{ready ? 'Поместите QR целиком в рамку.' : 'Разрешите доступ к камере. Микрофон не нужен.'}</p>}
    <button type="button" className="onboarding-secondary" onClick={onCancel}>{error ? 'Другой способ сканирования' : 'Закрыть камеру'}</button>
  </section>;
}

export default function QrLogin({ onCode }) {
  const captureRef = useRef(null);
  const photoRef = useRef(null);
  const activeRef = useRef(true);
  const [scanning, setScanning] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const canScanLive = window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia);
  useEffect(() => { activeRef.current = true; return () => { activeRef.current = false; }; }, []);
  async function readPhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || reading) return;
    setReading(true); setError('');
    try {
      const code = await scanQrPhoto(file);
      if (activeRef.current) onCode(code);
    } catch (failure) { if (activeRef.current) setError(failure.message); }
    finally { if (activeRef.current) setReading(false); }
  }
  if (scanning) return <CameraView onCode={onCode} onCancel={() => setScanning(false)} />;
  return <div className="onboarding-qr-login" aria-busy={reading}>
    <div className="onboarding-qr-symbol" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="3">
      <path d="M19 5H5v14M45 5h14v14M5 45v14h14M59 45v14H45" /><path d="M15 15h12v12H15zM37 15h12v12H37zM15 37h12v12H15zM37 37h6v6h6v6H37z" />
    </svg></div>
    <p className="onboarding-qr-title">Ваша карточка — ваш вход</p>
    <p className="onboarding-hint">{canScanLive ? 'Покажите QR с карточки камере планшета.' : 'Сфотографируйте QR на карточке камерой планшета.'}</p>
    <button type="button" className="onboarding-primary" disabled={reading} onClick={() => {
      setError('');
      if (canScanLive) setScanning(true);
      else captureRef.current.click();
    }}>{reading ? 'Читаем QR…' : canScanLive ? 'Сканировать QR-код' : 'Сфотографировать QR-код'}</button>
    {canScanLive && <button type="button" className="onboarding-secondary" disabled={reading} onClick={() => captureRef.current.click()}>Сфотографировать QR-код</button>}
    <button type="button" className="onboarding-link" disabled={reading} onClick={() => photoRef.current.click()}>Выбрать фото QR</button>
    <input ref={captureRef} type="file" accept="image/*" capture="environment" hidden onChange={readPhoto} aria-label="Фото QR с камеры" />
    <input ref={photoRef} type="file" accept="image/*" hidden onChange={readPhoto} aria-label="Фото QR из галереи" />
    {error && <p className="onboarding-error" role="alert">{error}</p>}
    <p className="onboarding-hint">Можно также открыть приложение «Камера» на планшете, навести его на QR и перейти по появившейся ссылке.</p>
    <p className="onboarding-footnote">Фото распознаётся на устройстве и не отправляется на сервер.</p>
  </div>;
}
