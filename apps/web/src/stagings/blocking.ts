import type { Cast, Frame, StagingFactory } from './staging'

import { backdropAspect, frameSet, Spring, Sprite } from './staging'

import './blocking.css'

/*
 * 走位 (Blocking): the stage is the mixing desk. Where a performer stands is
 * how she sounds: forward of her place she is louder, behind it softer;
 * stage left and right pan her; the wings rest her. A tap gives her the solo.
 */

const words = {
	en: {
		backToPlaces: 'Back to places',
		centred: 'centred',
		coach: 'Drag her forward to bring her up',
		empty: 'Everyone is resting',
		emptyHint: 'Tap one in the wings to call her back',
		front: 'Downstage · louder',
		help: 'Press for a solo, again to share the stage. Arrow keys walk her: down towards the front is louder, up is softer, left and right pan her.',
		left: 'panned left',
		rest: ['Take a', 'rest'],
		resting: 'Resting',
		restingLabel: (name: string) => `${name}, resting in the wings`,
		right: 'panned right',
		solo: 'Solo',
		stage: 'Stage: drag a performer to mix',
		toWings: 'off to the wings',
		volume: 'volume ',
	},
	zh: {
		backToPlaces: '站回原位',
		centred: '居中',
		coach: '拖她到台前，她就更响',
		empty: '全员下台休息了',
		emptyHint: '点侧幕里的她，叫她回来',
		front: '台前 · 更响',
		help: '按一下独奏，再按一下取消。方向键走位：往下到台前更响，往上更轻，左右调声像。',
		left: '偏左',
		rest: ['侧幕', '休息'],
		resting: '休息中',
		restingLabel: (name: string) => `${name}，在侧幕休息`,
		right: '偏右',
		solo: '独奏',
		stage: '舞台：拖动乐手调音量与声像',
		toWings: '去侧幕休息',
		volume: '音量 ',
	},
}

/** Set once someone has moved a performer, so the ghost hand never comes back. */
const hintKey = 'midicon:blocking-hinted'

/** The floor in the painting: the back wall meets it at about v 0.62, the lip is at about 0.815. */
const back = 0.62
const front = 0.815
/** Gain gained per unit of depth forward of her place (the whole floor is about 0.2). */
const slope = 5.5
/** How far a pointer moves before a press becomes a drag. */
const dragThreshold = 6

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x))
/** Performers further downstage are drawn larger, as `layout.ts` draws them. */
const heightAt = (v: number) => 0.17 + clamp((v - 0.64) / 0.16, 0, 1) * 0.045

interface Point {
	u: number
	v: number
}

interface Actor {
	/** What was last sent to the player; null sends it again. */
	applied: null | { gain: number, pan: number }
	bounce: Spring
	/** Clock time of her bow at the curtain call. */
	bowAt: number
	carry: HTMLElement
	cast: Cast
	el: HTMLButtonElement
	home: Point
	label: string
	landedUntil: number
	lift: Spring
	mark: HTMLElement
	pool: HTMLElement
	/** Her height over the height `heightAt` gives her place, so moving keeps her proportions. */
	ratio: number
	shadow: HTMLElement
	sprite: Sprite
	squash: Spring
	swing: Spring
	tag: HTMLElement
	target: Point
	u: Spring
	v: Spring
}

interface Hold {
	actor: Actor
	/** Where she was grabbed, relative to her feet, in set fractions. */
	du: number
	dv: number
	id: number
	moved: number
	rect: DOMRect
	x: number
	y: number
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: HTMLElement) {
	const node = document.createElement(tag)
	node.className = className
	parent?.append(node)
	return node
}

function readHinted() {
	try {
		return localStorage.getItem(hintKey) === '1'
	}
	catch {
		return false
	}
}

const svgNS = 'http://www.w3.org/2000/svg'
const handPath = 'M12 4.5c1.2 0 2.1.9 2.1 2.1v8.1l.6-.2c1-.3 2 .2 2.4 1.1l.2.4.5-.2c1-.3 2 .2 2.4 1.1l.1.3.5-.1c1.1-.2 2.1.5 2.3 1.6l.9 4.9c.4 2.3-.4 4.6-2.1 6.1l-.6.5H13l-4.6-6.1c-.7-.9-.5-2.2.4-2.9.8-.6 1.9-.5 2.6.2l.4.4V6.6c0-1.2.9-2.1 2.2-2.1Z'

export const blocking: StagingFactory = (root, context) => {
	const t = words[context.lang]
	const channels = [...new Set(context.cast.flatMap(cast => cast.performer.channels))]

	// This style takes input, so it speaks for itself instead of leaving it to the programme.
	root.removeAttribute('aria-hidden')
	root.setAttribute('role', 'group')
	root.setAttribute('aria-label', t.stage)

	const set = element('div', 'set', root)
	const backdrop = element('img', 'backdrop', set)
	backdrop.alt = ''
	backdrop.draggable = false
	backdrop.src = `/sets/${context.set}.webp`
	const beam = element('div', 'beam', set)

	// The floor's sound field, shown while someone is carried.
	const guide = document.createElementNS(svgNS, 'svg')
	guide.classList.add('guide')
	guide.setAttribute('viewBox', '0 0 100 100')
	guide.setAttribute('preserveAspectRatio', 'none')
	guide.innerHTML = `
		<defs><linearGradient id="blocking-near" x1="0" x2="0" y1="0" y2="1"><stop class="near-0" offset="0"/><stop class="near-1" offset="1"/></linearGradient></defs>
		<path class="floor" d="M14 ${back * 100} L86 ${back * 100} L97 ${front * 100} L3 ${front * 100} Z" fill="url(#blocking-near)"/>
		<path class="rung" d="M12.4 66.5 L87.6 66.5"/>
		<path class="rung" d="M9.9 71.5 L90.1 71.5"/>
		<path class="rung" d="M7.3 76.5 L92.7 76.5"/>
		<path class="mid" d="M50 ${back * 100} L50 ${front * 100}"/>
		<rect class="wing" height="32" rx="1.2" width="10" x="0" y="52"/>
		<rect class="wing" height="32" rx="1.2" width="10" x="90" y="52"/>`
	set.append(guide)
	const [wingRectLeft, wingRectRight] = guide.querySelectorAll('.wing')
	const guideLabels = element('div', 'guide-labels', set)
	guideLabels.setAttribute('aria-hidden', 'true')
	const frontLabel = element('span', 'front-label', guideLabels)
	frontLabel.textContent = t.front
	const wingLabels = [0, 1].map(() => {
		const label = element('span', 'wing-label', guideLabels)
		label.append(t.rest[0]!, document.createElement('br'), t.rest[1]!)
		return label
	})

	const floorLayer = element('div', 'floor-layer', set)
	const castLayer = element('div', 'cast-layer', set)

	// Each performer's name says the same to a screen reader.
	const readout = element('p', 'readout', set)
	readout.setAttribute('aria-hidden', 'true')
	const readName = element('span', '', readout)
	const readVolume = element('span', '', readout)
	const readValue = element('b', '', readout)
	const readSide = element('span', '', readout)
	let readText = ''
	let readHalf = 0

	const coach = element('div', 'coach', set)
	const hand = document.createElementNS(svgNS, 'svg')
	hand.classList.add('hand')
	hand.setAttribute('viewBox', '0 0 32 32')
	hand.innerHTML = `<path d="${handPath}"/>`
	coach.append(hand)
	element('p', '', coach).textContent = t.coach

	const empty = element('p', 'empty-note', set)
	empty.append(t.empty)
	element('span', '', empty).textContent = t.emptyHint

	const reset = element('button', 'reset', root)
	reset.type = 'button'
	reset.innerHTML = '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9"/><path d="M2.5 2.5v3h3"/></svg>'
	reset.append(t.backToPlaces)

	const help = element('p', 'help', root)
	help.id = `blocking-help-${Math.random().toString(36).slice(2)}`
	help.textContent = t.help

	/**
	 * The floor in set fractions. `measure` moves its sides in to what the
	 * arch shows: on a phone the arch's edges are the wings.
	 */
	const floor = { edgeLeft: 0, edgeRight: 1, left: 0.02, right: 0.98, wingLeft: 0.125, wingRight: 0.875 }
	let setWidth = 1
	let setHeight = 1
	let measured = false

	const actors: Actor[] = []
	let solo: Actor | null = null
	let hold: Hold | null = null
	/** A drag ends with a click on the performer; this one is not a tap. */
	let swallowClick = false
	let hinted = readHinted()
	let playedFor = 0
	let clock = 0
	let lastMood: Frame['mood'] | null = null
	let lastPlayer: ReturnType<typeof context.player> = null
	const flags = new Map<string, boolean>()
	const flag = (name: string, on: boolean) => {
		if (flags.get(name) !== on) {
			flags.set(name, on)
			root.toggleAttribute(`data-${name}`, on)
		}
	}

	const isResting = (point: Point) => point.u < floor.wingLeft || point.u > floor.wingRight
	const atHome = (actor: Actor) => Math.abs(actor.target.u - actor.home.u) < 0.002 && Math.abs(actor.target.v - actor.home.v) < 0.002

	/** Her place in the song's layout, pulled towards the middle when the wings come in, so nobody starts the show resting. */
	function homeOf(cast: Cast): Point {
		const reach = Math.max(0.01, ...context.cast.map(c => Math.abs(c.u - 0.5)))
		const room = Math.min(0.5 - floor.wingLeft, floor.wingRight - 0.5) - 0.04
		return { u: 0.5 + (cast.u - 0.5) * Math.min(1, room / reach), v: cast.v }
	}

	/** Her level and stereo position for where she stands. */
	function mixOf(actor: Actor, u: number, v: number) {
		if (u < floor.wingLeft || u > floor.wingRight) {
			return { gain: 0, pan: 0 }
		}
		// Her own place sounds as the song is written; every step forward or back changes it by the same amount.
		let gain = clamp(1 + (v - actor.home.v) * slope, 0.25, 1.6)
		if (solo) {
			gain *= solo === actor ? 1.15 : 0.12
		}
		// Gentle near the middle, so the song's own places keep most of its stereo picture; well over to one side by the wings.
		const side = clamp((u - 0.5) / (floor.wingRight - 0.5), -1, 1)
		return { gain, pan: Math.sign(side) * side ** 2 * 0.85 }
	}

	function sideOf(pan: number) {
		return Math.abs(pan) < 0.06 ? t.centred : pan < 0 ? t.left : t.right
	}

	function measure() {
		measured = true
		// Nobody rests before the first measure.
		const resting = setWidth > 1 ? actors.filter(actor => isResting(actor.target)) : []
		for (const actor of resting) {
			actor.target = { u: actor.target.u < 0.5 ? -1 : 2, v: actor.target.v }
		}
		const left = Number.parseFloat(set.style.left) || 0
		setWidth = Number.parseFloat(set.style.width) || root.clientWidth
		setHeight = Number.parseFloat(set.style.height) || root.clientHeight
		floor.edgeLeft = Math.max(0, -left / setWidth)
		floor.edgeRight = Math.min(1, (root.clientWidth - left) / setWidth)
		floor.left = floor.edgeLeft + 0.015
		floor.right = floor.edgeRight - 0.015
		// At least a thumb wide, whatever the arch's size.
		const wing = Math.max(0.075, 52 / setWidth)
		floor.wingLeft = Math.max(0.125, floor.edgeLeft + wing)
		floor.wingRight = Math.min(0.875, floor.edgeRight - wing)
		wingRectLeft!.setAttribute('x', String(floor.edgeLeft * 100))
		wingRectLeft!.setAttribute('width', String((floor.wingLeft - floor.edgeLeft) * 100))
		wingRectRight!.setAttribute('x', String(floor.wingRight * 100))
		wingRectRight!.setAttribute('width', String((floor.edgeRight - floor.wingRight) * 100))
		wingLabels[0]!.style.left = `${(floor.edgeLeft + floor.wingLeft) * 50}%`
		wingLabels[1]!.style.left = `${(floor.edgeRight + floor.wingRight) * 50}%`
		for (const actor of actors) {
			const home = homeOf(actor.cast)
			if (atHome(actor)) {
				actor.target = { ...home }
				if (clock === 0) {
					actor.u.value = home.u
				}
			}
			actor.home = home
		}
		// The wings moved with the arch's edges; whoever rested there still does.
		for (const actor of resting) {
			actor.target = wingSlot(actor)
		}
		placeCoach()
	}

	const stopFraming = frameSet(root, set, { u: [0.04, 0.96], v: [0.03, 0.99] })
	// frameSet places the set from its own observer; read it back on the next frame.
	const resize = new ResizeObserver(() => {
		measured = false
	})
	resize.observe(root)

	for (const cast of context.cast) {
		const shadow = element('span', 'shadow', floorLayer)
		const pool = element('span', 'pool', floorLayer)
		const mark = element('span', 'mark', floorLayer)
		for (const spot of [pool, mark]) {
			spot.style.setProperty('--accent', cast.accent)
		}
		const el = element('button', 'actor', castLayer)
		el.type = 'button'
		el.setAttribute('aria-pressed', 'false')
		el.setAttribute('aria-describedby', help.id)
		const carry = element('span', 'carry', el)
		const sprite = new Sprite(cast)
		carry.append(sprite.el)
		const tag = element('span', 'tag', el)
		const zz = element('span', 'zz', el)
		zz.setAttribute('aria-hidden', 'true')
		zz.innerHTML = '<i>z</i><i>Z</i><i>Z</i>'
		const actor: Actor = {
			applied: null,
			bounce: new Spring(0, 320, 14),
			bowAt: Number.POSITIVE_INFINITY,
			carry,
			cast,
			el,
			home: { u: cast.u, v: cast.v },
			label: '',
			landedUntil: 0,
			lift: new Spring(0, 300, 22),
			mark,
			pool,
			ratio: cast.height / heightAt(cast.v),
			shadow,
			sprite,
			squash: new Spring(0, 420, 12),
			swing: new Spring(0, 90, 6),
			tag,
			target: { u: cast.u, v: cast.v },
			u: new Spring(cast.u, 240, 26),
			v: new Spring(cast.v, 240, 26),
		}
		el.addEventListener('pointerdown', event => grab(actor, event))
		el.addEventListener('pointermove', drag)
		el.addEventListener('pointerup', release)
		el.addEventListener('pointercancel', release)
		el.addEventListener('lostpointercapture', release)
		el.addEventListener('click', () => {
			if (swallowClick) {
				swallowClick = false
				return
			}
			tap(actor)
		})
		el.addEventListener('keydown', event => nudge(actor, event))
		actors.push(actor)
	}
	measure()

	// ---------- Moving them ----------

	function dismissCoach() {
		if (hinted) {
			return
		}
		hinted = true
		try {
			localStorage.setItem(hintKey, '1')
		}
		catch {}
	}

	function grab(actor: Actor, event: PointerEvent) {
		if (hold || event.button !== 0) {
			return
		}
		swallowClick = false
		actor.el.setPointerCapture(event.pointerId)
		const rect = set.getBoundingClientRect()
		hold = {
			actor,
			du: actor.target.u - (event.clientX - rect.left) / rect.width,
			dv: actor.target.v - (event.clientY - rect.top) / rect.height,
			id: event.pointerId,
			moved: 0,
			rect,
			x: event.clientX,
			y: event.clientY,
		}
	}

	function drag(event: PointerEvent) {
		if (!hold || event.pointerId !== hold.id) {
			return
		}
		hold.moved = Math.max(hold.moved, Math.hypot(event.clientX - hold.x, event.clientY - hold.y))
		if (hold.moved < dragThreshold) {
			return
		}
		const { actor, rect } = hold
		if (!actor.el.classList.contains('held')) {
			actor.el.classList.add('held')
			dismissCoach()
		}
		actor.target.u = clamp((event.clientX - rect.left) / rect.width + hold.du, floor.left, floor.right)
		actor.target.v = clamp((event.clientY - rect.top) / rect.height + hold.dv, back, front)
	}

	function release(event: PointerEvent) {
		if (!hold || event.pointerId !== hold.id) {
			return
		}
		const { actor, moved } = hold
		hold = null
		actor.el.classList.remove('held')
		if (moved < dragThreshold) {
			// A tap: the click that follows toggles her solo.
			return
		}
		swallowClick = true
		settle(actor)
	}

	/** Where she lands: a free place in the wing she was taken to, or exactly her own place if dropped near it. */
	function settle(actor: Actor) {
		const { home, target } = actor
		if (isResting(target)) {
			actor.target = wingSlot(actor)
			if (solo === actor) {
				solo = null
			}
			actor.landedUntil = clock + 1.6
		}
		else if (Math.abs(target.u - home.u) < 0.02 && Math.abs(target.v - home.v) < 0.012) {
			actor.target = { ...home }
		}
		// A little squash and a puff of stage dust.
		actor.squash.velocity = -5
		puff(actor.target)
	}

	/** The free place in her wing nearest where she was dropped, so resting performers queue instead of piling up. */
	function wingSlot(actor: Actor): Point {
		const left = actor.target.u < 0.5
		const centre = left ? (floor.edgeLeft + floor.wingLeft) / 2 : (floor.edgeRight + floor.wingRight) / 2
		const slots = Array.from({ length: 6 }, (_, k) => ({
			u: centre + (k % 2 ? 0.018 : -0.018) * (left ? -1 : 1),
			v: back + 0.025 + k * 0.032,
		}))
		const taken = actors.filter(other => other !== actor && isResting(other.target)).map(other => other.target)
		const free = slots.filter(slot => !taken.some(spot => Math.abs(spot.u - slot.u) < 0.01 && Math.abs(spot.v - slot.v) < 0.01))
		const near = (slot: Point) => Math.abs(slot.v - actor.target.v)
		return (free.length > 0 ? free : slots).sort((a, b) => near(a) - near(b))[0]!
	}

	function tap(actor: Actor) {
		if (isResting(actor.target)) {
			// Called back from the wings to her own place.
			actor.target = { ...actor.home }
			actor.bounce.velocity += 3
		}
		else {
			solo = solo === actor ? null : actor
			actor.bounce.velocity += 2.6
		}
	}

	const steps: Record<string, Point> = {
		ArrowDown: { u: 0, v: 0.02 },
		ArrowLeft: { u: -0.04, v: 0 },
		ArrowRight: { u: 0.04, v: 0 },
		ArrowUp: { u: 0, v: -0.02 },
	}

	/** Arrow keys walk the focused performer; the page's own arrow keys (seeking) wait until focus leaves her. */
	function nudge(actor: Actor, event: KeyboardEvent) {
		const step = steps[event.key]
		if (!step || event.altKey || event.ctrlKey || event.metaKey) {
			return
		}
		// The page skips keys a style has handled, so this doesn't also seek.
		event.preventDefault()
		dismissCoach()
		const { target } = actor
		if (isResting(target)) {
			const inward = target.u < 0.5 ? step.u > 0 : step.u < 0
			if (!inward) {
				return
			}
			actor.target = { u: target.u < 0.5 ? floor.wingLeft + 0.03 : floor.wingRight - 0.03, v: clamp(target.v, back, front) }
			actor.bounce.velocity += 2
			return
		}
		actor.target = {
			u: clamp(target.u + step.u, floor.left, floor.right),
			v: clamp(target.v + step.v, back, front),
		}
		if (isResting(actor.target)) {
			settle(actor)
		}
	}

	function puff(at: Point) {
		for (let i = 0; i < 7; i += 1) {
			const dot = element('span', 'puff', castLayer)
			dot.style.left = `${at.u * 100}%`
			dot.style.top = `${at.v * 100}%`
			const angle = Math.PI * (0.05 + (i / 6) * 0.9)
			dot.style.setProperty('--dx', `${Math.cos(angle) * setWidth * 0.035 * (i % 2 ? 1 : -1)}px`)
			dot.style.setProperty('--dy', `${-Math.sin(angle) * setWidth * 0.012}px`)
			dot.addEventListener('animationend', () => dot.remove())
		}
	}

	reset.addEventListener('click', () => {
		solo = null
		for (const [index, actor] of actors.entries()) {
			actor.target = { ...actor.home }
			actor.bowAt = clock + index * 0.06
		}
	})

	// ---------- The first move, shown once ----------

	function placeCoach() {
		// The back row's middle performer has the furthest to come forward.
		const pick = [...actors].sort((a, b) => a.home.v - b.home.v || Math.abs(a.home.u - 0.5) - Math.abs(b.home.u - 0.5))[0]
		if (!pick) {
			return
		}
		const height = heightAt(pick.home.v) * pick.ratio
		coach.style.left = `${pick.home.u * 100}%`
		coach.style.top = `${(pick.home.v - height * 0.45) * 100}%`
		// The words sit over her head; the hand carries her to the lip.
		coach.style.setProperty('--head', `${height * 0.55 * setHeight + 12}px`)
		coach.style.setProperty('--to-y', `${(front - 0.015 - pick.home.v + height * 0.1) * setHeight}px`)
	}

	// ---------- Every frame ----------

	/** What a resting or carried performer is told: nothing is playing for her. */
	const quiet: Frame = { dt: 0, levels: [], mood: 'paused', playing: false, started: [], time: 0 }

	function frame(f: Frame) {
		clock += f.dt
		if (!measured) {
			measure()
		}
		const player = context.player()
		if (player !== lastPlayer) {
			// A player that has just arrived has heard none of this yet.
			lastPlayer = player
			for (const actor of actors) {
				actor.applied = null
			}
		}
		if (f.mood === 'ended' && lastMood !== 'ended') {
			// A bow down the line.
			const line = [...actors].sort((a, b) => a.u.value - b.u.value)
			for (const [index, actor] of line.entries()) {
				actor.bowAt = clock + 0.3 + index * 0.12
			}
		}
		lastMood = f.mood
		if (f.playing) {
			playedFor += f.dt
		}
		quiet.dt = f.dt
		quiet.time = f.time

		const carried = hold && hold.moved >= dragThreshold ? hold.actor : null
		for (const actor of actors) {
			const held = carried === actor
			const u = actor.u.step(actor.target.u, f.dt)
			const v = actor.v.step(actor.target.v, f.dt)
			// Carried, she swings like a pendulum from where she is held.
			const swing = actor.swing.step(held ? clamp(-actor.u.velocity * setWidth * 0.045, -28, 28) : 0, f.dt)
			const lift = actor.lift.step(held ? 1 : 0, f.dt)
			const squash = actor.squash.step(0, f.dt)
			if (clock >= actor.bowAt) {
				actor.bowAt = Number.POSITIVE_INFINITY
				actor.bounce.velocity += 3
			}
			const bounce = Math.max(0, actor.bounce.step(0, f.dt))
			const resting = u < floor.wingLeft || u > floor.wingRight
			const mix = mixOf(actor, u, v)
			const level = f.playing && mix.gain > 0 ? f.levels[actor.cast.index] ?? 0 : 0
			actor.sprite.frame(resting || held ? quiet : f)
			const height = heightAt(v) * actor.ratio

			const { el } = actor
			el.style.left = `${u * 100}%`
			el.style.top = `${v * 100}%`
			el.style.height = `${height * 100}%`
			el.style.width = `${height * actor.cast.aspect / backdropAspect * 100}%`
			el.style.zIndex = String(Math.round(v * 1000) + (held ? 1000 : 0))
			el.style.setProperty('--lift', `${(lift * setHeight * 0.045).toFixed(2)}px`)
			const carry = actor.carry.style
			carry.setProperty('--bounce', `${(bounce * setHeight * 0.06).toFixed(2)}px`)
			carry.setProperty('--swing', `${swing.toFixed(2)}deg`)
			carry.setProperty('--land-x', (1 - squash * 0.05).toFixed(3))
			carry.setProperty('--land-y', (1 + squash * 0.08).toFixed(3))
			carry.setProperty('--origin', held || Math.abs(swing) > 0.6 ? '50% 8%' : '50% 100%')
			el.classList.toggle('resting', resting)
			el.classList.toggle('landed', resting && clock < actor.landedUntil)
			el.classList.toggle('solo', solo === actor)
			el.classList.toggle('muted', solo !== null && solo !== actor && !resting)
			const tagText = resting ? t.resting : t.solo
			if (actor.tag.textContent !== tagText) {
				actor.tag.textContent = tagText
			}

			for (const spot of [actor.shadow, actor.pool]) {
				spot.style.left = `${u * 100}%`
				spot.style.top = `${v * 100}%`
			}
			const footprint = height * Math.min(1.25, actor.cast.aspect) * 0.7 / backdropAspect
			actor.shadow.style.width = `${footprint * (1 - lift * 0.3) * 100}%`
			actor.shadow.style.opacity = (resting ? 0.45 : 0.85 - lift * 0.4).toFixed(2)
			actor.pool.style.width = `${footprint * (0.75 + Math.min(1.6, mix.gain) * 0.5) * 100}%`
			actor.pool.style.opacity = (resting ? 0 : Math.min(1, 0.12 + mix.gain * 0.18 + level * 0.5)).toFixed(3)
			// Her own place, while she is carried away from it.
			actor.mark.classList.toggle('on', held && !atHome(actor))
			actor.mark.style.left = `${actor.home.u * 100}%`
			actor.mark.style.top = `${actor.home.v * 100}%`
			actor.mark.style.width = `${footprint * 100}%`

			if (player && (!actor.applied || Math.abs(mix.gain - actor.applied.gain) > 0.01 || Math.abs(mix.pan - actor.applied.pan) > 0.02)) {
				player.mix(actor.cast.performer.channels, mix.gain, mix.pan)
				actor.applied = mix
			}

			const settled = mixOf(actor, actor.target.u, actor.target.v)
			const label = isResting(actor.target)
				? t.restingLabel(actor.cast.name)
				: `${actor.cast.name}${context.lang === 'zh' ? '，' : ', '}${t.volume}${Math.round(settled.gain * 100)}%${context.lang === 'zh' ? '，' : ', '}${sideOf(settled.pan)}`
			if (label !== actor.label) {
				actor.label = label
				el.setAttribute('aria-label', label)
			}
			const pressed = String(solo === actor)
			if (el.getAttribute('aria-pressed') !== pressed) {
				el.setAttribute('aria-pressed', pressed)
			}

			if (held) {
				const text = resting ? `${actor.cast.name}|${t.toWings}` : `${actor.cast.name}|${Math.round(mix.gain * 100)}|${sideOf(mix.pan)}`
				if (text !== readText) {
					readText = text
					readName.textContent = actor.cast.name
					readVolume.textContent = resting ? ` · ${t.toWings}` : ` · ${t.volume}`
					readValue.textContent = resting ? '' : `${Math.round(mix.gain * 100)}%`
					readSide.textContent = resting ? '' : ` · ${sideOf(mix.pan)}`
					readHalf = readout.offsetWidth / 2 + 8
				}
				// Kept inside the arch when she is carried to its edge.
				const half = readHalf
				const visibleLeft = floor.edgeLeft * setWidth
				const visibleRight = floor.edgeRight * setWidth
				readout.style.left = `${clamp(u * setWidth, visibleLeft + half, visibleRight - half)}px`
				readout.style.top = `${(v - height) * setHeight - lift * setHeight * 0.045 - 14}px`
			}
		}

		if (solo) {
			// The cone is as wide as she is where it meets the floor, from a lamp just above the arch.
			const reach = (solo.v.value + 0.025) * setHeight
			const half = heightAt(solo.v.value) * solo.ratio * Math.min(1.2, solo.cast.aspect) * setHeight * 0.6
			const edge = Math.atan(half / (reach * 1.12))
			beam.style.left = `${solo.u.value * 100}%`
			beam.style.height = `${reach}px`
			beam.style.width = `${Math.tan(edge * 1.35) * reach * 1.12 * 2}px`
			beam.style.setProperty('--edge', `${(edge * 180 / Math.PI).toFixed(2)}deg`)
		}
		const moved = solo !== null || actors.some(actor => !atHome(actor))
		flag('dragging', carried !== null)
		flag('solo', solo !== null)
		flag('moved', moved && carried === null)
		flag('empty', actors.length > 0 && carried === null && actors.every(actor => isResting(actor.target)))
		flag('coach', !hinted && f.playing && playedFor > 2.5)
	}

	return {
		dispose() {
			stopFraming()
			resize.disconnect()
			// The next style, or the next song, starts from the sound as written.
			context.player()?.mix(channels, 1, 0)
			root.replaceChildren()
			root.removeAttribute('role')
			root.removeAttribute('aria-label')
			for (const name of flags.keys()) {
				root.removeAttribute(`data-${name}`)
			}
			root.setAttribute('aria-hidden', 'true')
		},
		frame,
	}
}
