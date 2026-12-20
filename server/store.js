import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function createStore(filePath) {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  let data;
  try {
    data = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    data = { feedback: [], proposals: [], implementationRequests: [] };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Improvement store must contain a JSON object');
  data.feedback ??= [];
  data.proposals ??= [];
  data.implementationRequests ??= [];
  for (const key of ['feedback', 'proposals', 'implementationRequests']) {
    if (!Array.isArray(data[key])) throw new Error(`Improvement store field ${key} must be an array`);
  }

  function save() {
    const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
    const serialized = JSON.stringify({
      feedback: data.feedback,
      proposals: data.proposals,
      implementationRequests: data.implementationRequests
    }, null, 2);

    try {
      writeFileSync(temporaryPath, serialized, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      renameSync(temporaryPath, filePath);
    } catch (error) {
      try { unlinkSync(temporaryPath); } catch {}
      throw error;
    }
  }

  return {
    feedback: data.feedback,
    proposals: data.proposals,
    implementationRequests: data.implementationRequests,
    save
  };
}
