// Made-up menus with known answers. `last` ones are not run while the capture is being tuned.
// does: what the person does. A name is an option on the page, a pair is a point inside the canvas.
// truth: one entry for each step that an SOP should have. from: null if there is none to see.
interface Truth { control: string | null; from: string | null; to: string[]; apply?: string; via?: string }
const RANGE = ['Today', 'Last 7 days', 'Last 30 days', 'Last month', 'This year']
const choose = (control: string | null, from: string | null, to: string | string[], more: Partial<Truth> = {}): Truth => ({ control, from, to: [to].flat(), ...more })
export const CASES = [
  { id: 'native select', native: true, label: 'Date range', options: RANGE, value: 'Last 7 days', does: ['open', 'Last month'], truth: [choose('Date range', 'Last 7 days', 'Last month')] },
  { id: 'native select without label', native: true, nearby: 'Currency', options: ['EUR', 'USD', 'CHF'], value: 'EUR', does: ['open', 'USD'], truth: [choose('Currency', 'EUR', 'USD')] },
  { id: 'aria listbox', look: 'aria', label: 'Status', options: ['Active', 'Paused', 'Removed'], value: 'Active', does: ['open', 'Paused'], truth: [choose('Status', 'Active', 'Paused')] },
  { id: 'aria menu button', look: 'aria', menu: true, keeps: true, options: ['Rename', 'Duplicate', 'Move'], value: 'More actions', does: ['open', 'Duplicate'], truth: [choose('More actions', null, 'Duplicate')] },
  { id: 'plain, label above', label: 'Date range', options: RANGE, value: 'Last 7 days', does: ['open', 'Last month'], truth: [choose('Date range', 'Last 7 days', 'Last month')] },
  { id: 'plain, label left', labelAt: 'left', label: 'Sort by', options: ['Name', 'Cost', 'Clicks'], value: 'Name', does: ['open', 'Cost'], truth: [choose('Sort by', 'Name', 'Cost')] },
  { id: 'canvas', canvas: true, label: 'Time zone', options: ['Berlin', 'London', 'New York'], value: 'Berlin', does: [[100, 45], [60, 116]], truth: [choose('Time zone', 'Berlin', 'London')] },
  { id: 'icon only', icon: true, keeps: true, options: ['Rename', 'Duplicate', 'Move'], value: '', does: ['open', 'Move'], truth: [choose(null, null, 'Move')] },
  { id: 'multi aria', look: 'aria', label: 'Countries', multi: true, ticked: ['Germany'], apply: 'Apply', options: ['Germany', 'France', 'Italy', 'Spain'], value: 'Germany', does: ['open', 'France', 'Spain', 'Apply'], truth: [choose('Countries', 'Germany', ['France', 'Spain'], { apply: 'Apply' })] },
  { id: 'multi plain', label: 'Columns', multi: true, ticked: ['Clicks'], apply: 'Apply', options: ['Clicks', 'Cost', 'Sales'], value: 'Clicks', does: ['open', 'Cost', 'Sales', 'Apply'], truth: [choose('Columns', 'Clicks', ['Cost', 'Sales'], { apply: 'Apply' })] },
  { id: 'date picker', look: 'aria', date: true, label: 'Start date', options: Array.from({ length: 28 }, (_, i) => String(i + 1)), value: '3', does: ['open', '17'], truth: [choose('Start date', '3', '17')] },
  { id: 'nested aria', look: 'aria', menu: true, keeps: true, options: ['Share', 'Export as'], nested: { 'Export as': ['CSV', 'Excel'] }, value: 'File', does: ['open', 'Export as', 'CSV'], truth: [choose('File', null, 'CSV', { via: 'Export as' })] },
  { id: 'searchable', look: 'aria', search: true, label: 'Customer group', options: ['Retail', 'Wholesale', 'Press'], value: '', does: ['open', { type: 'whol' }, 'Wholesale'], truth: [choose('Customer group', null, 'Wholesale')], never: 'whol' },
  { id: 'slow plain list', label: 'Account', slow: 900, options: ['North', 'South', 'West'], value: 'North', does: ['open', { wait: 1100 }, 'South'], truth: [choose('Account', 'North', 'South')] },
  { id: 'in a frame', frame: true, look: 'aria', label: 'Status', options: ['Active', 'Paused'], value: 'Active', does: ['open', 'Paused'], truth: [choose('Status', 'Active', 'Paused')] },
  { id: 'German', lang: 'de', label: 'Zeitraum', options: ['Heute', 'Letzte 7 Tage', 'Letzter Monat', 'Für immer'], value: 'Letzte 7 Tage', does: ['open', 'Letzter Monat'], truth: [choose('Zeitraum', 'Letzte 7 Tage', 'Letzter Monat')] },
  { id: 'dark', dark: true, label: 'Budget', options: ['Daily', 'Weekly', 'Monthly'], value: 'Daily', does: ['open', 'Monthly'], truth: [choose('Budget', 'Daily', 'Monthly')] },
  { id: 'scrolled', look: 'aria', scroll: 300, label: 'Hour', options: Array.from({ length: 24 }, (_, i) => `${i}:00`), value: '0:00', does: ['open', '10:00'], truth: [choose('Hour', '0:00', '10:00')] },
  { id: 'keyboard', look: 'aria', label: 'Status', options: ['Active', 'Paused', 'Removed'], value: 'Active', does: ['open', { key: 'ArrowDown' }, { key: 'ArrowDown' }, { key: 'Enter' }], truth: [choose('Status', 'Active', 'Paused')] },
  { id: 'closed without choice', label: 'Date range', options: RANGE, value: 'Last 7 days', does: ['open', 'away'], truth: [] },
  { id: 'hover menu', hover: true, label: 'View', options: ['Table', 'Chart', 'Map'], value: 'Table', does: [{ hover: 'open' }, 'Chart'], truth: [choose('View', 'Table', 'Chart')] },
  { last: true, id: 'German, dark, plain', lang: 'de', dark: true, label: 'Währung', options: ['Euro', 'Schweizer Franken', 'Pfund'], value: 'Euro', does: ['open', 'Schweizer Franken'], truth: [choose('Währung', 'Euro', 'Schweizer Franken')] },
  { last: true, id: 'dark canvas', canvas: true, dark: true, label: 'Warehouse', options: ['Leipzig', 'Hamburg', 'Munich'], value: 'Leipzig', does: [[100, 45], [60, 150]], truth: [choose('Warehouse', 'Leipzig', 'Munich')] },
  { last: true, id: 'icon only, aria menu', look: 'aria', menu: true, icon: true, keeps: true, options: ['Pin', 'Hide', 'Archive'], value: '', does: ['open', 'Hide'], truth: [choose(null, null, 'Hide')] },
  { last: true, id: 'frame, plain', frame: true, label: 'Channel', options: ['Search', 'Video', 'Shopping'], value: 'Search', does: ['open', 'Shopping'], truth: [choose('Channel', 'Search', 'Shopping')] },
  { last: true, id: 'far away in the page, closes on press', portal: true, press: 'mousedown', label: 'Owner team', options: ['Sales', 'Support', 'Studio'], value: 'Sales', does: ['open', 'Studio'], truth: [choose('Owner team', 'Sales', 'Studio')] },
  { last: true, id: 'multi plain, German', lang: 'de', label: 'Länder', multi: true, ticked: ['Österreich'], apply: 'Übernehmen', options: ['Österreich', 'Dänemark', 'Polen'], value: 'Österreich', does: ['open', 'Dänemark', 'Übernehmen'], truth: [choose('Länder', 'Österreich', ['Dänemark'], { apply: 'Übernehmen' })] },
  { last: true, id: 'nested plain', keeps: true, options: ['Copy', 'Send to'], nested: { 'Send to': ['Printer', 'Archive'] }, value: 'Actions', does: ['open', 'Send to', 'Archive'], truth: [choose('Actions', null, 'Archive', { via: 'Send to' })] },
  { last: true, id: 'two alike, label left', labelAt: 'left', twin: true, label: 'Second range', options: RANGE, value: 'Today', does: ['open', 'This year'], truth: [choose('Second range', 'Today', 'This year')] },
  // Written after the fix for the ticked value and run once, without tuning afterwards.
  { last: true, id: 'multi plain, label left', labelAt: 'left', label: 'Channels', multi: true, ticked: ['Email', 'Post'], apply: 'Done', options: ['Email', 'Post', 'Phone', 'Chat'], value: 'Email, Post', does: ['open', 'Chat', 'Done'], truth: [choose('Channels', 'Email, Post', 'Chat', { apply: 'Done' })] },
  { last: true, id: 'multi aria, German', lang: 'de', look: 'aria', label: 'Wochentage', multi: true, ticked: ['Montag'], apply: 'Fertig', options: ['Montag', 'Mittwoch', 'Samstag'], value: 'Montag', does: ['open', 'Mittwoch', 'Samstag', 'Fertig'], truth: [choose('Wochentage', 'Montag', ['Mittwoch', 'Samstag'], { apply: 'Fertig' })] },
  { last: true, id: 'multi plain, dark, no label', dark: true, multi: true, ticked: ['Red'], apply: 'Apply', options: ['Red', 'Green', 'Blue'], value: 'Red', does: ['open', 'Blue', 'Apply'], truth: [choose(null, 'Red', 'Blue', { apply: 'Apply' })] },
  { last: true, id: 'plain, no label', options: ['Newest first', 'Oldest first', 'By size'], value: 'Newest first', does: ['open', 'By size'], truth: [choose(null, 'Newest first', 'By size')] },
  { last: true, id: 'plain, German, frame', lang: 'de', frame: true, label: 'Lieferart', options: ['Standard', 'Express', 'Abholung'], value: 'Standard', does: ['open', 'Abholung'], truth: [choose('Lieferart', 'Standard', 'Abholung')] },
  { last: true, id: 'aria, slow, far away', look: 'aria', slow: 500, portal: true, label: 'Tax class', options: ['Reduced', 'Full', 'None'], value: 'Full', does: ['open', { wait: 700 }, 'None'], truth: [choose('Tax class', 'Full', 'None')] },
]
