import type { Lang } from '../i18n'
import type { InstrumentCategory } from '../song/instruments'
import type { Song } from '../song/song'

export type StageMood = 'empty' | 'ended' | 'paused' | 'playing' | 'ready'

/** What the programme prints for the song on stage, in the page's language. */
export interface Caption {
	byline: string
	lang: Lang
	title: string
}

/**
 * What the page asks of whatever draws the stage: the lit three.js stage
 * (`Stage`), or one of the stage styles drawn in the page (`DomStage`).
 */
export interface StageView {
	dispose: () => void
	/** How brightly a performer is lit by their own playing, 0-1, or 0 when they aren't on stage. */
	levelOf: (category: InstrumentCategory) => number
	setCaption?: (caption: Caption) => void
	setClock: (clock: () => number) => void
	setMood: (mood: StageMood) => void
	/** Puts a song's performers on stage, in the current cast; the same song again after the cast changes. */
	setSong: (song: null | Song) => Promise<void> | void
}
