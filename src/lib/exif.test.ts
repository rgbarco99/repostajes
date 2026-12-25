import { describe, expect, it } from 'vitest'
import { readPhotoInfo } from './exif'

/** The smallest EXIF block with date and place, in either byte order. */
function exifBlock(bLittle: boolean, oPlace: { latitude: [number, number, number]; longitude: [number, number, number]; west: boolean } | null): Uint8Array<ArrayBuffer> {
  const oView = new DataView(new ArrayBuffer(260))
  const u16 = (iAt: number, iValue: number) => oView.setUint16(iAt, iValue, bLittle)
  const u32 = (iAt: number, iValue: number) => oView.setUint32(iAt, iValue, bLittle)
  const text = (iAt: number, sText: string) => [...sText].forEach((sChar, i) => oView.setUint8(iAt + i, sChar.charCodeAt(0)))
  const entry = (iAt: number, iTag: number, iType: number, iCount: number, iValue: number) => (u16(iAt, iTag), u16(iAt + 2, iType), u32(iAt + 4, iCount), u32(iAt + 8, iValue))
  text(0, 'Exif')
  const T = 6 // everything counts from the TIFF header
  text(T, bLittle ? 'II' : 'MM'); u16(T + 2, 42); u32(T + 4, 8)
  u16(T + 8, oPlace ? 2 : 1)
  entry(T + 10, 0x8769, 4, 1, 40)
  if (oPlace) entry(T + 22, 0x8825, 4, 1, 90)
  u16(T + 40, 1); entry(T + 42, 0x9003, 2, 20, 60); text(T + 60, '2026:12:23 18:04:31')
  if (oPlace) {
    u16(T + 90, 4)
    entry(T + 92, 1, 2, 2, 0); text(T + 100, 'N')
    entry(T + 104, 2, 5, 3, 150)
    entry(T + 116, 3, 2, 2, 0); text(T + 124, oPlace.west ? 'W' : 'E')
    entry(T + 128, 4, 5, 3, 180)
    oPlace.latitude.forEach((fPart, i) => (u32(T + 150 + i * 8, Math.round(fPart * 100)), u32(T + 154 + i * 8, 100)))
    oPlace.longitude.forEach((fPart, i) => (u32(T + 180 + i * 8, Math.round(fPart * 100)), u32(T + 184 + i * 8, 100)))
  }
  return new Uint8Array(oView.buffer)
}
const oPlace = { latitude: [40, 29, 24.36], longitude: [3, 41, 42], west: true } as const

describe('photo data', () => {
  it.each([['JPEG', true], ['iPhone', false]])('reads day, time and place (%s byte order)', async (_, bLittle) => {
    const oInfo = await readPhotoInfo(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 1, 4]), exifBlock(bLittle, { latitude: [...oPlace.latitude], longitude: [...oPlace.longitude], west: true })]))
    expect(oInfo.day).toBe('2026-12-23')
    expect(oInfo.taken?.getHours()).toBe(18)
    expect(oInfo.place?.latitude).toBeCloseTo(40.4901, 4)
    expect(oInfo.place?.longitude).toBeCloseTo(-3.695, 4)
  })
  it('finds it at the end of a large HEIC', async () => {
    const oInfo = await readPhotoInfo(new Blob([new Uint8Array(900_000).fill(0x45), exifBlock(false, { latitude: [36, 0, 0], longitude: [2, 30, 0], west: false })]))
    expect(oInfo.place).toEqual({ latitude: 36, longitude: 2.5 })
  })
  it('accepts photos without place, without data or broken', async () => {
    expect(await readPhotoInfo(new Blob([exifBlock(true, null)]))).toMatchObject({ day: '2026-12-23', place: null })
    expect(await readPhotoInfo(new Blob(['nothing here']))).toEqual({ day: null, taken: null, place: null })
    expect(await readPhotoInfo(new Blob([exifBlock(true, null).slice(0, 40)]))).toMatchObject({ day: null, place: null })
  })
})
