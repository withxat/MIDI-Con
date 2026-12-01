/**
 * Stands in for the `stb-vorbis` decoder in the page's own code (see the alias
 * in vite.config.ts). spessasynth_core decodes Ogg Vorbis only to load SF3 and
 * other compressed sound banks, and here only the audio worklet loads sound
 * banks, with the decoder its processor bundles. On the page, the library just
 * reads MIDI files, and a sound bank embedded in an RMI file stays raw bytes
 * until it reaches the worklet. Leaving the decoder out saves 115 KB of script,
 * and the WebAssembly it would otherwise compile on every page load.
 */
export const StbVorbis = {
	decode(): never {
		throw new Error('Ogg Vorbis is decoded in the audio worklet, not on the page.')
	},
	ready: Promise.resolve(),
}
