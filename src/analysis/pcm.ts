/** Sound as 16-bit numbers, which is how stems are kept and how the separator reads a song. */
export function toInt16(data: Float32Array): Int16Array {
  const out = new Int16Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(data[i]! * 32767)));
  return out;
}

export function interleave(channels: Int16Array[], out = new Int16Array(channels[0]!.length * channels.length)): Int16Array {
  const count = channels.length;
  channels.forEach((data, c) => { for (let i = 0; i < data.length; i++) out[i * count + c] = data[i]!; });
  return out;
}

export function wavFile(channels: Int16Array[], sampleRate: number): Uint8Array {
  const count = channels.length;
  const size = channels[0]!.length * count * 2;
  const bytes = new Uint8Array(44 + size);
  const v = new DataView(bytes.buffer);
  const text = (at: number, s: string): void => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); v.setUint32(4, bytes.length - 8, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, count, true); v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * count * 2, true); v.setUint16(32, count * 2, true);
  v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, size, true);
  interleave(channels, new Int16Array(bytes.buffer, 44));
  return bytes;
}
