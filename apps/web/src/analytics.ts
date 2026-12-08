import type { EventFields, EventName } from '../functions/api/e'
import type { Song } from './song/song'

import { SongError } from './song/load'

/**
 * Anonymous usage events, kept by `functions/api/e.ts`. Nothing identifies
 * a reader: a visit is one page load, tied together by a random id that lives
 * only in memory, and all the device keeps is the date of its first visit. A
 * file's name never leaves the page; only its size, length, and cast do.
 *
 * Only the live site sends them, so the dev server and preview deployments
 * don't count.
 */
const sends = location.hostname === 'midi.xat.sh'
const endpoint = '/api/e'
const visit = crypto.randomUUID()
/** Events wait for the page to be hidden, unless this many pile up first. */
const flushAt = 10
const firstVisitKey = 'midicon:first'
const day = 24 * 60 * 60 * 1000
/** The `compact` variant in styles.css: a phone held upright, or one on its side. */
const compactQuery = '(orientation: portrait), (orientation: landscape) and (max-height: 520px)'

const queue: ({ name: EventName } & Record<string, number | string>)[] = []

export function track<E extends EventName>(name: E, fields: EventFields<E>) {
	queue.push({ name, ...fields })
	if (queue.length >= flushAt) {
		flush()
	}
}

/** Counts the visit, straight away, so a reader who leaves at once is counted too. */
export function trackView(fields: Pick<EventFields<'view'>, 'cast' | 'lang' | 'set' | 'style'>) {
	const today = new Date().toISOString().slice(0, 10)
	const first = localStorage.getItem(firstVisitKey)
	if (first === null) {
		localStorage.setItem(firstVisitKey, today)
	}
	const referrer = document.referrer ? new URL(document.referrer).host : ''
	track('view', {
		...fields,
		days: first === null ? 0 : Math.round((Date.parse(today) - Date.parse(first)) / day),
		device: matchMedia(compactQuery).matches ? 'compact' : 'wide',
		first: first === null ? 1 : 0,
		referrer: referrer === location.host ? '' : referrer,
		source: new URLSearchParams(location.search).get('utm_source') ?? '',
	})
	flush()
}

/** Reports how the reader's own file went once it is read: its cast, length to 10 seconds, and size in KB. */
export function trackFile(file: File, arriving: Promise<Song>) {
	const kb = Math.ceil(file.size / 1024)
	arriving.then(
		song => track('file', { kb, performers: song.performers.length, result: 'ok', seconds: Math.round(song.duration / 10) * 10 }),
		(error: unknown) => track('file', { kb, performers: 0, result: error instanceof SongError ? error.problem : 'unreadable', seconds: 0 }),
	)
}

let started = false
let playingSince: null | number = null
let listened = 0
let plays = 0

/** Counts a song starting from its first note: a new one, or an encore. */
export function trackPlay() {
	plays += 1
}

/** Follows the transport, for how long the music played. */
export function trackPlaying(playing: boolean) {
	const now = performance.now() / 1000
	if (playing && playingSince === null) {
		playingSince = now
		if (!started) {
			started = true
			track('start', { seconds: tenths(now) })
		}
	}
	else if (!playing && playingSince !== null) {
		listened += now - playingSince
		playingSince = null
	}
}

/** Reports the listening since the last report, and sends everything queued. */
function report() {
	if (playingSince !== null) {
		const now = performance.now() / 1000
		listened += now - playingSince
		playingSince = now
	}
	if (listened > 0 || plays > 0) {
		track('listen', { plays, seconds: tenths(listened) })
		listened = 0
		plays = 0
	}
	flush()
}

function flush() {
	if (queue.length === 0) {
		return
	}
	const batch = JSON.stringify({ events: queue.splice(0), visit })
	if (sends) {
		navigator.sendBeacon(endpoint, batch)
	}
}

function tenths(seconds: number) {
	return Math.round(seconds * 10) / 10
}

// Mobile browsers may close a hidden page without another event, so hiding is the last sure chance to send.
document.addEventListener('visibilitychange', () => {
	if (document.visibilityState === 'hidden') {
		report()
	}
})
window.addEventListener('pagehide', report)
