/* What a photo says about itself: when and where it was taken. Works on JPEG and on the
   HEIC files of the iPhone: both carry the same EXIF block, only in a different place. */

import type { Point } from '../domain/stations'

export interface PhotoInfo {
  day: string | null // YYYY-MM-DD
  taken: Date | null // in local time
  place: Point | null
}

const NOTHING: PhotoInfo = { day: null, taken: null, place: null }
const HEAD_BYTES = 524_288

const TAG_EXIF = 0x8769
const TAG_GPS = 0x8825
const TAG_TAKEN = 0x9003
const GPS = { latitudeRef: 1, latitude: 2, longitudeRef: 3, longitude: 4 }

/** "Exif", two zeros and the start of a TIFF block. */
function findBlock(aBytes: Uint8Array): number {
  for (let i = aBytes.indexOf(0x45); i >= 0 && i + 14 < aBytes.length; i = aBytes.indexOf(0x45, i + 1)) {
    if (aBytes[i + 1] !== 0x78 || aBytes[i + 2] !== 0x69 || aBytes[i + 3] !== 0x66 || aBytes[i + 4] || aBytes[i + 5]) continue
    const sOrder = String.fromCharCode(aBytes[i + 6], aBytes[i + 7])
    if (sOrder === 'II' || sOrder === 'MM') return i + 6
  }
  return -1
}

export async function readPhotoInfo(oFile: Blob): Promise<PhotoInfo> {
  try {
    let aBytes = new Uint8Array(await oFile.slice(0, HEAD_BYTES).arrayBuffer())
    let iStart = findBlock(aBytes)
    if (iStart < 0 && oFile.size > HEAD_BYTES) {
      // HEIC may leave it at the end
      aBytes = new Uint8Array(await oFile.arrayBuffer())
      iStart = findBlock(aBytes)
    }
    return iStart < 0 ? NOTHING : parseBlock(new DataView(aBytes.buffer, iStart))
  } catch {
    return NOTHING // truncated or odd file: no data, no problem
  }
}

function parseBlock(oView: DataView): PhotoInfo {
  const bLittle = oView.getUint16(0) === 0x4949
  const u16 = (iAt: number): number => oView.getUint16(iAt, bLittle)
  const u32 = (iAt: number): number => oView.getUint32(iAt, bLittle)
  /** Position of the entry of a tag inside a directory. */
  const entryOf = (iDirectory: number | null, iTag: number): number | null => {
    if (!iDirectory) return null
    for (let i = 0; i < u16(iDirectory); i++) {
      const iEntry = iDirectory + 2 + i * 12
      if (u16(iEntry) === iTag) return iEntry
    }
    return null
  }
  const pointerOf = (iDirectory: number | null, iTag: number): number | null => {
    const iEntry = entryOf(iDirectory, iTag)
    return iEntry === null ? null : u32(iEntry + 8)
  }

  const iRoot = u32(4)
  let dTaken: Date | null = null
  let sDay: string | null = null
  const iText = pointerOf(pointerOf(iRoot, TAG_EXIF), TAG_TAKEN)
  if (iText !== null) {
    let sText = ''
    for (let i = 0; i < 19; i++) sText += String.fromCharCode(oView.getUint8(iText + i))
    const oMatch = /^(20\d{2}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(sText)
    if (oMatch) {
      sDay = `${oMatch[1]}-${oMatch[2]}-${oMatch[3]}`
      dTaken = new Date(`${sDay}T${oMatch[4]}`)
    }
  }

  const iGps = pointerOf(iRoot, TAG_GPS)
  /** Degrees, minutes and seconds, each a fraction. */
  const coordinate = (iTag: number, iRefTag: number, sNegative: string): number | null => {
    const iAt = pointerOf(iGps, iTag)
    const iRef = entryOf(iGps, iRefTag)
    if (iAt === null || iRef === null) return null
    const [fDegrees, fMinutes, fSeconds] = [0, 8, 16].map((iOffset) => (u32(iAt + iOffset + 4) ? u32(iAt + iOffset) / u32(iAt + iOffset + 4) : 0))
    const fValue = fDegrees + fMinutes / 60 + fSeconds / 3600
    return String.fromCharCode(oView.getUint8(iRef + 8)) === sNegative ? -fValue : fValue
  }
  const fLatitude = coordinate(GPS.latitude, GPS.latitudeRef, 'S')
  const fLongitude = coordinate(GPS.longitude, GPS.longitudeRef, 'W')
  const bPlace = fLatitude !== null && fLongitude !== null && (fLatitude !== 0 || fLongitude !== 0) && Math.abs(fLatitude) <= 90 && Math.abs(fLongitude) <= 180
  return { day: sDay, taken: dTaken, place: bPlace ? { latitude: fLatitude, longitude: fLongitude } : null }
}
