import { describe, expect, it } from 'vitest'
import { mapAppsFor, routeTo } from './routes'

const oPoint = { latitude: 40.52041, longitude: -3.70922 }
const iPhone = (sVersion: string): string => `Mozilla/5.0 (iPhone; CPU iPhone OS ${sVersion} like Mac OS X) AppleWebKit/605.1.15`

describe('directions', () => {
  it('writes the address of each app', () => {
    expect(routeTo('waze', oPoint)).toBe('https://www.waze.com/ul?ll=40.52041%2C-3.70922&navigate=yes')
    expect(routeTo('google', oPoint)).toBe('https://www.google.com/maps/dir/?api=1&destination=40.52041%2C-3.70922&travelmode=driving')
    expect(routeTo('apple', oPoint, iPhone('18_7'))).toBe('https://maps.apple.com/directions?destination=40.52041,-3.70922&mode=driving')
    expect(routeTo('apple', oPoint, iPhone('17_6'))).toBe('https://maps.apple.com/?daddr=40.52041,-3.70922&dirflg=d')
  })
  it('offers Apple Maps only on its own devices', () => {
    expect(mapAppsFor(iPhone('26_2'))).toEqual(['waze', 'google', 'apple'])
    expect(mapAppsFor('Mozilla/5.0 (Linux; Android 16; Pixel 9)')).toEqual(['waze', 'google'])
  })
})
