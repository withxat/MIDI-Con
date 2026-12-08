/** What the page needs to offer an export before the export code downloads. */

export type Format = 'landscape' | 'portrait'

export interface Box {
	height: number
	width: number
	x: number
	y: number
}

/**
 * Each format's size and where its arch sits, in video pixels. Both arches
 * keep the painting's shape (1402 × 1122), so the stage is barely cropped.
 */
export const formats: Record<Format, { arch: Box, height: number, width: number }> = {
	landscape: { arch: { height: 944, width: 1180, x: 96, y: 68 }, height: 1080, width: 1920 },
	portrait: { arch: { height: 768, width: 960, x: 60, y: 520 }, height: 1920, width: 1080 },
}

/** The cast walks on in silence before the first note. */
export const leadIn = 1
/** After the last note, the cast bows while the reverb rings out. */
export const tail = 3
export const videoBitrate = 6_000_000
export const audioBitrate = 192_000
/** The longest piece a browser that can't write the video to disk may export, in seconds: its file stays in memory. */
export const maxMemoryDuration = 5 * 60

/** About how large a song's video will be, in MB. */
export function estimateMegabytes(songDuration: number) {
	return Math.max(1, Math.round((leadIn + songDuration + tail) * (videoBitrate + audioBitrate) / 8 / 1_000_000))
}

/** Why a video couldn't be made, in words the page can give the reader. */
export type ExportProblem = 'failed' | 'space' | 'tooLong' | 'unsupported'

export class ExportError extends Error {
	constructor(readonly problem: ExportProblem) {
		super(problem)
	}
}
