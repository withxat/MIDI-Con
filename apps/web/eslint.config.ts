import { xat } from '@withxat/eslint-config'

const config = xat({
	// Written by scripts/build-ui-font.mjs.
	ignores: ['src/fonts/**'],
	tailwindcss: {
		settings: {
			entryPoint: 'src/styles.css',
		},
	},
})

export default config
