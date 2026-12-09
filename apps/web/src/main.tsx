import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { trackView } from './analytics'
import { App } from './app'
import { initialLang } from './i18n'
import { currentCast, loadCasts } from './stage/artwork'
import { currentSet } from './stage/sets'
import { initialStyle } from './stagings'

import './styles.css'

// The browser's own bars take the colour of the page, which follows the set on stage.
document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content
	= getComputedStyle(document.documentElement).getPropertyValue('--color-paper').trim()

// The reader's own cast lives in IndexedDB, which answers in a few milliseconds; the stage needs to know it first.
void loadCasts().then(() => {
	trackView({ cast: currentCast(), lang: initialLang(), set: currentSet(), style: initialStyle() })
	createRoot(document.querySelector('#root')!).render(
		<StrictMode>
			<App />
		</StrictMode>,
	)
})
