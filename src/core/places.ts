import type { Category, Session } from './types'

const SITE_NAMES: Record<string, string> = {
  'docs.google.com': 'Google Docs', 'sheets.google.com': 'Google Sheets', 'ads.google.com': 'Google Ads',
  'mail.google.com': 'Gmail', 'calendar.google.com': 'Google Calendar', 'drive.google.com': 'Google Drive',
  'meet.google.com': 'Google Meet', 'analytics.google.com': 'Google Analytics', 'google.com': 'Google',
  'admin.shopify.com': 'Shopify', 'github.com': 'GitHub', 'figma.com': 'Figma', 'notion.so': 'Notion',
  'app.notion.com': 'Notion', 'canva.com': 'Canva', 'claude.ai': 'Claude', 'chatgpt.com': 'ChatGPT',
  'youtube.com': 'YouTube', 'linkedin.com': 'LinkedIn', 'app.slack.com': 'Slack',
  'web.whatsapp.com': 'WhatsApp', 'klaviyo.com': 'Klaviyo', 'outlook.office.com': 'Outlook',
  'adsmanager.facebook.com': 'Meta Ads Manager', 'business.facebook.com': 'Meta Business Suite',
  'ads.tiktok.com': 'TikTok Ads', 'linear.app': 'Linear', 'airtable.com': 'Airtable',
}

export const siteName = (site: string): string => SITE_NAMES[site] ?? site

export function placeLabel(session: Session): string {
  if (!session.site) return session.app
  if (session.site === 'docs.google.com') {
    if (session.address?.includes('/spreadsheets/')) return 'Google Sheets'
    if (session.address?.includes('/presentation/')) return 'Google Slides'
  }
  return siteName(session.site)
}

const DOCUMENT = /^\/(?:u\/\d+\/)?(?:document|spreadsheets|presentation|forms)\/(?:u\/\d+\/)?d\/(?:e\/)?([^/]+)/
const DRAWING = /^\/(?:file|design|board|slides|proto)\/([^/]+)/
const REPOSITORY = /^\/([^/]+\/[^/]+)/

/** One site can hold many separate pieces of work, such as documents. */
function documentIn(site: string, address: string): string | null {
  const path = new URL(address).pathname
  if (site === 'docs.google.com') return DOCUMENT.exec(path)?.[1] ?? null
  if (site === 'figma.com' || site === 'canva.com') return DRAWING.exec(path)?.[1] ?? null
  if (site === 'github.com' || site === 'gitlab.com') return REPOSITORY.exec(path)?.[1] ?? null
  if (site === 'notion.so' || site === 'app.notion.com') return path.split('/').at(-1) || null
  return null
}

/** What a session is about, as far as its place says it. */
export function anchorOf(session: Session): string {
  if (session.hidden) return 'hidden'
  if (!session.site) return `app:${session.appId || session.app}`
  const part = session.address ? documentIn(session.site, session.address) : null
  return part ? `site:${session.site}/${part}` : `site:${session.site}`
}

type Rule = [Category, RegExp]

const SITE_RULES: Rule[] = [
  ['Meetings', /^(meet\.google|.*\.?zoom\.us|teams\.(live|microsoft)|whereby|calendar\.google|calendly|cal\.com)/],
  ['Communication', /^(mail\.|gmail|outlook\.|app\.slack|web\.whatsapp|messenger|discord|web\.telegram|.*intercom|.*gorgias|.*zendesk)/],
  ['Ads and shops', /^(ads\.|adsmanager\.|business\.facebook|admin\.shopify|.*\.myshopify|.*klaviyo|sellercentral|analytics\.google|merchants\.google|partners\.shopify|.*\.?etsy|.*triplewhale)/],
  ['Development', /^(github|gitlab|bitbucket|stackoverflow|localhost|127\.|npmjs|vercel|.*\.vercel\.app|developer\.|supabase|console\.|sentry|linear\.app)/],
  ['Design', /^(figma|canva|dribbble|behance|framer|.*adobe)/],
  ['Writing', /^(docs\.google|notion|app\.notion|medium|substack|.*grammarly|deepl)/],
  ['Admin', /^(drive\.google|sheets\.google|airtable|.*paypal|stripe|dashboard\.stripe|.*datev|.*lexoffice|.*lexware|.*sevdesk|quickbooks|xero|.*bank|trello|asana|app\.asana|monday)/],
  ['Research', /^(google\.|bing|duckduckgo|perplexity|claude\.ai|chatgpt|gemini\.google|.*wikipedia|reddit|youtube|news\.|scholar\.|linkedin|x\.com|producthunt|statista|semrush|ahrefs|similarweb)/],
]

const APP_RULES: Rule[] = [
  ['Meetings', /zoom|teams|facetime|webex|calendar|kalender/],
  ['Communication', /mail|outlook|slack|messages|nachrichten|whatsapp|telegram|discord|signal|spark|superhuman/],
  ['Development', /code|cursor|xcode|terminal|iterm|warp|ghostty|jetbrains|intellij|pycharm|webstorm|sublime|zed|postman|docker|tableplus|claude|codex|github/],
  ['Design', /figma|sketch|photoshop|illustrator|indesign|affinity|canva|final cut|premiere|after effects|blender|davinci/],
  ['Writing', /word|pages|notes|notizen|notion|obsidian|bear|ulysses|textedit|scrivener|craft|powerpoint|keynote/],
  ['Admin', /excel|numbers|finder|explorer|settings|einstellungen|preview|vorschau|calculator|rechner|reminders|erinnerungen|things|todoist|acrobat/],
  ['Research', /chatgpt|perplexity|zotero|books|safari|chrome|firefox|comet|arc|brave|edge|vivaldi|opera/],
]

export function categoryOf(session: Session): Category {
  if (session.hidden) return 'Other'
  if (session.site) {
    if (session.site === 'docs.google.com' && session.address?.includes('/spreadsheets/')) return 'Admin'
    const site = session.site
    return SITE_RULES.find(([, rule]) => rule.test(site))?.[0] ?? 'Research'
  }
  const app = `${session.app} ${session.appId}`.toLowerCase()
  return APP_RULES.find(([, rule]) => rule.test(app))?.[0] ?? 'Other'
}

const TAIL = /\s+[-–—|·]\s+([^-–—|·]+)$/
const PRODUCTS = new Set([
  'google docs', 'google sheets', 'google slides', 'google drive', 'google ads', 'google search',
  'gmail', 'notion', 'figma', 'canva', 'shopify', 'github', 'visual studio code', 'word', 'excel',
  'powerpoint', 'google chrome', 'youtube', 'claude', 'chatgpt', 'edited', 'bearbeitet',
])

/** The title without the names of the app and the site at its end. */
export function subjectOf(session: Session): string | null {
  let text = session.title
  if (!text) return null
  const own = new Set([
    session.app.toLowerCase(), placeLabel(session).toLowerCase(), session.site ?? '',
    session.site?.split('.').at(-2) ?? '',
  ])
  for (;;) {
    const tail = TAIL.exec(text)
    const name = tail?.[1]?.trim().toLowerCase()
    if (!tail || !name || !(own.has(name) || PRODUCTS.has(name))) break
    text = text.slice(0, tail.index).trim()
  }
  return text && !own.has(text.toLowerCase()) && !PRODUCTS.has(text.toLowerCase()) ? text : null
}

const COMMON = new Set(`about account admin analytics application array article campaigns chat
  create dashboard default document documents download draft edit editor email file files folder from
  google green home inbox index login main manager message messages microsoft new notes online order orders
  overview page pages post posts preview product products profile project projects report reports
  results search settings sheet sign start tab table tasks team test the this title today untitled
  update upload version video view website welcome window with workspace your have here what when
  over auf aus bei das dein deine der die ein eine für ihre mit neu neue nicht oder und von zum zur
  seite startseite suche einstellungen anmelden übersicht dokument datei`.split(/\s+/))

/** Words that can tell one project from another. */
export function projectWords(session: Session): string[] {
  const own = `${session.app} ${placeLabel(session)} ${session.site ?? ''}`.toLowerCase()
  const words = (subjectOf(session) ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return [...new Set(words)].filter((word) =>
    word.length >= 4 && /\p{L}/u.test(word) && !COMMON.has(word) && !own.includes(word))
}
