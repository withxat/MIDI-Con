/**
 * A backdrop the performers stand on, with the lighting that suits it. Every
 * set is drawn to one layout: the floor and the five lamps are where
 * `layout.ts` expects them. Its picture is `/sets/<name>.webp`, and the page's
 * colours for it are under `[data-set='<name>']` in `styles.css`.
 */
export interface StageSet {
	/**
	 * How much of the house light never goes down, 0-1. The sets are flat and
	 * bright; dimmed far, they turn muddy.
	 */
	ambient: number
	/** Strength of the glow around bright things; a pale set is bright all over and would wash out. */
	bloom: number
	/** Strength of the beams from the lamps. */
	haze: number
	/** Strength of the light at a playing performer's feet. */
	pool: number
}

export const sets = {
	garden: { ambient: 0.92, bloom: 0.06, haze: 0.12, pool: 0.1 },
	night: { ambient: 0.74, bloom: 0.5, haze: 0.7, pool: 0.3 },
	theatre: { ambient: 0.84, bloom: 0.1, haze: 0.3, pool: 0.14 },
} satisfies Record<string, StageSet>

export type SetName = keyof typeof sets

/** This visit's set. `index.html` picks one before the page is painted and names it on `<html>`. */
export function currentSet(): SetName {
	const name = document.documentElement.dataset.set
	return name !== undefined && Object.hasOwn(sets, name) ? name as SetName : 'theatre'
}
