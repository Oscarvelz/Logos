// 1.4.313 — the browser-share shape (Oscar): a browser shares a
// page's TITLE with its LINK, the intake joins them, and the old
// judgment (a link counts only when it stands alone) read the
// pair aloud as prose instead of converting the page, the way a
// pasted link is converted. linkInShare is the extraction, and
// its fences are the point: a real text carrying a link, shared
// to be read, must stay text.
const { isJustUrl, linkInShare } = await import('../src/lib/webtext.ts')

let pass = 0, fail = 0
const check = (name: string, ok: boolean, extra = '') => { if (ok) { pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name, extra) } }

const URL1 = 'https://example.com/la-nota-del-dia'
const TITLE = 'La nota del día, contada con calma'

// The browser share, as consumeShareTarget combines it.
check('title + link is a link share', linkInShare(`${TITLE}\n\n${URL1}`) === URL1)
check('link first, title after is a link share', linkInShare(`${URL1}\n\n${TITLE}`) === URL1)
check('the bare link still reads as just a link', isJustUrl(URL1) && linkInShare(URL1) === URL1)
check('a trailing period on the link is shed', linkInShare(`${TITLE}\n\n${URL1}.`) === URL1)

// The fences: real texts stay text.
const para = 'Esta mañana salí a caminar por el barrio y me encontré con una nota pegada en la puerta de la tienda. Decía que el horario cambia la semana que viene y que cerraban temprano los viernes. Me quedé leyéndola un rato porque la letra era bonita y el papel ya estaba amarillo del sol. Al final de la nota había un enlace para quien quisiera leer el aviso completo en la página del ayuntamiento.'
check('a paragraph carrying a link stays text', linkInShare(`${para}\n\n${URL1}`) === null)
const twoLines = 'Primera línea de un texto compartido para ser leído.\nSegunda línea del mismo texto, también para ser leída.'
check('two prose lines around a link stay text', linkInShare(`${twoLines}\n\n${URL1}`) === null)
check('two links are not the share shape', linkInShare(`${TITLE}\n\n${URL1}\nhttps://example.com/otra`) === null)
check('no link at all stays text', linkInShare('Un texto cualquiera sin enlace, para ser leído en voz alta.') === null)
check('a bare domain without scheme is not extracted', linkInShare(`${TITLE}\n\nexample.com/nota`) === null)

console.log(fail ? `SHARE313: ${fail} FAILURES (${pass} passed)` : `SHARE313: ALL ${pass} PASS`)
process.exit(fail ? 1 : 0)
