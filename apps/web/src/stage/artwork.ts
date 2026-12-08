import type { InstrumentCategory } from '../song/instruments'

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
 * The casts, in the order the switch lists them. A cast's pictures are
 * `/characters/<cast>/<instrument>.webp`, and its face for the switch is
 * `/characters/<cast>/face.webp`.
 */
export const castIds = ['cape', 'hoodie'] as const

export type CastId = typeof castIds[number]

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
const aspects: Record<CastId, Record<InstrumentCategory, number>> = {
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

function isCast(name: null | string): name is CastId {
	return (castIds as readonly (null | string)[]).includes(name)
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

let cast = initialCast()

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
	return `/characters/${id}/face.webp`
}

export function getArtwork(category: InstrumentCategory): Artwork {
	return { aspect: aspects[cast][category], size: sizes[category], src: `/characters/${cast}/${category}.webp` }
}
