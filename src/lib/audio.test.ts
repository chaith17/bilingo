import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureWavBytes, hasWavHeader, pcmToWav } from './audio';

test('pcmToWav writes a valid 44-byte RIFF/WAVE header for 24 kHz 16-bit mono PCM', () => {
  const pcm = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06]);
  const wav = pcmToWav(pcm, 24000, 1, 16);

  assert.equal(wav.byteLength, 44 + pcm.byteLength);
  assert.equal(hasWavHeader(wav), true);

  const view = new DataView(wav.buffer);
  assert.equal(view.getUint32(4, true), 36 + pcm.byteLength);
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 24000); // sampleRate
  assert.equal(view.getUint32(28, true), 48000); // byteRate = 24000 * 2
  assert.equal(view.getUint16(32, true), 2); // blockAlign
  assert.equal(view.getUint16(34, true), 16); // bitsPerSample
  assert.equal(view.getUint32(40, true), pcm.byteLength);
  assert.deepEqual(Array.from(wav.slice(44)), Array.from(pcm));
});

test('ensureWavBytes does not double-wrap bytes that already have a RIFF header', () => {
  const pcm = new Uint8Array(10);
  const wav = pcmToWav(pcm);
  const ensured = ensureWavBytes(wav);
  assert.equal(ensured.byteLength, wav.byteLength);
  assert.equal(hasWavHeader(ensured), true);
});

test('ensureWavBytes wraps raw headerless PCM bytes into WAV', () => {
  const rawPcm = new Uint8Array([10, 20, 30, 40]);
  assert.equal(hasWavHeader(rawPcm), false);
  const ensured = ensureWavBytes(rawPcm, 24000);
  assert.equal(hasWavHeader(ensured), true);
  assert.equal(ensured.byteLength, 48);
});
