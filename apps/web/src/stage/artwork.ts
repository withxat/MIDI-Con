import type { InstrumentCategory } from '../song/instruments'

import { loadOwnCast, ownFace, ownPicture, ownPictureCount } from './own-cast'

export interface Artwork {
	/** Width over height of the trimmed image. */
	aspect: number
	/**
	 * Height relative to a standing performer, set so that every face is drawn
	 * at the same scale. A drum kit or a piano makes its player a small part of
	 * the image, so those images are drawn larger.
	 */
	size: number
	src: string
}

/**
 * The house casts, in the order the switch lists them. A cast's pictures are
 * `/characters/<cast>/<instrument>.webp`, and its face for the switch is
 * `/characters/<cast>/face.webp`.
 */
const houseCasts = ['cape', 'hoodie'] as const

type HouseCast = typeof houseCasts[number]

/** `mine` is the reader's own cast (see own-cast.ts), on stage once it has a picture. */
export type CastId = 'mine' | HouseCast

/** Every cast is drawn in the same poses, so one size per instrument puts every face at one scale. */
const sizes: Record<InstrumentCategory, number> = {
	bass: 0.99,
	brass: 0.98,
	choir: 0.97,
	ethnic: 0.89,
	flute: 0.97,
	guitar: 0.98,
	mallet: 1.19,
	organ: 1.17,
	percussion: 1.5,
	piano: 1.11,
	reed: 1,
	strings: 0.95,
	synth: 1.13,
}

/** Each image is trimmed to its outline, so the feet (or the instrument's legs) touch the bottom edge. */
const aspects: Record<HouseCast, Record<InstrumentCategory, number>> = {
	cape: {
		bass: 503 / 528,
		brass: 419 / 523,
		choir: 411 / 530,
		ethnic: 599 / 514,
		flute: 440 / 527,
		guitar: 614 / 720,
		mallet: 490 / 544,
		organ: 569 / 503,
		percussion: 723 / 720,
		piano: 568 / 517,
		reed: 407 / 534,
		strings: 498 / 527,
		synth: 475 / 589,
	},
	hoodie: {
		bass: 415 / 528,
		brass: 351 / 523,
		choir: 310 / 530,
		ethnic: 564 / 514,
		flute: 384 / 527,
		guitar: 518 / 720,
		mallet: 497 / 544,
		organ: 548 / 503,
		percussion: 716 / 720,
		piano: 539 / 517,
		reed: 305 / 534,
		strings: 392 / 527,
		synth: 417 / 589,
	},
}

const storageKey = 'midicon:cast'

/** The casts the switch lists: the house's, then the reader's own if they have made one. */
export function castIds(): CastId[] {
	return ownPictureCount() > 0 ? [...houseCasts, 'mine'] : [...houseCasts]
}

function isCast(name: null | string): name is CastId {
	return (castIds() as (null | string)[]).includes(name)
}

/** `?cast=hoodie` asks for a cast; otherwise the last one chosen, or the cape. */
function initialCast(): CastId {
	const asked = new URLSearchParams(location.search).get('cast')
	if (isCast(asked)) {
		return asked
	}
	const saved = localStorage.getItem(storageKey)
	return isCast(saved) ? saved : 'cape'
}

let cast: CastId = 'cape'

/** Reads the reader's own cast from this browser, then puts on the cast they asked for or chose last. Call before the page renders. */
export async function loadCasts() {
	await loadOwnCast()
	cast = initialCast()
}

export function currentCast() {
	return cast
}

/** Every stage puts this cast on from its next `setSong`, and the choice is kept for the next visit. */
export function selectCast(next: CastId) {
	cast = next
	localStorage.setItem(storageKey, next)
}

/** The cast's face, for the switch. */
export function faceOf(id: CastId) {
	return id === 'mine' ? ownFace() ?? '/characters/cape/face.webp' : `/characters/${id}/face.webp`
}

/** The house picture of one instrument, which the reader's own pictures copy. */
export function housePicture(category: InstrumentCategory) {
	return `/characters/cape/${category}.webp`
}

/** The reader's own cast is drawn in the house poses, so it takes the same sizes; an instrument without a picture keeps the cape's. */
export function getArtwork(category: InstrumentCategory): Artwork {
	const own = cast === 'mine' ? ownPicture(category) : undefined
	if (own) {
		return { ...own, size: sizes[category] }
	}
	const house = cast === 'mine' ? 'cape' : cast
	return { aspect: aspects[house][category], size: sizes[category], src: `/characters/${house}/${category}.webp` }
}
