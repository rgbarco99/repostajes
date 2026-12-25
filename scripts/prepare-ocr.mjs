/* Leaves the ONNX runtime compressed next to the models (4 MB instead of 15).
   The version is in the name: a new runtime never meets an old cached copy. */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const sLock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
const sVersion = sLock.packages['node_modules/onnxruntime-web'].version
const sTarget = `public/ocr/runtime-${sVersion}.wasm.gz`
if (!existsSync(sTarget)) {
  for (const sFile of readdirSync('public/ocr')) if (sFile.startsWith('runtime-')) rmSync(`public/ocr/${sFile}`)
  writeFileSync(sTarget, gzipSync(readFileSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'), { level: 9 }))
  console.log(`OCR runtime ${sVersion} ready`)
}
