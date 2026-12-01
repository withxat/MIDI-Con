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

/** Each image is trimmed to its outline, so the feet (or the instrument's legs) touch the bottom edge. */
const artwork: Record<InstrumentCategory, Omit<Artwork, 'src'>> = {
	bass: { aspect: 503 / 528, size: 0.99 },
	brass: { aspect: 419 / 523, size: 0.98 },
	choir: { aspect: 411 / 530, size: 0.97 },
	ethnic: { aspect: 599 / 514, size: 0.89 },
	flute: { aspect: 440 / 527, size: 0.97 },
	guitar: { aspect: 614 / 720, size: 0.98 },
	mallet: { aspect: 490 / 544, size: 1.19 },
	organ: { aspect: 569 / 503, size: 1.17 },
	percussion: { aspect: 723 / 720, size: 1.5 },
	piano: { aspect: 568 / 517, size: 1.11 },
	reed: { aspect: 407 / 534, size: 1 },
	strings: { aspect: 498 / 527, size: 0.95 },
	synth: { aspect: 475 / 589, size: 1.13 },
}

export function getArtwork(category: InstrumentCategory): Artwork {
	return { ...artwork[category], src: `/characters/${category}.webp` }
}
