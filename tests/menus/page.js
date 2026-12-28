/* global window, document, setTimeout, devicePixelRatio */
// Draws one made-up menu. Runs inside the test page. `one` is a case of set.mjs.
window.build = (one) => {
  const { look = 'plain', label, options, value, labelAt = 'above', dark, icon, multi, search, slow, scroll, portal, date, canvas, hover, native, press = 'click', lang = 'en' } = one
  document.documentElement.lang = lang
  document.body.className = dark ? 'dark' : ''
  const main = document.querySelector('main')
  const aria = look === 'aria'
  const el = (tag, text, more = {}) => { const node = document.createElement(tag); if (text) node.textContent = text; for (const [key, to] of Object.entries(more)) if (to !== undefined && to !== false) node.setAttribute(key, to === true ? '' : to); return node }
  const row = el('div', '', { class: `field ${labelAt}` })
  main.append(row)
  if (native) {
    const select = el('select', '', { id: 'open' })
    for (const each of options) select.append(el('option', each))
    select.value = value
    const caption = el(label ? 'label' : 'span', label ?? one.nearby, label ? { for: 'open' } : {})
    row.append(caption, select)
    return
  }
  if (canvas) return drawCanvas(row, one)
  if (label) row.append(el('div', label, { id: 'caption', class: 'caption' }))
  const opener = search ? el('input', '', { id: 'open', class: 'box', role: aria ? 'combobox' : undefined, 'aria-labelledby': 'caption', 'aria-expanded': aria ? 'false' : undefined, 'aria-autocomplete': 'list', placeholder: value })
    : el('div', icon ? '' : value, { id: 'open', class: icon ? 'icon' : 'box', tabindex: aria ? '0' : undefined, role: aria ? (one.menu ? 'button' : 'combobox') : undefined, 'aria-haspopup': aria ? (one.menu ? 'menu' : 'listbox') : undefined, 'aria-expanded': aria ? 'false' : undefined, 'aria-labelledby': aria && label && !one.menu ? 'caption' : undefined })
  if (icon) opener.innerHTML = '<svg width="18" height="18"><circle cx="9" cy="3" r="2"/><circle cx="9" cy="9" r="2"/><circle cx="9" cy="15" r="2"/></svg>'
  row.append(opener)
  let list = null
  let chosen = multi ? [...one.ticked] : [value]
  const close = () => { list?.remove(); list = null; if (aria) opener.setAttribute('aria-expanded', 'false') }
  const show = (text) => { if (search) opener.value = text; else if (!icon) opener.textContent = text }
  const pick = (text) => { if (one.keeps !== true) show(text); close() }
  const item = (text, into) => {
    const on = chosen.includes(text)
    const node = el('div', '', { class: 'option', role: aria ? (one.menu ? 'menuitem' : 'option') : undefined, 'data-option': text, 'aria-selected': aria && !one.menu ? String(on) : undefined, 'aria-checked': aria && multi ? String(on) : undefined, id: `o${options.indexOf(text)}` })
    node.append(el('span', `${multi ? (on ? '☑ ' : '☐ ') : ''}${text}`))
    node.addEventListener(press, (event) => {
      event.stopPropagation()
      if (one.nested?.[text]) { openPart(node, one.nested[text]); return }
      if (!multi) return pick(text)
      chosen = chosen.includes(text) ? chosen.filter((each) => each !== text) : [...chosen, text]
      node.firstChild.textContent = `${chosen.includes(text) ? '☑ ' : '☐ '}${text}`
      if (aria) { node.setAttribute('aria-selected', String(chosen.includes(text))); node.setAttribute('aria-checked', String(chosen.includes(text))) }
    })
    into.append(node)
  }
  const openPart = (node, texts) => {
    document.querySelector('.part')?.remove()
    const part = el('div', '', { class: 'menu part', role: aria ? 'menu' : undefined })
    const box = node.getBoundingClientRect()
    part.style.cssText = `left:${box.right + 2}px;top:${box.top}px;position:fixed`
    for (const text of texts) item(text, part)
    list.append(part)
  }
  const fill = (filter = '') => {
    list.replaceChildren()
    for (const text of options.filter((each) => each.toLowerCase().includes(filter.toLowerCase()))) item(text, list)
    if (multi) { const done = el('div', one.apply, { class: 'apply', 'data-option': one.apply, role: aria ? 'button' : undefined }); done.addEventListener('click', (event) => { event.stopPropagation(); pick(chosen.join(', ')) }); list.append(done) }
  }
  const open = () => {
    if (list) return
    list = el('div', '', { class: `menu${scroll ? ' scroll' : ''}${date ? ' date' : ''}`, role: aria ? (one.menu ? 'menu' : 'listbox') : undefined, 'aria-multiselectable': aria && multi ? 'true' : undefined })
    const box = opener.getBoundingClientRect()
    list.style.cssText = `position:fixed;left:${box.left}px;top:${box.bottom + 4}px`
    ;(portal ? document.body : row).append(list)
    if (aria) opener.setAttribute('aria-expanded', 'true')
    if (slow) { list.append(el('div', one.loading ?? 'Loading…', { class: 'option' })); setTimeout(() => list && fill(), slow) } else fill()
    if (scroll) list.scrollTop = scroll
  }
  opener.addEventListener(hover ? 'mouseenter' : 'click', open)
  if (search) opener.addEventListener('input', () => { open(); fill(opener.value) })
  let at = -1
  opener.addEventListener('keydown', (event) => {
    if (search && event.key.length === 1) return
    if (event.key === 'ArrowDown') { event.preventDefault(); open(); at = Math.min(options.length - 1, at + 1); for (const [i, node] of [...list.children].entries()) node.classList.toggle('at', i === at); opener.setAttribute('aria-activedescendant', `o${at}`) }
    if (event.key === 'Enter' && list && at >= 0) pick(options[at])
    if (event.key === 'Escape') close()
  })
  document.addEventListener('click', (event) => { if (list && !list.contains(event.target) && !opener.contains(event.target)) close() })
}

function drawCanvas(row, one) {
  const { label, options, value, dark } = one
  const canvas = document.createElement('canvas')
  const [w, h, scale] = [420, 330, devicePixelRatio]
  canvas.id = 'open'
  canvas.width = w * scale; canvas.height = h * scale; canvas.style.cssText = `width:${w}px;height:${h}px;display:block`
  row.append(canvas)
  const pen = canvas.getContext('2d')
  let [now, isOpen] = [value, false]
  const paint = () => {
    pen.setTransform(scale, 0, 0, scale, 0, 0)
    pen.fillStyle = dark ? '#1f2328' : '#fff'; pen.fillRect(0, 0, w, h)
    const ink = dark ? '#eee' : '#222'
    pen.font = '15px system-ui'; pen.fillStyle = ink; pen.fillText(label, 4, 18)
    pen.strokeStyle = '#8a94a0'; pen.strokeRect(4, 28, 260, 34); pen.fillText(now, 14, 50); pen.fillText('▾', 244, 50)
    if (!isOpen) return
    pen.fillStyle = dark ? '#2b3138' : '#f6f8fa'; pen.fillRect(4, 66, 260, options.length * 34); pen.strokeRect(4, 66, 260, options.length * 34)
    pen.fillStyle = ink
    options.forEach((text, i) => pen.fillText(text, 14, 66 + i * 34 + 22))
  }
  canvas.addEventListener('click', ({ offsetX: x, offsetY: y }) => {
    const i = Math.floor((y - 66) / 34)
    if (isOpen && x < 264 && i >= 0 && i < options.length) { now = options[i]; isOpen = false } else isOpen = !isOpen && x < 264 && y > 28 && y < 62
    paint()
  })
  paint()
}
