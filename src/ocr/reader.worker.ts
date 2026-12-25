/* Reads a photo without sending it anywhere: three small neural networks run here, in
   a worker, so the page keeps moving meanwhile.

     detector   where there is text (PP-OCRv4)
     printed    ordinary text in each box (PP-OCRv4, only the Latin characters kept)
     segments   seven-segment digits, which ordinary readers miss (trained for this app)

   It goes one step at a time and stops as soon as the numbers explain themselves. */

import * as ort from 'onnxruntime-web/wasm'
import { deduce, type Box, type Context, type Deduction, type Reading } from '../domain/deduce'
import { boxesFromMap, coverage } from './geometry'

export type ReaderRequest = { id: number; bitmap: ImageBitmap; context: Context } | { warmUp: true }
export type ReaderAnswer =
  | { id: number; stage: 'boxes'; boxes: Box[]; width: number; height: number }
  | { id: number; stage: 'done'; result: Deduction; width: number; height: number }
  | { id: number; stage: 'error'; message: string }

const BASE = `${import.meta.env.BASE_URL}ocr/`
const MAX_SIDE = 1600
/* Big digits show up better in a small copy, small print in a large one */
const DETECTION_SIDES = [736, 960, 480]
const SEGMENT_CHARS = '.0123456789'

interface Engine {
  detector: ort.InferenceSession
  printed: ort.InferenceSession
  segments: ort.InferenceSession
  chars: string[]
}

const fetchBytes = async (sName: string): Promise<Uint8Array> => {
  const oResponse = await fetch(BASE + sName)
  if (!oResponse.ok) throw new Error('No se ha podido descargar el lector de fotos.')
  return new Uint8Array(await oResponse.arrayBuffer())
}

/** The runtime travels compressed: 4 MB instead of 15. */
const fetchGzip = async (sName: string): Promise<ArrayBuffer> => {
  const oResponse = await fetch(BASE + sName)
  if (!oResponse.ok || !oResponse.body) throw new Error('No se ha podido descargar el lector de fotos.')
  const aBytes = await oResponse.arrayBuffer()
  const aHead = new Uint8Array(aBytes, 0, 2)
  if (aHead[0] !== 0x1f || aHead[1] !== 0x8b) return aBytes // the server already unpacked it
  return new Response(new Blob([aBytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

let oStarting: Promise<Engine> | null = null
const engine = (): Promise<Engine> =>
  (oStarting ??= (async () => {
    ort.env.wasm.numThreads = 1 // threads need headers GitHub Pages cannot send
    ort.env.logLevel = 'error'
    const [aWasm, aDetector, aPrinted, aSegments, oChars] = await Promise.all([
      fetchGzip(`runtime-${__ORT_VERSION__}.wasm.gz`), fetchBytes('detector.onnx'), fetchBytes('printed.onnx'), fetchBytes('segments.onnx'),
      fetchBytes('printed-chars.txt'),
    ])
    ort.env.wasm.wasmBinary = aWasm
    const oOptions: ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }
    return {
      detector: await ort.InferenceSession.create(aDetector, oOptions),
      printed: await ort.InferenceSession.create(aPrinted, oOptions),
      segments: await ort.InferenceSession.create(aSegments, oOptions),
      chars: [...new TextDecoder().decode(oChars)],
    }
  })().catch((oError: unknown) => {
    oStarting = null // lets the next photo try again
    throw oError
  }))

const newCanvas = (iWidth: number, iHeight: number): OffscreenCanvasRenderingContext2D => {
  const oCanvas = new OffscreenCanvas(iWidth, iHeight)
  const oContext = oCanvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D
  oContext.imageSmoothingQuality = 'high'
  return oContext
}

async function detect(oEngine: Engine, oPhoto: OffscreenCanvas, iSide: number, bStretch: boolean): Promise<Box[]> {
  const fScale = iSide / Math.max(oPhoto.width, oPhoto.height)
  const iWidth = Math.max(32, Math.round((oPhoto.width * fScale) / 32) * 32)
  const iHeight = Math.max(32, Math.round((oPhoto.height * fScale) / 32) * 32)
  const oContext = newCanvas(iWidth, iHeight)
  oContext.drawImage(oPhoto, 0, 0, iWidth, iHeight)
  const aPixels = oContext.getImageData(0, 0, iWidth, iHeight).data
  const iCount = iWidth * iHeight
  let fLow = 0
  let fHigh = 255
  if (bStretch) {
    // Dim displays: spread the darkest and brightest 2 % over the whole range
    const aHistogram = new Uint32Array(256)
    for (let i = 0; i < iCount; i++) aHistogram[aPixels[i * 4 + 1]]++
    let iSum = 0
    for (let i = 0; i < 256; i++) {
      iSum += aHistogram[i]
      if (iSum < iCount * 0.02) fLow = i
      if (iSum < iCount * 0.8) fHigh = i
    }
    fHigh = Math.max(fHigh, fLow + 30)
  }
  // The network expects blue, green, red
  const aMean = [0.485, 0.456, 0.406]
  const aDeviation = [0.229, 0.224, 0.225]
  const aInput = new Float32Array(iCount * 3)
  for (let iChannel = 0; iChannel < 3; iChannel++) {
    const iSource = 2 - iChannel
    for (let i = 0; i < iCount; i++) {
      const fValue = Math.min(1, Math.max(0, (aPixels[i * 4 + iSource] - fLow) / (fHigh - fLow)))
      aInput[iChannel * iCount + i] = (fValue - aMean[iChannel]) / aDeviation[iChannel]
    }
  }
  const oOutput = await oEngine.detector.run({ [oEngine.detector.inputNames[0]]: new ort.Tensor('float32', aInput, [1, 3, iHeight, iWidth]) })
  const aMap = oOutput[oEngine.detector.outputNames[0]].data as Float32Array
  return boxesFromMap(aMap, iWidth, iHeight, oPhoto.width / iWidth, oPhoto.height / iHeight)
}

/** Straightened copy of a box, iHeight pixels tall. */
function cut(oPhoto: OffscreenCanvas, oBox: Box, iHeight: number, iMaxWidth: number): ImageData {
  const iWidth = Math.min(iMaxWidth, Math.max(iHeight / 2, Math.round((oBox.w * iHeight) / oBox.h)))
  const oContext = newCanvas(iWidth, iHeight)
  oContext.setTransform(iWidth / oBox.w, 0, 0, iHeight / oBox.h, iWidth / 2, iHeight / 2)
  oContext.rotate((-oBox.angle * Math.PI) / 180)
  oContext.drawImage(oPhoto, -oBox.cx, -oBox.cy)
  return oContext.getImageData(0, 0, iWidth, iHeight)
}

interface Decoded {
  text: string
  confidence: number
  doubts: NonNullable<Reading['doubts']>
}

/** Greedy CTC: repeated classes collapse, class 0 is "nothing here". */
function decode(aProbabilities: Float32Array, iSteps: number, iClasses: number, aChars: string[], bWorst: boolean): Decoded {
  let sText = ''
  let iPrevious = 0
  const aScores: number[] = []
  const aDoubts: Decoded['doubts'] = []
  for (let iStep = 0; iStep < iSteps; iStep++) {
    let iBest = 0
    let iSecond = 0
    let fBest = -1
    let fSecond = -1
    for (let iClass = 0; iClass < iClasses; iClass++) {
      const fValue = aProbabilities[iStep * iClasses + iClass]
      if (fValue > fBest) {
        iSecond = iBest; fSecond = fBest
        iBest = iClass; fBest = fValue
      } else if (fValue > fSecond) {
        iSecond = iClass; fSecond = fValue
      }
    }
    if (iBest && iBest !== iPrevious) {
      const sSecond = iSecond ? aChars[iSecond - 1] : ''
      if (/\d/.test(sSecond) && fSecond > 0.03) aDoubts.push({ index: sText.length, char: sSecond, ratio: fSecond / fBest })
      sText += aChars[iBest - 1] ?? ''
      aScores.push(fBest)
    }
    iPrevious = iBest
  }
  const fMean = aScores.length ? aScores.reduce((fSum, fScore) => fSum + fScore, 0) / aScores.length : 0
  return { text: sText, confidence: bWorst && aScores.length ? (fMean + Math.min(...aScores)) / 2 : fMean, doubts: aDoubts }
}

async function readPrinted(oEngine: Engine, oPhoto: OffscreenCanvas, oBox: Box): Promise<Decoded> {
  const { data: aPixels, width: iWidth, height: iHeight } = cut(oPhoto, oBox, 48, 960)
  const iPadded = Math.max(320, iWidth)
  const aInput = new Float32Array(3 * iHeight * iPadded)
  for (let iChannel = 0; iChannel < 3; iChannel++) {
    for (let iY = 0; iY < iHeight; iY++) {
      for (let iX = 0; iX < iWidth; iX++) {
        aInput[iChannel * iHeight * iPadded + iY * iPadded + iX] = aPixels[(iY * iWidth + iX) * 4 + 2 - iChannel] / 127.5 - 1
      }
    }
  }
  const oOutput = await oEngine.printed.run({ [oEngine.printed.inputNames[0]]: new ort.Tensor('float32', aInput, [1, 3, iHeight, iPadded]) })
  const oTensor = oOutput[oEngine.printed.outputNames[0]]
  return decode(oTensor.data as Float32Array, oTensor.dims[1], oTensor.dims[2], oEngine.chars, false)
}

async function readSegments(oEngine: Engine, oPhoto: OffscreenCanvas, oBox: Box): Promise<Decoded> {
  const { data: aPixels, width: iWidth, height: iHeight } = cut(oPhoto, oBox, 32, 240)
  const aGray = new Float32Array(iWidth * iHeight)
  let fSum = 0
  let fSquares = 0
  for (let i = 0; i < aGray.length; i++) {
    const fValue = 0.299 * aPixels[i * 4] + 0.587 * aPixels[i * 4 + 1] + 0.114 * aPixels[i * 4 + 2]
    aGray[i] = fValue
    fSum += fValue
    fSquares += fValue * fValue
  }
  const fMean = fSum / aGray.length
  const fDeviation = Math.sqrt(Math.max(0, fSquares / aGray.length - fMean * fMean)) + 0.25
  const iPadded = Math.max(160, iWidth)
  const aInput = new Float32Array(iPadded * iHeight)
  for (let iY = 0; iY < iHeight; iY++) {
    for (let iX = 0; iX < iWidth; iX++) aInput[iY * iPadded + iX] = (aGray[iY * iWidth + iX] - fMean) / fDeviation
  }
  const oOutput = await oEngine.segments.run({ input: new ort.Tensor('float32', aInput, [1, 1, iHeight, iPadded]) })
  const oTensor = oOutput.probs
  return decode(oTensor.data as Float32Array, oTensor.dims[1], oTensor.dims[2], [...SEGMENT_CHARS], true)
}

async function readBox(oEngine: Engine, oPhoto: OffscreenCanvas, oBox: Box): Promise<Reading[]> {
  const oPrinted = await readPrinted(oEngine, oPhoto, oBox)
  const aReadings: Reading[] = []
  if (oPrinted.text) aReadings.push({ ...oPrinted, box: oBox, source: 'print' })
  const iLetters = (oPrinted.text.match(/[a-z]/gi) ?? []).length
  const bWords = iLetters >= 2 && oPrinted.confidence > 0.75
  if (!bWords && oBox.w / oBox.h < 7) {
    const oSegments = await readSegments(oEngine, oPhoto, oBox)
    // At least two digits and at most one point: anything else is not a pump figure
    const sText = oSegments.text.replace(/^\.+|\.+$/g, '')
    if (oSegments.confidence > 0.45 && /\d.*\d/.test(sText) && (sText.match(/\./g) ?? []).length <= 1) {
      const iTrimmed = oSegments.text.length - oSegments.text.replace(/^\.+/, '').length
      const aDoubts = oSegments.doubts.map((oDoubt) => ({ ...oDoubt, index: oDoubt.index - iTrimmed }))
      aReadings.push({ text: sText, confidence: oSegments.confidence, doubts: aDoubts, box: oBox, source: 'segment' })
    }
  }
  return aReadings
}

const isSettled = (oResult: Deduction): boolean =>
  (oResult.kind === 'pump' && oResult.verified) || (oResult.kind === 'dashboard' && oResult.fields.odometer !== undefined)

async function readPhoto(iId: number, oBitmap: ImageBitmap, oContext: Context): Promise<void> {
  const fScale = Math.min(1, MAX_SIDE / Math.max(oBitmap.width, oBitmap.height))
  const oPhotoContext = newCanvas(Math.round(oBitmap.width * fScale), Math.round(oBitmap.height * fScale))
  const oPhoto = oPhotoContext.canvas
  oPhotoContext.drawImage(oBitmap, 0, 0, oPhoto.width, oPhoto.height)
  oBitmap.close()
  const oSize = { width: oPhoto.width, height: oPhoto.height }

  const oEngine = await engine()
  const aBoxes: Box[] = []
  const aReadings: Reading[] = []
  let oResult = deduce([], oContext)
  const aPasses = [...DETECTION_SIDES.map((iSide) => ({ iSide, bStretch: false })), { iSide: 736, bStretch: true }]
  for (const { iSide, bStretch } of aPasses) {
    const aNew = (await detect(oEngine, oPhoto, iSide, bStretch)).filter(
      (oBox) => !aBoxes.some((oKnown) => coverage(oKnown, oBox) > 0.85 && Math.abs(Math.log(oKnown.w / oBox.w)) < 0.12 && Math.abs(Math.log(oKnown.h / oBox.h)) < 0.25),
    )
    aBoxes.push(...aNew)
    postMessage({ id: iId, stage: 'boxes', boxes: aBoxes, ...oSize } satisfies ReaderAnswer)
    // Tallest first: the figures that matter are the big ones
    for (const oBox of aNew.sort((oLeft, oRight) => oRight.h - oLeft.h).slice(0, 60)) aReadings.push(...(await readBox(oEngine, oPhoto, oBox)))
    oResult = deduce(aReadings, oContext)
    if (isSettled(oResult)) break
  }
  if (import.meta.env.DEV) console.debug('readings', aReadings.map((oReading) => `${oReading.source}:${oReading.text}:${oReading.confidence.toFixed(2)}`).join(' | '))
  postMessage({ id: iId, stage: 'done', result: oResult, ...oSize } satisfies ReaderAnswer)
}

let oTurn: Promise<unknown> = Promise.resolve()
self.onmessage = (oEvent: MessageEvent<ReaderRequest>) => {
  const oRequest = oEvent.data
  if ('warmUp' in oRequest) {
    void engine().catch(() => undefined)
    return
  }
  // One photo at a time: the networks are not reentrant
  oTurn = oTurn.then(() =>
    readPhoto(oRequest.id, oRequest.bitmap, oRequest.context).catch((oError: unknown) =>
      postMessage({ id: oRequest.id, stage: 'error', message: oError instanceof Error ? oError.message : String(oError) } satisfies ReaderAnswer),
    ),
  )
}
