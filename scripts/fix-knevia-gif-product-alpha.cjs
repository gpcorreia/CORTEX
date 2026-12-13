const sharp = require('sharp');

const input = 'projects/cream-knee-pain-nl-nl/content/generator/content-567cd96dc6149a8d-branded-r2.gif';
const output = 'tmp/knevia-second-fixed.gif';

(async () => {
  const { data, info } = await sharp(input, { animated: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const frameSize = info.width * info.pageHeight * info.channels;
  const bg = [164, 158, 221];
  const frames = Buffer.from(data);
  for (let frame = 0; frame < info.pages; frame += 1) {
    const offset = frame * frameSize;
    for (let y = 0; y < info.pageHeight; y += 1) {
      // The product overlay occupies the lower part of the frame. Keep the
      // medical illustration background intact above it.
      if (y < 445) continue;
      for (let x = 0; x < info.width; x += 1) {
        const i = offset + (y * info.width + x) * info.channels;
        const distance = Math.sqrt(
          (frames[i] - bg[0]) ** 2 +
          (frames[i + 1] - bg[1]) ** 2 +
          (frames[i + 2] - bg[2]) ** 2,
        );
        if (distance < 48) frames[i + 3] = 0;
      }
    }
  }
  await sharp(frames, {
    raw: { width: info.width, height: info.height, channels: info.channels, pageHeight: info.pageHeight },
  }).gif({ effort: 5 }).toFile(output);
  console.log(output);
})();
