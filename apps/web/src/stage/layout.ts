import type { InstrumentCategory } from '../song/instruments'

import { instrumentById } from '../song/instruments'
import { getArtwork } from './artwork'

/** Every backdrop is painted at this size. */
const imageWidth = 1402
const imageHeight = 1122
/** Backdrop width over height, and its width in the stage's world units, where it is one unit tall. */
export const stageAspect = imageWidth / imageHeight

/**
 * Positions on the stage backdrop, in image coordinates: `u` runs 0-1 left
 * to right across the image and `v` 0-1 top to bottom.
 */
export interface Placement {
	/** Sprite height as a fraction of the backdrop height, before the artwork's own size. */
	height: number
	u: number
	/** Where the performer's feet touch the floor. */
	v: number
}

/** The five lamps painted above the stage, which aim the performers' spotlights. */
export const lamps = [0.26, 0.384, 0.5, 0.617, 0.738].map(u => ({ u, v: 0.148 }))

/** Floor depth range: the back wall meets the floor at about v 0.6, the lip is at about 0.81. */
const upstageV = 0.64
const downstageV = 0.8

/** Front rows are closer to the audience, so they are drawn larger. */
function heightAt(v: number) {
	const depth = Math.min(1, Math.max(0, (v - upstageV) / (downstageV - upstageV)))
	return 0.17 + depth * 0.045
}

/** How far from the centre line a performer's image may reach: the wings' curtains hang beyond it. */
const rowReach = 0.4
/** The most room left between neighbours, so a small cast still stands together. */
const widestGap = 0.035
/** A crowded row shrinks this far; past that, neighbours overlap. */
const smallestScale = 0.82

/**
 * Lays performers out the way an ensemble faces an audience: on arcs whose
 * middle sits furthest upstage and whose ends come forward. Up to five share
 * one arc; more split into a back arc and a front arc. The most melodic
 * parts get the middle and the front; keyboards and drums take the ends and
 * the back. Each takes the room their image needs, so a drum kit pushes its
 * neighbours aside instead of covering them, and nobody stands in the wings.
 */
export function layoutStage(categories: InstrumentCategory[]): Placement[] {
	const ranked = categories
		.map((category, index) => ({ index, priority: instrumentById[category].stagePriority }))
		.sort((a, b) => a.priority - b.priority)
		.map(item => item.index)

	const rows = ranked.length <= 5
		? [{ arc: 0.05, frontV: 0.785, members: ranked }]
		: [
				{ arc: 0.035, frontV: 0.795, members: ranked.slice(0, Math.floor(ranked.length / 2)) },
				{ arc: 0.02, frontV: 0.655, members: ranked.slice(Math.floor(ranked.length / 2)) },
			]
	// A small cast gets more of the stage: a soloist stands a third taller than one of five.
	const presence = 1 + 0.08 * Math.max(0, 5 - ranked.length)

	const lines = rows.map((row) => {
		// Places go from the middle outwards, left before right, in order of rank.
		const places = row.members.map((_, slot) => slot - (row.members.length - 1) / 2)
		const byCentre = [...places].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)
		const leftToRight = row.members
			.map((member, rank) => ({ member, place: byCentre[rank]! }))
			.sort((a, b) => a.place - b.place)
			.map(({ member }) => member)
		/** Image widths as fractions of the backdrop's width, at the size of the row's front. */
		const widths = leftToRight.map((member) => {
			const artwork = getArtwork(categories[member]!)
			return heightAt(row.frontV) * presence * artwork.size * artwork.aspect / stageAspect
		})
		return { ...row, leftToRight, widths, widthSum: widths.reduce((sum, width) => sum + width, 0) }
	})

	// Both rows shrink together, so the back row is never drawn larger than the front.
	const scale = Math.max(smallestScale, Math.min(1, ...lines.map(line => rowReach * 2 / line.widthSum)))
	// With equal rows, offset them by a little so the back row shows between the front.
	const stagger = lines.length === 2 && lines[0]!.members.length === lines[1]!.members.length ? 0.025 : 0

	const placements: Placement[] = Array.from({ length: categories.length })
	for (const [rowIndex, line] of lines.entries()) {
		const count = line.leftToRight.length
		const gap = count > 1 ? Math.min(widestGap, (rowReach * 2 - line.widthSum * scale) / (count - 1)) : 0
		const span = line.widthSum * scale + gap * (count - 1)
		// A row that already fills the stage has no room to step aside.
		const shift = Math.min(stagger, rowReach - span / 2) * (rowIndex === 0 ? -1 : 1)
		let left = shift - span / 2
		for (const [slot, member] of line.leftToRight.entries()) {
			const width = line.widths[slot]! * scale
			const offset = left + width / 2
			left += width + gap
			const v = line.frontV - line.arc * (1 - (offset / rowReach) ** 2)
			placements[member] = { height: heightAt(v) * presence * scale, u: 0.5 + offset, v }
		}
	}
	return placements
}
