import type { Area } from '../core/steps'

/** Fills an area with plain grey, so that everyone sees that something was covered. A blur could be worked back to the text. */
export function cover(pixels: Buffer, width: number, height: number, area: Area): void {
  const clamp = (value: number, max: number): number => Math.min(max, Math.max(0, value))
  const [left, right] = [Math.floor(clamp(area.x * width, width)), Math.ceil(clamp((area.x + area.w) * width, width))]
  const [top, bottom] = [Math.floor(clamp(area.y * height, height)), Math.ceil(clamp((area.y + area.h) * height, height))]
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) pixels.set([0x96, 0x90, 0x8e, 0xff], (y * width + x) * 4)
}

/** Draws a frame around an area, for export. The colour is that of the window, in the order blue, green, red. */
export function outline(pixels: Buffer, width: number, height: number, area: Area): void {
  const [thick, gap] = [Math.max(2, Math.round(width / 400)), Math.max(2, Math.round(width / 320))]
  const [left, top] = [Math.round(area.x * width) - gap, Math.round(area.y * height) - gap]
  const [right, bottom] = [Math.round((area.x + area.w) * width) + gap, Math.round((area.y + area.h) * height) + gap]
  for (let y = Math.max(0, top - thick); y < Math.min(height, bottom + thick); y++) {
    for (let x = Math.max(0, left - thick); x < Math.min(width, right + thick); x++) {
      if (x >= left && x < right && y >= top && y < bottom) continue
      pixels.set([0x1f, 0x3d, 0xe0, 0xff], (y * width + x) * 4)
    }
  }
}

/** Digits, three dots wide and five high, each row as a number from 0 to 7. */
const DIGITS = ['75557', '26227', '71747', '71717', '55711', '74717', '74757', '71222', '75757', '75717']

/**
 * Shows where to look: everything but the `lit` areas is a little darker, the marks have a light and a dark frame, and the main one has the number of the step beside it.
 * It must work without colour, so shape and brightness say it all. The colours are in the order blue, green, red.
 */
export function spotlight(pixels: Buffer, width: number, height: number, marks: Area[], lit: Area[], step: number): void {
  const unit = Math.max(1, Math.round(width / 640))
  const box = ({ x, y, w, h }: Area, gap: number): [number, number, number, number] =>
    [Math.round(x * width) - gap, Math.round(y * height) - gap, Math.round((x + w) * width) + gap, Math.round((y + h) * height) + gap]
  const bright = [...marks, ...lit].map((one) => box(one, 3 * unit))
  for (let y = 0; y < height; y++) {
    const row = bright.filter(([, top, , bottom]) => y >= top && y < bottom)
    for (let x = 0; x < width; x++) {
      if (row.some(([left, , right]) => x >= left && x < right)) continue
      const at = (y * width + x) * 4
      for (let i = 0; i < 3; i++) pixels[at + i] = Math.round(pixels[at + i]! * 0.72)
    }
  }
  const fill = (left: number, top: number, right: number, bottom: number, colour: number[]): void => {
    for (let y = Math.max(0, top); y < Math.min(height, bottom); y++) for (let x = Math.max(0, left); x < Math.min(width, right); x++) pixels.set(colour, (y * width + x) * 4)
  }
  const frame = ([left, top, right, bottom]: [number, number, number, number], thick: number, colour: number[]): void => {
    fill(left - thick, top - thick, right + thick, top, colour)
    fill(left - thick, bottom, right + thick, bottom + thick, colour)
    fill(left - thick, top, left, bottom, colour)
    fill(right, top, right + thick, bottom, colour)
  }
  const [RED, WHITE, DARK] = [[0x1f, 0x3d, 0xe0, 0xff], [0xff, 0xff, 0xff, 0xff], [0x1e, 0x1c, 0x1c, 0xff]]
  marks.forEach((one, i) => {
    const isMain = i === marks.length - 1
    const gap = 2 * unit
    frame(box(one, gap), isMain ? 3 * unit : unit, RED)
    frame(box(one, gap + (isMain ? 3 : 1) * unit), unit, WHITE)
  })
  const main = marks.at(-1)
  if (!main) return
  const text = String(step)
  const dot = 3 * unit
  const [high, wide] = [9 * dot, (text.length * 4 + 3) * dot]
  const [left, top, right, bottom] = box(main, 6 * unit)
  const middle = Math.min(height - high, Math.max(0, Math.round((top + bottom - high) / 2)))
  // Beside the element, never on it: left, or right, or above.
  const [x, y] = left - wide >= 0 ? [left - wide, middle] : right + wide <= width ? [right, middle] : [Math.max(0, left), Math.max(0, top - high)]
  fill(x, y, x + wide, y + high, WHITE)
  fill(x + unit, y + unit, x + wide - unit, y + high - unit, DARK)
  ;[...text].forEach((digit, i) => [...DIGITS[Number(digit)]!].forEach((row, j) => {
    for (let k = 0; k < 3; k++) if (Number(row) & (4 >> k)) fill(x + (2 + i * 4 + k) * dot, y + (2 + j) * dot, x + (3 + i * 4 + k) * dot, y + (3 + j) * dot, WHITE)
  }))
}
