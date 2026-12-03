import type { Cast, StagingFactory } from './staging'

import { backdropAspect, Spring, Sprite } from './staging'

import './premiere.css'

/*
 * 首映 · Premiere: the song plays like a short film inside the arch. Titles
 * over the opening bars; each performer walks on at their first note under a
 * follow-spot, with a camera push-in and a caption; the camera settles on the
 * whole company; and the credits roll over the last bars, stopping on 终 / Fin
 * as the last note ends, so they have been read before the curtain comes down.
 * Every shot is worked out from the song's clock, so a seek, a pause or a
 * rebuild lands in the right one.
 */

const words = {
	en: {
		cast: 'The Cast',
		enter: 'Enter',
		fin: 'Fin',
		music: 'Music',
		opening: 'Opening',
		players: (count: number) => count === 1 ? 'A solo' : `${count} players`,
		presents: 'Midicon presents',
	},
	zh: {
		cast: '演出阵容',
		enter: '登场',
		fin: '终',
		music: '曲目',
		opening: '开场',
		players: (count: number) => count === 1 ? '独奏' : `${count} 位乐手`,
		presents: 'Midicon 呈现',
	},
}

/** The backdrop's own size in pixels; the camera scales it. */
const paintedHeight = 1122
/** The letterbox bars while the film runs, as fractions of the arch's height. */
const barTop = 0.075
const barBottom = 0.07
/** The shortest time the opening titles stay up, for a song whose first note comes at once. */
const titleTime = 4.6
/** The longest an entrance's caption and close-up last. */
const closeUpTime = 3.4
/** Performers whose first notes are this close walk on together. */
const together = 0.6
/** Where the camera rests, as a point on the painting. */
const homeV = 0.56

/** Where a performer's spot sits, and how wide, as fractions of the painting. */
function spotOf(member: Cast) {
	const width = member.height * member.aspect / backdropAspect
	return { rx: width * 0.8, ry: member.height * 0.62, x: member.u, y: member.v - member.height * 0.48 }
}

function clamp(value: number, low: number, high: number) {
	return Math.min(high, Math.max(low, value))
}

/** 0 before `from`, 1 after `to`, and an eased step between. */
function ramp(time: number, from: number, to: number) {
	const x = clamp((time - from) / (to - from), 0, 1)
	return x * x * (3 - 2 * x)
}

/** Overshoots a little before settling at 1, like a performer hopping into place. */
function backOut(x: number) {
	return 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2
}

/** The credits' pace: steady, then slowing to a stop on 终 / Fin. */
function glide(x: number) {
	return x < 0.6 ? x * 1.25 : 0.75 + 1.25 * (x - 0.6) - 1.5625 * (x - 0.6) ** 2
}

function joinNames(names: string[], lang: 'en' | 'zh') {
	if (lang === 'zh' || names.length < 2) {
		return names.join('、')
	}
	return `${names.slice(0, -1).join(', ')} & ${names.at(-1)}`
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
	const node = document.createElement(tag)
	node.className = className
	if (text !== undefined) {
		node.textContent = text
	}
	return node
}

function face(member: Cast) {
	const node = element('span', 'face')
	node.style.setProperty('--accent', member.accent)
	const image = element('img', '')
	image.alt = ''
	image.draggable = false
	image.src = member.src
	node.append(image)
	return node
}

interface Entrance {
	at: number
	caption: HTMLElement | null
	/** When its caption and close-up start and end; the same time when it has none. */
	from: number
	members: Cast[]
	to: number
}

/** Where each sparkle of an entrance flies, in the painting's pixels from the performer's chest. */
const sparkles = [[-118, -70, 22], [-84, -138, 14], [12, -168, 18], [96, -128, 13], [124, -54, 20], [-30, -112, 10]] as const

export const premiere: StagingFactory = (root, context) => {
	const { cast, lang, song } = context
	const other = lang === 'zh' ? 'en' : 'zh'
	const say = words[lang]
	const otherLang = other === 'zh' ? 'zh-CN' : 'en'

	// ---------- The running order ----------

	const firsts = cast.map(member => member.performer.notes[0]?.start ?? 0)
	const order = [...cast].sort((a, b) => firsts[a.index]! - firsts[b.index]!)
	const opening = order.length > 0 ? firsts[order[0]!.index]! : 0
	// Titles run to the first note, or a few seconds into the music when it starts at once.
	const titleEnd = Math.min(Math.max(opening, titleTime), Math.max(2.5, song.duration * 0.4))
	// The credits take the last bars and land on Fin as the last note ends.
	const rollTime = clamp(5.5 + cast.length * 0.5, 7, 10)
	const creditsFrom = Math.max(Math.min(titleEnd + 2, song.duration - 3), song.duration - rollTime)

	const entrances: Entrance[] = []
	for (const member of order) {
		const at = firsts[member.index]!
		const last = entrances.at(-1)
		// Everyone who starts under the titles is introduced together once they clear.
		if (last && (at < titleEnd || at - last.at < together)) {
			last.members.push(member)
		}
		else {
			entrances.push({ at, caption: null, from: at, members: [member], to: at })
		}
	}
	for (const [index, entrance] of entrances.entries()) {
		entrance.from = index === 0 ? Math.max(entrance.at, titleEnd - 0.5) : entrance.at
	}
	for (const [index, entrance] of entrances.entries()) {
		entrance.to = Math.min(entrance.from + closeUpTime, entrances[index + 1]?.from ?? Number.POSITIVE_INFINITY, creditsFrom)
		// Too short to read: they walk on without a close-up.
		if (entrance.to - entrance.from < 1.2) {
			entrance.to = entrance.from
		}
	}

	// ---------- The set and the performers ----------

	const nodes: HTMLElement[] = []
	const world = element('div', 'world')
	const backdrop = element('img', 'backdrop')
	backdrop.alt = ''
	backdrop.draggable = false
	backdrop.src = `/sets/${context.set}.webp`

	const actors = cast.map((member) => {
		const pool = element('span', 'pool')
		pool.style.left = `${member.u * 100}%`
		pool.style.top = `${member.v * 100}%`
		pool.style.setProperty('--accent', member.accent)
		const holder = element('div', 'actor')
		holder.style.left = `${member.u * 100}%`
		holder.style.top = `${member.v * 100}%`
		holder.style.height = `${member.height * 100}%`
		holder.style.aspectRatio = String(member.aspect)
		holder.style.zIndex = String(10 + Math.round(member.v * 100))
		holder.style.setProperty('--accent', member.accent)
		const burst = element('span', 'burst')
		for (const [x, y, size] of sparkles) {
			const sparkle = element('i', '')
			sparkle.style.setProperty('--x', `${x}px`)
			sparkle.style.setProperty('--y', `${y}px`)
			sparkle.style.setProperty('--size', `${size}px`)
			burst.append(sparkle)
		}
		const sprite = new Sprite(member)
		holder.append(element('span', 'ring'), sprite.el, burst)
		// Whoever plays under the titles waits in the dark, and walks on as they clear.
		const first = firsts[member.index]!
		const enters = first < titleEnd ? Math.max(first, entrances[0]!.from) : first
		return { enters, holder, member, pool, sprite }
	})

	// The follow-spot: darkness with up to three holes, and a warm light in them.
	const spot = element('div', 'spot')
	const glow = element('div', 'glow')
	world.append(backdrop, ...actors.map(actor => actor.pool), ...actors.map(actor => actor.holder), spot, glow)

	const shade = element('div', 'shade')
	const vignette = element('div', 'vignette')
	const grain = element('div', 'grain')
	// The letterbox: the dark around a window shaped like the arch, so the top bar curves with it.
	const matte = element('div', 'matte')

	// ---------- Opening titles ----------

	const titles = element('div', 'titles')
	titles.append(
		element('p', 'kicker', say.presents),
		element('span', 'rule'),
		element('p', 'title', context.title),
		element('p', 'byline', [context.byline, say.players(cast.length)].filter(Boolean).join(' · ')),
	)

	// ---------- Captions: who just walked on ----------

	const lower = element('div', 'lower')
	for (const [index, entrance] of entrances.entries()) {
		if (entrance.to <= entrance.from) {
			continue
		}
		const { members } = entrance
		const few = members.length <= 3
		const caption = element('div', 'caption')
		caption.style.visibility = 'hidden'
		const faces = element('div', 'faces')
		faces.append(...members.slice(0, 5).map(face))
		const text = element('div', 'words')
		text.append(
			element('p', 'kicker', index === 0 ? say.opening : say.enter),
			element('p', 'name', few ? joinNames(members.map(member => member.name), lang) : say.players(members.length)),
		)
		if (few) {
			const others = element('p', 'other', joinNames(members.map(member => member.otherName), other))
			others.lang = otherLang
			text.append(others)
		}
		caption.append(faces, text)
		lower.append(caption)
		entrance.caption = caption
	}

	// ---------- End credits ----------

	const credits = element('div', 'credits')
	credits.style.visibility = 'hidden'
	const roll = element('div', 'roll')
	const list = element('ol', 'cast')
	for (const member of order) {
		const row = element('li', '')
		const otherName = element('span', 'other', member.otherName)
		otherName.lang = otherLang
		row.append(face(member), element('span', 'name', member.name), element('span', 'leader'), otherName)
		list.append(row)
	}
	const fin = element('div', 'fin')
	const finOther = element('p', 'other', words[other].fin)
	finOther.lang = otherLang
	fin.append(element('p', 'mark', say.fin), element('span', 'rule'), finOther)
	roll.append(element('p', 'kicker', say.cast), list, element('p', 'kicker', say.music), element('p', 'piece', context.title))
	if (context.byline) {
		roll.append(element('p', 'by', context.byline))
	}
	roll.append(fin)
	credits.append(roll)

	nodes.push(world, vignette, shade, grain, matte, titles, lower, credits)
	root.append(...nodes)

	// ---------- Measuring the arch ----------

	// The cast's width on the painting, so the wide shot holds all of them.
	let castLeft = 1
	let castRight = 0
	for (const member of cast) {
		const half = member.height * member.aspect / backdropAspect / 2
		castLeft = Math.min(castLeft, member.u - half)
		castRight = Math.max(castRight, member.u + half)
	}
	const castCentre = cast.length > 0 ? (castLeft + castRight) / 2 : 0.5
	const castSpan = cast.length > 0 ? clamp(castRight - castLeft + 0.12, 0.5, 1) : 1

	let width = 0
	let height = 0
	/** The painting's height in the wide shot. */
	let base = 1
	let rollFrom = 0
	let rollTo = 0
	const measure = () => {
		width = root.clientWidth
		height = root.clientHeight
		const film = height * (1 - barTop - barBottom)
		// A landscape arch shows most of the painting; a tall one the cast's width at least.
		const wide = Math.max(film / 0.8, width / (0.84 * backdropAspect))
		base = Math.max(film, width / backdropAspect, Math.min(wide, width / (castSpan * backdropAspect)))
		rollFrom = height
		rollTo = height * 0.5 - (fin.offsetTop + fin.offsetHeight * 0.42)
	}
	const observer = new ResizeObserver(measure)
	observer.observe(root)
	observer.observe(roll)
	measure()

	// ---------- The camera ----------

	const camera = { u: new Spring(0.5, 3.2, 3.6), v: new Spring(homeV, 3.2, 3.6), z: new Spring(1, 3.2, 3.6) }
	const light = new Spring(0, 6, 5)
	const slots = [0, 1, 2].map(() => ({
		on: new Spring(0, 9, 6),
		rx: new Spring(0.05, 9, 6),
		ry: new Spring(0.1, 9, 6),
		x: new Spring(0.5, 9, 6),
		y: new Spring(0.5, 9, 6),
	}))
	let lean = castCentre
	let dim = 0
	let previous = Number.NaN
	let playing: boolean | null = null

	// Hidden by visibility, not `hidden`, so the credits keep their layout for `measure`.
	const show = (node: HTMLElement, shown: boolean) => {
		const visibility = shown ? '' : 'hidden'
		if (node.style.visibility !== visibility) {
			node.style.visibility = visibility
		}
	}

	return {
		dispose() {
			observer.disconnect()
			for (const node of nodes) {
				node.remove()
			}
		},

		frame(frame) {
			const time = frame.time
			const ended = frame.mood === 'ended'
			// A first frame or a seek cuts to the shot instead of panning there.
			const cut = !(Math.abs(time - previous) < 1)
			previous = time

			// Performers walk on at their first note, with a little burst of sparkles.
			for (const actor of actors) {
				const since = time - actor.enters
				const enter = clamp((since + 0.05) / 0.8, 0, 1)
				const pop = backOut(enter)
				const burst = clamp(since / 1.1, 0, 1)
				const style = actor.holder.style
				style.opacity = Math.min(1, enter * 2.5).toFixed(3)
				style.setProperty('--rise', `${((1 - pop) * 12).toFixed(2)}%`)
				style.setProperty('--grow', (0.84 + 0.16 * pop).toFixed(3))
				style.setProperty('--travel', (1 - (1 - burst) ** 3).toFixed(3))
				style.setProperty('--twinkle', (burst > 0 && burst < 1 ? Math.sin(Math.PI * burst) : 0).toFixed(3))
				actor.sprite.frame(frame)
				const level = frame.playing ? frame.levels[actor.member.index] ?? 0 : 0
				actor.pool.style.setProperty('--level', level.toFixed(3))
			}

			// Opening titles.
			const titlesOut = 1 - ramp(time, titleEnd - 0.9, titleEnd)
			show(titles, titlesOut > 0)
			if (titlesOut > 0) {
				// Stopped at the very start, the titles stand in full instead of waiting in the dark.
				const still = !frame.playing && time < 0.05 ? 1 : 0
				titles.style.setProperty('--kicker', Math.max(still, ramp(time, 0.1, 0.9)).toFixed(3))
				titles.style.setProperty('--title', Math.max(still, ramp(time, 0.3, 1.7)).toFixed(3))
				titles.style.setProperty('--byline', Math.max(still, ramp(time, 1, 1.9)).toFixed(3))
				titles.style.setProperty('--out', titlesOut.toFixed(3))
			}

			// Captions.
			let active: Entrance | null = null
			for (const entrance of entrances) {
				const on = entrance.from <= time && time < entrance.to
				if (on) {
					active = entrance
				}
				if (entrance.caption) {
					show(entrance.caption, on)
					if (on) {
						entrance.caption.style.setProperty('--in', ramp(time, entrance.from, entrance.from + 0.8).toFixed(3))
						entrance.caption.style.setProperty('--out', ramp(time, entrance.to - 0.6, entrance.to).toFixed(3))
					}
				}
			}

			// Where the camera wants to be.
			const credited = ended || time >= creditsFrom
			let u = castCentre
			let v = homeV
			let z = 1
			let lit = 0
			if (credited) {
				// Back to the wide shot, still, under the credits.
				z = 1
			}
			else if (active && active.members.length <= 3) {
				const members = active.members
				let left = 1
				let right = 0
				let tallest = 0
				let feet = 0
				for (const member of members) {
					const half = member.height * member.aspect / backdropAspect / 2
					left = Math.min(left, member.u - half)
					right = Math.max(right, member.u + half)
					tallest = Math.max(tallest, member.height)
					feet += member.v / members.length
				}
				const film = height * (1 - barTop - barBottom)
				u = (left + right) / 2
				v = feet - tallest * 0.46
				z = clamp(Math.min(0.46 * film / (tallest * base), 0.72 * width / ((right - left) * base * backdropAspect)), 1.12, 2.1)
				lit = 1
				for (const [index, slot] of slots.entries()) {
					const target = spotOf(members[index] ?? members[0]!)
					const on = index < members.length ? 1 : 0
					for (const [key, value] of [['rx', target.rx], ['ry', target.ry], ['x', target.x], ['y', target.y], ['on', on]] as const) {
						if (cut) {
							slot[key].value = value
							slot[key].velocity = 0
						}
						else {
							slot[key].step(value, frame.dt)
						}
					}
				}
			}
			else if (time < titleEnd) {
				// A slow push-in under the titles.
				z = 1 + 0.05 * ramp(time, 0, titleEnd)
			}
			else {
				// The whole company: lean a little toward whoever is loudest, and drift.
				let total = 0
				let sum = 0
				for (const actor of actors) {
					const weight = time >= actor.enters ? (frame.levels[actor.member.index] ?? 0) ** 3 : 0
					total += weight
					sum += actor.member.u * weight
				}
				lean += ((total > 0.05 ? sum / total : castCentre) - lean) * Math.min(1, frame.dt * 0.6)
				u = castCentre + (lean - castCentre) * 0.35 + Math.sin(time * 0.13) * 0.012
				v = homeV + Math.cos(time * 0.1) * 0.008
				z = 1.04
			}

			if (cut) {
				for (const [spring, value] of [[camera.u, u], [camera.v, v], [camera.z, z], [light, lit]] as const) {
					spring.value = value
					spring.velocity = 0
				}
			}
			else {
				camera.u.step(u, frame.dt)
				camera.v.step(v, frame.dt)
				camera.z.step(z, frame.dt)
				light.step(lit, frame.dt)
			}

			// Letterbox bars come in as the titles clear, and go as the credits begin.
			const bars = ramp(time, titleEnd - 1.2, titleEnd + 0.6) * (1 - (ended ? 1 : ramp(time, creditsFrom, creditsFrom + 1.6)))
			const barTopPx = height * barTop * bars
			const barBottomPx = height * barBottom * bars
			show(matte, bars > 0.001)
			matte.style.top = `${barTopPx.toFixed(1)}px`
			matte.style.bottom = `${barBottomPx.toFixed(1)}px`

			// Place the painting: never smaller than the picture between the bars.
			const seen = height - barTopPx - barBottomPx
			const painted = Math.max(base * camera.z.value, seen, width / backdropAspect)
			const paintedWidth = painted * backdropAspect
			const x = clamp(width / 2 - camera.u.value * paintedWidth, width - paintedWidth, 0)
			const y = clamp(barTopPx + seen * 0.5 - camera.v.value * painted, height - barBottomPx - painted, barTopPx)
			world.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(painted / paintedHeight).toFixed(4)})`

			const strength = Math.max(0, light.value)
			spot.style.opacity = strength.toFixed(3)
			glow.style.opacity = strength.toFixed(3)
			if (strength > 0.002) {
				const holes = slots.map((slot) => {
					const on = clamp(slot.on.value, 0, 1)
					const size = `${Math.max(0.1, slot.rx.value * on * 100).toFixed(2)}% ${Math.max(0.1, slot.ry.value * on * 100).toFixed(2)}%`
					return `ellipse ${size} at ${(slot.x.value * 100).toFixed(2)}% ${(slot.y.value * 100).toFixed(2)}%`
				})
				// The dark multiplies the stage; white where the light falls leaves it as it is.
				spot.style.backgroundImage = holes.map(hole => `radial-gradient(${hole}, #fff 42%, transparent)`).join(', ')
				glow.style.backgroundImage = holes.map(hole => `radial-gradient(${hole}, rgb(255 214 160 / 0.2), transparent)`).join(', ')
			}

			// The house goes dark for the titles and the credits, and a little for a pause.
			dim += ((frame.mood === 'paused' ? 0.22 : 0) - dim) * Math.min(1, frame.dt * 5)
			const progress = ended ? 1 : clamp((time - creditsFrom) / Math.max(0.1, song.duration - creditsFrom), 0, 1)
			const darkness = Math.max(
				0.6 * (1 - ramp(time, titleEnd - 0.9, titleEnd + 0.5)),
				credited ? (0.64 + 0.1 * progress) * (ended ? 1 : ramp(time, creditsFrom - 0.2, creditsFrom + 1.4)) : 0,
			)
			const house = darkness + (1 - darkness) * dim
			show(shade, house > 0.002)
			shade.style.opacity = house.toFixed(3)

			// The credits roll.
			show(credits, credited)
			if (credited) {
				roll.style.transform = `translateY(${(rollFrom + (rollTo - rollFrom) * glide(progress)).toFixed(1)}px)`
				roll.style.setProperty('--fin', ramp(progress, 0.82, 1).toFixed(3))
			}

			if (playing !== frame.playing) {
				playing = frame.playing
				grain.style.animationPlayState = playing ? 'running' : 'paused'
			}
		},
	}
}
