const MAX_OPERATIONS = 5;
const MAX_FILE_BYTES = 20_000;
const MAX_TOTAL_BYTES = 50_000;
const ALLOWED_EXTENSION = /\.(?:js|jsx|ts|tsx|css|html)$/i;
const BLOCKED_SEGMENTS = new Set([
  '.github', '.git', 'node_modules', 'server', 'android', 'ios',
  'auth', 'authentication', 'authorization', 'permissions', 'security',
  'secrets', 'deployment', 'deploy', 'workflow'
]);

function invalid(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function isBlockedSegment(segment) {
  const lower = segment.toLowerCase();
  const extensionIndex = lower.lastIndexOf('.');
  const nameWithoutExtension = extensionIndex > 0 ? lower.slice(0, extensionIndex) : lower;
  return BLOCKED_SEGMENTS.has(lower) || BLOCKED_SEGMENTS.has(nameWithoutExtension);
}

function validatePath(input) {
  if (typeof input !== 'string' || !input || input.length > 240) throw invalid('Patch path is invalid');
  if (input.includes('\\') || input.startsWith('/') || /^[a-z]:/i.test(input)) throw invalid('Patch path must be a relative POSIX path');
  const segments = input.split('/');
  if (segments[0] !== 'src' || segments.some(segment => !segment || segment === '.' || segment === '..' || segment.startsWith('.'))) {
    throw invalid('Only files inside src/ may be changed');
  }
  if (segments.some(isBlockedSegment)) throw invalid('Patch path targets a protected area');
  if (!ALLOWED_EXTENSION.test(segments.at(-1))) throw invalid('Patch file type is not allowed');
  return segments.join('/');
}

/**
 * Validate a structured patch proposal. This function never writes files or runs code.
 * The eventual sandbox worker must additionally verify real paths, reject symlinks,
 * enforce resource limits, and run only its fixed verification commands.
 */
export function validatePatchOperations(operations) {
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > MAX_OPERATIONS) {
    throw invalid(`Provide 1–${MAX_OPERATIONS} patch operations`);
  }

  const seen = new Set();
  let totalBytes = 0;
  const validated = operations.map(operation => {
    if (!operation || typeof operation !== 'object' || Array.isArray(operation)) throw invalid('Patch operation must be an object');
    const keys = Object.keys(operation);
    if (keys.some(key => !['type', 'path', 'content', 'expectedSha'].includes(key))) throw invalid('Patch operation contains unsupported fields');
    if (!['create_file', 'replace_file'].includes(operation.type)) throw invalid('Patch operation type is not allowed');
    const path = validatePath(operation.path);
    if (seen.has(path)) throw invalid('A patch cannot modify the same path more than once');
    seen.add(path);
    if (typeof operation.content !== 'string' || !operation.content.trim() || operation.content.includes('\0')) {
      throw invalid('Patch content must be non-empty UTF-8 text');
    }
    const bytes = Buffer.byteLength(operation.content, 'utf8');
    if (bytes > MAX_FILE_BYTES) throw invalid('Patch file exceeds the size limit');
    totalBytes += bytes;
    if (totalBytes > MAX_TOTAL_BYTES) throw invalid('Patch exceeds the total size limit');

    if (operation.type === 'replace_file') {
      if (typeof operation.expectedSha !== 'string' || !/^[a-f0-9]{40}$/i.test(operation.expectedSha)) {
        throw invalid('Replacing a file requires its expected blob SHA');
      }
    } else if (operation.expectedSha !== undefined) {
      throw invalid('Creating a file must not include an expected blob SHA');
    }

    return operation.type === 'replace_file'
      ? { type: operation.type, path, content: operation.content, expectedSha: operation.expectedSha.toLowerCase() }
      : { type: operation.type, path, content: operation.content };
  });

  return { operations: validated, totalBytes, execution: 'not_performed', reviewRequired: true };
}
