import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { trackView } from './analytics'
import { App } from './app'
import { initialLang } from './i18n'
import { currentCast } from './stage/artwork'
import { currentSet } from './stage/sets'
import { initialStyle } from './stagings'

import './styles.css'

trackView({ cast: currentCast(), lang: initialLang(), set: currentSet(), style: initialStyle() })

// The browser's own bars take the colour of the page, which follows the set on stage.
document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content
	= getComputedStyle(document.documentElement).getPropertyValue('--color-paper').trim()

createRoot(document.querySelector('#root')!).render(
	<StrictMode>
		<App />
	</StrictMode>,
)
