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
