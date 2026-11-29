/**
 * Routes General MIDI programs (and the drum channel) to the thirteen
 * characters we have artwork for. Every track that lands in the same
 * category is played by one performer on stage.
 *
 * GM program reference: https://www.midi.org/specifications-old/item/gm-level-1-sound-set
 */
export type InstrumentCategory
	= | 'bass'
		| 'brass'
		| 'choir'
		| 'ethnic'
		| 'flute'
		| 'guitar'
		| 'mallet'
		| 'organ'
		| 'percussion'
		| 'piano'
		| 'reed'
		| 'strings'
		| 'synth'

export interface Instrument {
	/** Colour of the notes that float up from this performer, and of their name in the cast list. */
	accent: string
	/** Program ranges (inclusive). The drum channel is matched separately. */
	gmRanges: ReadonlyArray<readonly [number, number]>
	id: InstrumentCategory
	/**
	 * Lower comes further downstage. Voices and melody lead the front row;
	 * keyboards and drums sit at the back, as a band would set up.
	 */
	stagePriority: number
}

export const instruments: Instrument[] = [
	{ accent: '#ffd27a', gmRanges: [[0, 7]], id: 'piano', stagePriority: 8 },
	{ accent: '#f1de86', gmRanges: [[8, 15]], id: 'mallet', stagePriority: 9 },
	{ accent: '#f6bd66', gmRanges: [[16, 23]], id: 'organ', stagePriority: 11 },
	{ accent: '#7fe0cc', gmRanges: [[24, 31]], id: 'guitar', stagePriority: 5 },
	{ accent: '#8e98ff', gmRanges: [[32, 39]], id: 'bass', stagePriority: 7 },
	// Program 47 (timpani) is routed to percussion in `categorize`.
	{ accent: '#b2c0ff', gmRanges: [[40, 46], [48, 51]], id: 'strings', stagePriority: 1 },
	{ accent: '#ffc2df', gmRanges: [[52, 55]], id: 'choir', stagePriority: 0 },
	{ accent: '#ffb877', gmRanges: [[56, 63]], id: 'brass', stagePriority: 4 },
	{ accent: '#ffdc6e', gmRanges: [[64, 71]], id: 'reed', stagePriority: 3 },
	{ accent: '#d6eeff', gmRanges: [[72, 79]], id: 'flute', stagePriority: 2 },
	// Leads, pads and synth effects, plus the rare GM sound effects (120-127).
	{ accent: '#d1a8ff', gmRanges: [[80, 103], [120, 127]], id: 'synth', stagePriority: 10 },
	{ accent: '#f7a77a', gmRanges: [[104, 111]], id: 'ethnic', stagePriority: 6 },
	{ accent: '#ff9aab', gmRanges: [[112, 119]], id: 'percussion', stagePriority: 12 },
]

export const instrumentById = Object.fromEntries(
	instruments.map(instrument => [instrument.id, instrument]),
) as Record<InstrumentCategory, Instrument>

const drumChannel = 9
const timpaniProgram = 47

/** Map a program on a channel (0-15 within its port) to a performer. */
export function categorize(program: number, channel: number): InstrumentCategory {
	if (channel === drumChannel || program === timpaniProgram) {
		return 'percussion'
	}
	for (const instrument of instruments) {
		for (const [start, end] of instrument.gmRanges) {
			if (program >= start && program <= end) {
				return instrument.id
			}
		}
	}
	return 'piano'
}
