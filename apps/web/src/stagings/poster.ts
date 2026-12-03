import type { StagingFactory } from './staging'

import { archSide } from './e-shared'
import { Envelope, Sprite } from './staging'

import './poster.css'

const words = {
	en: { performers: (count: number) => (count === 1 ? 'A soloist' : `${count} performers`), presents: 'Midicon presents' },
	zh: { performers: (count: number) => `${count} 位乐手`, presents: 'Midicon 呈献' },
}

function formatTime(seconds: number) {
	const whole = Math.max(0, Math.floor(seconds))
	return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function line(className: string, text: string) {
	const el = document.createElement('p')
	el.className = className
	el.textContent = text
	return el
}

/*
 * 海报: the song as a printed concert poster that happens to move. A flat disc
 * of ink behind each performer swells with her part, and the discs overprint
 * where they meet; every note sends a ring out from hers.
 */
export const poster: StagingFactory = (root, context) => {
	const say = words[context.lang]
	const count = context.cast.length
	const page = document.createElement('div')
	page.className = 'sheet'
	const headline = document.createElement('header')
	headline.className = 'headline'
	const title = document.createElement('h1')
	title.textContent = context.title
	headline.append(title)
	if (context.byline) {
		headline.append(line('byline', context.byline))
	}
	const inks = document.createElement('div')
	inks.className = 'inks'
	const ground = document.createElement('div')
	ground.className = 'ground'
	const band = document.createElement('div')
	band.className = 'band'
	page.append(
		line('edge edge-left', say.presents),
		line('edge edge-right', `${say.performers(count)} · ${formatTime(context.song.duration)}`),
		headline,
		inks,
		ground,
		band,
	)
	root.append(page)

	const members = context.cast.map((cast) => {
		const spot = document.createElement('div')
		spot.className = 'spot'
		const sprite = new Sprite(cast)
		const caption = line('caption', cast.name)
		caption.lang = context.lang
		spot.append(sprite.el, caption)
		// The discs live in one layer under every performer, so they print over each other and never over a face.
		const halo = document.createElement('div')
		halo.className = 'halo'
		halo.style.setProperty('--accent', cast.accent)
		const ink = document.createElement('i')
		ink.className = 'ink'
		halo.append(ink)
		inks.append(halo)
		return { halo, spot, sprite, swell: new Envelope(0, 10, 1.6) }
	})

	/** Sets the title as large as fits under the arch's crown: on one line, or on two if one would be small. */
	const fitTitle = (width: number, height: number) => {
		const top = height * 0.085
		const room = width - 2 * (archSide(top, width, height) + Math.max(12, width * 0.03))
		headline.style.top = `${top}px`
		headline.style.width = `${room}px`
		const largest = height * 0.16
		title.style.whiteSpace = 'nowrap'
		title.style.width = 'max-content'
		title.style.fontSize = '100px'
		const single = (100 * room) / Math.max(1, title.offsetWidth)
		title.style.width = ''
		let size = Math.min(largest, single)
		if (size < height * 0.07) {
			title.style.whiteSpace = ''
			size = Math.min(largest, single * 1.9)
			for (let i = 0; i < 16; i += 1) {
				title.style.fontSize = `${size}px`
				if (title.scrollHeight <= size * 2.3 && title.scrollWidth <= room + 1) {
					break
				}
				size *= 0.92
			}
		}
		title.style.fontSize = `${size.toFixed(1)}px`
	}

	// One line of performers while each has room; otherwise two or three, like a group photo.
	const arrange = () => {
		const { height, left, top, width } = page.getBoundingClientRect()
		if (width === 0 || height === 0) {
			return
		}
		page.classList.toggle('narrow', width < 520)
		fitTitle(width, height)
		// The band stands on the ground line and must stay clear of the headline above it.
		const floor = height - Number.parseFloat(getComputedStyle(band).bottom)
		const room = floor - (headline.getBoundingClientRect().bottom - top) - height * 0.03
		const across = band.getBoundingClientRect().width
		const sizeFor = (lines: number) => Math.min(room / (1 + 0.7 * (lines - 1)), across / Math.ceil(count / lines) / 0.82)
		const lines = [1, 2, 3].filter(n => n <= count).sort((a, b) => sizeFor(b) - sizeFor(a))[0]!
		const perRow = Math.ceil(count / lines)
		const size = sizeFor(lines)
		band.style.setProperty('--size', `${size}px`)
		band.replaceChildren()
		for (let row = 0; row < lines; row += 1) {
			const el = document.createElement('div')
			el.className = 'line'
			const from = Math.max(0, count - (lines - row) * perRow)
			const to = count - (lines - row - 1) * perRow
			members.slice(from, to).forEach(member => el.append(member.spot))
			band.append(el)
		}
		for (const member of members) {
			const rect = member.spot.getBoundingClientRect()
			const diameter = size * 1.12
			member.halo.style.width = `${diameter}px`
			member.halo.style.height = `${diameter}px`
			member.halo.style.left = `${rect.left - left + rect.width / 2 - diameter / 2}px`
			member.halo.style.top = `${rect.top - top + rect.height * 0.5 - diameter / 2}px`
		}
	}
	const observer = new ResizeObserver(arrange)
	observer.observe(page)
	arrange()
	// The headline's size is only final once its font has loaded.
	void document.fonts.ready.then(() => page.isConnected && arrange())

	return {
		dispose() {
			observer.disconnect()
			page.remove()
		},
		frame(frame) {
			for (const [index, member] of members.entries()) {
				const level = frame.playing ? frame.levels[index] ?? 0 : 0
				member.halo.style.setProperty('--swell', member.swell.step(level, frame.dt).toFixed(3))
				member.sprite.frame(frame)
				const started = frame.started[index]
				if (started?.length && member.halo.childElementCount < 6) {
					const ring = document.createElement('i')
					ring.className = 'ring'
					ring.style.setProperty('--reach', Math.max(...started.map(note => note.velocity)).toFixed(2))
					ring.addEventListener('animationend', () => ring.remove())
					member.halo.append(ring)
				}
			}
		},
	}
}
