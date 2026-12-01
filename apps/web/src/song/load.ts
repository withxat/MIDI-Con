import { BasicMIDI } from 'spessasynth_core'

import { buildDemoMidi, demoByline, demoTitle } from './demo'
import { readSong } from './song'

export const midiExtensions = ['.mid', '.midi', '.kar', '.rmi']
const maxFileSize = 8 * 1024 * 1024
const extensionPattern = /\.[^.]+$/
const separatorPattern = /[_-]+/g
const whitespacePattern = /\s+/g
const placeholderNamePattern = /^(?:untitled|track ?\d*|sequence ?\d*)$/i

/** Why a song can't go on stage. The page words it in the reader's language. */
export type SongProblem = 'empty' | 'notMidi' | 'tooLarge' | 'unavailable' | 'unreadable'

export class SongError extends Error {
	constructor(readonly problem: SongProblem) {
		super(problem)
	}
}

export function isMidiFile(file: File) {
	return midiExtensions.some(extension => file.name.toLowerCase().endsWith(extension))
}

/** Parses a dropped or chosen file. Throws a `SongError` when it can't. */
export async function songFromFile(file: File) {
	if (!isMidiFile(file)) {
		throw new SongError('notMidi')
	}
	if (file.size > maxFileSize) {
		throw new SongError('tooLarge')
	}

	let midi: BasicMIDI
	try {
		midi = BasicMIDI.fromArrayBuffer(await file.arrayBuffer(), file.name)
	}
	catch {
		throw new SongError('unreadable')
	}

	const fileTitle = file.name.replace(extensionPattern, '').replaceAll(separatorPattern, ' ').replaceAll(whitespacePattern, ' ').trim()
	const embedded = embeddedName(midi)?.replaceAll(whitespacePattern, ' ').trim()
	const title = embedded && embedded !== file.name && !placeholderNamePattern.test(embedded) ? embedded : fileTitle

	const song = readSong(midi, title)
	if (song.performers.length === 0) {
		throw new SongError('empty')
	}
	return song
}

/**
 * A MIDI file doesn't say how its name is encoded. Newer tools write UTF-8,
 * older Chinese files GBK, and Japanese ones Shift_JIS. Valid UTF-8 rarely
 * happens by accident, so it goes first. Between the other two, keep the
 * reading with fewer characters that only turn up in a misreading; on a tie,
 * Shift_JIS, which can't pass for Japanese by accident as often as GBK can
 * pass for Chinese.
 */
function embeddedName(midi: BasicMIDI) {
	const utf8 = midi.getName('utf-8')
	if (!utf8?.includes('\uFFFD')) {
		return utf8
	}
	const readings = ['shift_jis', 'gb18030'].map(encoding => midi.getName(encoding) ?? '')
	return readings.reduce((best, reading) => (misreadings(reading) < misreadings(best) ? reading : best))
}

/** Replacement characters, half-width katakana, and private-use characters. */
const misreadingPattern = /[\uE000-\uF8FF\uFF61-\uFF9F\uFFFD]/g

function misreadings(text: string) {
	return text.match(misreadingPattern)?.length ?? 0
}

export function demoSong() {
	// Written out and read back, so the demo reaches the player exactly like a dropped file.
	// (A `MIDIBuilder` also holds a TextEncoder, which can't be posted to the audio worklet.)
	const midi = BasicMIDI.fromArrayBuffer(buildDemoMidi().writeMIDI(), `${demoTitle}.mid`)
	return readSong(midi, demoTitle, demoByline)
}
