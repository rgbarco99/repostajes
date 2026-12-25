/* The fuel in the tank: a row of water columns joined by springs. Each column pulls its
   neighbours, so a push anywhere travels, bounces on the walls and dies out. When the
   surface is calm the loop stops: no battery spent on a still picture. */

import { clamp, loop, reducedMotion, Spring, springs } from './spring'

const COLUMNS = 72
const PULL = 0.16 // how much each column drags its neighbours
const RETURN = 0.012
const FRICTION = 0.022
const CLIP_STEP = 2 // the text mask needs fewer points than the drawing

interface Bubble {
  x: number
  y: number
  radius: number
  speed: number
}

export interface LiquidOptions {
  canvas: HTMLCanvasElement
  /** Copy of the text in the "over the fuel" colour: it is cut exactly along the surface */
  wetLayer: HTMLElement
  /** Pixels from the top where the surface sits when full, and from the bottom when empty */
  insets: () => { top: number; bottom: number }
}

export class Liquid {
  private oOptions: LiquidOptions
  private oContext: CanvasRenderingContext2D
  private aHeights = new Float32Array(COLUMNS)
  private aSpeeds = new Float32Array(COLUMNS)
  private aBack = new Float32Array(COLUMNS)
  private oLevel = new Spring(0, springs.level)
  private aBubbles: Bubble[] = []
  private iWidth = 0
  private iHeight = 0
  private fnStop: (() => void) | null = null
  private oObserver: ResizeObserver

  constructor(oOptions: LiquidOptions) {
    this.oOptions = oOptions
    this.oContext = oOptions.canvas.getContext('2d') as CanvasRenderingContext2D
    this.oObserver = new ResizeObserver(() => this.resize())
    this.oObserver.observe(oOptions.canvas)
    this.resize()
  }

  destroy(): void {
    this.fnStop?.()
    this.oObserver.disconnect()
  }

  private resize(): void {
    const { canvas: oCanvas } = this.oOptions
    const fDensity = Math.min(2, window.devicePixelRatio || 1)
    this.iWidth = oCanvas.clientWidth
    this.iHeight = oCanvas.clientHeight
    oCanvas.width = Math.round(this.iWidth * fDensity)
    oCanvas.height = Math.round(this.iHeight * fDensity)
    this.oContext.setTransform(fDensity, 0, 0, fDensity, 0, 0)
    this.draw()
  }

  /** 0 empty, 1 full. */
  setLevel(fRatio: number): void {
    this.oLevel.target = clamp(fRatio)
    if (reducedMotion()) {
      this.oLevel.set(clamp(fRatio))
      this.draw()
      return
    }
    // Filling is never even: one side goes first
    this.push(0.2, (this.oLevel.target - this.oLevel.value) * 26)
    this.wake()
  }

  /** Hits the surface. fAt: 0 left, 1 right. */
  push(fAt: number, fStrength: number, fSpread = 5): void {
    if (reducedMotion()) return
    const fCentre = fAt * (COLUMNS - 1)
    for (let i = 0; i < COLUMNS; i++) this.aSpeeds[i] += fStrength * Math.exp(-((i - fCentre) ** 2) / (2 * fSpread * fSpread))
    this.wake()
  }

  /** Tilts everything, as when the car brakes. */
  slosh(fStrength: number): void {
    if (reducedMotion()) return
    const fPush = clamp(fStrength, -1.4, 1.4)
    for (let i = 0; i < COLUMNS; i++) this.aSpeeds[i] += fPush * ((i / (COLUMNS - 1)) * 2 - 1)
    this.wake()
  }

  /** Fresh fuel coming in. */
  pour(): void {
    if (reducedMotion()) return
    for (let i = 0; i < 16; i++) {
      this.aBubbles.push({ x: 0.25 + Math.random() * 0.5, y: this.iHeight + 10 + Math.random() * 90, radius: 2 + Math.random() * 7, speed: 90 + Math.random() * 130 })
    }
    this.push(0.5, 9, 9)
  }

  private wake(): void {
    this.fnStop ??= loop((fSeconds) => {
      const bMoving = this.step(fSeconds)
      this.draw()
      if (!bMoving) this.fnStop = null
      return bMoving
    })
  }

  private step(fSeconds: number): boolean {
    this.oLevel.step(fSeconds)
    // The simulation runs at 120 steps per second whatever the screen does
    const iSteps = Math.max(1, Math.round(fSeconds * 120))
    const { aHeights, aSpeeds, aBack } = this
    let fEnergy = 0
    for (let iStep = 0; iStep < iSteps; iStep++) {
      for (let i = 0; i < COLUMNS; i++) {
        const fLeft = aHeights[i > 0 ? i - 1 : i]
        const fRight = aHeights[i < COLUMNS - 1 ? i + 1 : i]
        aSpeeds[i] += PULL * (fLeft + fRight - 2 * aHeights[i]) - RETURN * aHeights[i] - FRICTION * aSpeeds[i]
      }
      let fMean = 0
      for (let i = 0; i < COLUMNS; i++) {
        aHeights[i] = clamp(aHeights[i] + aSpeeds[i] * 0.5, -46, 46)
        fMean += aHeights[i] / COLUMNS
      }
      for (let i = 0; i < COLUMNS; i++) {
        aHeights[i] -= fMean * 0.08 // the amount of fuel does not change with the waves
        aBack[i] += (aHeights[i] - aBack[i]) * 0.05
      }
    }
    for (let i = 0; i < COLUMNS; i++) fEnergy = Math.max(fEnergy, Math.abs(aHeights[i]), Math.abs(aSpeeds[i]) * 4, Math.abs(aBack[i] - aHeights[i]))
    this.aBubbles = this.aBubbles.filter((oBubble) => {
      oBubble.y -= oBubble.speed * fSeconds
      oBubble.x += Math.sin(oBubble.y / 14) * 0.0006
      if (oBubble.y > this.surfaceY()) return true
      this.push(oBubble.x, -oBubble.radius * 0.12, 1.6)
      return false
    })
    return fEnergy > 0.12 || !this.oLevel.isSettled(0.0006) || this.aBubbles.length > 0
  }

  private surfaceY(): number {
    const { top: iTop, bottom: iBottom } = this.oOptions.insets()
    return this.iHeight - iBottom - this.oLevel.value * (this.iHeight - iTop - iBottom)
  }

  private trace(aOffsets: Float32Array, fY: number): void {
    const { oContext, iWidth, iHeight } = this
    const fStep = iWidth / (COLUMNS - 1)
    oContext.beginPath()
    oContext.moveTo(0, iHeight)
    oContext.lineTo(0, fY + aOffsets[0])
    for (let i = 1; i < COLUMNS; i++) {
      const fMiddle = (fY + aOffsets[i - 1] + fY + aOffsets[i]) / 2
      oContext.quadraticCurveTo((i - 1) * fStep, fY + aOffsets[i - 1], (i - 0.5) * fStep, fMiddle)
    }
    oContext.lineTo(iWidth, fY + aOffsets[COLUMNS - 1])
    oContext.lineTo(iWidth, iHeight)
    oContext.closePath()
  }

  draw(): void {
    const { oContext, iWidth, iHeight, aHeights } = this
    if (!iWidth) return
    const oStyle = getComputedStyle(this.oOptions.canvas)
    const fY = this.surfaceY()
    oContext.clearRect(0, 0, iWidth, iHeight)
    oContext.fillStyle = oStyle.getPropertyValue('--fuel-deep')
    this.trace(this.aBack, fY - 7)
    oContext.fill()
    oContext.fillStyle = oStyle.getPropertyValue('--fuel')
    this.trace(aHeights, fY)
    oContext.fill()
    if (this.aBubbles.length) {
      oContext.fillStyle = oStyle.getPropertyValue('--fuel-light')
      for (const oBubble of this.aBubbles) {
        oContext.beginPath()
        oContext.arc(oBubble.x * iWidth, oBubble.y, oBubble.radius, 0, Math.PI * 2)
        oContext.fill()
      }
    }
    const fStep = iWidth / (COLUMNS - 1)
    let sPoints = ''
    for (let i = 0; i < COLUMNS; i += CLIP_STEP) sPoints += `${(i * fStep).toFixed(1)}px ${(fY + aHeights[i]).toFixed(1)}px,`
    this.oOptions.wetLayer.style.clipPath = `polygon(${sPoints}${iWidth}px ${(fY + aHeights[COLUMNS - 1]).toFixed(1)}px,${iWidth}px ${iHeight}px,0px ${iHeight}px)`
  }
}
