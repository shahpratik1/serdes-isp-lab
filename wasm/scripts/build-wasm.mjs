import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import asc from 'assemblyscript/asc';

const __dirname = dirname(fileURLToPath(import.meta.url));
const wasmRoot = resolve(__dirname, '..');
const buildDir = resolve(wasmRoot, 'build');
const outWasm = resolve(buildDir, 'serdes_pipeline.wasm');
const outWat = resolve(buildDir, 'serdes_pipeline.wat');
const webPublicWasmDir = resolve(wasmRoot, '../web/public/wasm');
const webPublicWasm = resolve(webPublicWasmDir, 'serdes_pipeline.wasm');

mkdirSync(buildDir, { recursive: true });
mkdirSync(webPublicWasmDir, { recursive: true });

const { error, stdout, stderr } = await asc.main([
  resolve(wasmRoot, 'assembly/index.ts'),
  '--config',
  resolve(wasmRoot, 'asconfig.json'),
  '--target',
  'release',
  '--outFile',
  outWasm,
  '--textFile',
  outWat,
]);

if (stdout) {
  const outText = stdout.toString();
  if (outText.trim()) process.stdout.write(outText);
}
if (stderr) {
  const errText = stderr.toString();
  if (errText.trim()) process.stderr.write(errText);
}
if (error) {
  process.stderr.write(`AssemblyScript compilation failed: ${error.message}\n`);
  process.exit(1);
}

copyFileSync(outWasm, webPublicWasm);
const sizeBytes = statSync(outWasm).size;
process.stdout.write(
  `Built ${outWasm} (${sizeBytes} bytes) and staged ${webPublicWasm}\n`
);
