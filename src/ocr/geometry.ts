/* From the probability map of the text detector to rotated boxes. */

import type { Box } from '../domain/deduce'

const MIN_AREA = 12
const TEXT_THRESHOLD = 0.3
const BOX_THRESHOLD = 0.5
const UNCLIP_RATIO = 1.6 // the detector marks the core of the text: grow it back

type Point = [number, number]

const cross = (aO: Point, aA: Point, aB: Point): number => (aA[0] - aO[0]) * (aB[1] - aO[1]) - (aA[1] - aO[1]) * (aB[0] - aO[0])

function convexHull(aPoints: Point[]): Point[] {
  const aSorted = [...aPoints].sort((aLeft, aRight) => aLeft[0] - aRight[0] || aLeft[1] - aRight[1])
  if (aSorted.length < 3) return aSorted
  const half = (aSource: Point[]): Point[] => {
    const aHalf: Point[] = []
    for (const aPoint of aSource) {
      while (aHalf.length > 1 && cross(aHalf[aHalf.length - 2], aHalf[aHalf.length - 1], aPoint) <= 0) aHalf.pop()
      aHalf.push(aPoint)
    }
    aHalf.pop()
    return aHalf
  }
  return [...half(aSorted), ...half([...aSorted].reverse())]
}

/** Smallest rotated rectangle around the points, read along its most horizontal side. */
function minAreaBox(aPoints: Point[]): Box {
  const aHull = convexHull(aPoints)
  let oBest: Box = { cx: aPoints[0][0], cy: aPoints[0][1], w: 1, h: 1, angle: 0 }
  let fBestArea = Infinity
  for (let i = 0; i < aHull.length; i++) {
    const [fX0, fY0] = aHull[i]
    const [fX1, fY1] = aHull[(i + 1) % aHull.length]
    let fAngle = Math.atan2(fY1 - fY0, fX1 - fX0)
    // Text runs left to right: keep the direction within ±45 degrees
    fAngle -= Math.round(fAngle / (Math.PI / 2)) * (Math.PI / 2)
    const fCos = Math.cos(fAngle)
    const fSin = Math.sin(fAngle)
    let fMinU = Infinity, fMaxU = -Infinity, fMinV = Infinity, fMaxV = -Infinity
    for (const [fX, fY] of aHull) {
      const fU = fX * fCos + fY * fSin
      const fV = -fX * fSin + fY * fCos
      fMinU = Math.min(fMinU, fU); fMaxU = Math.max(fMaxU, fU)
      fMinV = Math.min(fMinV, fV); fMaxV = Math.max(fMaxV, fV)
    }
    const fW = fMaxU - fMinU + 1
    const fH = fMaxV - fMinV + 1
    if (fW * fH < fBestArea) {
      fBestArea = fW * fH
      const fU = (fMinU + fMaxU) / 2
      const fV = (fMinV + fMaxV) / 2
      oBest = { cx: fU * fCos - fV * fSin, cy: fU * fSin + fV * fCos, w: fW, h: fH, angle: (fAngle * 180) / Math.PI }
    }
  }
  return oBest
}

/** aMap: iWidth x iHeight probabilities. fScaleX/Y convert map pixels into photo pixels. */
export function boxesFromMap(aMap: Float32Array, iWidth: number, iHeight: number, fScaleX: number, fScaleY: number): Box[] {
  const aSeen = new Uint8Array(iWidth * iHeight)
  const aStack = new Int32Array(iWidth * iHeight)
  const aBoxes: Box[] = []
  for (let iStart = 0; iStart < aMap.length; iStart++) {
    if (aSeen[iStart] || aMap[iStart] <= TEXT_THRESHOLD) continue
    let iTop = 0
    let iArea = 0
    let fSum = 0
    // Only the ends of each row can be on the hull
    const mRows = new Map<number, [number, number]>()
    aStack[iTop++] = iStart
    aSeen[iStart] = 1
    while (iTop > 0) {
      const iAt = aStack[--iTop]
      const iX = iAt % iWidth
      const iY = (iAt - iX) / iWidth
      iArea++
      fSum += aMap[iAt]
      const aRow = mRows.get(iY)
      if (!aRow) mRows.set(iY, [iX, iX])
      else {
        if (iX < aRow[0]) aRow[0] = iX
        if (iX > aRow[1]) aRow[1] = iX
      }
      for (let iDy = -1; iDy <= 1; iDy++) {
        for (let iDx = -1; iDx <= 1; iDx++) {
          const iNx = iX + iDx
          const iNy = iY + iDy
          if (iNx < 0 || iNy < 0 || iNx >= iWidth || iNy >= iHeight) continue
          const iNext = iNy * iWidth + iNx
          if (aSeen[iNext] || aMap[iNext] <= TEXT_THRESHOLD) continue
          aSeen[iNext] = 1
          aStack[iTop++] = iNext
        }
      }
    }
    if (iArea < MIN_AREA || fSum / iArea < BOX_THRESHOLD) continue
    const aPoints: Point[] = [...mRows].flatMap(([iY, [iLeft, iRight]]) => [
      [iLeft * fScaleX, iY * fScaleY] as Point,
      [iRight * fScaleX, iY * fScaleY] as Point,
    ])
    const oBox = minAreaBox(aPoints)
    oBox.w += fScaleX
    oBox.h += fScaleY
    const fGrow = (oBox.w * oBox.h * UNCLIP_RATIO) / (oBox.w + oBox.h)
    aBoxes.push({ ...oBox, w: oBox.w + fGrow, h: oBox.h + fGrow })
  }
  return aBoxes
}

/** Share of the smaller box covered by the other (rotation ignored: it is always small). */
export function coverage(oLeft: Box, oRight: Box): number {
  const fW = Math.min(oLeft.cx + oLeft.w / 2, oRight.cx + oRight.w / 2) - Math.max(oLeft.cx - oLeft.w / 2, oRight.cx - oRight.w / 2)
  const fH = Math.min(oLeft.cy + oLeft.h / 2, oRight.cy + oRight.h / 2) - Math.max(oLeft.cy - oLeft.h / 2, oRight.cy - oRight.h / 2)
  if (fW <= 0 || fH <= 0) return 0
  return (fW * fH) / Math.min(oLeft.w * oLeft.h, oRight.w * oRight.h)
}
