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
})
