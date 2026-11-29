import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { validateAndInspectZip, ZIP_LIMITS } from '../security/zipValidator.js';

function createCustomCentralDirZip(opts: {
  fileName: string;
  content?: string;
  gpFlag?: number;
  extAttr?: number;
}): Buffer {
  const nameBuf = Buffer.from(opts.fileName, 'utf8');
  const dataBuf = Buffer.from(opts.content || 'hello', 'utf8');

  // Local file header (30 bytes + name + data)
  const local = Buffer.alloc(30 + nameBuf.length + dataBuf.length);
  local.writeUInt32LE(0x04034b50, 0); // local header signature
  local.writeUInt16LE(20, 4); // version needed
  local.writeUInt16LE(opts.gpFlag ?? 0, 6); // general purpose bit flag
  local.writeUInt16LE(0, 8); // compression method: store
  local.writeUInt32LE(dataBuf.length, 18); // compressed size
  local.writeUInt32LE(dataBuf.length, 22); // uncompressed size
  local.writeUInt16LE(nameBuf.length, 26); // filename length
  local.writeUInt16LE(0, 28); // extra length
  nameBuf.copy(local, 30);
  dataBuf.copy(local, 30 + nameBuf.length);

  // Central directory header (46 bytes + name)
  const central = Buffer.alloc(46 + nameBuf.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(0x031e, 4); // version made by (Unix)
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(opts.gpFlag ?? 0, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt32LE(dataBuf.length, 20);
  central.writeUInt32LE(dataBuf.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(opts.extAttr ?? 0, 38);
  central.writeUInt32LE(0, 42); // offset of local header
  nameBuf.copy(central, 46);

  // End of central directory (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(local.length, 16);

  return Buffer.concat([local, central, eocd]);
}

describe('ZIP Security Validator', () => {
  it('accepts a valid archive with scannable text source files', async () => {
    const zip = new JSZip();
    zip.file('src/app.ts', 'export const ok = true;\n');
    zip.file('node_modules/pkg/index.js', 'console.log("skip me");');
    const buf = await zip.generateAsync({ type: 'nodebuffer' });

    const res = await validateAndInspectZip(buf);
    expect(res.valid).toBe(true);
    expect(res.files).toHaveLength(1);
    expect(res.files[0].path).toBe('src/app.ts');
  });

  it('rejects malformed non-ZIP buffers', async () => {
    const res = await validateAndInspectZip(Buffer.from('NOT A ZIP FILE AT ALL'));
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/Invalid ZIP signature|Malformed/i);
  });

  it('rejects archives exceeding 10 MB compressed limit', async () => {
    const huge = Buffer.alloc(ZIP_LIMITS.MAX_COMPRESSED_BYTES + 10);
    huge[0] = 0x50;
    huge[1] = 0x4b;
    huge[2] = 0x03;
    huge[3] = 0x04;
    const res = await validateAndInspectZip(huge);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/10 MB/i);
  });

  it('rejects archives with more than 300 entries', async () => {
    const zip = new JSZip();
    for (let i = 0; i < 305; i++) {
      zip.file(`files/f_${i}.txt`, 'a');
    }
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    const res = await validateAndInspectZip(buf);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/300/);
  });

  it('rejects ../ path traversal entries', async () => {
    const buf = createCustomCentralDirZip({ fileName: '../../etc/passwd' });
    const res = await validateAndInspectZip(buf);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/traversal|invalid relative path/i);
  });

  it('rejects absolute paths', async () => {
    const buf = createCustomCentralDirZip({ fileName: '/etc/shadow' });
    const res = await validateAndInspectZip(buf);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/absolute/i);
  });

  it('rejects Windows drive paths', async () => {
    const buf = createCustomCentralDirZip({ fileName: 'C:\\Users\\test\\secret.txt' });
    const res = await validateAndInspectZip(buf);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/Windows drive|absolute path/i);
  });

  it('rejects null-byte filenames', async () => {
    const buf = createCustomCentralDirZip({ fileName: 'src/app.ts\0.png' });
    const res = await validateAndInspectZip(buf);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/null-byte/i);
  });

  it('rejects UNIX symbolic links', async () => {
    const symlinkAttr = (0o120777 << 16) >>> 0;
    const buf = createCustomCentralDirZip({ fileName: 'link.txt', extAttr: symlinkAttr });
    const res = await validateAndInspectZip(buf);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/Symbolic links/i);
  });

  it('rejects encrypted archives', async () => {
    // Use deflate method (8) with GP bit 0 set so yauzl emits entry and triggers our encryption check
    const nameBuf = Buffer.from('secret.txt', 'utf8');
    const dataBuf = Buffer.from('encryptedbytes', 'utf8');
    const local = Buffer.alloc(30 + nameBuf.length + dataBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0001, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    dataBuf.copy(local, 30 + nameBuf.length);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0001, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    nameBuf.copy(central, 46);

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(central.length, 12);
    eocd.writeUInt32LE(local.length, 16);

    const buf = Buffer.concat([local, central, eocd]);
    const res = await validateAndInspectZip(buf);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/Encrypted/i);
  });

  it('rejects nested archives', async () => {
    const zip = new JSZip();
    zip.file('inner.zip', 'PK\x03\x04dummy');
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    const res = await validateAndInspectZip(buf);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/Nested archives/i);
  });

  it('rejects compression ratios exceeding 100:1', async () => {
    const zip = new JSZip();
    // 500 KB of repeated zeros compresses well beyond 100:1
    zip.file('bomb.txt', '0'.repeat(500 * 1024));
    const buf = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 9 },
    });
    const res = await validateAndInspectZip(buf);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/Compression ratio/i);
  });
});
