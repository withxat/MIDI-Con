import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './app'

import './styles.css'

// The browser's own bars take the colour of the page, which follows the set on stage.
document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content
	= getComputedStyle(document.documentElement).getPropertyValue('--color-paper').trim()

createRoot(document.querySelector('#root')!).render(
	<StrictMode>
		<App />
	</StrictMode>,
)
