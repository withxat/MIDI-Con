import type { Song } from '../song/song'
import type { Caption } from '../stage/view'
import type { Format } from './compose'

import { AudioBufferSource, BufferTarget, canEncodeAudio, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output } from 'mediabunny'
import { WorkletSynthesizer } from 'spessasynth_lib'
import workletUrl from 'spessasynth_lib/dist/spessasynth_processor.min.js?url'

import { downloadSoundFont } from '../audio/player'
import { Stage } from '../stage/stage'
import { createComposer, formats } from './compose'

const fps = 30
const sampleRate = 48_000
/** The cast walks on in silence before the first note. */
const leadIn = 1
/** After the last note, the cast bows while the reverb rings out. */
const tail = 3
const videoBitrate = 6_000_000
const audioBitrate = 192_000

export interface RecordedVideo {
	file: Blob
	/** How long each half took, in seconds: the sound, then the frames and the file. */
	seconds: { audio: number, video: number }
	videoCodec: string
}

export interface RecordOptions {
	/** The title and byline to print, in the language of the cast list. */
	caption: Caption
	format: Format
}

/**
 * Records a song as an MP4, 1920 × 1080 or 1080 × 1920, in the page: the
 * sound is synthesized offline with the same SoundFont the page plays, and
 * the stage draws one frame at each 1/30 s of the video's time, so a slow
 * machine takes longer but makes the same video. Each frame lays the page
 * out around the stage (see `createComposer`). The stage shows in `preview`
 * while it records.
 */
export async function recordVideo(song: Song, preview: HTMLElement, { caption, format }: RecordOptions): Promise<RecordedVideo> {
	const { arch, height, width } = formats[format]
	const videoCodec = await getFirstEncodableVideoCodec(['avc', 'vp9'], { height, width })
	if (!videoCodec || !(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate }))) {
		throw new Error('This browser cannot encode H.264 or VP9 video with AAC sound.')
	}

	const audioStarted = performance.now()
	const sound = await renderSound(song)
	const videoStarted = performance.now()

	let now = 0
	let lost = false
	const stage = await Stage.create(preview, {
		forceWebGL: true,
		onLost: () => {
			lost = true
		},
		recording: { height: arch.height, now: () => now, width: arch.width },
	})
	try {
		stage.setClock(() => Math.max(0, now - leadIn))
		await stage.setSong(song)
		stage.setMood('ready')

		const canvas = document.createElement('canvas')
		canvas.width = width
		canvas.height = height
		const compose = await createComposer(canvas, format, song, caption)

		const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
		const video = new CanvasSource(canvas, { bitrate: videoBitrate, codec: videoCodec })
		const audio = new AudioBufferSource({ bitrate: audioBitrate, codec: 'aac' })
		output.addVideoTrack(video, { frameRate: fps })
		output.addAudioTrack(audio)
		await output.start()

		const frames = Math.ceil((leadIn + song.duration + tail) * fps)
		await audio.add(new AudioBuffer({ length: leadIn * sampleRate, numberOfChannels: 2, sampleRate }))
		let soundAdded = 0
		for (let frame = 0; frame < frames; frame += 1) {
			if (lost) {
				throw new Error('The GPU stopped drawing the stage.')
			}
			now = frame / fps
			const songTime = now - leadIn
			stage.setMood(songTime >= song.duration ? 'ended' : songTime >= 0 ? 'playing' : 'ready')
			// The sound goes in a second at a time beside the frames, so the file interleaves the two.
			while (soundAdded < sound.length && soundAdded < (songTime + 1) * sampleRate) {
				const end = Math.min(sound.length, soundAdded + sampleRate)
				await audio.add(slice(sound, soundAdded, end))
				soundAdded = end
			}

			stage.renderFrame()
			// Read in the same task as the render: a WebGL canvas keeps its picture only until the page paints.
			compose(stage.canvas, { levels: song.performers.map(performer => stage.levelOf(performer.category)), songTime, time: now })
			await video.add(now, 1 / fps)
		}
		if (soundAdded < sound.length) {
			await audio.add(slice(sound, soundAdded, sound.length))
		}
		await output.finalize()

		return {
			file: new Blob([output.target.buffer!], { type: output.format.mimeType }),
			seconds: { audio: (videoStarted - audioStarted) / 1000, video: (performance.now() - videoStarted) / 1000 },
			videoCodec,
		}
	}
	finally {
		stage.dispose()
	}
}

/** The song and its reverb tail, from the song's first tick, through the page's own synthesizer in an offline context. */
async function renderSound(song: Song) {
	const context = new OfflineAudioContext({ length: Math.ceil((song.duration + tail) * sampleRate), numberOfChannels: 2, sampleRate })
	const [soundBankBuffer] = await Promise.all([downloadSoundFont(() => {}), context.audioWorklet.addModule(workletUrl)])
	const synth = new WorkletSynthesizer(context)
	synth.connect(context.destination)
	await synth.startOfflineRender({
		loopCount: 0,
		midiSequence: song.midi,
		// As the page plays it, so a silent first beat stays in.
		sequencerOptions: { skipToFirstNoteOn: false },
		soundBankList: [{ bankOffset: 0, soundBankBuffer }],
	})
	return context.startRendering()
}

function slice(buffer: AudioBuffer, start: number, end: number) {
	const part = new AudioBuffer({ length: end - start, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate })
	for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
		part.copyToChannel(buffer.getChannelData(channel).subarray(start, end), channel)
	}
	return part
}
