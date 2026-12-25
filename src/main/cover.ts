import type { Area } from '../core/steps'

/** Fills an area with its average colour. A mosaic or a soft blur could be worked back to the text. */
export function cover(pixels: Buffer, width: number, height: number, area: Area): void {
  const clamp = (value: number, max: number): number => Math.min(max, Math.max(0, value))
  const [left, right] = [Math.floor(clamp(area.x * width, width)), Math.ceil(clamp((area.x + area.w) * width, width))]
  const [top, bottom] = [Math.floor(clamp(area.y * height, height)), Math.ceil(clamp((area.y + area.h) * height, height))]
  const count = (right - left) * (bottom - top)
  if (count <= 0) return
  const sum = [0, 0, 0, 0]
  const each = (work: (at: number) => void): void => {
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) for (let c = 0; c < 4; c++) work((y * width + x) * 4 + c)
  }
  each((at) => { sum[at % 4]! += pixels[at]! })
  each((at) => { pixels[at] = Math.round(sum[at % 4]! / count) })
}
