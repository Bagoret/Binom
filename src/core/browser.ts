import type { RawWindow } from './types'

/** Names in window titles, compared with the language files of each browser (Chrome 159, Brave and Comet of December 2026). */
const NAMES: Record<string, string> = {
  'com.google.chrome': '(?:Google )?Chrome', 'com.brave.browser': 'Brave', 'ai.perplexity.comet': 'Comet',
}

type Page = Pick<RawWindow, 'title' | 'url' | 'privateWindow'>
const UNKNOWN: Page = { title: null, url: null, privateWindow: null }

/**
 * The page of a browser window whose title and address came through Accessibility.
 * "Orders - Google Chrome - Work" is a normal window. In all languages private and guest windows end with a
 * bracket: "Orders - Google Chrome (Incognito)". Whatever does not clearly look normal counts as "cannot tell".
 */
export function readPage(appId: string, windowTitle: string | null, url: string | null): Page {
  const name = NAMES[appId.toLowerCase()]
  const title = (windowTitle ?? '').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim()
  if (!name || !url || /[)）]$/.test(title)) return UNKNOWN
  const dash = '\\s*(?:--|[-–—:])\\s*'
  const found = new RegExp(`^(.*)${dash}[„“"]?${name}[“”"]?(?:${dash}.+)?$`, 'u').exec(title)
  return found ? { title: found[1]!.trim(), url, privateWindow: false } : UNKNOWN
}
