import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_IMAGE_BASE64, MAX_IMAGE_BYTES, cleanImage, decodeBase64, detectType } from '../src/payments/image.js';
import { SlidingWindowLimiter } from '../src/assessment-requests/rate-limiter.js';
import { UPLOADS_PER_HOUR, uploadLimiter } from '../src/payments/payments.service.js';
import { png } from './payments-kit.js';

// The payment screenshot checks (SKILL.md §5.24): type by first bytes, at most 5 MB, metadata blocks removed.
// Synthetic bytes only.

const SECRET = 'SyntheticOwnerName GPS 14.59N';

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

function jpeg(): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    jpegSegment(0xe1, Buffer.from(`Exif\0\0${SECRET}`, 'latin1')),
    jpegSegment(0xe2, Buffer.from('ICC_PROFILE\0colour', 'latin1')),
    jpegSegment(0xed, Buffer.from(`Photoshop 3.0\0${SECRET}`, 'latin1')),
    jpegSegment(0xdb, Buffer.alloc(65, 1)),
    jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])),
    Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]), // scan data with a stuffed byte and a restart marker
    Buffer.from([0xff, 0xd9]),
    Buffer.from('trailing bytes after the end', 'latin1'),
  ]);
}

function riffChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

function webp(): Buffer {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x08 | 0x04 | 0x20; // EXIF, XMP, ICC
  const body = Buffer.concat([
    riffChunk('VP8X', vp8x),
    riffChunk('ICCP', Buffer.from('colour', 'latin1')),
    riffChunk('VP8 ', Buffer.alloc(11, 7)),
    riffChunk('EXIF', Buffer.from(SECRET, 'latin1')),
    riffChunk('XMP ', Buffer.from(`<x>${SECRET}</x>`, 'latin1')),
  ]);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}

const has = (b: Buffer, text: string) => b.includes(Buffer.from(text, 'latin1'));

describe('payment screenshot checks (SKILL.md §5.24)', () => {
  it('finds the type from the first bytes only', () => {
    assert.equal(detectType(png()), 'image/png');
    assert.equal(detectType(jpeg()), 'image/jpeg');
    assert.equal(detectType(webp()), 'image/webp');
    assert.equal(detectType(Buffer.from('GIF89a')), null);
    assert.equal(detectType(Buffer.from('%PDF-1.7')), null);
    assert.equal(detectType(Buffer.alloc(0)), null);
  });

  it('PNG: removes tEXt and drops bytes after IEND; keeps the picture', () => {
    const tagged = Buffer.concat([png({ text: SECRET }), Buffer.from('after the end')]);
    const out = cleanImage(tagged);
    assert.ok(out.ok);
    assert.equal(out.type, 'image/png');
    assert.ok(!has(out.bytes, 'SyntheticOwnerName') && !has(out.bytes, 'after the end'));
    assert.deepEqual(out.bytes, png());
  });

  it('JPEG: removes APP1 and APP13, keeps APP0, APP2 and the scan, drops bytes after EOI', () => {
    const out = cleanImage(jpeg());
    assert.ok(out.ok);
    assert.ok(!has(out.bytes, 'SyntheticOwnerName'));
    assert.ok(!has(out.bytes, 'Exif') && !has(out.bytes, 'Photoshop'));
    assert.ok(has(out.bytes, 'JFIF') && has(out.bytes, 'ICC_PROFILE'));
    assert.ok(out.bytes.includes(Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56])), 'scan data unchanged');
    assert.deepEqual([...out.bytes.subarray(-2)], [0xff, 0xd9]);
  });

  it('WebP: removes EXIF and XMP, clears their VP8X flags, fixes the RIFF size, keeps ICCP', () => {
    const out = cleanImage(webp());
    assert.ok(out.ok);
    assert.ok(!has(out.bytes, 'SyntheticOwnerName') && !has(out.bytes, 'EXIF') && !has(out.bytes, 'XMP '));
    assert.ok(has(out.bytes, 'ICCP'));
    assert.equal(out.bytes.readUInt32LE(4), out.bytes.length - 8);
    const flags = out.bytes[20]!; // RIFF(12) + 'VP8X' + size(4) -> first data byte
    assert.equal(flags & 0x0c, 0);
    assert.equal(flags & 0x20, 0x20);
  });

  it('refuses a cut or broken file as not an image, and a file over 5 MB as too large', () => {
    const cut = png().subarray(0, 20);
    assert.deepEqual(cleanImage(cut), { ok: false, problem: 'not_an_image' });
    const badJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x40, 1, 2]);
    assert.deepEqual(cleanImage(badJpeg), { ok: false, problem: 'not_an_image' });
    const badWebp = webp();
    badWebp.writeUInt32LE(0xffff, 16);
    assert.deepEqual(cleanImage(badWebp), { ok: false, problem: 'not_an_image' });
    assert.deepEqual(cleanImage(Buffer.from('plain text')), { ok: false, problem: 'not_an_image' });
    assert.deepEqual(cleanImage(Buffer.alloc(MAX_IMAGE_BYTES + 1)), { ok: false, problem: 'too_large' });
  });

  it('base64: strict standard alphabet only; the longest allowed text fits 5 MB', () => {
    assert.deepEqual(decodeBase64(Buffer.from('abc').toString('base64')), Buffer.from('abc'));
    assert.equal(decodeBase64(''), null);
    assert.equal(decodeBase64('abc'), null);
    assert.equal(decodeBase64('ab-_'), null);
    assert.equal(decodeBase64('data:image/png;base64,AAAA'), null);
    assert.ok(MAX_IMAGE_BASE64 >= Buffer.alloc(MAX_IMAGE_BYTES).toString('base64').length);
  });

  it('the upload limiter allows the hourly number per account, then refuses', () => {
    const limiter = uploadLimiter();
    assert.ok(limiter instanceof SlidingWindowLimiter);
    for (let i = 0; i < UPLOADS_PER_HOUR; i += 1) {
      assert.equal(limiter.hit('account-1').allowed, true);
    }
    assert.equal(limiter.hit('account-1').allowed, false);
    assert.equal(limiter.hit('account-2').allowed, true);
  });
});
