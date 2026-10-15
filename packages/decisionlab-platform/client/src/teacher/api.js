export async function teacherRequest(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(`/api/teacher${path}`, {
      method, signal, credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-MindLab-Client': 'teacher' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Нет связи с сервером. Проверьте подключение.');
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || 'Не удалось загрузить данные.');
    error.status = response.status;
    throw error;
  }
  return payload;
}
