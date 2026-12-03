import type { Player } from '../audio/player'
import type { Frame, StagingFactory } from './staging'

import { backdropAspect, secondsAt, Spring, Sprite } from './staging'

import './musicbox.css'

/*
 * 八音盒: the song is a punched paper roll, drawn through a brass comb in a
 * velvet-lined box under the stage. Every hole is a note in the colour of
 * whoever plays it, and the comb's tine lights as the hole passes. The crank
 * turns with the music and plays or pauses it; dragging the roll moves
 * through the piece. While this style is up, every part but the drums plays
 * on a music box.
 */

const words = {
	en: {
		crank: 'Turn the crank to play',
		fine: 'Fine',
		hint: 'drag the roll',
		roll: 'Paper roll: drag to move through the song',
		stop: 'Pause the music box',
	},
	zh: {
		crank: '转动把手，开始演奏',
		fine: '终',
		hint: '拖一拖纸卷',
		roll: '纸卷：拖动可以快进快退',
		stop: '暂停八音盒',
	},
}

/**
 * The player this style switched to the music box, and how many of its
 * stagings are up. The page builds a staging again on every new song or
 * language, disposing the old one first; the box stays on through that.
 */
let boxed: null | Player = null
let mounted = 0

/** Where the performers' floor meets the box: the stage's lip is at about 0.81 down the backdrop. */
const floorV = 0.845
/** How much of the backdrop's width must stay in view, so nobody at the ends of a row is cut off. */
const castWidth = 0.82

interface Hole {
	deep: string
	/** A drum hit, punched in the row along the edge instead of at a pitch. */
	drum: boolean
	end: number
	pitch: number
	start: number
	tone: string
}

export const musicbox: StagingFactory = (root, context) => {
	const { song } = context
	const t = words[context.lang]
	root.removeAttribute('aria-hidden')
	mounted += 1

	// ---------- The stage, with wind-up performers ----------

	const stage = element('div', 'mb-stage')
	const set = element('div', 'mb-set')
	const backdrop = document.createElement('img')
	backdrop.alt = ''
	backdrop.className = 'mb-backdrop'
	backdrop.draggable = false
	backdrop.src = `/sets/${context.set}.webp`
	set.append(backdrop)

	const actors = context.cast.map((cast) => {
		const pool = element('span', 'mb-pool')
		pool.style.left = `${cast.u * 100}%`
		pool.style.top = `${cast.v * 100}%`
		pool.style.width = `${cast.height * 70}%`
		pool.style.setProperty('--accent', cast.accent)
		const sprite = new Sprite(cast)
		const actor = element('div', 'mb-actor')
		actor.style.left = `${cast.u * 100}%`
		actor.style.top = `${cast.v * 100}%`
		actor.style.height = `${cast.height * 100}%`
		actor.style.aspectRatio = String(cast.aspect)
		actor.style.zIndex = String(Math.round(cast.v * 100))
		actor.append(sprite.el)
		set.append(pool, actor)
		return { actor, lean: new Spring(0, 30, 9), pool, sprite }
	})
	stage.append(set)

	// The floor line sits just above the box, and the whole cast stays in view.
	const fit = () => {
		const width = stage.clientWidth
		const height = stage.clientHeight
		const setHeight = Math.max(width / (castWidth * backdropAspect), height / floorV)
		const setWidth = setHeight * backdropAspect
		set.style.width = `${setWidth}px`
		set.style.height = `${setHeight}px`
		set.style.left = `${(width - setWidth) / 2}px`
		set.style.top = `${height - floorV * setHeight}px`
	}

	const house = element('div', 'mb-house')

	// ---------- The box: roll, comb and crank ----------

	const tray = element('div', 'mb-tray')
	const roll = element('div', 'mb-roll')
	roll.role = 'slider'
	roll.tabIndex = 0
	roll.ariaLabel = t.roll
	roll.ariaValueMin = '0'
	roll.ariaValueMax = String(Math.round(song.duration))
	// No keys of its own: the page's arrow keys already move the music while this has focus.
	const canvas = document.createElement('canvas')
	roll.append(canvas)

	const crank = document.createElement('button')
	crank.className = 'mb-crank'
	crank.type = 'button'
	crank.ariaLabel = t.crank
	crank.innerHTML = `<svg viewBox="-60 -60 120 120" aria-hidden="true">
		<g class="mb-arm">
			<rect x="-7" y="-7" width="51" height="14" rx="7" class="mb-arm-bar" />
			<circle cx="44" cy="0" r="11.5" class="mb-knob" />
			<circle cx="44" cy="0" r="4" class="mb-knob-dot" />
		</g>
		<circle r="14" class="mb-hub" />
		<circle r="4.5" class="mb-hub-dot" />
	</svg>`
	const arm = crank.querySelector<SVGGElement>('.mb-arm')!

	tray.append(roll, crank)
	root.append(stage, house, tray)

	const observer = new ResizeObserver(() => {
		fit()
		sizeCanvas()
	})
	observer.observe(stage)
	observer.observe(canvas)

	// ---------- The roll's holes ----------

	const style = getComputedStyle(root)
	const serif = style.getPropertyValue('--font-display').trim() || 'serif'

	const holes: Hole[] = []
	const drums: Hole[] = []
	let low = 127
	let high = 0
	let longest = 0
	for (const [index, performer] of song.performers.entries()) {
		const tone = context.cast[index]!.accent
		const deep = mix(tone, '#4a1730', 0.42)
		// A music box has no drums: the drum channel's hits get a row of their own along the edge.
		const isDrums = performer.channels.length > 0 && performer.channels.every(channel => channel % 16 === 9)
		for (const note of performer.notes) {
			const hole = { deep, drum: isDrums, end: Math.max(note.end, note.start + 0.05), pitch: note.pitch, start: note.start, tone }
			if (isDrums) {
				drums.push(hole)
				continue
			}
			holes.push(hole)
			low = Math.min(low, note.pitch)
			high = Math.max(high, note.pitch)
			longest = Math.max(longest, hole.end - hole.start)
		}
	}
	holes.sort((a, b) => a.start - b.start)
	drums.sort((a, b) => a.start - b.start)
	if (holes.length === 0) {
		low = 60
		high = 72
	}
	const span = Math.max(26, high - low + 4)
	low = (low + high) / 2 - span / 2
	high = low + span
	longest = Math.min(longest, 30)

	const bars: number[] = []
	const lastBeat = song.beatAt(song.duration)
	for (let beat = 0; beat <= lastBeat + 0.01; beat += 4) {
		bars.push(secondsAt(song, beat))
	}

	const ctx = canvas.getContext('2d')!
	let W = 0
	let H = 0
	let dpr = 1
	function sizeCanvas() {
		W = canvas.clientWidth
		H = canvas.clientHeight
		dpr = Math.min(2, window.devicePixelRatio || 1)
		canvas.width = Math.round(W * dpr)
		canvas.height = Math.round(H * dpr)
	}
	const fibre = paperFibre(ctx)

	/** How the roll is laid out at the canvas's size; the drag reads `pps` from it too. */
	const geometry = () => {
		const narrow = W < 420
		const pps = narrow ? 58 : 84
		const well = narrow ? 7 : 10
		const combX = Math.round(W * (narrow ? 0.27 : 0.3))
		const top = 3
		const bottom = H - 3
		const sprocket = narrow ? 7 : 9
		const lane0 = top + sprocket + (narrow ? 9 : 14)
		const lane1 = bottom - sprocket - (drums.length > 0 ? (narrow ? 12 : 15) : 5)
		return {
			bottom,
			combX,
			drumY: bottom - sprocket - (narrow ? 5.5 : 7),
			lane0,
			lane1,
			// The leader's tip rests just inside the take-up spool at the start.
			lead: Math.max(0.5, (combX - well - 6) / pps),
			narrow,
			pps,
			sprocket,
			top,
			well,
		}
	}

	function lowerBound(list: Hole[], time: number) {
		let a = 0
		let b = list.length
		while (a < b) {
			const middle = (a + b) >> 1
			if (list[middle]!.start < time) {
				a = middle + 1
			}
			else {
				b = middle
			}
		}
		return a
	}

	function draw(time: number, now: number) {
		if (W === 0 || H === 0) {
			return
		}
		const g = geometry()
		const { bottom, combX, lane0, lane1, pps, top, well } = g
		const middle = (top + bottom) / 2
		const xAt = (seconds: number) => combX + (seconds - time) * pps
		const yAt = (pitch: number) => lane1 - ((pitch - low) / (high - low)) * (lane1 - lane0)
		const rowGap = (lane1 - lane0) / (high - low)
		// Neighbouring semitones rarely sound together, so a hole may be a little taller than its row.
		const d = Math.max(g.narrow ? 5 : 4.5, Math.min(g.narrow ? 8 : 10.5, rowGap * 2.2))

		ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
		ctx.clearRect(0, 0, W, H)

		const leadX = xAt(-g.lead)
		const paperFrom = Math.max(well, leadX)
		const paperTo = Math.min(W - well, xAt(song.duration + 2.4))
		const sounding: Hole[] = []

		if (paperTo > paperFrom) {
			ctx.save()
			ctx.beginPath()
			if (leadX >= well) {
				// The leader is cut to a rounded tongue.
				const tip = g.narrow ? 18 : 30
				ctx.moveTo(leadX + tip, top)
				ctx.lineTo(paperTo, top)
				ctx.lineTo(paperTo, bottom)
				ctx.lineTo(leadX + tip, bottom)
				ctx.quadraticCurveTo(leadX + 3, bottom - 3, leadX, middle)
				ctx.quadraticCurveTo(leadX + 3, top + 3, leadX + tip, top)
			}
			else {
				ctx.rect(paperFrom, top, paperTo - paperFrom, bottom - top)
			}
			ctx.closePath()
			const paper = ctx.createLinearGradient(0, top, 0, bottom)
			paper.addColorStop(0, '#e9dac0')
			paper.addColorStop(0.12, '#f9f1e2')
			paper.addColorStop(0.88, '#f9f1e2')
			paper.addColorStop(1, '#e4d2b6')
			ctx.fillStyle = paper
			ctx.fill()
			ctx.clip()
			fibre.setTransform(new DOMMatrix().translate(xAt(0) % 160, 0))
			ctx.fillStyle = fibre
			ctx.fillRect(paperFrom, top, paperTo - paperFrom, bottom - top)

			// What has gone through the comb is a little worn.
			ctx.fillStyle = 'rgb(90 40 50 / 0.06)'
			ctx.fillRect(paperFrom, top, combX - paperFrom, bottom - top)

			// A faint guide at every C, and a pencilled line at every bar with its number.
			ctx.lineWidth = 1
			ctx.strokeStyle = 'rgb(130 70 70 / 0.16)'
			ctx.setLineDash([2, 4])
			for (let pitch = Math.ceil(low); pitch <= high; pitch += 1) {
				if (pitch % 12 === 0) {
					const y = Math.round(yAt(pitch)) + 0.5
					ctx.beginPath()
					ctx.moveTo(Math.max(paperFrom, xAt(0)), y)
					ctx.lineTo(paperTo, y)
					ctx.stroke()
				}
			}
			ctx.setLineDash([])
			ctx.font = `italic 400 ${g.narrow ? 9 : 10.5}px ${serif}`
			ctx.textBaseline = 'alphabetic'
			const barFrom = lowerBoundTimes(bars, time - (combX - paperFrom) / pps)
			for (let index = barFrom; index < bars.length; index += 1) {
				const x = Math.round(xAt(bars[index]!)) + 0.5
				if (x > paperTo) {
					break
				}
				ctx.strokeStyle = 'rgb(110 60 60 / 0.17)'
				ctx.beginPath()
				ctx.moveTo(x, lane0 - 5)
				ctx.lineTo(x, lane1 + 4)
				ctx.stroke()
				ctx.fillStyle = 'rgb(110 60 60 / 0.55)'
				ctx.fillText(String(index + 1), x + 3.5, top + g.sprocket + (g.narrow ? 8 : 11))
			}

			// Sprocket holes along both edges.
			ctx.fillStyle = 'rgb(40 14 22 / 0.55)'
			const pitchPx = g.narrow ? 12 : 15
			const radius = g.narrow ? 1.7 : 2.2
			const origin = leadX + 34
			const first = Math.ceil((paperFrom + 6 - origin) / pitchPx)
			for (let x = origin + first * pitchPx; x < paperTo - 6; x += pitchPx) {
				ctx.beginPath()
				ctx.arc(x, top + g.sprocket * 0.62, radius, 0, Math.PI * 2)
				ctx.arc(x, bottom - g.sprocket * 0.62, radius, 0, Math.PI * 2)
				ctx.fill()
			}

			// Handwriting on the blank leader, if it fits there, and after the last note.
			const room = g.lead * pps - 42
			if (room > 0 && leadX + 34 < combX) {
				ctx.fillStyle = 'rgb(90 36 54 / 0.82)'
				for (const size of [16, 14, 12]) {
					ctx.font = `400 ${size}px ${serif}`
					if (ctx.measureText(context.title).width <= room) {
						ctx.fillText(context.title, leadX + 34, middle - 2)
						break
					}
				}
				ctx.fillStyle = 'rgb(90 36 54 / 0.5)'
				ctx.font = `italic 400 11px ${serif}`
				if (ctx.measureText(t.hint).width <= room) {
					ctx.fillText(t.hint, leadX + 34, middle + 16)
				}
			}
			const fineX = xAt(song.duration + 0.6)
			if (fineX < W && fineX > 0) {
				ctx.fillStyle = 'rgb(90 36 54 / 0.65)'
				ctx.font = `italic 400 ${g.narrow ? 13 : 16}px ${serif}`
				ctx.fillText(t.fine, fineX, middle + 5)
			}

			// The holes: a round punch at each attack, and a slot for as long as the note is held.
			const from = time - (combX - paperFrom) / pps
			const to = time + (paperTo - combX) / pps
			for (let index = lowerBound(holes, from - longest - 0.5); index < holes.length; index += 1) {
				const hole = holes[index]!
				if (hole.start > to) {
					break
				}
				if (hole.end < from - 0.5) {
					continue
				}
				if (punch(hole, xAt(hole.start), xAt(hole.end), yAt(hole.pitch), d, time)) {
					sounding.push(hole)
				}
			}
			const drumD = g.narrow ? 4 : 5
			for (let index = lowerBound(drums, from - 0.5); index < drums.length; index += 1) {
				const hole = drums[index]!
				if (hole.start > to) {
					break
				}
				const x = xAt(hole.start)
				if (punch(hole, x, x, g.drumY, drumD, time)) {
					sounding.push(hole)
				}
			}

			// The paper curls away into each spool.
			curl(well + 16, 34, top, bottom)
			curl(W - well - 16, -34, top, bottom)
			ctx.restore()
		}

		// Spools: the take-up roll on the left fills as the song plays, and the supply roll on the right empties.
		const progress = Math.min(1, Math.max(0, time / song.duration))
		const thick = g.narrow ? 11 : 16
		spool(well, 5 + thick * progress, 1, top, bottom)
		spool(W - well, 5 + thick * (1 - progress), -1, top, bottom)

		comb(combX, lane0, lane1, rowGap, yAt, g.drumY, sounding, time, now)
	}

	/** Draws one hole; says whether its note is sounding at `time`. */
	function punch(hole: Hole, x0: number, x1: number, y: number, d: number, time: number) {
		const played = hole.start <= time
		const isSounding = played && time < hole.end
		if (x1 - x0 > d * 0.6) {
			ctx.globalAlpha = played ? 0.2 : 0.3
			ctx.fillStyle = hole.deep
			ctx.beginPath()
			ctx.roundRect(x0, y - d * 0.22, x1 - x0, d * 0.44, d * 0.22)
			ctx.fill()
		}
		ctx.globalAlpha = isSounding ? 1 : played ? 0.4 : 1
		if (isSounding) {
			ctx.shadowColor = hole.tone
			ctx.shadowBlur = 10
		}
		ctx.fillStyle = isSounding ? hole.tone : hole.deep
		ctx.beginPath()
		ctx.arc(x0, y, d / 2, 0, Math.PI * 2)
		ctx.fill()
		ctx.shadowBlur = 0
		if (!played) {
			// The punched edge catches a little light.
			ctx.globalAlpha = 0.55
			ctx.strokeStyle = '#fffaf0'
			ctx.lineWidth = 1
			ctx.beginPath()
			ctx.arc(x0, y, d / 2 + 0.5, Math.PI * 0.15, Math.PI * 0.85)
			ctx.stroke()
		}
		ctx.globalAlpha = 1
		return isSounding
	}

	function curl(x: number, toward: number, top: number, bottom: number) {
		const shade = ctx.createLinearGradient(x, 0, x + toward, 0)
		shade.addColorStop(0, 'rgb(60 24 20 / 0.42)')
		shade.addColorStop(1, 'rgb(60 24 20 / 0)')
		ctx.fillStyle = shade
		ctx.fillRect(Math.min(x, x + toward), top, Math.abs(toward), bottom - top)
	}

	function spool(x: number, thickness: number, side: -1 | 1, top: number, bottom: number) {
		const left = side === 1 ? x : x - thickness
		const body = ctx.createLinearGradient(left, 0, left + thickness, 0)
		body.addColorStop(0, '#c9b28c')
		body.addColorStop(0.38, '#fbf4e4')
		body.addColorStop(1, '#b89d74')
		ctx.fillStyle = body
		ctx.fillRect(left, top, thickness, bottom - top)
		// Brass flanges at the spool's ends.
		const flange = ctx.createLinearGradient(left - 3, 0, left + thickness + 3, 0)
		flange.addColorStop(0, '#8a6630')
		flange.addColorStop(0.4, '#f3dca4')
		flange.addColorStop(1, '#a07834')
		ctx.fillStyle = flange
		ctx.beginPath()
		ctx.roundRect(left - 3, top - 1, thickness + 6, 4, 2)
		ctx.roundRect(left - 3, bottom - 3, thickness + 6, 4, 2)
		ctx.fill()
	}

	/** The brass comb: a tine for every semitone, and the ones being plucked ring in the note's colour. */
	function comb(combX: number, lane0: number, lane1: number, rowGap: number, yAt: (pitch: number) => number, drumY: number, sounding: Hole[], time: number, now: number) {
		const step = rowGap < 3 ? 2 : 1
		const reach = W < 420 ? 9 : 13
		ctx.strokeStyle = 'rgb(225 190 120 / 0.55)'
		ctx.lineWidth = 1
		for (let pitch = Math.ceil(low); pitch <= high; pitch += step) {
			const y = Math.round(yAt(pitch)) + 0.5
			ctx.beginPath()
			ctx.moveTo(combX - reach, y)
			ctx.lineTo(combX, y)
			ctx.stroke()
		}
		for (const hole of sounding) {
			const y = hole.drum ? drumY : yAt(hole.pitch)
			const age = time - hole.start
			const ring = Math.sin(now * 70 + hole.pitch) * Math.max(0, 1.6 - age * 4)
			ctx.strokeStyle = hole.tone
			ctx.shadowColor = hole.tone
			ctx.shadowBlur = 8
			ctx.lineWidth = 2
			ctx.beginPath()
			ctx.moveTo(combX - reach * 1.8, y + ring)
			ctx.lineTo(combX, y)
			ctx.stroke()
			ctx.shadowBlur = 0
			if (age < 0.3) {
				ctx.globalAlpha = 1 - age / 0.3
				ctx.lineWidth = 1.5
				ctx.beginPath()
				ctx.arc(combX, y, 3 + age * 40, 0, Math.PI * 2)
				ctx.stroke()
				ctx.globalAlpha = 1
			}
		}
		const bar = ctx.createLinearGradient(combX - 5, 0, combX + 6, 0)
		bar.addColorStop(0, '#7d5a2a')
		bar.addColorStop(0.45, '#f6e2ae')
		bar.addColorStop(1, '#a37a3a')
		ctx.fillStyle = bar
		ctx.beginPath()
		ctx.roundRect(combX - 4.5, 0, 10, H, 3)
		ctx.fill()
		ctx.fillStyle = 'rgb(90 60 20 / 0.7)'
		for (const y of [6, H - 6]) {
			ctx.beginPath()
			ctx.arc(combX + 0.5, y, 1.7, 0, Math.PI * 2)
			ctx.fill()
		}
	}

	// ---------- Dragging the roll ----------

	let drag: null | { from: number, time: number, x: number } = null
	let held: null | { time: number, until: number } = null
	let lastSeek = 0
	let time = 0

	roll.addEventListener('pointerdown', (event) => {
		drag = { from: time, time, x: event.clientX }
		roll.setPointerCapture(event.pointerId)
		root.dataset.dragging = ''
	})
	roll.addEventListener('pointermove', (event) => {
		if (!drag) {
			return
		}
		drag.time = Math.max(0, Math.min(song.duration - 0.05, drag.from - (event.clientX - drag.x) / geometry().pps))
		if (performance.now() - lastSeek > 90) {
			lastSeek = performance.now()
			context.seek(drag.time)
		}
	})
	const endDrag = () => {
		if (!drag) {
			return
		}
		if (drag.time === drag.from) {
			// A press that never moved: nothing to seek.
			drag = null
			delete root.dataset.dragging
			return
		}
		context.seek(drag.time)
		// The sequencer reports the new position a moment later; hold the roll still until it does.
		held = { time: drag.time, until: performance.now() + 220 }
		drag = null
		delete root.dataset.dragging
	}
	roll.addEventListener('pointerup', endDrag)
	roll.addEventListener('pointercancel', endDrag)

	// ---------- The crank ----------

	let mood: Frame['mood'] | null = null
	/** Degrees the crank has been turned by hand, on top of the turns the music gives it. */
	let turned = 0
	let turning: null | { last: number, started: boolean, total: number } = null
	const angleOf = (event: PointerEvent) => {
		const rect = crank.getBoundingClientRect()
		return Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2) * 180 / Math.PI
	}
	crank.addEventListener('pointerdown', (event) => {
		turning = { last: angleOf(event), started: false, total: 0 }
		crank.setPointerCapture(event.pointerId)
	})
	crank.addEventListener('pointermove', (event) => {
		if (!turning) {
			return
		}
		const angle = angleOf(event)
		let delta = angle - turning.last
		delta -= Math.round(delta / 360) * 360
		turning.last = angle
		turning.total += Math.abs(delta)
		if (mood !== 'playing' && !turning.started) {
			turned += delta
			// Half a turn by hand winds it enough to play.
			if (turning.total > 150) {
				turning.started = true
				context.toggle()
			}
		}
	})
	crank.addEventListener('pointerup', () => {
		if (turning && !turning.started && turning.total < 12) {
			context.toggle()
		}
		turning = null
	})
	crank.addEventListener('pointercancel', () => {
		turning = null
	})
	crank.addEventListener('click', (event) => {
		// Keys; pointer presses are handled on pointerup.
		if (event.detail === 0) {
			context.toggle()
		}
	})

	// ---------- Each frame ----------

	let wound = false
	let shownSecond = -1

	return {
		dispose() {
			observer.disconnect()
			root.replaceChildren()
			delete root.dataset.mood
			delete root.dataset.dragging
			mounted -= 1
			// When the page builds this style again straight away (a new song or language), the box stays on.
			queueMicrotask(() => {
				if (mounted === 0 && boxed) {
					boxed.setMusicBox(false)
					boxed = null
				}
			})
		},
		frame(frame) {
			const player = context.player()
			// Once the instruments load; and again when this song first plays, in case it brought channels of its own.
			if (player && (player !== boxed || (!wound && frame.playing))) {
				player.setMusicBox(true)
				boxed = player
				wound = frame.playing
			}

			const now = performance.now()
			if (held && now >= held.until) {
				held = null
			}
			time = drag?.time ?? held?.time ?? frame.time
			if (frame.mood !== mood) {
				mood = frame.mood
				root.dataset.mood = mood
				crank.ariaLabel = mood === 'playing' ? t.stop : t.crank
			}
			const second = Math.floor(time)
			if (second !== shownSecond) {
				shownSecond = second
				roll.ariaValueNow = String(second)
				roll.ariaValueText = clock(second)
			}

			// Like a row of wind-up dancers: neighbours lean opposite ways on the beat, and hop on their notes.
			const beat = song.beatAt(time)
			for (const [index, { actor, lean, pool, sprite }] of actors.entries()) {
				const level = frame.playing ? frame.levels[index] ?? 0 : 0
				sprite.frame(frame)
				const amplitude = lean.step(frame.playing ? 2 + level * 3.5 : 0, frame.dt)
				actor.style.rotate = `${(Math.sin(beat * Math.PI) * amplitude * (index % 2 ? 1 : -1)).toFixed(2)}deg`
				actor.style.setProperty('--level', level.toFixed(3))
				pool.style.setProperty('--level', level.toFixed(3))
			}

			arm.setAttribute('transform', `rotate(${(beat * 90 + turned).toFixed(1)})`)
			draw(time, now / 1000)
		},
	}
}

function element(tag: string, className: string) {
	const node = document.createElement(tag)
	node.className = className
	return node
}

function lowerBoundTimes(times: number[], time: number) {
	let a = 0
	let b = times.length
	while (a < b) {
		const middle = (a + b) >> 1
		if (times[middle]! < time) {
			a = middle + 1
		}
		else {
			b = middle
		}
	}
	return Math.max(0, a - 1)
}

/** `a` toward `b` by `t`, both `#rrggbb`. */
function mix(a: string, b: string, t: number) {
	const pa = Number.parseInt(a.slice(1), 16)
	const pb = Number.parseInt(b.slice(1), 16)
	const channel = (shift: number) => Math.round(((pa >> shift) & 255) * (1 - t) + ((pb >> shift) & 255) * t)
	return `rgb(${channel(16)} ${channel(8)} ${channel(0)})`
}

function clock(seconds: number) {
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Paper fibre, tiled and moved with the paper. */
function paperFibre(ctx: CanvasRenderingContext2D) {
	const tile = document.createElement('canvas')
	tile.width = 160
	tile.height = 160
	const g = tile.getContext('2d')!
	const image = g.createImageData(160, 160)
	for (let i = 0; i < image.data.length; i += 4) {
		const v = Math.random()
		image.data[i] = 130
		image.data[i + 1] = 80
		image.data[i + 2] = 64
		image.data[i + 3] = v < 0.55 ? 0 : (v - 0.55) * 40
	}
	g.putImageData(image, 0, 0)
	g.strokeStyle = 'rgb(150 100 80 / 0.14)'
	g.lineWidth = 0.6
	for (let i = 0; i < 26; i += 1) {
		const x = Math.random() * 160
		const y = Math.random() * 160
		g.beginPath()
		g.moveTo(x, y)
		g.quadraticCurveTo(x + Math.random() * 16 - 8, y + Math.random() * 16 - 8, x + Math.random() * 26 - 13, y + Math.random() * 26 - 13)
		g.stroke()
	}
	return ctx.createPattern(tile, 'repeat')!
}
