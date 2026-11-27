import type { InstrumentCategory } from '../song/instruments'

export interface Artwork {
	/** Width over height of the trimmed image. */
	aspect: number
	/** Height relative to a standing performer; seated and wide instruments differ. */
	size: number
	src: string
}

/** Each image is trimmed to its outline, so the feet (or the instrument's legs) touch the bottom edge. */
const artwork: Record<InstrumentCategory, Omit<Artwork, 'src'>> = {
	bass: { aspect: 503 / 528, size: 1 },
	brass: { aspect: 419 / 523, size: 0.98 },
	choir: { aspect: 411 / 530, size: 0.98 },
	ethnic: { aspect: 599 / 514, size: 0.86 },
	flute: { aspect: 440 / 527, size: 0.98 },
	guitar: { aspect: 614 / 720, size: 1 },
	mallet: { aspect: 490 / 544, size: 1 },
	organ: { aspect: 569 / 503, size: 0.94 },
	percussion: { aspect: 723 / 720, size: 1.06 },
	piano: { aspect: 568 / 517, size: 0.92 },
	reed: { aspect: 407 / 534, size: 0.98 },
	strings: { aspect: 498 / 527, size: 0.98 },
	synth: { aspect: 475 / 589, size: 1.04 },
}

export function getArtwork(category: InstrumentCategory): Artwork {
	return { ...artwork[category], src: `/characters/${category}.webp` }
}
