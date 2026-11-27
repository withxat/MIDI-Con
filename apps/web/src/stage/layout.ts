import type { InstrumentCategory } from '../song/instruments'

import { instrumentById } from '../song/instruments'

/**
 * Positions on the stage backdrop, in image coordinates: `u` runs 0-1 left
 * to right across the image and `v` 0-1 top to bottom.
 */
export interface Placement {
	/** Sprite height as a fraction of the backdrop height, before the artwork's own size. */
	height: number
	/** Performers in a back row are labelled above their heads, everyone else below their feet. */
	row: 'back' | 'front'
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

/**
 * Lays performers out the way an ensemble faces an audience: on arcs whose
 * middle sits furthest upstage and whose ends come forward. Up to five share
 * one arc; more split into a back arc and a front arc whose places fall
 * between the back arc's, so nobody stands directly behind someone else.
 * The most melodic parts get the middle and the front; keyboards and drums
 * take the ends and the back.
 */
export function layoutStage(categories: InstrumentCategory[]): Placement[] {
	const ranked = categories
		.map((category, index) => ({ index, priority: instrumentById[category].stagePriority }))
		.sort((a, b) => a.priority - b.priority)
		.map(item => item.index)

	const placements: Placement[] = Array.from({ length: categories.length })
	const place = (members: number[], row: Placement['row'], spacing: number, shift: number, frontV: number, arc: number) => {
		const offsets = members.map((_, slot) => (slot - (members.length - 1) / 2) * spacing + shift)
		// Hand out places from the middle outwards, left before right.
		const byCentre = [...offsets].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)
		const crowding = Math.min(1, Math.sqrt(spacing / 0.15))
		for (const [rank, member] of members.entries()) {
			const offset = byCentre[rank]!
			const v = frontV - arc * (1 - (offset / 0.4) ** 2)
			placements[member] = { height: heightAt(v) * Math.max(0.82, crowding), row, u: 0.5 + offset, v }
		}
	}

	if (ranked.length <= 5) {
		place(ranked, 'front', Math.min(0.19, 0.76 / ranked.length), 0, 0.785, 0.05)
		// A small cast gets more of the stage: a soloist stands a third taller than one of five.
		for (const placement of placements) {
			placement.height *= 1 + 0.08 * (5 - ranked.length)
		}
		return placements
	}

	const front = ranked.slice(0, Math.floor(ranked.length / 2))
	const back = ranked.slice(front.length)
	const spacing = Math.min(0.2, 0.7 / back.length)
	// With equal rows, offset them by half a place so the back row shows between the front.
	const stagger = front.length === back.length ? spacing / 4 : 0
	place(back, 'back', spacing, stagger, 0.655, 0.02)
	place(front, 'front', spacing, -stagger, 0.795, 0.035)
	return placements
}
