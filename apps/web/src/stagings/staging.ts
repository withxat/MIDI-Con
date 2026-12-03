import type { Player } from '../audio/player'
import type { Lang } from '../i18n'
import type { InstrumentCategory } from '../song/instruments'
import type { Note, Performer, Song } from '../song/song'
import type { SetName } from '../stage/sets'
import type { StageMood } from '../stage/view'

import { messages } from '../i18n'
import { instrumentById } from '../song/instruments'
import { getArtwork } from '../stage/artwork'
import { layoutStage } from '../stage/layout'

/*
 * A stage style draws the show in the page instead of in three.js. It builds
 * what it needs in `root`, is told about every frame, and is thrown away and
 * built again when the song, its caption, or the page's language changes.
 */

/** What a stage style is told each frame. */
export interface Frame {
	/** Seconds since the last frame, at most 0.05. */
	dt: number
	/** How strongly each performer is sounding, 0-1, by index in `song.performers`. */
	levels: number[]
	mood: StageMood
	playing: boolean
	/** The notes each performer began since the last frame; none across a seek. */
	started: Note[][]
	time: number
}

export interface Staging {
	dispose: () => void
	frame: (frame: Frame) => void
}

export interface StagingContext {
	/** The song's name and byline as the programme prints them. */
	byline: string
	cast: Cast[]
	lang: Lang
	/** The player, once its instruments have loaded. */
	player: () => null | Player
	/** Moves the music to `time` seconds, as the transport would. */
	seek: (time: number) => void
	/** This visit's set, whose picture is `/sets/<set>.webp`. */
	set: SetName
	song: Song
	title: string
	/** Plays or pauses, as the transport's button would. */
	toggle: () => void
}

export type StagingFactory = (root: HTMLElement, context: StagingContext) => Staging

/** A performer with their picture, their colour, and where `layout.ts` stands them on the set. */
export interface Cast {
	accent: string
	/** The picture's width over its height. */
	aspect: number
	category: InstrumentCategory
	/** Sprite height as a fraction of the backdrop's height. */
	height: number
	index: number
	/** The instrument's name in the page's language, and in the other one. */
	name: string
	otherName: string
	performer: Performer
	src: string
	/** Where the feet touch the floor, 0-1 across and down the backdrop. */
	u: number
	v: number
}

export function castOf(song: Song, lang: Lang): Cast[] {
	const placements = layoutStage(song.performers.map(performer => performer.category))
	const other = lang === 'zh' ? 'en' : 'zh'
	return song.performers.map((performer, index) => {
		const art = getArtwork(performer.category)
		const placement = placements[index]!
		return {
			accent: instrumentById[performer.category].accent,
			aspect: art.aspect,
			category: performer.category,
			height: placement.height * art.size,
			index,
			name: messages[lang].instruments[performer.category],
			otherName: messages[other].instruments[performer.category],
			performer,
			src: art.src,
			u: placement.u,
			v: placement.v,
		}
	})
}

/** The size every set is painted at; `u` and `v` in `Cast` are fractions of it. */
export const backdropAspect = 1402 / 1122

/**
 * Sizes and places `set`, a box with the backdrop's aspect, so the part of
 * the painting in `focus` covers `frame`, centred on that part. Returns a
 * function that stops following `frame`'s size.
 */
export function frameSet(frame: HTMLElement, set: HTMLElement, focus = { u: [0.08, 0.92], v: [0.05, 0.9] }) {
	const fit = () => {
		const { height: H, width: W } = frame.getBoundingClientRect()
		const fw = focus.u[1]! - focus.u[0]!
		const fh = focus.v[1]! - focus.v[0]!
		const height = Math.max(H / fh, W / (fw * backdropAspect))
		const width = height * backdropAspect
		const cu = (focus.u[0]! + focus.u[1]!) / 2
		const cv = (focus.v[0]! + focus.v[1]!) / 2
		set.style.width = `${width}px`
		set.style.height = `${height}px`
		set.style.left = `${W / 2 - cu * width}px`
		set.style.top = `${H / 2 - cv * height}px`
	}
	const observer = new ResizeObserver(fit)
	observer.observe(frame)
	fit()
	return () => observer.disconnect()
}

/** A spring for one value, stepped with the real frame time. */
export class Spring {
	value: number
	velocity = 0
	constructor(value = 0, private readonly stiffness = 170, private readonly damping = 16) {
		this.value = value
	}

	step(target: number, dt: number) {
		const steps = Math.min(8, Math.ceil(dt / (1 / 120)))
		const h = dt / steps
		for (let i = 0; i < steps; i += 1) {
			const force = (target - this.value) * this.stiffness - this.velocity * this.damping
			this.velocity += force * h
			this.value += this.velocity * h
		}
		return this.value
	}
}

/** Follows a level quickly up and slowly down, so a part that plays short notes still reads as playing. */
export class Envelope {
	value: number
	constructor(value = 0, private readonly rise = 7, private readonly fall = 0.7) {
		this.value = value
	}

	step(target: number, dt: number) {
		const rate = target > this.value ? this.rise : this.fall
		this.value += (target - this.value) * Math.min(1, dt * rate)
		return this.value
	}
}

/** A performer's picture, which hops when they start a note and sways while they play. */
export class Sprite {
	readonly el: HTMLElement
	private readonly hop = new Spring(0, 300, 13)
	private phase = Math.random() * 6

	constructor(readonly cast: Cast) {
		this.el = document.createElement('div')
		this.el.className = 'sprite'
		this.el.style.aspectRatio = String(cast.aspect)
		this.el.style.setProperty('--aspect', String(cast.aspect))
		const image = document.createElement('img')
		image.alt = ''
		image.draggable = false
		image.src = cast.src
		this.el.append(image)
	}

	/** Sets `--hop` (a translateY percentage), `--sx`/`--sy` (squash) and `--sway` (a rotation) on the element. */
	frame(frame: Frame) {
		const level = frame.playing ? frame.levels[this.cast.index] ?? 0 : 0
		if ((frame.started[this.cast.index]?.length ?? 0) > 0) {
			this.hop.velocity = Math.min(2.2, this.hop.velocity + 1.3)
		}
		const hop = this.hop.step(0, frame.dt)
		this.phase += frame.dt * (1.6 + level * 2.4)
		const style = this.el.style
		// Up while the spring is above rest; squashed for the moment it dips below.
		style.setProperty('--hop', `${(Math.max(0, hop) * -100).toFixed(2)}%`)
		style.setProperty('--sy', (1 + Math.min(0, hop) * 1.4 + Math.max(0, hop) * 0.5).toFixed(3))
		style.setProperty('--sx', (1 - Math.min(0, hop) * 1.1 - Math.max(0, hop) * 0.35).toFixed(3))
		style.setProperty('--sway', `${(Math.sin(this.phase) * 1.6 * level).toFixed(2)}deg`)
	}
}

/** The lowest and highest pitch a performer plays, widened so a one-note part still has a middle. */
export function pitchRange(performer: Performer) {
	let low = 127
	let high = 0
	for (const note of performer.notes) {
		low = Math.min(low, note.pitch)
		high = Math.max(high, note.pitch)
	}
	if (high - low < 7) {
		const middle = (low + high) / 2
		low = middle - 3.5
		high = middle + 3.5
	}
	return { high, low }
}

/**
 * How strongly each performer is sounding at `time`, 0-1: full on a note's
 * attack, settling while it is held, and fading out just after it ends.
 */
export function levelsAt(song: Song, time: number, out: number[] = []) {
	for (const [index, performer] of song.performers.entries()) {
		const notes = performer.notes
		let low = 0
		let high = notes.length
		while (low < high) {
			const middle = (low + high) >> 1
			if (notes[middle]!.start <= time) {
				low = middle + 1
			}
			else {
				high = middle
			}
		}
		let level = 0
		for (let i = low - 1, seen = 0; i >= 0 && seen < 48; i -= 1, seen += 1) {
			const note = notes[i]!
			if (time - note.start > 6) {
				break
			}
			const held = time < note.end
			const attack = Math.max(0.55, 1 - (time - note.start) * 2.2)
			const value = held ? attack : Math.max(0, 0.55 * (1 - (time - note.end) / 0.28))
			level = Math.max(level, value * (0.55 + note.velocity * 0.45))
		}
		out[index] = Math.min(1, level)
	}
	out.length = song.performers.length
	return out
}

/** The time in seconds at which the song reaches `beat`, inverting `song.beatAt`. */
export function secondsAt(song: Song, beat: number) {
	let low = 0
	let high = song.duration + 60
	for (let i = 0; i < 30; i += 1) {
		const middle = (low + high) / 2
		if (song.beatAt(middle) < beat) {
			low = middle
		}
		else {
			high = middle
		}
	}
	return (low + high) / 2
}
