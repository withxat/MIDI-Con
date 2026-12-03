import type { StagingFactory } from './staging'

import { archSide, archTop, nameplate } from './e-shared'
import { Envelope, pitchRange, secondsAt, Sprite } from './staging'

import './lanes.css'

/*
 * 谱线: the score is the stage. Each performer stands on her own line and the
 * notes she is about to play stream towards her; they end where she stands.
 */
export const lanes: StagingFactory = (root, context) => {
	const { song } = context
	const page = document.createElement('div')
	page.className = 'score'
	const canvas = document.createElement('canvas')
	page.append(canvas)
	root.append(page)
	const pen = canvas.getContext('2d')!

	const members = context.cast.map((cast) => {
		const sprite = new Sprite(cast)
		const label = nameplate(cast, context.lang)
		label.className = 'lane-label'
		const glow = document.createElement('i')
		glow.className = 'lane-glow'
		glow.style.setProperty('--accent', cast.accent)
		page.append(glow, sprite.el, label)
		return { cast, floor: 0, glow, label, pulse: new Envelope(0, 14, 3), range: pitchRange(cast.performer), sprite, top: 0 }
	})

	/** Seconds of music between the performers and the right edge. */
	const ahead = 4.2
	let width = 0
	let height = 0
	let lane = 0
	let head = 0
	let scale = 1

	const arrange = () => {
		const rect = page.getBoundingClientRect()
		width = rect.width
		height = rect.height
		if (width === 0 || height === 0) {
			return
		}
		scale = Math.min(2, window.devicePixelRatio || 1)
		canvas.width = Math.round(width * scale)
		canvas.height = Math.round(height * scale)
		const narrow = width < 560
		const bottom = Math.max(10, height * 0.035)
		page.classList.toggle('narrow', narrow)
		// Lanes too thin for a name in both languages keep the page's one.
		page.classList.toggle('tight', (height - bottom) / members.length < 64)
		const widest = Math.max(...members.map(member => member.cast.aspect))
		// The lanes start low enough that the top performer stands clear of the arch's curve.
		let top = height * 0.06
		let tall = 0
		for (let i = 0; i < 4; i += 1) {
			lane = (height - top - bottom) / members.length
			tall = Math.min(lane * 0.84, 230)
			const floor = top + lane * 0.86
			const left = Math.max(width * 0.2, tall * 0.62 + (narrow ? 34 : 110)) - (tall * widest) / 2
			top = Math.max(height * 0.06, top + archTop(left, width, height, 8) - (floor - tall))
		}
		// Names stand left of their performers, inside the curve; the performers' column clears the widest of them.
		let column = width * (narrow ? 0.18 : 0.2)
		for (const [index, member] of members.entries()) {
			member.top = top + index * lane
			member.floor = member.top + lane * 0.86
			// On a phone the name sits level with her; otherwise it stands on her line, left of her.
			const plate = member.label.offsetHeight
			const labelTop = narrow ? member.top + (lane - plate) / 2 : member.floor - plate
			member.label.style.top = `${labelTop}px`
			const inset = Math.max(narrow ? 14 : 24, archSide(labelTop, width, height, 0) + (narrow ? 10 : 16))
			member.label.style.left = `${inset}px`
			column = Math.max(column, inset + member.label.offsetWidth + (narrow ? 8 : 18) + (tall * member.cast.aspect) / 2)
		}
		head = column
		for (const member of members) {
			member.sprite.el.style.height = `${tall}px`
			member.sprite.el.style.left = `${head}px`
			member.sprite.el.style.top = `${member.floor}px`
			member.glow.style.left = `${head}px`
			member.glow.style.top = `${member.floor}px`
			member.glow.style.width = `${tall * 1.6}px`
		}
		page.style.setProperty('--head', `${head}px`)
	}
	const observer = new ResizeObserver(arrange)
	observer.observe(page)
	arrange()
	// The names' widths are only final once their font has loaded.
	void document.fonts.ready.then(() => page.isConnected && arrange())

	return {
		dispose() {
			observer.disconnect()
			page.remove()
		},
		frame(frame) {
			const { time } = frame
			const speed = (width - head) / ahead
			pen.setTransform(scale, 0, 0, scale, 0, 0)
			pen.clearRect(0, 0, width, height)
			const first = members[0]?.top ?? 0
			const last = members.at(-1)?.floor ?? height

			// Beats as faint uprights, every fourth a little stronger, from the first lane to the last.
			const firstBeat = Math.ceil(song.beatAt(time))
			const lastBeat = song.beatAt(Math.min(song.duration, time + ahead))
			for (let beat = firstBeat; beat <= lastBeat; beat += 1) {
				const x = head + (secondsAt(song, beat) - time) * speed
				pen.fillStyle = beat % 4 === 0 ? 'rgb(255 240 230 / 0.12)' : 'rgb(255 240 230 / 0.05)'
				pen.fillRect(Math.round(x), first, 1, last - first)
			}

			for (const [index, member] of members.entries()) {
				const { floor, top } = member
				const thick = Math.min(11, Math.max(4, lane * 0.075))
				const { high, low } = member.range
				const level = frame.playing ? frame.levels[index] ?? 0 : 0
				member.sprite.frame(frame)
				member.glow.style.opacity = (0.12 + member.pulse.step(level, frame.dt) * 0.8).toFixed(3)

				// The line she stands on, fading out before the arch's curve.
				const edge = width - archSide(floor, width, height, 0)
				const rule = pen.createLinearGradient(0, 0, width, 0)
				rule.addColorStop(0, 'rgb(255 240 230 / 0)')
				rule.addColorStop(Math.min(0.99, (head * 0.4) / width), 'rgb(255 240 230 / 0.16)')
				rule.addColorStop(Math.max(0.01, (edge - 40) / width), 'rgb(255 240 230 / 0.16)')
				rule.addColorStop(Math.min(1, edge / width), 'rgb(255 240 230 / 0)')
				pen.fillStyle = rule
				pen.fillRect(0, Math.round(floor), width, 1)

				// Her notes from now until the arch's edge. A note being played is drawn from her to its end.
				const notes = member.cast.performer.notes
				// Skip what ended long ago; a held note can have started well before now.
				let from = 0
				let to = notes.length
				while (from < to) {
					const middle = (from + to) >> 1
					if (notes[middle]!.start < time - 12) {
						from = middle + 1
					}
					else {
						to = middle
					}
				}
				for (let i = from; i < notes.length; i += 1) {
					const note = notes[i]!
					if (note.start > time + ahead) {
						break
					}
					if (note.end <= time) {
						continue
					}
					const sounding = note.start <= time
					const x = head + (Math.max(note.start, time) - time) * speed
					const end = head + (note.end - time) * speed
					const y = floor - thick * 1.2 - ((note.pitch - low) / (high - low)) * (floor - top - lane * 0.12 - thick * 2.4)
					const length = Math.max(thick, end - x - 2)
					// Notes fade in as they come out from behind the arch's side.
					const arriving = Math.max(0, Math.min(1, (width - archSide(y, width, height, 0) - x) / 90))
					pen.globalAlpha = arriving * (sounding ? 1 : 0.5 + note.velocity * 0.4)
					pen.fillStyle = sounding ? '#fff8ee' : member.cast.accent
					if (sounding) {
						pen.shadowColor = member.cast.accent
						pen.shadowBlur = 16
					}
					pen.beginPath()
					pen.roundRect(x, y - thick / 2, length, thick, thick / 2)
					pen.fill()
					pen.shadowBlur = 0
				}
				pen.globalAlpha = 1
			}
		},
	}
}
