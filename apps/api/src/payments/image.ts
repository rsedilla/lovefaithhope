// Payment screenshot checks (SKILL.md §5.24): the type comes from the first bytes, never from the client; the
// decoded file is at most 5 MB; and blocks that can carry personal data are removed before storing (JPEG APP1
// and APP13; PNG tEXt, zTXt, iTXt and eXIf; WebP EXIF and XMP). Colour blocks (JPEG APP2 and APP14, PNG iCCP,
// WebP ICCP) are kept. Trailing bytes after the image's end marker are dropped too. A file that doesn't parse
// is refused. No library: these three container formats are small and fixed. The database checks size and
// first bytes again (db/migrations/0005, payment_proof_magic and payment_proof_size).

export type ImageType = 'image/png' | 'image/jpeg' | 'image/webp';

/** 5 MB, the most one screenshot may be (§5.24; the database's payment_proof_size). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** The longest base64 text of a 5 MB file. */
export const MAX_IMAGE_BASE64 = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;

export type ImageProblem = 'not_an_image' | 'too_large';

export type CleanResult = { readonly ok: true; readonly type: ImageType; readonly bytes: Buffer } | { readonly ok: false; readonly problem: ImageProblem };

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The type by the first bytes, as the database's CHECK reads them; null for anything else. */
export function detectType(bytes: Buffer): ImageType | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIG)) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Strict standard base64 (no line breaks, no URL alphabet), or null. */
export function decodeBase64(text: string): Buffer | null {
  if (text.length === 0 || text.length % 4 !== 0 || !BASE64.test(text)) {
    return null;
  }
  return Buffer.from(text, 'base64');
}

/** Malformed input: the caller answers "not an image". */
class Malformed extends Error {}

function need(bytes: Buffer, end: number): void {
  if (end > bytes.length) {
    throw new Malformed();
  }
}

// ---- PNG: signature, then chunks of length (4, big-endian), type (4), data, CRC (4), ending with IEND ----

const PNG_DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf']);

function cleanPng(bytes: Buffer): Buffer {
  const parts: Buffer[] = [PNG_SIG];
  let pos = 8;
  let first = true;
  for (;;) {
    need(bytes, pos + 8);
    const length = bytes.readUInt32BE(pos);
    const type = bytes.toString('latin1', pos + 4, pos + 8);
    const end = pos + 12 + length;
    need(bytes, end);
    if (first && type !== 'IHDR') {
      throw new Malformed();
    }
    first = false;
    if (!PNG_DROP.has(type)) {
      parts.push(bytes.subarray(pos, end));
    }
    pos = end;
    if (type === 'IEND') {
      return Buffer.concat(parts); // anything after IEND is dropped
    }
  }
}

// ---- JPEG: SOI, then marker segments; entropy-coded data after each SOS; ends with EOI ----

const JPEG_DROP = new Set([0xe1, 0xed]); // APP1 (Exif, XMP), APP13 (Photoshop IPTC)

function isStandalone(marker: number): boolean {
  return marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);
}

function cleanJpeg(bytes: Buffer): Buffer {
  const parts: Buffer[] = [bytes.subarray(0, 2)];
  let pos = 2;
  let inScan = false;
  while (pos < bytes.length) {
    if (inScan) {
      // Entropy-coded data: copy up to the next real marker (FF followed by anything but 00, FF or RSTn).
      const start = pos;
      while (pos < bytes.length) {
        if (bytes[pos] === 0xff && pos + 1 < bytes.length) {
          const next = bytes[pos + 1]!;
          if (next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) {
            break;
          }
        }
        pos += 1;
      }
      parts.push(bytes.subarray(start, pos));
      inScan = false;
      continue;
    }
    if (bytes[pos] !== 0xff) {
      throw new Malformed();
    }
    // Fill bytes (FF FF ...) before a marker.
    let m = pos + 1;
    while (m < bytes.length && bytes[m] === 0xff) {
      m += 1;
    }
    need(bytes, m + 1);
    const marker = bytes[m]!;
    if (marker === 0xd9) {
      parts.push(Buffer.from([0xff, 0xd9]));
      return Buffer.concat(parts); // anything after EOI is dropped
    }
    if (isStandalone(marker)) {
      parts.push(Buffer.from([0xff, marker]));
      pos = m + 1;
      continue;
    }
    need(bytes, m + 3);
    const length = bytes.readUInt16BE(m + 1);
    if (length < 2) {
      throw new Malformed();
    }
    const end = m + 1 + length;
    need(bytes, end);
    if (!JPEG_DROP.has(marker)) {
      parts.push(Buffer.from([0xff, marker]), bytes.subarray(m + 1, end));
    }
    pos = end;
    if (marker === 0xda) {
      inScan = true;
    }
  }
  // No EOI: a file cut short. Keep what there is; the image may still show.
  return Buffer.concat(parts);
}

// ---- WebP: RIFF size 'WEBP', then chunks of FourCC, size (4, little-endian), data, a pad byte if odd ----

const WEBP_DROP = new Set(['EXIF', 'XMP ']);
const VP8X_EXIF = 0x08;
const VP8X_XMP = 0x04;

function cleanWebp(bytes: Buffer): Buffer {
  need(bytes, 12);
  const riffEnd = 8 + bytes.readUInt32LE(4);
  need(bytes, riffEnd);
  const parts: Buffer[] = [];
  let pos = 12;
  while (pos < riffEnd) {
    need(bytes, pos + 8);
    const type = bytes.toString('latin1', pos, pos + 4);
    const size = bytes.readUInt32LE(pos + 4);
    const end = pos + 8 + size + (size % 2);
    if (end > riffEnd) {
      throw new Malformed();
    }
    if (!WEBP_DROP.has(type)) {
      const chunk = Buffer.from(bytes.subarray(pos, end));
      if (type === 'VP8X' && size >= 1) {
        chunk[8] = chunk[8]! & ~(VP8X_EXIF | VP8X_XMP);
      }
      parts.push(chunk);
    }
    pos = end;
  }
  if (parts.length === 0) {
    throw new Malformed();
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]); // anything after the RIFF size is dropped
}

/** Checks and cleans one decoded file. */
export function cleanImage(bytes: Buffer): CleanResult {
  if (bytes.length > MAX_IMAGE_BYTES) {
    return { ok: false, problem: 'too_large' };
  }
  const type = detectType(bytes);
  if (!type) {
    return { ok: false, problem: 'not_an_image' };
  }
  try {
    const cleaned = type === 'image/png' ? cleanPng(bytes) : type === 'image/jpeg' ? cleanJpeg(bytes) : cleanWebp(bytes);
    if (detectType(cleaned) !== type) {
      return { ok: false, problem: 'not_an_image' };
    }
    return { ok: true, type, bytes: cleaned };
  } catch (error) {
    if (error instanceof Malformed) {
      return { ok: false, problem: 'not_an_image' };
    }
    throw error;
  }
}
