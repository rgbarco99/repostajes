/* Page side of the photo reader. */

import type { Box, Context, Deduction } from '../domain/deduce'
import type { ReaderAnswer, ReaderRequest } from './reader.worker'

export interface PhotoResult {
  result: Deduction
  width: number
  height: number
}

let oWorker: Worker | null = null
let iNextId = 0
const mWaiting = new Map<number, { onBoxes: (aBoxes: Box[], iWidth: number, iHeight: number) => void; onDone: (oResult: PhotoResult) => void; onError: (oError: Error) => void }>()

const worker = (): Worker => {
  if (oWorker) return oWorker
  oWorker = new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' })
  oWorker.onmessage = (oEvent: MessageEvent<ReaderAnswer>) => {
    const oAnswer = oEvent.data
    const oWaiting = mWaiting.get(oAnswer.id)
    if (!oWaiting) return
    if (oAnswer.stage === 'boxes') return oWaiting.onBoxes(oAnswer.boxes, oAnswer.width, oAnswer.height)
    mWaiting.delete(oAnswer.id)
    if (oAnswer.stage === 'done') oWaiting.onDone(oAnswer)
    else oWaiting.onError(new Error(oAnswer.message))
  }
  oWorker.onerror = () => {
    for (const oWaiting of mWaiting.values()) oWaiting.onError(new Error('El lector de fotos se ha detenido.'))
    mWaiting.clear()
    oWorker = null
  }
  return oWorker
}

/** Downloads the reader ahead of time, so it also works without signal at the pump. */
export const warmUpReader = (): void => worker().postMessage({ warmUp: true } satisfies ReaderRequest)

export async function readPhoto(oFile: Blob, oContext: Context, fnBoxes: (aBoxes: Box[], iWidth: number, iHeight: number) => void): Promise<PhotoResult> {
  const oBitmap = await createImageBitmap(oFile, { imageOrientation: 'from-image' })
  const iId = ++iNextId
  return new Promise((fnResolve, fnReject) => {
    mWaiting.set(iId, { onBoxes: fnBoxes, onDone: fnResolve, onError: fnReject })
    worker().postMessage({ id: iId, bitmap: oBitmap, context: { ...oContext } } satisfies ReaderRequest, [oBitmap])
  })
}
