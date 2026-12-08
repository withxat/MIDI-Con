import type { Performer, Song } from '../song/song'
import type { Caption } from '../stage/view'

import frauncesItalicUrl from '@fontsource-variable/fraunces/files/fraunces-latin-full-italic.woff2?url'
import frauncesUrl from '@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2?url'

import { messages } from '../i18n'
import { instrumentById } from '../song/instruments'
import { formatTime } from '../song/song'

export type Format = 'landscape' | 'portrait'

interface Box {
	height: number
	width: number
	x: number
	y: number
}

/**
 * Each format's size and where its arch sits, in video pixels. Both arches
 * keep the painting's shape (1402 × 1122), so the stage is barely cropped.
 */
export const formats: Record<Format, { arch: Box, height: number, width: number }> = {
	landscape: { arch: { height: 944, width: 1180, x: 96, y: 68 }, height: 1080, width: 1920 },
	portrait: { arch: { height: 768, width: 960, x: 60, y: 520 }, height: 1920, width: 1080 },
}

export interface Moment {
	/** How brightly each performer is lit, in `song.performers` order. */
	levels: number[]
	/** Seconds into the song: negative before the first note, past its duration once it ends. */
	songTime: number
	/** Seconds into the video, which the sparkles and the beating dot follow. */
	time: number
}

/** The page's `Sparkle` and `NoteIcon`, on a 16-unit grid. */
const sparkle = new Path2D('M8 0c.5 4.2 2.9 7 8 8-5.1 1-7.5 3.8-8 8-.5-4.2-2.9-7-8-8 5.1-1 7.5-3.8 8-8Z')
const noteHead = new Path2D('M6 12.2a2.3 1.8 0 1 1-1.2-1.6V3.2c0-.4.3-.8.7-.9l6.6-1.5c.5-.1 1 .3 1 .8v8.6a2.3 1.8 0 1 1-1.2-1.6V4.3L6 5.6v6.6Z')
/** The page's gilt hairline around the arch. */
const gilt = 'rgb(195 154 82 / 0.7)'
/** Beyond this many performers, the cast list takes two columns, as on the page. */
const crowdedCast = 7
/** Chinese characters and full-width forms: a line may break between any two of them. */
const cjk = String.raw`\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF`

/**
 * Lays the page out around the stage, the way the theatre does: the arch
 * with its glows, gilt line, and twinkling sparkles, and a programme with the
 * title, a cast list that lights up with the playing, a progress line, and
 * the wordmark. Landscape puts the programme beside the arch, as the page
 * does; portrait puts the title above it and the cast below. Colours come
 * from the page, so a video takes this visit's set.
 *
 * Returns a function that draws one frame into `canvas` around the stage's
 * latest frame.
 */
export async function createComposer(canvas: HTMLCanvasElement, format: Format, song: Song, caption: Caption) {
	const { arch, height, width } = formats[format]
	const t = messages[caption.lang]
	const css = getComputedStyle(document.documentElement)
	const variable = (name: string) => css.getPropertyValue(name).trim()
	const colors = {
		frameShadow: variable('--frame-shadow'),
		glowPlay: variable('--glow-play'),
		glowRest: variable('--glow-rest'),
		gold: variable('--color-gold'),
		ink: variable('--color-ink'),
		paper: variable('--color-paper'),
		rose: variable('--color-rose'),
	}
	const drapeShade = Number(variable('--drape-shade'))
	const serif = `'Fraunces Soft', ${variable('--font-display')}`
	const sans = variable('--font-sans')

	const labels = [t.act.ready, t.act.playing, t.act.ended, t.cast, ...song.performers.map(performer => t.instruments[performer.category])]
	await loadSoftFraunces(variable('--font-display--font-variation-settings'))
	await Promise.all([
		document.fonts.load(`16px ${serif}`, caption.title),
		document.fonts.load(`italic 16px ${serif}`, `Midicon ${caption.byline}`),
		document.fonts.load(`500 16px ${sans}`, labels.join('').toUpperCase()),
		document.fonts.load(`16px ${sans}`, `${t.performers(song.performers.length)} 0123456789:·× midi.xat.sh`),
	])

	/** Sizes on the page, at an arch 700 px tall; the arch's decorations grow with it. */
	const scale = arch.height / 700
	const foot = 20 * scale
	const archPath = (grow = 0) => roundedArch(arch, foot, grow)
	const portrait = format === 'portrait'
	const sizes = portrait
		? { act: 22, byline: 42, cast: 28, meta: 26, row: 52, time: 22, titleLines: 2, titles: [108, 84, 64], wordmark: 40 }
		: { act: 16, byline: 30, cast: 22, meta: 18, row: 44, time: 16, titleLines: 3, titles: [92, 70, 54], wordmark: 32 }

	const context = canvas.getContext('2d')!

	// Landscape: the programme is one column beside the arch, from its top. Portrait: the title block
	// ends above the arch, and the progress line, the cast, and the wordmark come below it.
	const column = portrait
		? { width: arch.width, x: arch.x }
		: { width: width - arch.x - arch.width - 88 - arch.x, x: arch.x + arch.width + 88 }
	const textX = portrait ? width / 2 : column.x

	const titleSize = sizes.titles[caption.title.length > 30 ? 2 : caption.title.length > 14 ? 1 : 0]!
	const titleLeading = titleSize * 0.98
	context.font = `${titleSize}px ${serif}`
	const titleLines = wrap(context, caption.title, column.width, sizes.titleLines)
	const blockHeight = sizes.act + 18 * scale + titleLines.length * titleLeading + titleSize * 0.18
		+ (caption.byline ? 12 * scale + sizes.byline * 1.2 : 0) + 14 * scale + sizes.meta
	const blockTop = portrait ? arch.y - 76 * scale - blockHeight : arch.y + 16
	const actY = blockTop + sizes.act / 2
	const titleY = blockTop + sizes.act + 18 * scale
	const bylineY = titleY + titleLines.length * titleLeading + titleSize * 0.18 + 12 * scale
	const metaY = blockTop + blockHeight - sizes.meta
	const ruleY = metaY + sizes.meta + 36 * scale
	const headingY = ruleY + 36 * scale
	const progressY = portrait ? arch.y + arch.height + 64 * scale : arch.y + arch.height - 64 * scale
	const rowHeight = sizes.row
	const castY = portrait ? progressY + 72 * scale : headingY + sizes.act + 16 * scale + rowHeight / 2
	const castColumns = portrait || song.performers.length > crowdedCast ? 2 : 1
	const castGap = 32 * scale
	const castWidth = (column.width - castGap * (castColumns - 1)) / castColumns

	// Everything that never changes: the arch's shadows, frame, and gilt line, and the printed part of the programme.
	const under = paint(width, height, (layer) => {
		for (const [y, blur, spread, alpha] of [[46, 70, -34, 0.6], [18, 28, -18, 0.4]] as const) {
			// The shape is drawn a canvas-width off to the left, so that only its shadow lands.
			layer.shadowColor = `rgb(${colors.frameShadow} / ${alpha})`
			layer.shadowBlur = blur * scale
			layer.shadowOffsetX = width
			layer.shadowOffsetY = y * scale
			layer.fill(roundedArch({ ...arch, x: arch.x - width }, foot, spread * scale))
		}
		layer.shadowColor = 'transparent'
		layer.fillStyle = '#1a0b12'
		layer.fill(archPath())
	})

	const over = paint(width, height, (layer) => {
		// Depth inside the frame: a ring around the arch, clipped away, whose shadow falls inwards.
		layer.save()
		layer.clip(archPath())
		const ring = new Path2D()
		ring.rect(-width, -height, width * 3, height * 3)
		ring.addPath(archPath())
		layer.shadowColor = `rgb(20 4 10 / ${0.5 * drapeShade})`
		layer.shadowBlur = 70 * scale
		layer.fill(ring, 'evenodd')
		layer.shadowColor = 'transparent'
		layer.strokeStyle = 'rgb(255 226 190 / 0.14)'
		layer.lineWidth = 2 * scale
		layer.stroke(archPath())
		layer.restore()

		layer.strokeStyle = gilt
		layer.lineWidth = scale
		layer.stroke(archPath(7.5 * scale))

		layer.textAlign = portrait ? 'center' : 'left'
		layer.textBaseline = 'top'
		layer.fillStyle = colors.ink
		layer.font = `${titleSize}px ${serif}`
		layer.letterSpacing = `${-0.02 * titleSize}px`
		for (const [index, line] of titleLines.entries()) {
			layer.fillText(line, textX, titleY + index * titleLeading)
		}
		layer.letterSpacing = '0px'
		layer.globalAlpha = 0.6
		// The page never slants Chinese (`font-synthesis: none`), but a canvas would.
		layer.font = `${new RegExp(`[${cjk}]`).test(caption.byline) ? '' : 'italic'} ${sizes.byline}px ${serif}`
		layer.fillText(caption.byline, textX, bylineY)
		layer.globalAlpha = 0.5
		layer.font = `${sizes.meta}px ${sans}`
		layer.fillText(`${t.performers(song.performers.length)} · ${formatTime(song.duration)}`, textX, metaY)

		if (!portrait) {
			// A gilt rule with a sparkle in the middle, then the cast's heading.
			const middle = column.x + column.width / 2
			const gap = 16 * scale
			layer.globalAlpha = 0.45
			layer.fillStyle = colors.gold
			layer.fillRect(column.x, ruleY, column.width / 2 - gap, 1)
			layer.fillRect(middle + gap, ruleY, column.width / 2 - gap, 1)
			layer.globalAlpha = 1
			drawSparkle(layer, middle, ruleY + 0.5, 10 * scale)
			layer.fillStyle = colors.ink
			layer.globalAlpha = 0.55
			layer.font = `500 ${sizes.act}px ${sans}`
			layer.letterSpacing = `${0.18 * sizes.act}px`
			layer.fillText(t.cast.toUpperCase(), textX, headingY)
			layer.letterSpacing = '0px'
		}

		// The wordmark: bottom right beside the arch, or centred along the bottom when upright.
		layer.textAlign = 'left'
		layer.textBaseline = 'alphabetic'
		const baseline = portrait ? height - 80 : arch.y + arch.height
		const site = 'midi.xat.sh'
		const siteFont = `${sizes.wordmark * 0.55}px ${sans}`
		layer.font = siteFont
		const siteWidth = layer.measureText(site).width
		layer.font = `italic ${sizes.wordmark}px ${serif}`
		const nameWidth = layer.measureText('Midicon').width
		const markGap = sizes.wordmark * 0.75
		const markWidth = nameWidth + markGap + siteWidth
		const start = portrait ? (width - markWidth) / 2 : column.x + column.width - markWidth
		layer.globalAlpha = 1
		layer.fillText('Midicon', start, baseline)
		layer.fillStyle = colors.rose
		drawSparkle(layer, start + nameWidth + sizes.wordmark * 0.18, baseline - sizes.wordmark * 0.62, sizes.wordmark * 0.28)
		layer.fillStyle = colors.ink
		layer.globalAlpha = 0.55
		layer.font = siteFont
		layer.fillText(site, start + nameWidth + markGap, baseline)
	})

	/** The stage light spilling onto the paper: up over 1.4 s as the music starts, and down as it ends, as on the page. */
	const lit = (songTime: number) => easeOut(songTime / 1.4) - easeOut((songTime - song.duration) / 1.4)

	function drawSparkle(target: CanvasRenderingContext2D, x: number, y: number, size: number, twinkle = 0) {
		target.save()
		target.translate(x, y)
		target.rotate(twinkle * Math.PI / 4)
		const ratio = size / 16 * (1 - 0.4 * twinkle)
		target.scale(ratio, ratio)
		target.translate(-8, -8)
		target.fill(sparkle)
		target.restore()
	}

	/** One line of the cast list: a dot that swells and glows, the name brightening, and a note that hops up while they play. */
	function drawPerformer(performer: Performer, level: number, x: number, y: number) {
		const size = sizes.cast
		const accent = instrumentById[performer.category].accent
		const tone = `color-mix(in oklab, ${accent}, ${colors.ink} 38%)`
		const radius = size * 0.27

		context.save()
		context.shadowColor = accent
		context.shadowBlur = level * size
		context.fillStyle = tone
		context.beginPath()
		context.arc(x + radius, y, radius * (1 + level * 0.8), 0, Math.PI * 2)
		context.fill()
		context.restore()

		context.fillStyle = colors.ink
		context.textAlign = 'left'
		context.textBaseline = 'middle'
		context.globalAlpha = 0.6 + level * 0.4
		context.font = `500 ${size}px ${sans}`
		const name = t.instruments[performer.category]
		const nameX = x + radius * 2 + size * 0.8
		context.fillText(name, nameX, y)
		let end = nameX + context.measureText(name).width
		if (performer.channels.length > 1) {
			context.globalAlpha *= 0.5
			context.font = `${size * 0.73}px ${sans}`
			const count = `×${performer.channels.length}`
			context.fillText(count, end + size * 0.27, y)
			end += size * 0.27 + context.measureText(count).width
		}

		const noteSize = size * 0.93
		const leaderEnd = x + castWidth - noteSize - size * 0.8
		if (leaderEnd > end + size) {
			context.globalAlpha = 0.25
			context.strokeStyle = colors.ink
			context.lineWidth = size / 15
			context.setLineDash([size / 15, size / 7.5])
			context.beginPath()
			context.moveTo(end + size * 0.6, y + size * 0.3)
			context.lineTo(leaderEnd, y + size * 0.3)
			context.stroke()
			context.setLineDash([])
		}

		context.save()
		context.globalAlpha = level
		context.fillStyle = tone
		context.translate(x + castWidth - noteSize / 2, y - level * size / 3)
		context.rotate(-level * 14 * Math.PI / 180)
		context.scale(noteSize / 16, noteSize / 16)
		context.translate(-8, -8)
		context.fill(noteHead)
		context.restore()
		context.globalAlpha = 1
	}

	return (stage: CanvasImageSource, { levels, songTime, time }: Moment) => {
		const mood = songTime < 0 ? 'ready' : songTime < song.duration ? 'playing' : 'ended'

		context.globalAlpha = 1
		context.fillStyle = colors.paper
		context.fillRect(0, 0, width, height)
		glow(context, arch, 0.14, colors.glowRest, 0)
		context.globalAlpha = lit(songTime)
		glow(context, arch, 0.2, colors.glowPlay, 0.55)
		context.globalAlpha = 1
		context.drawImage(under, 0, 0)
		context.save()
		context.clip(archPath())
		context.drawImage(stage, arch.x, arch.y, arch.width, arch.height)
		context.restore()
		context.drawImage(over, 0, 0)

		// Three sparkles around the arch, twinkling out of step, as on the page.
		context.fillStyle = colors.gold
		for (const [x, y, size, delay] of [
			[arch.x + arch.width / 2, arch.y - 27 * scale, 18, 0],
			[arch.x + arch.width + 22 * scale, arch.y + arch.height * 0.13 + 6 * scale, 12, 1.4],
			[arch.x - 23 * scale, arch.y + arch.height * 0.76 - 5 * scale, 10, 2.4],
		] as const) {
			const twinkle = (1 - Math.cos((time + delay) / 3.6 * Math.PI * 2)) / 2
			context.globalAlpha = 0.9 - 0.55 * twinkle
			drawSparkle(context, x, y, size * scale, twinkle)
		}

		// What the show is doing, beside a dot that beats while it plays.
		const dot = 3 * scale
		const beat = (time % 1.6) / 1.6
		const swell = mood === 'playing' ? 1 + 0.45 * Math.max(0, 1 - Math.abs(beat - 0.15) / 0.15) : 1
		context.font = `500 ${sizes.act}px ${sans}`
		context.letterSpacing = `${0.18 * sizes.act}px`
		const act = t.act[mood].toUpperCase()
		const actWidth = context.measureText(act).width
		const dotX = portrait ? width / 2 - (actWidth + dot * 2 + 8 * scale) / 2 + dot : column.x + dot
		context.fillStyle = mood === 'playing' ? colors.rose : colors.ink
		context.globalAlpha = mood === 'playing' ? 1 : 0.25
		context.beginPath()
		context.arc(dotX, actY, dot * swell, 0, Math.PI * 2)
		context.fill()
		context.fillStyle = colors.ink
		context.globalAlpha = 0.55
		context.textAlign = 'left'
		context.textBaseline = 'middle'
		context.fillText(act, dotX + dot + 8 * scale, actY)
		context.letterSpacing = '0px'

		for (const [index, performer] of song.performers.entries()) {
			const row = Math.floor(index / castColumns)
			const x = column.x + (index % castColumns) * (castWidth + castGap)
			drawPerformer(performer, levels[index] ?? 0, x, castY + row * rowHeight)
		}

		// Elapsed time, a rose line with a note head for its marker, and the length.
		const progress = Math.min(1, Math.max(0, songTime / song.duration))
		context.font = `${sizes.time}px ${sans}`
		context.globalAlpha = 0.5
		context.fillStyle = colors.ink
		context.textBaseline = 'middle'
		context.textAlign = 'left'
		context.fillText(formatTime(Math.min(song.duration, Math.max(0, songTime))), column.x, progressY)
		context.textAlign = 'right'
		context.fillText(formatTime(song.duration), column.x + column.width, progressY)
		const track = { from: column.x + sizes.time * 3.2, to: column.x + column.width - sizes.time * 3.2 }
		const head = track.from + (track.to - track.from) * progress
		const line = 3 * scale
		context.globalAlpha = 0.14
		context.fillRect(head, progressY - line / 2, track.to - head, line)
		context.globalAlpha = 1
		context.fillStyle = colors.rose
		context.fillRect(track.from, progressY - line / 2, head - track.from, line)
		context.fillStyle = colors.ink
		context.beginPath()
		context.ellipse(head, progressY, 6.8 * scale * 1.4, 4.5 * scale * 1.4, -24 * Math.PI / 180, 0, Math.PI * 2)
		context.fill()
	}
}

/** The page's arch (`border-radius: 50% 50% 20px 20px / 24% 24% 20px 20px`), grown outwards by `grow`. */
function roundedArch({ height, width, x, y }: Box, foot: number, grow = 0) {
	const path = new Path2D()
	const top = { x: width / 2 + grow, y: height * 0.24 + grow }
	const bottom = Math.max(0, foot + grow)
	path.roundRect(x - grow, y - grow, width + grow * 2, height + grow * 2, [top, top, bottom, bottom])
	return path
}

/** A soft ellipse of light around a box, like the page's glows: `inset` of the box beyond each side, solid out to `solid` of the way. */
function glow(context: CanvasRenderingContext2D, { height, width, x, y }: Box, inset: number, color: string, solid: number) {
	context.save()
	context.translate(x + width / 2, y + height / 2)
	context.scale(width * (0.5 + inset), height * (0.5 + inset))
	const gradient = context.createRadialGradient(0, 0, 0, 0, 0, 1)
	gradient.addColorStop(solid, color)
	// The same colour, clear: fading to transparent black would grey the edge.
	gradient.addColorStop(1, color.replace(/\/\s*[\d.]+\s*\)$/, '/ 0)'))
	context.fillStyle = gradient
	context.fillRect(-1, -1, 2, 2)
	context.restore()
}

function paint(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void) {
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	draw(canvas.getContext('2d')!)
	return canvas
}

function easeOut(fraction: number) {
	return 1 - (1 - Math.min(1, Math.max(0, fraction))) ** 5
}

let softFraunces: Promise<unknown> | undefined

/**
 * Fraunces as the page sets it, soft and a little wonky. A canvas can't set
 * a font's axes, so its Latin files are added again as a face that has them:
 * the same files the page loaded, so they come from the cache.
 */
function loadSoftFraunces(variationSettings: string) {
	softFraunces ??= Promise.all([[frauncesUrl, 'normal'], [frauncesItalicUrl, 'italic']].map(async ([url, style]) => {
		const face = new FontFace('Fraunces Soft', `url(${url})`, { style, variationSettings, weight: '100 900' })
		document.fonts.add(await face.load())
	}))
	return softFraunces
}

/**
 * Breaks text into at most `lines` lines that fit `width`: between words, or
 * between any two Chinese characters, and inside a word too long for a line.
 * The last line ends in … when the text runs on.
 */
function wrap(context: CanvasRenderingContext2D, text: string, width: number, lines: number) {
	const fits = (line: string) => context.measureText(line).width <= width
	const pieces = (text.match(new RegExp(String.raw`[${cjk}]|[^\s${cjk}]+|\s+`, 'g')) ?? [])
		.flatMap(piece => (fits(piece) ? [piece] : [...piece]))
	const result = ['']
	for (const piece of pieces) {
		const last = result.at(-1)!
		if (last.trim() === '' || fits((last + piece).trimEnd())) {
			result[result.length - 1] = last + piece
			continue
		}
		if (result.length === lines) {
			let cut = last.trimEnd()
			while (cut && !fits(`${cut}…`)) {
				cut = cut.slice(0, -1).trimEnd()
			}
			result[result.length - 1] = `${cut}…`
			return result
		}
		result.push(piece.trimStart())
	}
	return result.map(line => line.trim())
}
