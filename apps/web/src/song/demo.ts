import { MIDIBuilder } from 'spessasynth_core'

/**
 * Our own arrangement of Pachelbel's Canon in D (public domain), built as a
 * real MIDI sequence so it takes the same path as a dropped file. Piano and
 * bass play the ground from the start, violin, flute and vibraphone enter one
 * cycle apart as a canon, voices join for the climax, and every part lands
 * on a final D major chord.
 */
const tempo = 80
const ticksPerBeat = 480
const cycleBeats = 8
const cycleCount = 7
const endingBeat = cycleCount * cycleBeats
const endingBeats = 4

/** Ground bass, one quarter note per chord. */
const groundBass = [50, 45, 47, 42, 43, 38, 43, 45]
/** D, A, Bm, F#m, G, D, G, A voiced around middle C. */
const chords = [
	[62, 66, 69],
	[61, 64, 69],
	[62, 66, 71],
	[61, 66, 69],
	[62, 67, 71],
	[62, 66, 69],
	[62, 67, 71],
	[61, 64, 69],
]

type Line = Array<[pitch: number, beats: number]>

const quarters = (pitches: number[]): Line => pitches.map(pitch => [pitch, 1])
const eighths = (pitches: number[]): Line => pitches.map(pitch => [pitch, 0.5])
const octaveUp = (line: Line): Line => line.map(([pitch, beats]) => [pitch + 12, beats])

const lineA = quarters([78, 76, 74, 73, 71, 69, 71, 73])
const lineB = quarters([74, 73, 71, 69, 67, 66, 67, 64])
const lineC = eighths([74, 78, 81, 79, 78, 74, 78, 76, 74, 71, 74, 69, 67, 71, 69, 67])
/** What a canon voice plays in its first, second, ... cycle after it enters. */
const canonLines = [lineA, lineB, lineC, octaveUp(lineA), octaveUp(lineB), lineC]

interface DemoNote {
	beat: number
	beats: number
	pitch: number
	velocity: number
}

function eachBeat(fromCycle: number, toCycle: number, play: (beat: number, index: number) => DemoNote[]) {
	const notes: DemoNote[] = []
	for (let cycle = fromCycle; cycle < toCycle; cycle += 1) {
		for (let index = 0; index < cycleBeats; index += 1) {
			notes.push(...play(cycle * cycleBeats + index, index))
		}
	}
	return notes
}

function canonVoice(entryCycle: number, velocity: number, endingPitch: number) {
	const notes: DemoNote[] = []
	for (let cycle = entryCycle; cycle < cycleCount; cycle += 1) {
		let beat = cycle * cycleBeats
		for (const [pitch, beats] of canonLines[cycle - entryCycle]!) {
			notes.push({ beat, beats: beats * 0.92, pitch, velocity })
			beat += beats
		}
	}
	notes.push({ beat: endingBeat, beats: endingBeats, pitch: endingPitch, velocity })
	return notes
}

function ending(pitches: number[], velocity: number): DemoNote[] {
	return pitches.map(pitch => ({ beat: endingBeat, beats: endingBeats, pitch, velocity }))
}

export const demoTitle = 'Canon in D'
export const demoByline = 'Johann Pachelbel'

export function buildDemoMidi() {
	const parts: Array<{ name: string, notes: DemoNote[], program: number }> = [
		{
			name: 'Piano',
			notes: [
				...eachBeat(0, cycleCount, (beat, index) => [groundBass[index]! + 12, ...chords[index]!].map((pitch, step) => (
					{ beat: beat + step / 4, beats: 0.5, pitch, velocity: step === 0 ? 70 : 54 }
				))),
				...ending([50, 62, 66, 69, 74], 70),
			],
			program: 0,
		},
		{
			name: 'Bass',
			notes: [
				...eachBeat(0, cycleCount, (beat, index) => [{ beat, beats: 0.9, pitch: groundBass[index]!, velocity: 89 }]),
				...ending([38], 89),
			],
			program: 32,
		},
		{ name: 'Violin', notes: canonVoice(1, 92, 78), program: 40 },
		{ name: 'Flute', notes: canonVoice(2, 79, 81), program: 73 },
		{ name: 'Vibraphone', notes: canonVoice(3, 74, 86), program: 11 },
		{
			name: 'Choir',
			notes: [
				...eachBeat(4, cycleCount, (beat, index) => chords[index]!.map(pitch => (
					{ beat, beats: 0.95, pitch: pitch - 12, velocity: 41 }
				))),
				...ending([50, 57, 62], 41),
			],
			program: 52,
		},
	]

	const midi = new MIDIBuilder({ format: 1, initialTempo: tempo, name: demoTitle, timeDivision: ticksPerBeat })
	for (const [index, part] of parts.entries()) {
		const track = index + 1
		const channel = index
		midi.addTrack(part.name)
		midi.programChange(0, track, channel, part.program)
		for (const note of part.notes) {
			const start = Math.round(note.beat * ticksPerBeat)
			midi.noteOn(start, track, channel, note.pitch, note.velocity)
			midi.noteOff(start + Math.round(note.beats * ticksPerBeat), track, channel, note.pitch)
		}
	}
	midi.flush()
	return midi
}
