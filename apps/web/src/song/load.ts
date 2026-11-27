import { BasicMIDI } from 'spessasynth_core'

import { buildDemoMidi, demoByline, demoTitle } from './demo'
import { readSong } from './song'

export const midiExtensions = ['.mid', '.midi', '.kar', '.rmi']
const maxFileSize = 8 * 1024 * 1024
const extensionPattern = /\.[^.]+$/
const separatorPattern = /[_-]+/g
const whitespacePattern = /\s+/g
const placeholderNamePattern = /^(?:untitled|track ?\d*|sequence ?\d*)$/i

export function isMidiFile(file: File) {
	return midiExtensions.some(extension => file.name.toLowerCase().endsWith(extension))
}

/** Parses a dropped or chosen file. Throws an Error whose message can be shown as is. */
export async function songFromFile(file: File) {
	if (!isMidiFile(file)) {
		throw new Error('That isn’t a MIDI file. Try a .mid or .midi file.')
	}
	if (file.size > maxFileSize) {
		throw new Error('That file is over 8 MB, too large for a MIDI file.')
	}

	let midi: BasicMIDI
	try {
		midi = BasicMIDI.fromArrayBuffer(await file.arrayBuffer(), file.name)
	}
	catch {
		throw new Error('That file couldn’t be read as MIDI.')
	}

	const fileTitle = file.name.replace(extensionPattern, '').replaceAll(separatorPattern, ' ').replaceAll(whitespacePattern, ' ').trim()
	const embedded = midi.getName()?.replaceAll(whitespacePattern, ' ').trim()
	const title = embedded && embedded !== file.name && !placeholderNamePattern.test(embedded) ? embedded : fileTitle

	const song = readSong(midi, title)
	if (song.performers.length === 0) {
		throw new Error('That MIDI file has no notes to play.')
	}
	return song
}

export function demoSong() {
	// Written out and read back, so the demo reaches the player exactly like a dropped file.
	// (A `MIDIBuilder` also holds a TextEncoder, which can't be posted to the audio worklet.)
	const midi = BasicMIDI.fromArrayBuffer(buildDemoMidi().writeMIDI(), `${demoTitle}.mid`)
	return readSong(midi, demoTitle, demoByline)
}
