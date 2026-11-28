/**
 * Converts 24 kHz 16-bit mono little-endian PCM bytes into a playable WAV buffer.
 */
export function pcmToWav(
  pcmBytes: Uint8Array,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16,
): Uint8Array {
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = pcmBytes.byteLength;
  const wav = new Uint8Array(44 + dataSize);
  const view = new DataView(wav.buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // PCM audio format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  wav.set(pcmBytes, 44);
  return wav;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function hasWavHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  return (
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45 // E
  );
}

/**
 * Ensures audio bytes are a valid WAV container.
 * If already RIFF/WAVE, returns as-is; otherwise wraps raw 24 kHz 16-bit mono PCM.
 */
export function ensureWavBytes(bytes: Uint8Array, sampleRate = 24000): Uint8Array {
  if (hasWavHeader(bytes)) {
    return bytes;
  }
  return pcmToWav(bytes, sampleRate, 1, 16);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64AudioToWavBlob(base64: string, sampleRate = 24000): Blob {
  const raw = base64ToUint8Array(base64);
  const wav = ensureWavBytes(raw, sampleRate);
  const copy = new Uint8Array(wav.byteLength);
  copy.set(wav);
  return new Blob([copy.buffer], { type: 'audio/wav' });
}
