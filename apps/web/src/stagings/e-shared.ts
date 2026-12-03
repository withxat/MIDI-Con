import type { Lang } from '../i18n'
import type { Cast } from './staging'

/*
 * What the collage, lanes and poster styles share: where the arch's curved
 * top leaves room to draw, and a performer's name in both languages.
 */

/** How deep the arch's curved top is, as a fraction of its height (`.arch`'s border-radius in styles.css). */
const crown = 0.24

/** The highest a point `x` across the arch can be and stay `margin` inside its curve. */
export function archTop(x: number, width: number, height: number, margin = 0) {
	const rx = width / 2 - margin
	const ry = height * crown - margin
	const across = Math.min(1, Math.abs(x - width / 2) / rx)
	return height * crown - ry * Math.sqrt(1 - across * across)
}

/** How far in from either side a point `y` down the arch must be to stay `margin` inside its curve. */
export function archSide(y: number, width: number, height: number, margin = 0) {
	const rx = width / 2 - margin
	const ry = height * crown - margin
	const up = Math.min(1, Math.max(0, (height * crown - y) / ry))
	return width / 2 - rx * Math.sqrt(1 - up * up)
}

/** A performer's name in the page's language, then in the other one. */
export function nameplate(cast: Cast, lang: Lang) {
	const plate = document.createElement('p')
	const name = document.createElement('b')
	name.lang = lang
	name.textContent = cast.name
	const other = document.createElement('span')
	other.lang = lang === 'zh' ? 'en' : 'zh'
	other.textContent = cast.otherName
	plate.append(name, other)
	return plate
}
