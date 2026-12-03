import type { StagingFactory } from './staging'

/**
 * The stage styles, in the order the switcher lists them. `spotlight` is the
 * lit three.js stage; every other style is drawn in the page by its module
 * here, which downloads only when the style is chosen.
 */
export const styleIds = ['spotlight', 'paper', 'premiere', 'blocking', 'musicbox', 'tiles', 'lanes', 'poster'] as const

export type StyleId = typeof styleIds[number]

export const stagings: Record<Exclude<StyleId, 'spotlight'>, () => Promise<StagingFactory>> = {
	blocking: () => import('./blocking').then(module => module.blocking),
	lanes: () => import('./lanes').then(module => module.lanes),
	musicbox: () => import('./musicbox').then(module => module.musicbox),
	paper: () => import('./paper').then(module => module.paper),
	poster: () => import('./poster').then(module => module.poster),
	premiere: () => import('./premiere').then(module => module.premiere),
	tiles: () => import('./tiles').then(module => module.tiles),
}

const storageKey = 'midicon:style'

function isStyle(name: null | string): name is StyleId {
	return (styleIds as readonly (null | string)[]).includes(name)
}

/** `?style=tiles` asks for a style; otherwise the last one chosen, or the spotlight. */
export function initialStyle(): StyleId {
	const asked = new URLSearchParams(location.search).get('style')
	if (isStyle(asked)) {
		return asked
	}
	const saved = localStorage.getItem(storageKey)
	return isStyle(saved) ? saved : 'spotlight'
}

export function rememberStyle(style: StyleId) {
	localStorage.setItem(storageKey, style)
}
