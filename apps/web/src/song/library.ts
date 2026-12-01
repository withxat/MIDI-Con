import type { Song } from './song'

import { BasicMIDI } from 'spessasynth_core'

import anitrasDance from './library/anitras-dance.mid?url'
import aveMaria from './library/ave-maria.mid?url'
import diesIrae from './library/dies-irae.mid?url'
import hallelujah from './library/hallelujah.mid?url'
import queenOfTheNight from './library/queen-of-the-night.mid?url'
import symphony5 from './library/symphony-5.mid?url'
import theEntertainer from './library/the-entertainer.mid?url'
import { demoSong, SongError } from './load'
import { readSong } from './song'

/** Our own Canon is built in the page; the rest are files (see scripts/build-songs.mjs). */
const files = {
	anitrasDance,
	aveMaria,
	canon: null,
	diesIrae,
	hallelujah,
	queenOfTheNight,
	symphony5,
	theEntertainer,
} as const

export type PieceId = keyof typeof files

/**
 * The house repertoire in playbill order: public-domain music, typeset by
 * the Mutopia Project's volunteers. The page names each piece in the
 * reader's language.
 */
export const pieceIds: PieceId[] = ['canon', 'diesIrae', 'queenOfTheNight', 'anitrasDance', 'symphony5', 'hallelujah', 'theEntertainer', 'aveMaria']

const songs = new Map<PieceId, Promise<Song>>()
const pieceBySong = new WeakMap<Song, PieceId>()

function keep(id: PieceId, song: Song) {
	pieceBySong.set(song, id)
	return song
}

/** The piece on stage when the page opens. It is built in the page, so there is nothing to wait for. */
export const openingSong = keep('canon', demoSong())
songs.set('canon', Promise.resolve(openingSong))

/** Fetches and reads a piece once; later calls return the same song. Rejects with a `SongError`. */
export function loadPiece(id: PieceId): Promise<Song> {
	let song = songs.get(id)
	if (!song) {
		song = fetchPiece(id).catch((error: unknown) => {
			// A failed download can be tried again.
			songs.delete(id)
			throw error
		})
		songs.set(id, song)
	}
	return song
}

async function fetchPiece(id: PieceId) {
	let buffer: ArrayBuffer
	try {
		const response = await fetch(files[id]!)
		if (!response.ok) {
			throw new Error(String(response.status))
		}
		buffer = await response.arrayBuffer()
	}
	catch {
		throw new SongError('unavailable')
	}
	return keep(id, readSong(BasicMIDI.fromArrayBuffer(buffer, `${id}.mid`), id))
}

/** Which piece of the repertoire a song is, if any. */
export function pieceOf(song: Song) {
	return pieceBySong.get(song)
}
