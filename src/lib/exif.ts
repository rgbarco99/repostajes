/** Day a JPEG was taken (EXIF DateTimeOriginal), or null. Only the first 256 KB are read. */
export async function readPhotoDay(oFile: Blob): Promise<string | null> {
  try {
    const oView = new DataView(await oFile.slice(0, 262_144).arrayBuffer())
    if (oView.getUint16(0) !== 0xffd8) return null
    let iOffset = 2
    while (iOffset + 4 < oView.byteLength) {
      const iMarker = oView.getUint16(iOffset)
      const iLength = oView.getUint16(iOffset + 2)
      if (iMarker === 0xffe1 && oView.getUint32(iOffset + 4) === 0x45786966) return findDay(oView, iOffset + 10)
      if ((iMarker & 0xff00) !== 0xff00 || iMarker === 0xffda) return null
      iOffset += 2 + iLength
    }
  } catch {
    /* truncated or odd file: no date, no problem */
  }
  return null
}

function findDay(oView: DataView, iStart: number): string | null {
  const bLittle = oView.getUint16(iStart) === 0x4949
  const u16 = (iAt: number) => oView.getUint16(iStart + iAt, bLittle)
  const u32 = (iAt: number) => oView.getUint32(iStart + iAt, bLittle)
  const lookUp = (iDirectory: number, iTag: number): number | null => {
    for (let i = 0; i < u16(iDirectory); i++) {
      const iEntry = iDirectory + 2 + i * 12
      if (u16(iEntry) === iTag) return u32(iEntry + 8)
    }
    return null
  }
  const iExif = lookUp(u32(4), 0x8769)
  const iText = iExif === null ? null : lookUp(iExif, 0x9003)
  if (iText === null) return null
  let sDate = ''
  for (let i = 0; i < 10; i++) sDate += String.fromCharCode(oView.getUint8(iStart + iText + i))
  const oMatch = /^(20\d{2}):(\d{2}):(\d{2})$/.exec(sDate)
  return oMatch ? `${oMatch[1]}-${oMatch[2]}-${oMatch[3]}` : null
}
