import { xat } from '@withxat/eslint-config'

const config = xat({
	tailwindcss: {
		settings: {
			entryPoint: 'src/styles.css',
		},
	},
})

export default config
