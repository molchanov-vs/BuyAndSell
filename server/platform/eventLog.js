import fs from 'node:fs';
import path from 'node:path';

function dateStamp(date) {
  return date.toISOString().slice(0, 10);
}

export function createEventLogger({ rootDir = process.cwd(), now = () => new Date(), prefix = 'game' } = {}) {
  const logDir = path.join(rootDir, 'logs');

  function write(event, payload = {}) {
    const timestamp = now();
    const entry = {
      ts: timestamp.toISOString(),
      event,
      ...payload
    };

    try {
      fs.mkdirSync(logDir, { recursive: true });
      fs.appendFileSync(
        path.join(logDir, `${prefix}-${dateStamp(timestamp)}.jsonl`),
        `${JSON.stringify(entry)}\n`
      );
    } catch (error) {
      console.error('Failed to write event log:', error);
    }
  }

  return { write };
}
