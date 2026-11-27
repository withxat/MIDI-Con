import { useEffect, useState } from 'react'

/** True once the pointer and keyboard have been still for `delay` milliseconds. */
export function useIdle(delay: number): boolean {
	const [isIdle, setIsIdle] = useState(false)

	useEffect(() => {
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
