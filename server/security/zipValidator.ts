import yauzl from 'yauzl';

export const ZIP_LIMITS = {
  MAX_COMPRESSED_BYTES: 10 * 1024 * 1024, // 10 MB
  MAX_ENTRIES: 300,
  MAX_ENTRY_UNCOMPRESSED_BYTES: 1 * 1024 * 1024, // 1 MB
  MAX_TOTAL_UNCOMPRESSED_BYTES: 30 * 1024 * 1024, // 30 MB
  MAX_COMPRESSION_RATIO: 100, // 100:1
};

export interface ScannableFile {
  path: string;
  content: string;
  sizeBytes: number;
}

export interface ZipValidationResult {
  valid: boolean;
  files: ScannableFile[];
  totalEntries: number;
  skippedEntries: number;
  totalUncompressedBytes: number;
  error?: string;
}

const SKIPPED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'vendor',
  '.next',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
]);

const NESTED_ARCHIVE_EXTS = new Set([
  '.zip',
  '.tar',
  '.gz',
  '.tgz',
  '.rar',
  '.7z',
  '.bz2',
  '.xz',
  '.jar',
  '.war',
  '.ear',
]);

const BLOCKED_BINARY_EXTS = new Set([
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.bin',
  '.msi',
  '.bat',
  '.cmd',
  '.com',
  '.pyc',
  '.class',
  '.wasm',
]);

const SCANNABLE_FILENAMES = new Set([
  'package.json',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'requirements.txt',
  'pipfile',
  'pipfile.lock',
  'poetry.lock',
  'pyproject.toml',
  'dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  '.env',
  '.env.example',
  '.env.local',
  '.env.production',
  'tsconfig.json',
  'vite.config.ts',
  'vite.config.js',
]);

const SCANNABLE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.json',
  '.yml',
  '.yaml',
  '.toml',
  '.env',
  '.ini',
  '.cfg',
  '.conf',
  '.properties',
  '.xml',
  '.html',
  '.htm',
  '.css',
  '.sql',
  '.sh',
  '.bash',
  '.rb',
  '.php',
  '.go',
  '.java',
  '.cs',
  '.md',
  '.txt',
]);

function getExtension(filePath: string): string {
  const base = filePath.split('/').pop() || '';
  const idx = base.lastIndexOf('.');
  if (idx <= 0) return '';
  return base.slice(idx).toLowerCase();
}

function getBaseName(filePath: string): string {
  return (filePath.split('/').pop() || '').toLowerCase();
}

function isScannablePath(normalizedPath: string): boolean {
  const base = getBaseName(normalizedPath);
  if (SCANNABLE_FILENAMES.has(base)) return true;
  const ext = getExtension(normalizedPath);
  return SCANNABLE_EXTENSIONS.has(ext);
}

function validateAndNormalizePath(rawName: string): { ok: true; normalized: string } | { ok: false; reason: string } {
  if (!rawName || rawName.length === 0) {
    return { ok: false, reason: 'Archive contains an empty entry path.' };
  }
  if (rawName.includes('\0')) {
    return { ok: false, reason: 'Archive contains a null-byte filename.' };
  }
  if (/^[a-zA-Z]:/.test(rawName) || rawName.startsWith('\\\\')) {
    return { ok: false, reason: `Archive contains a Windows drive or UNC path: ${rawName}` };
  }
  if (rawName.startsWith('/') || rawName.startsWith('\\')) {
    return { ok: false, reason: `Archive contains an absolute path: ${rawName}` };
  }

  const slashNormalized = rawName.replace(/\\/g, '/');
  const segments = slashNormalized.split('/').filter((s) => s.length > 0);
  for (const seg of segments) {
    if (seg === '..' || seg === '.') {
      return { ok: false, reason: `Archive contains unsafe path traversal segment: ${rawName}` };
    }
  }

  const normalized = segments.join('/');
  if (!normalized) {
    return { ok: false, reason: 'Archive contains an invalid root entry.' };
  }
  return { ok: true, normalized };
}

function isSymlinkEntry(entry: yauzl.Entry): boolean {
  const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;
  return unixMode === 0o120000;
}

function shouldSkipDirectory(normalizedPath: string): boolean {
  const segments = normalizedPath.split('/');
  if (segments.some((seg) => SKIPPED_DIRS.has(seg))) return true;
  const lower = normalizedPath.toLowerCase();
  if (lower.endsWith('.min.js') || lower.endsWith('.min.css') || lower.endsWith('.map')) {
    return true;
  }
  return false;
}

function isLikelyTextBuffer(buf: Buffer): boolean {
  // Reject buffers containing null bytes (binary payloads)
  const checkLen = Math.min(buf.length, 4096);
  for (let i = 0; i < checkLen; i++) {
    if (buf[i] === 0) {
      return false;
    }
  }
  return true;
}

const ZIP_PARSE_TIMEOUT_MS = 15000;

export async function validateAndInspectZip(buffer: Buffer): Promise<ZipValidationResult> {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return {
      valid: false,
      files: [],
      totalEntries: 0,
      skippedEntries: 0,
      totalUncompressedBytes: 0,
      error: 'Malformed ZIP file: buffer is empty or too small.',
    };
  }

  if (buffer.length > ZIP_LIMITS.MAX_COMPRESSED_BYTES) {
    return {
      valid: false,
      files: [],
      totalEntries: 0,
      skippedEntries: 0,
      totalUncompressedBytes: 0,
      error: `Archive exceeds maximum compressed size of ${ZIP_LIMITS.MAX_COMPRESSED_BYTES / (1024 * 1024)} MB.`,
    };
  }

  // Verify ZIP signature: local file header (PK\x03\x04) or empty archive EOCD (PK\x05\x06)
  const sig = buffer.subarray(0, 4);
  const isLocalHeader = sig[0] === 0x50 && sig[1] === 0x4b && sig[2] === 0x03 && sig[3] === 0x04;
  const isEmptyZip = sig[0] === 0x50 && sig[1] === 0x4b && sig[2] === 0x05 && sig[3] === 0x06;
  if (!isLocalHeader && !isEmptyZip) {
    return {
      valid: false,
      files: [],
      totalEntries: 0,
      skippedEntries: 0,
      totalUncompressedBytes: 0,
      error: 'Invalid ZIP signature: uploaded file is not a valid ZIP archive.',
    };
  }

  return new Promise((resolve) => {
    let parseTimer: ReturnType<typeof setTimeout> | null = null;

    yauzl.fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true }, (openErr, zipfile) => {
      if (openErr || !zipfile) {
        if (parseTimer) clearTimeout(parseTimer);
        resolve({
          valid: false,
          files: [],
          totalEntries: 0,
          skippedEntries: 0,
          totalUncompressedBytes: 0,
          error: `Malformed ZIP archive: ${openErr?.message || 'unable to parse central directory'}`,
        });
        return;
      }

      const files: ScannableFile[] = [];
      const seenPaths = new Set<string>();
      let totalEntries = 0;
      let skippedEntries = 0;
      let totalUncompressedBytes = 0;
      let settled = false;

      const finish = (result: ZipValidationResult) => {
        if (settled) return;
        settled = true;
        if (parseTimer) {
          clearTimeout(parseTimer);
          parseTimer = null;
        }
        resolve(result);
      };

      const fail = (message: string) => {
        if (settled) return;
        try {
          zipfile.close();
        } catch {
          // ignore close errors
        }
        finish({
          valid: false,
          files: [],
          totalEntries,
          skippedEntries,
          totalUncompressedBytes,
          error: message,
        });
      };

      parseTimer = setTimeout(() => {
        fail('ZIP parsing timed out after 15 seconds. Archive may be malformed or overly complex.');
      }, ZIP_PARSE_TIMEOUT_MS);

      zipfile.on('error', (err) => {
        fail(`Malformed ZIP archive: ${err.message}`);
      });

      zipfile.on('end', () => {
        if (settled) return;
        if (files.length === 0) {
          finish({
            valid: false,
            files: [],
            totalEntries,
            skippedEntries,
            totalUncompressedBytes,
            error: 'Unsupported content: archive contains no recognizable text-based source, configuration, or dependency files.',
          });
          return;
        }
        finish({
          valid: true,
          files,
          totalEntries,
          skippedEntries,
          totalUncompressedBytes,
        });
      });

      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (settled) return;
        totalEntries += 1;

        if (totalEntries > ZIP_LIMITS.MAX_ENTRIES) {
          fail(`Archive exceeds maximum entry limit of ${ZIP_LIMITS.MAX_ENTRIES} entries.`);
          return;
        }

        // Check encryption flag
        if ((entry.generalPurposeBitFlag & 0x1) !== 0 || entry.isEncrypted()) {
          fail(`Encrypted archives are rejected for safety (${entry.fileName}).`);
          return;
        }

        // Check symbolic links
        if (isSymlinkEntry(entry)) {
          fail(`Symbolic links are not permitted in uploaded archives (${entry.fileName}).`);
          return;
        }

        // Directory entries
        if (entry.fileName.endsWith('/')) {
          const dirCheck = validateAndNormalizePath(entry.fileName.slice(0, -1));
          if (!dirCheck.ok) {
            fail(dirCheck.reason);
            return;
          }
          zipfile.readEntry();
          return;
        }

        // Path validation
        const pathCheck = validateAndNormalizePath(entry.fileName);
        if (!pathCheck.ok) {
          fail(pathCheck.reason);
          return;
        }
        const normalizedPath = pathCheck.normalized;
        const lowerPath = normalizedPath.toLowerCase();

        // Duplicate path check (case-insensitive collision protection)
        if (seenPaths.has(lowerPath)) {
          fail(`Archive contains unsafe duplicate path: ${normalizedPath}`);
          return;
        }
        seenPaths.add(lowerPath);

        // Size & compression ratio checks BEFORE reading entry content
        if (entry.uncompressedSize > ZIP_LIMITS.MAX_ENTRY_UNCOMPRESSED_BYTES) {
          fail(`File ${normalizedPath} exceeds maximum uncompressed file size of 1 MB.`);
          return;
        }

        totalUncompressedBytes += entry.uncompressedSize;
        if (totalUncompressedBytes > ZIP_LIMITS.MAX_TOTAL_UNCOMPRESSED_BYTES) {
          fail('Archive exceeds maximum total uncompressed content limit of 30 MB.');
          return;
        }

        if (entry.compressedSize > 0) {
          const ratio = entry.uncompressedSize / entry.compressedSize;
          if (ratio > ZIP_LIMITS.MAX_COMPRESSION_RATIO) {
            fail(`Compression ratio exceeds safe limit (100:1) on entry: ${normalizedPath}`);
            return;
          }
        } else if (entry.uncompressedSize > 102400) {
          fail(`Suspicious compression ratio on entry: ${normalizedPath}`);
          return;
        }

        const ext = getExtension(normalizedPath);
        if (NESTED_ARCHIVE_EXTS.has(ext)) {
          fail(`Nested archives are not allowed: ${normalizedPath}`);
          return;
        }

        if (BLOCKED_BINARY_EXTS.has(ext)) {
          fail(`Unsupported executable or compiled binary content: ${normalizedPath}`);
          return;
        }

        if (shouldSkipDirectory(normalizedPath) || !isScannablePath(normalizedPath)) {
          skippedEntries += 1;
          zipfile.readEntry();
          return;
        }

        // Read entry strictly in memory
        zipfile.openReadStream(entry, (streamErr, readStream) => {
          if (streamErr || !readStream) {
            fail(`Failed to read archive entry ${normalizedPath}: ${streamErr?.message || 'stream error'}`);
            return;
          }

          const chunks: Buffer[] = [];
          let receivedBytes = 0;
          let entryDone = false;

          readStream.on('data', (chunk: Buffer) => {
            if (entryDone || settled) return;
            receivedBytes += chunk.length;
            if (receivedBytes > ZIP_LIMITS.MAX_ENTRY_UNCOMPRESSED_BYTES) {
              entryDone = true;
              readStream.destroy();
              fail(`Entry ${normalizedPath} exceeded declared uncompressed size limit.`);
              return;
            }
            chunks.push(chunk);
          });

          readStream.on('error', (err) => {
            if (entryDone || settled) return;
            entryDone = true;
            fail(`Stream error reading ${normalizedPath}: ${err.message}`);
          });

          readStream.on('end', () => {
            if (entryDone || settled) return;
            entryDone = true;
            const fileBuf = Buffer.concat(chunks);
            if (!isLikelyTextBuffer(fileBuf)) {
              skippedEntries += 1;
              zipfile.readEntry();
              return;
            }

            files.push({
              path: normalizedPath,
              content: fileBuf.toString('utf8'),
              sizeBytes: fileBuf.length,
            });
            zipfile.readEntry();
          });

          readStream.on('close', () => {
            if (entryDone || settled) return;
            entryDone = true;
            skippedEntries += 1;
            zipfile.readEntry();
          });
        });
      });

      zipfile.readEntry();
    });
  });
}
