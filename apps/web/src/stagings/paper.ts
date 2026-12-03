import type { Cast, Frame, StagingFactory } from './staging'

import { backdropAspect, Envelope, frameSet, Spring, Sprite } from './staging'

import './paper.css'

/*
 * 纸上剧场: a paper toy theatre seen through the arch. Back to front: the
 * set's picture; paper wings and swags; the performers, white-edged stickers
 * that pop up off the floor when the show starts, and may stand in front of
 * the wings as in a real toy theatre; the facade, with a scalloped opening,
 * marquee bulbs and a crest; and a string of bunting. The layers drift apart
 * with the pointer, so they read as layered card. The paper takes its
 * colours from the set's curtains (see `paper.css`).
 */

const copy = {
	en: { tonight: 'Tonight' },
	zh: { tonight: '今晚上演' },
}

const svgNS = 'http://www.w3.org/2000/svg'

type Point = [number, number]

/** How far each layer drifts with the pointer, as a multiple of the drift unit; the set goes the other way. */
const depth = { bunting: 1, cast: -0.12, front: 0.6, set: -0.5, wings: -0.28 }

/** The part of the set the opening shows: all of the stage's width where there is room, and its floor always. */
const focus = { u: [0.07, 0.93], v: [0.04, 1] }

/** How long after the last note the curtain is surely down, so the stickers can lie flat for an encore. */
const curtainDownAfter = 3.6

interface Actor {
	cast: Cast
	el: HTMLElement
	glow: Envelope
	lastNote: number
	pool: HTMLElement
	poolLevel: number
	sprite: Sprite
}

/** The paper's shape for an arch `W` × `H` pixels: its opening, and the unit everything small is drawn in. */
function measure(W: number, H: number) {
	const s = Math.min(W, H * 1.25) / 1000
	const left = 68 * s
	const right = W - left
	// The top of the opening, and where its arch meets the straight sides.
	const top = Math.max(H * 0.145, 100 * s)
	const ry = Math.min(H * 0.17, 125 * s)
	return { bottom: H - 80 * s, cx: W / 2, H, left, right, rx: (right - left) / 2, ry, s, shoulder: top + ry, top, W }
}

type Shape = ReturnType<typeof measure>

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: Element) {
	const element = document.createElement(tag)
	element.className = className
	parent?.append(element)
	return element
}

function vector<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, number | string>, parent?: Element) {
	const element = document.createElementNS(svgNS, tag)
	for (const [key, value] of Object.entries(attributes)) {
		element.setAttribute(key, typeof value === 'number' ? String(Math.round(value * 10) / 10) : value)
	}
	parent?.append(element)
	return element
}

/** The upper half of an ellipse, left end to right end, from `from` to `to` of the way along, as a fine polyline. */
function archLine(cx: number, cy: number, rx: number, ry: number, from = 0, to = 1): Point[] {
	const points: Point[] = []
	for (let i = 0; i <= 120; i += 1) {
		const angle = Math.PI * (1 - from - (to - from) * i / 120)
		points.push([cx + rx * Math.cos(angle), cy - ry * Math.sin(angle)])
	}
	return points
}

function lengthOf(points: Point[]) {
	let total = 0
	for (let i = 1; i < points.length; i += 1) {
		total += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1])
	}
	return total
}

/** `count + 1` points spaced evenly along a polyline, both ends included. */
function resample(points: Point[], count: number): Point[] {
	const total = lengthOf(points)
	const out: Point[] = []
	let index = 1
	let walked = 0
	for (let k = 0; k <= count; k += 1) {
		const target = (k / count) * total
		let a = points[index - 1]!
		let b = points[index]!
		let span = Math.hypot(b[0] - a[0], b[1] - a[1])
		while (walked + span < target - 1e-6 && index < points.length - 1) {
			walked += span
			index += 1
			a = b
			b = points[index]!
			span = Math.hypot(b[0] - a[0], b[1] - a[1])
		}
		const f = span > 0 ? Math.min(1, (target - walked) / span) : 0
		out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])
	}
	return out
}

/** A segment's midpoint and the normal pointing into the opening, for a path running left to right over the top. */
function inward(a: Point, b: Point) {
	const dx = b[0] - a[0]
	const dy = b[1] - a[1]
	const length = Math.hypot(dx, dy) || 1
	return { mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, nx: -dy / length, ny: dx / length }
}

function star(x: number, y: number, r: number) {
	const k = r * 0.28
	return `M${x} ${y - r}C${x + k * 0.4} ${y - k} ${x + k} ${y - k * 0.4} ${x + r} ${y}C${x + k} ${y + k * 0.4} ${x + k * 0.4} ${y + k} ${x} ${y + r}C${x - k * 0.4} ${y + k} ${x - k} ${y + k * 0.4} ${x - r} ${y}C${x - k} ${y - k * 0.4} ${x - k * 0.4} ${y - k} ${x} ${y - r}Z`
}

/** The opening's outline: straight sides, and a scalloped arch over the top. */
function openingPath(shape: Shape) {
	const { bottom, cx, left, right, rx, ry, s, shoulder } = shape
	const line = archLine(cx, shoulder, rx, ry)
	const count = Math.max(16, Math.round(lengthOf(line) / Math.max(30 * s, 13)))
	const points = resample(line, count)
	const depth = Math.max(18 * s, 8)
	let d = `M${left} ${bottom}L${left} ${shoulder}`
	for (let i = 1; i < points.length; i += 1) {
		const { mx, my, nx, ny } = inward(points[i - 1]!, points[i]!)
		d += `Q${(mx + nx * depth).toFixed(1)} ${(my + ny * depth).toFixed(1)} ${points[i]![0].toFixed(1)} ${points[i]![1].toFixed(1)}`
	}
	return `${d}L${right} ${bottom}Z`
}

/** A frame line `offset` outside the opening, closed along the bottom. */
function framePath(shape: Shape, offset: number) {
	const { bottom, left, right, rx, ry, shoulder } = shape
	return `M${left - offset} ${bottom + offset}L${left - offset} ${shoulder}A${rx + offset} ${ry + offset} 0 0 1 ${right + offset} ${shoulder}L${right + offset} ${bottom + offset}Z`
}

function crestOf(shape: Shape) {
	const { cx, s, top, W } = shape
	return { cx, cy: top * 0.53, rx: Math.max(150 * s, W * 0.18), ry: top * 0.4 }
}

function drawFacade(svg: SVGSVGElement, shape: Shape) {
	const { bottom, cx, H, s, W } = shape
	const margin = 60 * s + 30
	svg.replaceChildren()
	const defs = vector('defs', {}, svg)
	defs.innerHTML = `
		<filter id="paper-grain" x="0" y="0" width="100%" height="100%">
			<feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="4" stitchTiles="stitch" />
			<feColorMatrix values="0 0 0 0 0.2  0 0 0 0 0.06  0 0 0 0 0.12  0 0 0 0.24 0" />
			<feComposite in2="SourceGraphic" operator="in" />
		</filter>`

	const sheet = `M${-margin} ${-margin}H${W + margin}V${H + margin}H${-margin}Z${openingPath(shape)}`
	// A deeper sheet behind, showing under the scallops, so the facade reads as card with a thickness.
	vector('path', { 'class': 'pp-back', 'd': sheet, 'fill-rule': 'evenodd', 'transform': `translate(${1.5 * s} ${6 * s})` }, svg)
	vector('path', { 'class': 'pp-face', 'd': sheet, 'fill-rule': 'evenodd' }, svg)
	vector('path', { 'd': sheet, 'fill-rule': 'evenodd', 'filter': 'url(#paper-grain)' }, svg)

	// Gilt hairlines inside and outside the bulbs.
	vector('path', { class: 'pp-gilt', d: framePath(shape, 9 * s), style: `stroke-width:${Math.max(2.4 * s, 1.2)}` }, svg)
	vector('path', { class: 'pp-gilt pp-thin', d: framePath(shape, 40 * s), style: `stroke-width:${Math.max(1.2 * s, 0.8)}` }, svg)

	// The plinth: a deeper strip along the bottom, and a little gilt garland on the apron above it.
	const plinth = H - 24 * s
	vector('path', { class: 'pp-deep', d: `M${-margin} ${plinth}H${W + margin}V${H + margin}H${-margin}Z` }, svg)
	vector('path', { class: 'pp-gilt', d: `M${-margin} ${plinth}H${W + margin}`, style: `stroke-width:${Math.max(2 * s, 1)}` }, svg)
	const apron = (bottom + 9 * s + plinth) / 2
	vector('path', { class: 'pp-gold', d: star(cx, apron, 11 * s) }, svg)
	for (const side of [-1, 1]) {
		for (const [i, x] of [26, 48, 70].entries()) {
			vector('circle', { class: 'pp-gold', cx: cx + side * x * s, cy: apron, r: (3.2 - i * 0.6) * s }, svg)
		}
	}

	// The crest at the top, where the title goes.
	const crest = crestOf(shape)
	vector('ellipse', { class: 'pp-cream pp-crest-card', cx: crest.cx, cy: crest.cy, rx: crest.rx, ry: crest.ry }, svg)
	vector('ellipse', { class: 'pp-gilt', cx: crest.cx, cy: crest.cy, rx: crest.rx, ry: crest.ry, style: `stroke-width:${Math.max(2.4 * s, 1.2)}` }, svg)
	vector('ellipse', {
		class: 'pp-dots',
		cx: crest.cx,
		cy: crest.cy,
		rx: crest.rx - Math.max(10 * s, 4),
		ry: crest.ry - Math.max(10 * s, 4),
		style: `stroke-width:${Math.max(3 * s, 1.6)};stroke-dasharray:0.1 ${Math.max(9 * s, 4.5)}`,
	}, svg)
	vector('path', { class: 'pp-gold', d: star(crest.cx, crest.cy - crest.ry - 2 * s, Math.max(13 * s, 6)) }, svg)
	for (const side of [-1, 1]) {
		vector('path', { class: 'pp-gold', d: star(crest.cx + side * (crest.rx + 24 * s), crest.cy + crest.ry * 0.35, Math.max(7 * s, 3.5)) }, svg)
	}
}

/** The marquee bulbs, in their own layer so their chase never repaints the paper. */
function drawBulbs(svg: SVGSVGElement, shape: Shape) {
	const { bottom, cx, left, right, rx, ry, s, shoulder } = shape
	svg.replaceChildren()
	const out = 24.5 * s
	const line: Point[] = [[left - out, bottom + 2 * s], ...archLine(cx, shoulder, rx + out, ry + out), [right + out, bottom + 2 * s]]
	const spacing = Math.max(27 * s, 12)
	const points = resample(line, Math.round(lengthOf(line) / spacing))
	const radius = Math.max(5 * s, 2.2)
	// None under the crest, which hangs over the row.
	const crest = crestOf(shape)
	const clear = radius * 2.2
	for (const [i, [x, y]] of points.entries()) {
		if (((x - crest.cx) / (crest.rx + clear)) ** 2 + ((y - crest.cy) / (crest.ry + clear)) ** 2 < 1) {
			continue
		}
		vector('circle', { class: 'pp-bulb', cx: x, cy: y, r: radius, style: `--i:${i}` }, svg)
	}
}

/** Side drapes gathered by gilt tie-backs, and swags hung along the top of the opening. */
function drawWings(svg: SVGSVGElement, shape: Shape) {
	const { bottom, cx, left, right, rx, ry, s, shoulder } = shape
	svg.replaceChildren()
	const ow = right - left
	const span = bottom - shoulder
	const X = (f: number) => left + f * ow
	const Y = (g: number) => shoulder + g * span
	const drape = `M${X(-0.04)} ${Y(-0.6)}L${X(0.15)} ${Y(-0.6)}C${X(0.135)} ${Y(-0.15)} ${X(0.09)} ${Y(0.28)} ${X(0.062)} ${Y(0.47)}C${X(0.082)} ${Y(0.62)} ${X(0.07)} ${Y(0.85)} ${X(0.058)} ${Y(1)}L${X(-0.04)} ${Y(1.05)}Z`
	const folds = `M${X(0.03)} ${Y(-0.5)}C${X(0.028)} ${Y(-0.1)} ${X(0.034)} ${Y(0.25)} ${X(0.045)} ${Y(0.46)}M${X(0.075)} ${Y(-0.5)}C${X(0.07)} ${Y(-0.1)} ${X(0.066)} ${Y(0.25)} ${X(0.058)} ${Y(0.45)}M${X(0.045)} ${Y(0.52)}C${X(0.043)} ${Y(0.7)} ${X(0.036)} ${Y(0.86)} ${X(0.03)} ${Y(1)}`
	const tie = { x: X(0.062), y: Y(0.48) }
	for (const mirror of [false, true]) {
		const g = vector('g', mirror ? { transform: `translate(${2 * cx} 0) scale(-1 1)` } : {}, svg)
		vector('path', { class: 'pp-drape', d: drape }, g)
		vector('path', { class: 'pp-drape-fold', d: folds, style: `stroke-width:${Math.max(2.2 * s, 1)}` }, g)
		vector('path', { class: 'pp-gilt', d: `M${tie.x} ${tie.y + 6 * s}L${tie.x + 5 * s} ${tie.y + 30 * s}M${tie.x} ${tie.y + 6 * s}L${tie.x - 5 * s} ${tie.y + 32 * s}`, style: `stroke-width:${Math.max(2.2 * s, 1)}` }, g)
		vector('ellipse', { class: 'pp-gold', cx: tie.x, cy: tie.y, rx: Math.max(14 * s, 5), ry: Math.max(7.5 * s, 3) }, g)
	}

	const count = 9
	const points = resample(archLine(cx, shoulder, rx - 4 * s, ry - 4 * s, 0.05, 0.95), count)
	const sag = 54 * s
	for (let i = 0; i < count; i += 1) {
		const [x0, y0] = points[i]!
		const [x1, y1] = points[i + 1]!
		const { mx, my, nx, ny } = inward(points[i]!, points[i + 1]!)
		const up = 70 * s
		vector('path', {
			class: i % 2 ? 'pp-swag pp-swag-alt' : 'pp-swag',
			d: `M${x0} ${y0}L${x0 - nx * up} ${y0 - ny * up}L${x1 - nx * up} ${y1 - ny * up}L${x1} ${y1}Q${mx + nx * sag} ${my + ny * sag} ${x0} ${y0}Z`,
		}, svg)
		vector('path', {
			class: 'pp-swag-fold',
			d: `M${x0 + (x1 - x0) * 0.12} ${y0 + (y1 - y0) * 0.12 + 5 * s}Q${mx + nx * sag * 0.62} ${my + ny * sag * 0.62} ${x1 - (x1 - x0) * 0.12} ${y1 - (y1 - y0) * 0.12 + 5 * s}`,
			style: `stroke-width:${Math.max(2 * s, 1)}`,
		}, svg)
	}
	for (const [x, y] of points) {
		vector('circle', { class: 'pp-gold', cx: x, cy: y + 2 * s, r: Math.max(5.5 * s, 2.2) }, svg)
	}
}

/** A string of paper flags across the top of the opening, in front of everything. */
function drawBunting(svg: SVGSVGElement, shape: Shape) {
	const { cx, left, right, ry, s, shoulder } = shape
	svg.replaceChildren()
	const ow = right - left
	const a: Point = [left + ow * 0.085, shoulder - ry * 0.72]
	const c: Point = [cx, shoulder + ry * 0.02]
	const b: Point = [right - ow * 0.085, a[1]]
	vector('path', { class: 'pp-string', d: `M${a[0]} ${a[1]}Q${c[0]} ${c[1]} ${b[0]} ${b[1]}`, style: `stroke-width:${Math.max(1.6 * s, 0.8)}` }, svg)
	const count = 13
	const half = Math.max(12 * s, 5)
	const drop = Math.max(30 * s, 12)
	const lift = Math.max(3 * s, 1.5)
	const colours = ['pp-flag-cream', 'pp-flag-gold', 'pp-flag-rose', 'pp-flag-blush']
	for (let i = 0; i < count; i += 1) {
		const t = (i + 0.5) / count
		const x = (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t ** 2 * b[0]
		const y = (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t ** 2 * b[1]
		const flag = vector('g', { class: 'pp-flag', style: `--i:${i}` }, svg)
		vector('path', { class: 'pp-flag-shadow', d: `M${x - half} ${y + lift}L${x + half} ${y + lift}L${x} ${y + drop + lift}Z` }, flag)
		vector('path', { class: colours[i % colours.length]!, d: `M${x - half} ${y}L${x + half} ${y}L${x} ${y + drop}Z` }, flag)
	}
	for (const [x, y] of [a, b]) {
		vector('circle', { class: 'pp-gold', cx: x, cy: y, r: Math.max(4.5 * s, 2) }, svg)
	}
}

/** How wide a title sets, in ems, roughly: Chinese characters are square, Latin letters about half that. */
function emsOf(text: string) {
	let ems = 0
	for (const char of text) {
		ems += /[\u2E80-\u9FFF\uFF00-\uFFEF]/.test(char) ? 1 : char === ' ' ? 0.28 : 0.56
	}
	return ems
}

export const paper: StagingFactory = (root, context) => {
	const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

	const scene = node('div', 'pp-scene', root)
	// The set and the cast each sit in a box over the opening, placed alike, with the wings between them.
	const setWindow = node('div', 'pp-window pp-set-window', scene)
	const set = node('div', 'pp-set', setWindow)
	const backdrop = node('img', 'pp-backdrop', set)
	backdrop.alt = ''
	backdrop.draggable = false
	backdrop.src = `/sets/${context.set}.webp`
	const layer = (className: string, parent: Element) => {
		const svg = document.createElementNS(svgNS, 'svg')
		svg.setAttribute('class', className)
		parent.append(svg)
		return svg
	}
	const wings = layer('pp-layer pp-wings', scene)
	const castWindow = node('div', 'pp-window pp-cast-window', scene)
	const troupe = node('div', 'pp-set', castWindow)
	node('div', 'pp-house', castWindow)
	const front = node('div', 'pp-front', scene)
	const facade = layer('pp-layer pp-facade', front)
	const bulbs = layer('pp-layer pp-bulbs', front)
	const crest = node('div', 'pp-crest', front)
	const kicker = node('span', 'pp-kicker', crest)
	kicker.textContent = copy[context.lang].tonight
	const title = node('span', 'pp-title', crest)
	title.textContent = context.title
	const titleEms = Math.max(3, emsOf(context.title))
	const bunting = layer('pp-layer pp-bunting', scene)

	// ---------- The cast ----------

	// Back row first, a beat apart, so the front row pops up last.
	const entrance = [...context.cast].sort((a, b) => a.v - b.v || a.u - b.u)
	const actors: Actor[] = context.cast.map((cast) => {
		const el = node('div', 'pp-actor', troupe)
		el.style.left = `${cast.u * 100}%`
		el.style.top = `${cast.v * 100}%`
		el.style.height = `${cast.height * 100}%`
		el.style.aspectRatio = String(cast.aspect)
		el.style.zIndex = String(Math.round(cast.v * 100))
		el.style.setProperty('--accent', cast.accent)
		// The page's curtain takes a second to part, slowly at first; the first pop comes as its middle opens.
		el.style.setProperty('--delay', `${entrance.indexOf(cast) * 120 + 520}ms`)
		const pool = node('span', 'pp-pool', el)
		// Nested so the bow, the pop-up and the sprite's own hop each have a transform of their own.
		const figure = node('div', 'pp-figure', node('div', 'pp-bow', el))
		const sprite = new Sprite(cast)
		figure.append(sprite.el)
		return { cast, el, glow: new Envelope(0, 9, 1.6), lastNote: -1, pool, poolLevel: -1, sprite }
	})

	/** Stands the stickers up: popping up one by one, or all at once where nobody is watching. */
	let standing = false
	const stand = (pop: boolean) => {
		standing = true
		for (const actor of actors) {
			actor.el.classList.remove('is-flat')
			actor.el.classList.add(pop && !reduced ? 'is-popping' : 'is-up')
		}
	}
	const lie = () => {
		standing = false
		for (const actor of actors) {
			actor.el.classList.remove('is-popping', 'is-up', 'is-bowing')
			actor.el.classList.add('is-flat')
		}
	}
	lie()

	/** Curtain call: one bow each, from one end of the line to the other, as on the lit stage. */
	const bow = () => {
		const byPosition = [...actors].sort((a, b) => a.cast.u - b.cast.u)
		for (const [index, actor] of byPosition.entries()) {
			actor.el.style.setProperty('--bow', `${350 + index * 110}ms`)
			actor.el.classList.add('is-bowing')
		}
	}

	let notes = 0
	const floatNote = (actor: Actor) => {
		if (notes >= 28) {
			return
		}
		notes += 1
		const { cast } = actor
		const glyph = node('span', 'pp-note', troupe)
		glyph.textContent = cast.index % 3 === 0 ? '♫' : '♪'
		// Off to one side of the head and just above it, so it rises clear of whoever stands behind.
		const width = cast.height * cast.aspect / backdropAspect
		const side = Math.random() < 0.5 ? -1 : 1
		glyph.style.left = `${(cast.u + side * width * (0.22 + Math.random() * 0.12)) * 100}%`
		glyph.style.top = `${(cast.v - cast.height * 1.02) * 100}%`
		glyph.style.setProperty('--accent', cast.accent)
		glyph.style.setProperty('--dx', `${(side * (0.3 + Math.random() * 1.1)).toFixed(2)}em`)
		glyph.style.setProperty('--turn', `${(side * (6 + Math.random() * 14)).toFixed(1)}deg`)
		glyph.addEventListener('animationend', () => {
			glyph.remove()
			notes -= 1
		}, { once: true })
	}

	// ---------- Sizes ----------

	let drift = 0
	let rect = { height: 1, left: 0, top: 0, width: 1 }
	const draw = (W: number, H: number) => {
		if (W < 2 || H < 2) {
			return
		}
		const shape = measure(W, H)
		drawWings(wings, shape)
		drawFacade(facade, shape)
		drawBulbs(bulbs, shape)
		drawBunting(bunting, shape)
		const { bottom, left, right, s, top } = shape
		// The boxes reach past the opening, so the set never shows an edge as it drifts.
		const spare = 16 * s + 6
		for (const box of [setWindow, castWindow]) {
			Object.assign(box.style, {
				height: `${bottom - top + spare * 2}px`,
				left: `${left - spare}px`,
				top: `${top - spare}px`,
				width: `${right - left + spare * 2}px`,
			})
		}
		const box = crestOf(shape)
		const size = Math.min(box.ry * 0.66, (box.rx * 1.45) / titleEms)
		Object.assign(crest.style, {
			fontSize: `${size.toFixed(1)}px`,
			height: `${box.ry * 2}px`,
			left: `${box.cx - box.rx * 0.8}px`,
			top: `${box.cy - box.ry}px`,
			width: `${box.rx * 1.6}px`,
		})
		crest.classList.toggle('is-small', box.ry < 30)
		kicker.style.fontSize = `${Math.max(box.ry * 0.19, 7).toFixed(1)}px`
		drift = reduced ? 0 : 13 * s
		rect = root.getBoundingClientRect()
	}
	const observer = new ResizeObserver(([entry]) => {
		if (entry) {
			draw(entry.contentRect.width, entry.contentRect.height)
		}
	})
	observer.observe(root)
	const stopFraming = [frameSet(setWindow, set, focus), frameSet(castWindow, troupe, focus)]

	// ---------- The pointer ----------

	const pointer = { at: -Infinity, x: 0, y: 0 }
	const onPointer = (event: PointerEvent) => {
		if (event.pointerType !== 'mouse') {
			return
		}
		pointer.x = Math.max(-1, Math.min(1, (event.clientX - rect.left - rect.width / 2) / (rect.width * 0.75)))
		pointer.y = Math.max(-1, Math.min(1, (event.clientY - rect.top - rect.height / 2) / (rect.height * 0.75)))
		pointer.at = performance.now()
	}
	// Where the arch is, read only when it may have moved, never per frame.
	const onMoved = () => {
		rect = root.getBoundingClientRect()
	}
	window.addEventListener('pointermove', onPointer, { passive: true })
	window.addEventListener('scroll', onMoved, { passive: true })
	window.addEventListener('resize', onMoved)

	const tiltX = new Spring(0, 40, 11)
	const tiltY = new Spring(0, 40, 11)
	const shift = (element: Element & ElementCSSInlineStyle, amount: number, x: number, y: number) => {
		element.style.transform = `translate3d(${(-x * amount * drift).toFixed(2)}px, ${(-y * amount * drift * 0.6).toFixed(2)}px, 0)`
	}

	// ---------- Frames ----------

	let clock = 0
	let mood: Frame['mood'] | null = null
	let endedFor = 0
	let lastTime = -1

	return {
		dispose() {
			observer.disconnect()
			for (const stop of stopFraming) {
				stop()
			}
			window.removeEventListener('pointermove', onPointer)
			window.removeEventListener('scroll', onMoved)
			window.removeEventListener('resize', onMoved)
			scene.remove()
		},

		frame(frame) {
			const first = mood === null
			clock += frame.dt
			if (frame.mood !== mood) {
				const was = mood
				mood = frame.mood
				root.dataset.mood = frame.mood
				if (frame.mood === 'ended' && was === 'playing') {
					bow()
				}
				else if (frame.mood === 'playing') {
					// Cleared a frame ahead of the next curtain call, so its bow plays again.
					for (const actor of actors) {
						actor.el.classList.remove('is-bowing')
					}
				}
				endedFor = 0
			}
			if (frame.mood === 'ended') {
				endedFor += frame.dt
			}

			// The stickers lie flat while the curtain is down before a show: for the first start; for a new
			// song, which is built while the old one still says it is playing and starts again from the top
			// a moment later; and once a curtain call has come down, for an encore. They pop up as the music
			// starts, and so as the curtain rises. Built mid-show (in another language), they just stand.
			const restarted = clock < 3 && frame.time < 0.3 && lastTime > 0.5
			if (frame.mood === 'ready' || restarted || (frame.mood === 'ended' && endedFor > curtainDownAfter)) {
				if (standing) {
					lie()
				}
			}
			else if (!standing && frame.mood !== 'empty' && (frame.mood !== 'playing' || frame.time > lastTime)) {
				stand(frame.mood === 'playing' && !first)
			}
			lastTime = frame.time

			// Lean toward the pointer; with no pointer, sway slowly so the depth still reads.
			const idle = performance.now() - pointer.at > 4000
			const targetX = idle ? Math.sin(clock * 0.45) * 0.4 : pointer.x
			const targetY = idle ? Math.cos(clock * 0.33) * 0.2 : pointer.y
			const x = tiltX.step(targetX, frame.dt)
			const y = tiltY.step(targetY, frame.dt)
			if (drift > 0) {
				shift(setWindow, depth.set, x, y)
				shift(wings, depth.wings, x, y)
				shift(castWindow, depth.cast, x, y)
				shift(front, depth.front, x, y)
				shift(bunting, depth.bunting, x, y)
			}

			for (const actor of actors) {
				actor.sprite.frame(frame)
				const index = actor.cast.index
				const level = actor.glow.step(frame.playing ? frame.levels[index] ?? 0 : 0, frame.dt)
				if (Math.abs(level - actor.poolLevel) > 0.01) {
					actor.poolLevel = level
					actor.pool.style.opacity = (level * 0.9).toFixed(3)
				}
				if (frame.playing && standing && !reduced && (frame.started[index]?.length ?? 0) > 0 && clock - actor.lastNote > 0.34) {
					actor.lastNote = clock
					floatNote(actor)
				}
			}
		},
	}
}
