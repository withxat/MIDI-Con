/**
 * Builds the house repertoire in `src/song/library/`: public-domain
 * typesettings from the Mutopia Project (https://www.mutopiaproject.org),
 * each marked "Public Domain" on its Mutopia page. Most are stored exactly
 * as downloaded. A few are LilyPond exports whose instruments don't match
 * the score, which would put the wrong performers on stage; those are
 * corrected here, and nothing else in them changes. Zipped downloads need
 * `unzip` on PATH. Run with `pnpm --filter web songs`.
 */
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { BasicMIDI, MIDIMessage } from 'spessasynth_core'

const mutopia = 'https://www.mutopiaproject.org/ftp/'
const target = fileURLToPath(new URL('../src/song/library/', import.meta.url))

const programChange = 0xC0
const choirAahs = 52
const trumpet = 56
const frenchHorn = 60
const viola = 41

/** Gives a channel one instrument for the whole piece. */
function setProgram(midi, channel, program) {
	let found = false
	for (const track of midi.tracks) {
		for (const event of track.events) {
			if (event.statusByte === (programChange | channel)) {
				event.data[0] = program
				found = true
			}
		}
	}
	if (!found) {
		const track = midi.tracks.find(candidate => candidate.events.some(event => isVoice(event) && (event.statusByte & 0x0F) === channel))
		track.addEvents(0, new MIDIMessage(0, programChange | channel, new Uint8Array([program])))
	}
}

/** Moves everything one track plays to another channel. */
function moveTrack(midi, trackName, channel) {
	const track = midi.tracks.find(candidate => candidate.name === trackName)
	for (const event of track.events) {
		if (isVoice(event)) {
			event.statusByte = (event.statusByte & 0xF0) | channel
		}
	}
}

function isVoice(event) {
	return event.statusByte >= 0x80 && event.statusByte < 0xF0
}

const pieces = [
	{
		// Mutopia-2014/03/24-364, from Breitkopf & Härtel 1877, typeset by Martin Norbäck.
		file: 'dies-irae.mid',
		// The organ shares channel 0 with the basset horns, so one of them plays with the other's sound.
		fix: midi => moveTrack(midi, 'organo:organ', 12),
		source: 'MozartWA/KV626/dies_irae/dies_irae.mid',
	},
	{
		// Mutopia-2013/03/24-266, from C. F. Peters, typeset by Deborah Lowrey.
		file: 'queen-of-the-night.mid',
		// The viola part names no instrument and would sound, and appear, as a piano.
		fix: midi => setProgram(midi, 5, viola),
		member: 'MF14-ArieScore.mid',
		source: 'MozartWA/KV620/magicflute-14-aria/magicflute-14-aria-mids.zip',
	},
	{
		// Mutopia-2017/11/05-941, from Breitkopf & Härtel 1862-1865, typeset by Stelios Samelis.
		file: 'symphony-5.mid',
		// Staves five and six are the horns and trumpets in the score; the export plays both as cor anglais.
		fix: (midi) => {
			setProgram(midi, 4, frenchHorn)
			setProgram(midi, 5, trumpet)
		},
		source: 'BeethovenLv/O67/Symphony5_1/Symphony5_1.mid',
	},
	{
		// Mutopia-2014/02/25-281, from Kunkel Brothers 1891, typeset by Deborah Lowrey.
		file: 'anitras-dance.mid',
		member: 'anitrasdance.mid',
		source: 'GriegE/O46/03-anitrasdance/03-anitrasdance-mids.zip',
	},
	{
		// Mutopia-2015/01/17-459, typeset by Joshua Koo.
		file: 'hallelujah.mid',
		// The four chorus parts are exported as flute, oboe, clarinet and bassoon.
		fix: (midi) => {
			for (const channel of [8, 10, 11, 12]) {
				setProgram(midi, channel, choirAahs)
			}
		},
		member: 'combined-score.mid',
		source: 'HandelGF/hallelujah/hallelujah-mids.zip',
	},
	{
		// Mutopia-2016/11/25-263, from the 1902 first edition, typeset by Chris Sawer.
		file: 'the-entertainer.mid',
		source: 'JoplinS/entertainer/entertainer.mid',
	},
	{
		// Mutopia-2017/01/25-2167, from Heugel 1856, typeset by Yann Leprince.
		file: 'ave-maria.mid',
		source: 'GounodC/AveMaria-PianoViolin/AveMaria-PianoViolin.mid',
	},
]

const scratch = await mkdtemp(path.join(tmpdir(), 'midicon-songs-'))
try {
	for (const piece of pieces) {
		const response = await fetch(mutopia + piece.source)
		if (!response.ok) {
			throw new Error(`Download failed (${response.status}): ${piece.source}`)
		}
		let bytes = Buffer.from(await response.arrayBuffer())
		if (piece.member) {
			const archive = path.join(scratch, 'download.zip')
			await writeFile(archive, bytes)
			bytes = execFileSync('unzip', ['-p', archive, piece.member], { maxBuffer: 16 * 1024 * 1024 })
		}
		if (piece.fix) {
			const midi = BasicMIDI.fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), piece.file)
			piece.fix(midi)
			bytes = Buffer.from(midi.writeMIDI())
		}
		await writeFile(path.join(target, piece.file), bytes)
		console.log(`${piece.file}: ${(bytes.byteLength / 1024).toFixed(1)} KB${piece.fix ? ', corrected' : ''}`)
	}
}
finally {
	await rm(scratch, { force: true, recursive: true })
}
