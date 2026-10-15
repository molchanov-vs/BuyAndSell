export async function profileRequest(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`/api/participants${path}`, {
      method, credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-MindLab-Client': 'onboarding' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (_) { throw new Error('Нет связи с сервером. Проверьте подключение и попробуйте ещё раз.'); }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || 'Не удалось сохранить профиль. Попробуйте ещё раз.');
    error.fields = payload.fields || {};
    throw error;
  }
  return payload;
}
