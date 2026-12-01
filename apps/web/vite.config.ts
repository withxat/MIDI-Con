import { fileURLToPath } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
	build: {
		// WebGPURenderer, TSL and its WebGL 2 fallback are one large module; the warning has nothing to act on.
		chunkSizeWarningLimit: 1600,
		target: 'es2023',
	},
	plugins: [react(), tailwindcss()],
	resolve: {
		alias: {
			// The page never decodes Ogg Vorbis; the audio worklet brings its own decoder.
			'stb-vorbis': fileURLToPath(new URL('src/audio/no-vorbis.ts', import.meta.url)),
		},
	},
})
