import type { InstrumentCategory } from '../song/instruments'

import { instruments } from '../song/instruments'

/**
 * The reader's own cast: pictures they drew with an AI image tool, one per
 * instrument, kept in this browser's IndexedDB and never uploaded. Each is
 * cut out and trimmed here, as the house pictures were, so it stands on
 * stage the same way. Instruments without a picture keep the house cast.
 */

export interface Picture {
	/** Width over height of the trimmed picture. */
	aspect: number
	src: string
}

export type OwnCastProblem = 'empty' | 'storage' | 'unreadable'

export class OwnCastError extends Error {
	constructor(readonly problem: OwnCastProblem) {
		super(problem)
	}
}

/** The Voices picture comes first: its singer stands with nothing in front of her face, which the switch shows. */
export const ownCastOrder: InstrumentCategory[] = ['choir', ...instruments.map(instrument => instrument.id).filter(id => id !== 'choir')]

interface Stored {
	aspect: number
	blob: Blob
}

const databaseName = 'midicon'
/** One record per instrument, keyed by its category, and one keyed `face`. */
const storeName = 'cast'
/** Large pictures are cut out at this size; the backdrop needs no finer detail. */
const workingSize = 1600
/** Kept this tall at most, like the tallest house picture. */
const maxHeight = 720
const faceSize = 128
/** The face is a square from the top of the picture, this share of its height, as the house faces are cut. */
const faceShare = 0.55

// Old links are never revoked: a stage may still be drawing from them, and they go with the page.
const pictures: Partial<Record<InstrumentCategory, Picture>> = {}
let face: null | string = null
let database: Promise<IDBDatabase> | undefined
/** Changes go one at a time, so the face always comes from the pictures as they last stood. */
let changes: Promise<unknown> = Promise.resolve()

function openDatabase() {
	database ??= new Promise((resolve, reject) => {
		const request = indexedDB.open(databaseName, 1)
		request.onupgradeneeded = () => request.result.createObjectStore(storeName)
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
	return database
}

function settle<T>(request: IDBRequest<T>) {
	return new Promise<T>((resolve, reject) => {
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
}

async function store(mode: IDBTransactionMode) {
	return (await openDatabase()).transaction(storeName, mode).objectStore(storeName)
}

function queue<T>(change: () => Promise<T>) {
	const next = changes.then(change)
	changes = next.catch(() => {})
	return next
}

/** Reads the cast kept in this browser, if any. Call before the first `getArtwork`. */
export async function loadOwnCast() {
	try {
		const records = await store('readonly')
		const [keys, values] = await Promise.all([settle(records.getAllKeys()), settle(records.getAll() as IDBRequest<Stored[]>)])
		for (const [index, key] of keys.entries()) {
			const { aspect, blob } = values[index]!
			if (key === 'face') {
				face = URL.createObjectURL(blob)
			}
			else {
				pictures[key as InstrumentCategory] = { aspect, src: URL.createObjectURL(blob) }
			}
		}
	}
	catch {
		// A browser that keeps nothing, as some private windows do, has no cast of the reader's own.
	}
}

export function ownPicture(category: InstrumentCategory) {
	return pictures[category]
}

export function ownPictureCount() {
	return Object.keys(pictures).length
}

export function ownFace() {
	return face
}

/** Cuts out the reader's picture for one instrument and keeps it, in place of any earlier one. */
export function putOwnPicture(category: InstrumentCategory, file: Blob) {
	return queue(async () => {
		const canvas = await cutOut(file)
		const picture = { aspect: canvas.width / canvas.height, blob: await encode(canvas) }
		await save(category, picture)
		pictures[category] = { aspect: picture.aspect, src: URL.createObjectURL(picture.blob) }
		await refreshFace()
	})
}

export function removeOwnPicture(category: InstrumentCategory) {
	return queue(async () => {
		await save(category, null)
		delete pictures[category]
		await refreshFace()
	})
}

export function deleteOwnCast() {
	return queue(async () => {
		try {
			await settle((await store('readwrite')).clear())
		}
		catch {
			throw new OwnCastError('storage')
		}
		for (const category of ownCastOrder) {
			delete pictures[category]
		}
		face = null
	})
}

async function save(key: 'face' | InstrumentCategory, record: null | Stored) {
	try {
		const records = await store('readwrite')
		await (record ? settle(records.put(record, key)) : settle(records.delete(key)))
	}
	catch {
		throw new OwnCastError('storage')
	}
}

/** The face comes from the first picture in `ownCastOrder`, the Voices one if there is one. */
async function refreshFace() {
	const source = ownCastOrder.map(category => pictures[category]).find(picture => picture !== undefined)
	if (!source) {
		face = null
		await save('face', null)
		return
	}
	const bitmap = await createImageBitmap(await (await fetch(source.src)).blob())
	const side = Math.min(bitmap.width, Math.round(bitmap.height * faceShare))
	const [canvas, context] = blankCanvas(faceSize, faceSize)
	context.drawImage(bitmap, (bitmap.width - side) / 2, 0, side, side, 0, 0, faceSize, faceSize)
	bitmap.close()
	const blob = await encode(canvas)
	await save('face', { aspect: 1, blob })
	face = URL.createObjectURL(blob)
}

/**
 * Clears the backdrop, firms up the edge, and trims the picture to its
 * outline, so the feet touch the bottom edge as the house pictures' do.
 */
async function cutOut(file: Blob) {
	let bitmap: ImageBitmap
	try {
		bitmap = await createImageBitmap(file)
	}
	catch {
		throw new OwnCastError('unreadable')
	}
	const scale = Math.min(1, workingSize / Math.max(bitmap.width, bitmap.height))
	const width = Math.max(1, Math.round(bitmap.width * scale))
	const height = Math.max(1, Math.round(bitmap.height * scale))
	const [canvas, context] = blankCanvas(width, height)
	context.drawImage(bitmap, 0, 0, width, height)
	bitmap.close()

	const image = context.getImageData(0, 0, width, height)
	clearBackdrop(image)
	const { data } = image
	let left = width
	let right = -1
	let top = height
	let bottom = -1
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const alpha = y * width * 4 + x * 4 + 3
			// Drops the faint haze image tools leave around a figure, and makes the nearly solid fully solid.
			if (data[alpha]! < 24) {
				data[alpha] = 0
				continue
			}
			if (data[alpha]! > 232) {
				data[alpha] = 255
			}
			left = Math.min(left, x)
			right = Math.max(right, x)
			top = Math.min(top, y)
			bottom = Math.max(bottom, y)
		}
	}
	if (right < 0) {
		throw new OwnCastError('empty')
	}
	context.putImageData(image, 0, 0)

	const trimmedWidth = right - left + 1
	const trimmedHeight = bottom - top + 1
	const fit = Math.min(1, maxHeight / trimmedHeight)
	const [trimmed, trimmedContext] = blankCanvas(Math.max(1, Math.round(trimmedWidth * fit)), Math.max(1, Math.round(trimmedHeight * fit)))
	trimmedContext.drawImage(canvas, left, top, trimmedWidth, trimmedHeight, 0, 0, trimmed.width, trimmed.height)
	return trimmed
}

/** Matches the backdrop's own colour; JPEG noise and soft gradients stay within it. */
const backdropTolerance = 36
/** Of the edge's pixels, at least this share must be the backdrop's colour for it to count as plain. */
const plainShare = 0.6

/**
 * Many image tools can't leave the backdrop transparent and paint it one
 * plain colour instead, usually white. When the edge of an opaque picture
 * is mostly one colour, that colour is cleared from the edge inwards, up to
 * the figure's outline, and the outline's own soft edge fades out.
 * Any other backdrop is left as drawn.
 */
function clearBackdrop({ data, height, width }: ImageData) {
	const edge: number[] = []
	for (let x = 0; x < width; x++) {
		edge.push(x, (height - 1) * width + x)
	}
	for (let y = 1; y < height - 1; y++) {
		edge.push(y * width, y * width + width - 1)
	}
	if (edge.filter(pixel => data[pixel * 4 + 3]! > 250).length < edge.length / 2) {
		return
	}

	// The edge's most common colour, in coarse buckets, then the average of the pixels in that bucket.
	const buckets = new Map<number, { b: number, count: number, g: number, r: number }>()
	for (const pixel of edge) {
		const [r, g, b] = [data[pixel * 4]!, data[pixel * 4 + 1]!, data[pixel * 4 + 2]!]
		const key = (r >> 4) << 8 | (g >> 4) << 4 | b >> 4
		const bucket = buckets.get(key) ?? { b: 0, count: 0, g: 0, r: 0 }
		bucket.r += r
		bucket.g += g
		bucket.b += b
		bucket.count += 1
		buckets.set(key, bucket)
	}
	const common = [...buckets.values()].reduce((best, bucket) => (bucket.count > best.count ? bucket : best))
	const backdrop = [common.r / common.count, common.g / common.count, common.b / common.count] as const
	const distance = (pixel: number) => Math.max(
		Math.abs(data[pixel * 4]! - backdrop[0]),
		Math.abs(data[pixel * 4 + 1]! - backdrop[1]),
		Math.abs(data[pixel * 4 + 2]! - backdrop[2]),
	)
	const near = (pixel: number) => distance(pixel) <= backdropTolerance
	if (edge.filter(near).length < edge.length * plainShare) {
		return
	}

	const seen = new Uint8Array(width * height)
	const stack = edge.filter(near)
	for (const pixel of stack) {
		seen[pixel] = 1
	}
	while (stack.length > 0) {
		const pixel = stack.pop()!
		data[pixel * 4 + 3] = 0
		const x = pixel % width
		const neighbours = [
			x > 0 ? pixel - 1 : -1,
			x < width - 1 ? pixel + 1 : -1,
			pixel - width,
			pixel + width,
		]
		for (const next of neighbours) {
			if (next < 0 || next >= seen.length || seen[next]) {
				continue
			}
			seen[next] = 1
			const away = distance(next)
			if (away <= backdropTolerance) {
				stack.push(next)
			}
			else if (away < backdropTolerance * 3) {
				// Part backdrop, part outline: fades with how close it is to the backdrop.
				data[next * 4 + 3] = Math.min(data[next * 4 + 3]!, Math.round(255 * (away - backdropTolerance) / (backdropTolerance * 2)))
			}
		}
	}
}

function blankCanvas(width: number, height: number) {
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const context = canvas.getContext('2d', { willReadFrequently: true })!
	context.imageSmoothingQuality = 'high'
	return [canvas, context] as const
}

/** WebP where the browser can write it; Safari writes PNG instead, which is larger but just as good. */
function encode(canvas: HTMLCanvasElement) {
	return new Promise<Blob>((resolve, reject) => {
		canvas.toBlob(blob => (blob ? resolve(blob) : reject(new OwnCastError('unreadable'))), 'image/webp', 0.9)
	})
}
