import { useEffect, useState } from 'react'

/**
 * True once the pointer and keyboard have been still for `delay` milliseconds.
 * Never true on a touch screen: with no pointer at rest there, stillness says nothing about the audience.
 */
export function useIdle(delay: number): boolean {
	const [isIdle, setIsIdle] = useState(false)

	useEffect(() => {
		if (!window.matchMedia('(hover: hover)').matches) {
			return
		}
		let timer = window.setTimeout(setIsIdle, delay, true)
		const wake = () => {
			setIsIdle(false)
			window.clearTimeout(timer)
			timer = window.setTimeout(setIsIdle, delay, true)
		}
		const events = ['pointermove', 'pointerdown', 'keydown'] as const
		for (const event of events) {
			window.addEventListener(event, wake)
		}
		return () => {
			window.clearTimeout(timer)
			for (const event of events) {
				window.removeEventListener(event, wake)
			}
		}
	}, [delay])

	return isIdle
}
