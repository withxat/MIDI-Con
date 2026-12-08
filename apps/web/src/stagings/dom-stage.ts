import type { Player } from '../audio/player'
import type { InstrumentCategory } from '../song/instruments'
import type { Song } from '../song/song'
import type { SetName } from '../stage/sets'
import type { Caption, StageMood, StageView } from '../stage/view'
import type { Frame, Staging, StagingFactory } from './staging'

import { castOf, levelsAt } from './staging'

import './staging.css'

export interface DomStageOptions {
	player: () => null | Player
	seek: (time: number) => void
	set: SetName
	toggle: () => void
}

/**
 * Runs a stage style: keeps one of its stagings built for the song on stage,
 * and tells it every frame what is sounding. The page talks to it the way it
 * talks to the three.js `Stage`.
 */
export class DomStage implements StageView {
	private caption: Caption | null = null
	private clock = () => 0
	private cursors: number[] = []
	private dirty = false
	private readonly frameData: Frame = { dt: 0, levels: [], mood: 'ready', playing: false, started: [], time: 0 }
	private last = performance.now()
	private previous = Number.POSITIVE_INFINITY
	private raf = 0
	private readonly root: HTMLElement
	private song: null | Song = null
	private staging: null | Staging = null

	constructor(host: HTMLElement, readonly style: string, private readonly factory: StagingFactory, private readonly options: DomStageOptions) {
		this.root = document.createElement('div')
		this.root.className = 'staging'
		this.root.dataset.style = style
		// The programme beside the stage already says who is playing; a style with controls of its own lifts this.
		this.root.ariaHidden = 'true'
		host.append(this.root)
		this.raf = requestAnimationFrame(this.tick)
	}

	levelOf(category: InstrumentCategory) {
		const index = this.song?.performers.findIndex(performer => performer.category === category) ?? -1
		return this.frameData.playing && index >= 0 ? this.frameData.levels[index] ?? 0 : 0
	}

	setCaption(caption: Caption) {
		const current = this.caption
		if (current?.title !== caption.title || current.byline !== caption.byline || current.lang !== caption.lang) {
			this.caption = caption
			this.dirty = true
		}
	}

	setClock(clock: () => number) {
		this.clock = clock
	}

	setMood(mood: StageMood) {
		this.frameData.mood = mood
	}

	/** Also puts the same song on again, with the current cast. */
	setSong(song: null | Song) {
		this.song = song
		this.dirty = true
	}

	dispose() {
		cancelAnimationFrame(this.raf)
		this.staging?.dispose()
		this.staging = null
		this.root.remove()
	}

	private mount() {
		this.dirty = false
		this.staging?.dispose()
		this.staging = null
		this.root.replaceChildren()
		this.previous = Number.POSITIVE_INFINITY
		const { caption, song } = this
		if (!song || !caption) {
			return
		}
		this.staging = this.factory(this.root, {
			byline: caption.byline,
			cast: castOf(song, caption.lang),
			lang: caption.lang,
			player: this.options.player,
			seek: this.options.seek,
			set: this.options.set,
			song,
			title: caption.title,
			toggle: this.options.toggle,
		})
	}

	private readonly tick = (now: number) => {
		this.raf = requestAnimationFrame(this.tick)
		// Both of a new song's setSong and setCaption come in before the next frame, so it is built once.
		if (this.dirty) {
			this.mount()
		}
		const frame = this.frameData
		frame.dt = Math.min(0.05, (now - this.last) / 1000)
		this.last = now
		const song = this.song
		if (!song || !this.staging) {
			return
		}
		frame.time = Math.min(song.duration, this.clock())
		frame.playing = frame.mood === 'playing'
		levelsAt(song, frame.time, frame.levels)
		this.collectStarted(song, frame.time)
		this.staging.frame(frame)
	}

	private collectStarted(song: Song, time: number) {
		const jumped = time < this.previous || time - this.previous > 0.5
		const started = this.frameData.started
		for (const [index, performer] of song.performers.entries()) {
			const notes = performer.notes
			let cursor = this.cursors[index] ?? 0
			const from = cursor
			if (jumped) {
				cursor = notes.findIndex(note => note.start > time)
				cursor = cursor < 0 ? notes.length : cursor
			}
			else {
				while (cursor < notes.length && notes[cursor]!.start <= time) {
					cursor += 1
				}
			}
			started[index] = jumped ? [] : notes.slice(from, cursor)
			this.cursors[index] = cursor
		}
		started.length = song.performers.length
		this.cursors.length = song.performers.length
		this.previous = time
	}
}
