/**
 * Receives the page's usage events (src/analytics.ts) and keeps one row per
 * event in Workers Analytics Engine. The Pages project binds the dataset
 * `midicon_events` as `EVENTS`; where nothing is bound, as in
 * `wrangler pages dev`, events are read and dropped.
 *
 * Each row is indexed by its visit, a random id for one page load, so
 * sampling keeps or drops a visit's events together. blob1 is the event's
 * name and blob2 the reader's country; the event's own fields follow in the
 * order `columns` lists them, text from blob3 and numbers from double1.
 */
export const columns = {
	/** The cast on stage changed. */
	cast: { blobs: ['from', 'to'], doubles: [] },
	/** A song played to its last note: a piece of the programme, or `file`. */
	end: { blobs: ['piece'], doubles: [] },
	/** A video finished: its video codec, how long it took (`render`, in seconds), and its size in MB. */
	export_done: { blobs: ['format', 'piece', 'codec'], doubles: ['seconds', 'render', 'mb'] },
	/** A video stopped `render` seconds in: `problem` is `cancel`, or the `ExportProblem` the reader was shown. */
	export_fail: { blobs: ['format', 'piece', 'problem'], doubles: ['seconds', 'render'] },
	/** The export dialog opened, for a piece of the programme or `file`, `seconds` long to the nearest 10. */
	export_open: { blobs: ['piece'], doubles: ['seconds'] },
	/** A video started: `format` is `landscape` (16:9) or `portrait` (9:16). */
	export_start: { blobs: ['format', 'piece'], doubles: ['seconds'] },
	/** The instruments failed to load (`player`), or the GPU stopped drawing the stage (`gpu`). */
	fail: { blobs: ['kind'], doubles: [] },
	/** The reader's own file: `result` is `ok` or the `SongProblem` that kept it off stage. */
	file: { blobs: ['result'], doubles: ['performers', 'seconds', 'kb'] },
	/** Sent when the page is hidden or closed: music played since the last report, and songs started from the top. */
	listen: { blobs: [], doubles: ['seconds', 'plays'] },
	/** A prompt for the reader's own cast was copied: `character` or `instrument`. */
	own_copy: { blobs: ['prompt'], doubles: [] },
	/** The reader deleted their own cast, which had `pictures` pictures. */
	own_delete: { blobs: [], doubles: ['pictures'] },
	/** The dialog for the reader's own cast opened, with `pictures` of 13 already in it. */
	own_open: { blobs: [], doubles: ['pictures'] },
	/** The reader put their own cast on stage, with `pictures` of 13 in it. */
	own_stage: { blobs: [], doubles: ['pictures'] },
	/** A picture for the reader's own cast: `result` is `ok` or the `OwnCastProblem` they were shown; `kb` is the file's size. */
	own_upload: { blobs: ['instrument', 'result'], doubles: ['kb'] },
	/** A piece picked from the programme. */
	piece: { blobs: ['piece'], doubles: [] },
	/** The music started for the first time, `seconds` after the page opened. */
	start: { blobs: [], doubles: ['seconds'] },
	/** The stage style changed. */
	style: { blobs: ['from', 'to'], doubles: [] },
	/**
	 * The page opened. `days` since this device's first visit; `first` is 1 on that visit. `cast` came last, so
	 * the earlier columns kept their places.
	 */
	view: { blobs: ['lang', 'style', 'set', 'device', 'referrer', 'source', 'cast'], doubles: ['days', 'first'] },
} as const

type Columns = typeof columns

export type EventName = keyof Columns

export type EventFields<E extends EventName>
	= Record<Columns[E]['blobs'][number], string> & Record<Columns[E]['doubles'][number], number>

interface Env {
	EVENTS?: { writeDataPoint: (point: { blobs: string[], doubles: number[], indexes: string[] }) => void }
}

/** The page sends at most a few events at a time. */
const maxEvents = 20
const maxVisitLength = 64
const maxTextLength = 96

export async function onRequestPost({ env, request }: { env: Env, request: Request & { cf?: { country?: string } } }) {
	let batch: unknown
	try {
		batch = await request.json()
	}
	catch {
		return new Response(null, { status: 400 })
	}
	if (!isBatch(batch)) {
		return new Response(null, { status: 400 })
	}

	const country = request.cf?.country ?? ''
	for (const event of batch.events.slice(0, maxEvents)) {
		if (typeof event !== 'object' || event === null) {
			continue
		}
		const { name } = event as { name?: unknown }
		if (typeof name !== 'string' || !Object.hasOwn(columns, name)) {
			continue
		}
		const fields = event as Record<string, unknown>
		const { blobs, doubles }: { blobs: readonly string[], doubles: readonly string[] } = columns[name as EventName]
		env.EVENTS?.writeDataPoint({
			blobs: [name, country, ...blobs.map(key => text(fields[key]))],
			doubles: doubles.map(key => number(fields[key])),
			indexes: [batch.visit],
		})
	}
	return new Response(null, { status: 204 })
}

function isBatch(value: unknown): value is { events: unknown[], visit: string } {
	if (typeof value !== 'object' || value === null) {
		return false
	}
	const { events, visit } = value as { events?: unknown, visit?: unknown }
	return Array.isArray(events) && typeof visit === 'string' && visit.length > 0 && visit.length <= maxVisitLength
}

function text(value: unknown) {
	return typeof value === 'string' ? value.slice(0, maxTextLength) : ''
}

function number(value: unknown) {
	return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
