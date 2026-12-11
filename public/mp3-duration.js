// Xing/Info and VBRI report the frame count. Leave other encodings to the media player.
export function mp3HeaderLength(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const textAt = (offset, text) => [...text].every((char, i) => bytes[offset + i] === char.charCodeAt(0));
  let start = 0;
  if (bytes.length >= 10 && textAt(0, "ID3")) {
    start = 10 + (bytes[6] << 21 | bytes[7] << 14 | bytes[8] << 7 | bytes[9]);
    if (bytes[5] & 16) start += 10;
  }
  for (let offset = start; offset + 48 <= bytes.length; offset++) {
    const b = bytes[offset + 1], c = bytes[offset + 2], d = bytes[offset + 3];
    if (bytes[offset] !== 255 || (b & 230) !== 226) continue;
    const version = (b >> 3) & 3;
    const sampleRate = [44100, 48000, 32000][(c >> 2) & 3];
    if (version === 1 || !sampleRate || c >> 4 === 15 || c >> 4 === 0) continue;
    const mono = (d >> 6) === 3;
    const xing = offset + 4 + ((b & 1) ? 0 : 2) + (version === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17));
    const vbri = offset + 36;
    let frames;
    if ((textAt(xing, "Xing") || textAt(xing, "Info")) && xing + 12 <= bytes.length && (view.getUint32(xing + 4) & 1)) {
      frames = view.getUint32(xing + 8);
    } else if (textAt(vbri, "VBRI") && vbri + 18 <= bytes.length) {
      frames = view.getUint32(vbri + 14);
    }
    if (frames) {
      const rate = sampleRate / (version === 3 ? 1 : version === 2 ? 2 : 4);
      const seconds = frames * (version === 3 ? 1152 : 576) / rate;
      return seconds >= 1 && seconds < 86400 ? seconds : null;
    }
  }
  return null;
}
