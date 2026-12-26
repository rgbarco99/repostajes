/* Directions in the maps app of each one. They are normal web addresses: the phone opens the
   app if it is there and the website if it is not. */

import type { Point } from './stations'

export type MapApp = 'waze' | 'google' | 'apple'
export const mMapNames: Record<MapApp, string> = { waze: 'Waze', google: 'Google Maps', apple: 'Apple Maps' }

/** Apple Maps only where it exists. iPads say they are a Macintosh. */
export const mapAppsFor = (sUserAgent: string): MapApp[] => (/iPhone|iPad|iPod|Macintosh/.test(sUserAgent) ? ['waze', 'google', 'apple'] : ['waze', 'google'])

export function routeTo(sApp: MapApp, oPoint: Point, sUserAgent = ''): string {
  const sPoint = `${oPoint.latitude},${oPoint.longitude}`
  if (sApp === 'waze') return `https://www.waze.com/ul?ll=${encodeURIComponent(sPoint)}&navigate=yes`
  if (sApp === 'google') return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(sPoint)}&travelmode=driving`
  // The address changed in iOS 18.4, and with the old one new versions may miss the exact spot
  const oVersion = sUserAgent.match(/ OS (\d+)_(\d+)/)
  const bOld = !!oVersion && Number(oVersion[1]) * 100 + Number(oVersion[2]) < 1804
  return bOld ? `https://maps.apple.com/?daddr=${sPoint}&dirflg=d` : `https://maps.apple.com/directions?destination=${sPoint}&mode=driving`
}
