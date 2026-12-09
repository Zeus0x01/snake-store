import fs from 'node:fs';

const glbPath = 'public/models/viper.glb';
const reportPath = 'public/models/viper-report.json';
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_TRIANGLES = 250_000;

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

if (!fs.existsSync(glbPath)) fail(`missing ${glbPath}`);

const buf = fs.readFileSync(glbPath);
if (buf.length < 20) fail('file is too small to be a GLB');
if (buf.readUInt32LE(0) !== 0x46546c67) fail('bad GLB magic');
if (buf.readUInt32LE(4) !== 2) fail('unsupported GLB version');
if (buf.readUInt32LE(8) !== buf.length) fail('GLB header length does not match file length');

let json = null;
let offset = 12;
while (offset + 8 <= buf.length) {
  const chunkLength = buf.readUInt32LE(offset);
  const chunkType = buf.readUInt32LE(offset + 4);
  const chunkStart = offset + 8;
  const chunkEnd = chunkStart + chunkLength;
  if (chunkEnd > buf.length) fail('GLB chunk overruns the file');
  if (chunkType === 0x4e4f534a) {
    json = JSON.parse(buf.subarray(chunkStart, chunkEnd).toString('utf8').trim());
  }
  offset = chunkEnd;
}

if (!json) fail('GLB has no JSON chunk');

const accessors = json.accessors ?? [];
let triangles = 0;
for (const mesh of json.meshes ?? []) {
  for (const primitive of mesh.primitives ?? []) {
    if (primitive.indices != null) {
      triangles += accessors[primitive.indices].count / 3;
    } else if (primitive.attributes?.POSITION != null) {
      triangles += accessors[primitive.attributes.POSITION].count / 3;
    }
  }
}
triangles = Math.round(triangles);

const externalUris = [...(json.buffers ?? []), ...(json.images ?? [])]
  .map((entry) => entry.uri)
  .filter((uri) => typeof uri === 'string' && !uri.startsWith('data:'));

const report = {
  file: glbPath,
  bytes: buf.length,
  megabytes: Number((buf.length / 1024 / 1024).toFixed(2)),
  triangles,
  materials: (json.materials ?? []).length,
  meshes: (json.meshes ?? []).map((mesh) => mesh.name).filter(Boolean),
  textures: (json.images ?? []).length,
};

console.log(JSON.stringify(report, null, 2));

if (buf.length > MAX_BYTES) fail(`GLB is ${report.megabytes} MB, budget is 8 MB`);
if (triangles > MAX_TRIANGLES) fail(`GLB has ${triangles} triangles, budget is ${MAX_TRIANGLES}`);
if (externalUris.length > 0) fail(`GLB has external URIs: ${externalUris.join(', ')}`);

fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(`PASS: ${report.megabytes} MB, ${triangles} triangles, ${report.textures} textures`);
