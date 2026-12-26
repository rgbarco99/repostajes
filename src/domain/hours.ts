/* Opening hours as the register writes them: "L-V: 07:00-22:00; S: 08:00-14:00 y 16:00-20:00; D: 24H". */

const DAYS = 'LMXJVSD'
const aDayNames = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const DAY_MINUTES = 1440

type Slot = [iFrom: number, iTo: number] // minutes since midnight; iTo goes past 1440 when it closes after midnight

const readTime = (sText: string): number => {
  const [iHours, iMinutes] = sText.split(':').map(Number)
  return iHours * 60 + iMinutes
}

/** One list of slots per day, Monday first. Null when it is written some other way. */
export function readHours(sHours: string): Slot[][] | null {
  const aWeek: Slot[][] = Array.from({ length: 7 }, () => [])
  let bAny = false
  for (const sPart of sHours.toUpperCase().split(';')) {
    const oMatch = sPart.trim().match(/^([LMXJVSD])(?:-([LMXJVSD]))?:\s*(.+)$/)
    if (!oMatch) {
      if (sPart.trim()) return null
      continue
    }
    const iFrom = DAYS.indexOf(oMatch[1])
    const iTo = oMatch[2] ? DAYS.indexOf(oMatch[2]) : iFrom
    const aSlots: Slot[] = /24\s*H/.test(oMatch[3])
      ? [[0, DAY_MINUTES]]
      : [...oMatch[3].matchAll(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/g)].map(([, sOpen, sClose]) => {
          const iOpen = readTime(sOpen)
          const iClose = readTime(sClose)
          return [iOpen, iClose <= iOpen ? iClose + DAY_MINUTES : iClose]
        })
    for (let iDay = iFrom; ; iDay = (iDay + 1) % 7) {
      aWeek[iDay] = aSlots
      if (iDay === iTo) break
    }
    if (aSlots.length) bAny = true
  }
  // About one in twenty-five gives only the hours of Monday: they mean every day, or nobody finished typing
  if (aWeek.slice(1).every((aSlots) => !aSlots.length)) return null
  return bAny ? aWeek : null
}

export interface OpenState {
  open: boolean
  text: string
}

const sayTime = (iMinutes: number): string => {
  const iInDay = iMinutes % DAY_MINUTES
  return `${Math.floor(iInDay / 60)}:${String(iInDay % 60).padStart(2, '0')}`
}

/** iDay: 0 is Monday. Null when the hours cannot be read, and then nothing is said about them. */
export function openState(sHours: string, iDay: number, iMinute: number): OpenState | null {
  const aWeek = readHours(sHours)
  if (!aWeek) return null
  const isAllDay = (iWhich: number): boolean => aWeek[iWhich].some(([iFrom, iTo]) => iFrom === 0 && iTo >= DAY_MINUTES)
  if (aWeek.every((_, iWhich) => isAllDay(iWhich))) return { open: true, text: 'Abierta 24 h' }
  // Yesterday counts too: a slot may end after midnight
  const iYesterday = (iDay + 6) % 7
  const oNow = aWeek[iDay].find(([iFrom, iTo]) => iMinute >= iFrom && iMinute < iTo) ?? aWeek[iYesterday].find(([, iTo]) => iMinute + DAY_MINUTES < iTo)
  if (oNow) return { open: true, text: isAllDay(iDay) ? 'Abierta todo el día' : `Abierta hasta las ${sayTime(oNow[1])}` }
  for (let iAhead = 0; iAhead < 8; iAhead++) {
    const iWhich = (iDay + iAhead) % 7
    const oNext = [...aWeek[iWhich]].sort((aLeft, aRight) => aLeft[0] - aRight[0]).find(([iFrom]) => iAhead > 0 || iFrom > iMinute)
    if (!oNext) continue
    const sDay = iAhead === 0 ? '' : iAhead === 1 ? 'mañana a ' : `el ${aDayNames[iWhich]} a `
    return { open: false, text: `Cerrada hasta ${sDay}las ${sayTime(oNext[0])}` }
  }
  return null
}

/** Day and minute now at the station: in the Canary Islands it is one hour less. */
export function clockAt(sProvince: string, dNow = new Date()): { day: number; minute: number } {
  const sZone = sProvince === '35' || sProvince === '38' ? 'Atlantic/Canary' : 'Europe/Madrid'
  const aParts = new Intl.DateTimeFormat('en-GB', { timeZone: sZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(dNow)
  const read = (sType: string): string => aParts.find((oPart) => oPart.type === sType)?.value ?? '0'
  return { day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(read('weekday')), minute: Number(read('hour')) * 60 + Number(read('minute')) }
}
