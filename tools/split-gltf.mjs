import fs from 'node:fs';
import path from 'node:path';

const input = process.argv[2];
const outDir = process.argv[3];
if (!input || !outDir) {
  console.error('usage: node tools/split-gltf.mjs <input.gltf> <out-dir>');
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
const outGltf = path.join(outDir, path.basename(input));
const write = fs.createWriteStream(outGltf);

const NEEDLES = [
  { text: 'data:application/octet-stream;base64,', file: 'buffer.bin' },
  { text: 'data:image/png;base64,', file: null },
];
const MAX_NEEDLE = Math.max(...NEEDLES.map((needle) => needle.text.length));

let pending = '';
let state = 'json';
let current = null;
let imageIndex = 0;
let extracted = [];

function feedBase64(text) {
  const combined = current.carry + text;
  const usable = combined.length - (combined.length % 4);
  if (usable > 0) {
    current.stream.write(Buffer.from(combined.slice(0, usable), 'base64'));
    current.carry = combined.slice(usable);
  } else {
    current.carry = combined;
  }
}

function closeData() {
  if (current.carry.length > 0) {
    const padded = current.carry + '='.repeat((4 - (current.carry.length % 4)) % 4);
    current.stream.write(Buffer.from(padded, 'base64'));
  }
  current.stream.end();
  extracted.push(current.file);
  current = null;
  state = 'json';
}

function processBuffer() {
  while (pending.length > 0) {
    if (state === 'json') {
      let hit = null;
      for (const needle of NEEDLES) {
        const index = pending.indexOf(needle.text);
        if (index >= 0 && (hit === null || index < hit.index)) hit = { index, needle };
      }
      if (!hit) {
        const keep = Math.min(MAX_NEEDLE - 1, pending.length);
        write.write(pending.slice(0, pending.length - keep), 'latin1');
        pending = pending.slice(pending.length - keep);
        return;
      }
      write.write(pending.slice(0, hit.index), 'latin1');
      pending = pending.slice(hit.index + hit.needle.text.length);
      const file = hit.needle.file ?? `image-${imageIndex++}.png`;
      write.write(file, 'latin1');
      current = {
        file,
        stream: fs.createWriteStream(path.join(outDir, file)),
        carry: '',
      };
      state = 'data';
      continue;
    }

    const quote = pending.indexOf('"');
    if (quote < 0) {
      feedBase64(pending);
      pending = '';
      return;
    }
    feedBase64(pending.slice(0, quote));
    closeData();
    write.write('"', 'latin1');
    pending = pending.slice(quote + 1);
  }
}

const read = fs.createReadStream(input);
read.on('data', (chunk) => {
  pending += chunk.toString('latin1');
  processBuffer();
});
read.on('end', () => {
  if (state === 'data') {
    feedBase64(pending);
    closeData();
  } else {
    write.write(pending, 'latin1');
  }
  write.end();
  console.log(`wrote ${outGltf}`);
  console.log(`extracted: ${extracted.join(', ')}`);
});
read.on('error', (error) => {
  console.error(error);
  process.exit(1);
});
write.on('error', (error) => {
  console.error(error);
  process.exit(1);
});
