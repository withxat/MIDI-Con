import type { BasicMIDI } from 'spessasynth_core'

import { Sequencer, WorkletSynthesizer } from 'spessasynth_lib'
// Served from the installed package, so the processor always matches the library version.
import workletUrl from 'spessasynth_lib/dist/spessasynth_processor.min.js?url'

// A320U by Milton Paredes (GPL-2.0), converted to a gzipped SF3 by scripts/build-soundfont.mjs.
// Not named .gz: static servers send .gz files with Content-Encoding: gzip, the
// browser then unpacks them early, and DecompressionStream fails on plain bytes.
import soundFontUrl from './a320u.sf3gz?url'

/** If resuming audio takes longer than this, the browser is waiting for a click or tap. */
const resumeTimeout = 400

/**
 * SpessaSynth in an AudioWorklet, playing the parsed MIDI sequence. The
 * sequencer's clock is the single source of time: the stage reads
 * `currentTime` every frame instead of keeping a clock of its own.
 */
export class Player {
	private readonly context: AudioContext
	private endedListener: () => void = () => {}
	private readonly sequencer: Sequencer

	private constructor(context: AudioContext, synth: WorkletSynthesizer) {
		this.context = context
		this.sequencer = new Sequencer(synth, { skipToFirstNoteOn: false })
		this.sequencer.loopCount = 0
		this.sequencer.eventHandler.addEvent('songEnded', 'player', () => this.endedListener())
	}

	/** Loads the worklet and sound bank. Works before any click; audio starts on `play`. */
	static async create(onProgress: (fraction: number) => void): Promise<Player> {
		const context = new AudioContext({ latencyHint: 'playback' })
		const [soundFont] = await Promise.all([
			downloadSoundFont(onProgress),
			context.audioWorklet.addModule(workletUrl),
		])
		const synth = new WorkletSynthesizer(context)
		synth.connect(context.destination)
		await synth.soundBankManager.addSoundBank(soundFont, 'main')
		await synth.isReady
		return new Player(context, synth)
	}

	get currentTime(): number {
		return this.sequencer.currentHighResolutionTime
	}

	/**
	 * Resolves once the audio worklet has the sequence ready to play from the start.
	 * Playing earlier races the worklet: its late `songChange` resets the sequencer's clock.
	 */
	load(midi: BasicMIDI): Promise<void> {
		// Paused first, so the worklet loads the new song stopped instead of starting it straight away.
		this.sequencer.pause()
		return new Promise((resolve) => {
			this.sequencer.eventHandler.addEvent('songChange', 'player-load', () => {
				this.sequencer.eventHandler.removeEvent('songChange', 'player-load')
				resolve()
			})
			this.sequencer.loadNewSongList([midi])
		})
	}

	onEnded(listener: () => void) {
		this.endedListener = listener
	}

	pause() {
		this.sequencer.pause()
	}

	/** Resolves false when the browser keeps audio blocked until the next click or tap. */
	async play(): Promise<boolean> {
		if (this.context.state !== 'running') {
			const resumed = await Promise.race([
				this.context.resume().then(() => true),
				new Promise<false>(resolve => setTimeout(resolve, resumeTimeout, false)),
			])
			if (!resumed) {
				return false
			}
		}
		this.sequencer.play()
		return true
	}

	seek(time: number) {
		this.sequencer.currentTime = time
	}

	/**
	 * How loud (0 silent, 1 as written) and where (-1 left to 1 right, 0 as
	 * written) some channels play, on top of what the song asks for. Stays
	 * until set again, across songs.
	 */
	mix(channels: readonly number[], gain: number, pan: number) {
		for (const channel of channels) {
			this.sequencer.synth.midiChannels[channel]?.setSystemParameter('gain', gain)
			this.sequencer.synth.midiChannels[channel]?.setSystemParameter('pan', pan)
		}
	}

	/** Every channel but the drums plays General MIDI's music box (program 10) while `on`, across songs. */
	setMusicBox(on: boolean) {
		const { synth } = this.sequencer
		for (const [channel, midiChannel] of synth.midiChannels.entries()) {
			if (channel % 16 === 9) {
				continue
			}
			midiChannel.setSystemParameter('presetLock', false)
			if (on) {
				synth.programChange(channel, 10)
				midiChannel.setSystemParameter('presetLock', true)
			}
		}
		if (!on) {
			// Seeking replays the song's own program changes up to here.
			this.seek(this.currentTime)
		}
	}

	/** Call from a click or key press, so a later file drop can start the music without another one. */
	unlock() {
		if (this.context.state === 'suspended') {
			void this.context.resume()
		}
	}
}

/** Reports progress on the compressed bytes, which is what the network carries. */
export async function downloadSoundFont(onProgress: (fraction: number) => void) {
	const response = await fetch(soundFontUrl)
	if (!response.ok || !response.body) {
		throw new Error(`SoundFont request failed (${response.status})`)
	}
	const total = Number(response.headers.get('content-length'))
	let received = 0
	const counted = response.body.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
		transform(chunk, controller) {
			received += chunk.byteLength
			if (total > 0) {
				onProgress(Math.min(1, received / total))
			}
			controller.enqueue(chunk)
		},
	}))
	return new Response(counted.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}
