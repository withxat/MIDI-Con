import type { StagingFactory } from './staging'

import { archTop, nameplate } from './e-shared'
import { Envelope, pitchRange, Spring, Sprite } from './staging'

import './tiles.css'

/*
 * 拼贴: every performer has a pane of an arched window, and the panes share
 * it by who is playing. A part that rests folds down to a sliver; when it
 * comes back in, its pane pushes the others aside. The song's structure is
 * the layout.
 */
export const tiles: StagingFactory = (root, context) => {
	const wall = document.createElement('div')
	wall.className = 'wall'
	root.append(wall)

	const members = context.cast.map((cast) => {
		const el = document.createElement('div')
		el.className = 'tile'
		el.style.setProperty('--accent', cast.accent)
		const rise = document.createElement('div')
		rise.className = 'rise'
		const disc = document.createElement('i')
		disc.className = 'disc'
		const sprite = new Sprite(cast)
		const zzz = document.createElement('span')
		zzz.className = 'zzz'
		zzz.append('z', document.createElement('i'), document.createElement('i'))
		for (const z of zzz.querySelectorAll('i')) {
			z.textContent = 'z'
		}
		sprite.el.append(zzz)
		const label = nameplate(cast, context.lang)
		label.className = 'label'
		el.append(rise, disc, sprite.el, label)
		return {
			/** Where the name sits across the pane: 0 at its left, 1 at its right. */
			align: new Spring(0, 90, 19),
			drop: 0,
			el,
			label,
			/** 1 when a short pane puts her on its left and her name on its right. */
			mirror: new Spring(0, 90, 19),
			// Everyone starts awake, so the window opens on the whole band.
			presence: new Envelope(1, 5, 0.45),
			pulse: new Envelope(0, 14, 3),
			range: pitchRange(cast.performer),
			rise,
			row: 0,
			side: '',
			sprite,
			weight: new Spring(1, 60, 14),
		}
	})

	// Rows that keep panes near square for this many performers in this arch.
	let rows: HTMLElement[] = []
	const arrange = () => {
		const { height, width } = wall.getBoundingClientRect()
		const count = Math.max(1, Math.min(members.length, Math.round(Math.sqrt(members.length * height / Math.max(1, width)))))
		if (count === rows.length) {
			return
		}
		rows.forEach(row => row.remove())
		rows = Array.from({ length: count }, () => {
			const row = document.createElement('div')
			row.className = 'row'
			wall.append(row)
			return row
		})
		members.forEach((member, index) => {
			member.row = Math.floor(index * count / members.length)
			rows[member.row]!.append(member.el)
		})
	}
	const observer = new ResizeObserver(arrange)
	observer.observe(wall)
	arrange()
	let settled = false

	return {
		dispose() {
			observer.disconnect()
			wall.remove()
		},
		frame(frame) {
			// Read where last frame left everything before moving anything, so the page is laid out once.
			const box = root.getBoundingClientRect()
			const { height: H, width: W } = box
			const rects = members.map(member => [member.el.getBoundingClientRect(), member.label.getBoundingClientRect()] as const)
			for (const [index, member] of members.entries()) {
				const [pane, plate] = rects[index]!
				const left = pane.left - box.left
				const right = pane.right - box.left
				// The arch's curve cuts the top row's outer corners, so names there lean towards its middle.
				const top = member.row === 0
				const toward = !top ? 0 : right <= W / 2 + 1 ? 1 : left >= W / 2 - 1 ? 0 : 0.5
				const mirror = top && left >= W / 2 - 1 ? 1 : 0
				if (!settled) {
					member.align.value = toward
					member.mirror.value = mirror
				}
				member.el.style.setProperty('--align', member.align.step(toward, frame.dt).toFixed(3))
				member.el.style.setProperty('--mirror', member.mirror.step(mirror, frame.dt).toFixed(3))
				const side = toward === 1 ? 'end' : toward === 0 ? 'start' : 'center'
				if (side !== member.side) {
					member.side = side
					member.label.dataset.side = side
				}
				// Whatever is still under the curve drops below it.
				const y = plate.top - box.top - member.drop
				const clear = Math.max(archTop(plate.left - box.left, W, H, 10), archTop(plate.right - box.left, W, H, 10))
				member.drop = plate.width > 0 ? Math.max(0, clear - y) : 0
				member.label.style.setProperty('--drop', `${member.drop.toFixed(1)}px`)
			}
			settled = true

			for (const [index, member] of members.entries()) {
				const level = frame.playing ? frame.levels[index] ?? 0 : 0
				// Before the song starts and while it is paused, nobody is sent to sleep.
				const presence = member.presence.step(frame.playing ? (level > 0.02 ? 1 : 0) : member.presence.value, frame.dt)
				const awake = presence > 0.3
				const weight = member.weight.step(awake ? 1 + level * 0.35 : 0.2, frame.dt)
				const pulse = member.pulse.step(level, frame.dt)
				// Scaled up because flex items whose grow factors sum to under 1 leave part of the row empty.
				member.el.style.flexGrow = (Math.max(0.05, weight) * 100).toFixed(2)
				member.el.style.setProperty('--on', Math.min(1, Math.max(0, (weight - 0.2) / 0.8)).toFixed(3))
				member.el.style.setProperty('--pulse', pulse.toFixed(3))
				member.el.classList.toggle('asleep', !awake)
				member.sprite.frame(frame)

				// Each note she starts floats up from behind her: across by pitch, as tall as it is long.
				const { high, low } = member.range
				for (const note of frame.started[index] ?? []) {
					if (member.rise.childElementCount > 36) {
						break
					}
					const pill = document.createElement('i')
					pill.style.left = `${14 + ((note.pitch - low) / (high - low)) * 72}%`
					pill.style.setProperty('--len', String(Math.min(2.4, Math.max(0.12, note.end - note.start))))
					pill.style.opacity = (0.5 + note.velocity * 0.5).toFixed(2)
					pill.addEventListener('animationend', () => pill.remove())
					member.rise.append(pill)
				}
			}
			for (const row of rows) {
				let sum = 0
				for (const child of row.children) {
					sum += Number((child as HTMLElement).style.flexGrow)
				}
				// A row of sleepers gives its height to the rows that are playing.
				row.style.flexGrow = Math.max(12, sum / row.childElementCount).toFixed(2)
			}
		},
	}
}
