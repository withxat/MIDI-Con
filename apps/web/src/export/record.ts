import type { Song } from '../song/song'

import { AudioBufferSource, BufferTarget, canEncodeAudio, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output } from 'mediabunny'
import { WorkletSynthesizer } from 'spessasynth_lib'
import workletUrl from 'spessasynth_lib/dist/spessasynth_processor.min.js?url'

import { downloadSoundFont } from '../audio/player'
import { Stage } from '../stage/stage'

const fps = 30
const sampleRate = 48_000
/** The cast walks on in silence before the first note. */
const leadIn = 1
/** After the last note, the cast bows while the reverb rings out. */
const tail = 3
const width = 1920
const height = 1080
/** The stage keeps the painting's shape (1402 × 1122), so it is barely cropped. */
const stageWidth = 1180
const stageHeight = 944
const videoBitrate = 6_000_000
const audioBitrate = 192_000

export interface RecordedVideo {
	file: Blob
	/** How long each half took, in seconds: the sound, then the frames and the file. */
	seconds: { audio: number, video: number }
	videoCodec: string
}

/**
 * Records a song as a 1920 × 1080 MP4, in the page: the sound is
 * synthesized offline with the same SoundFont the page plays, and the stage
 * draws one frame at each 1/30 s of the video's time, so a slow machine
 * takes longer but makes the same video. The stage shows in `preview` while
 * it records. A prototype: the stage on a plain page, with no titles yet.
 */
export async function recordVideo(song: Song, preview: HTMLElement): Promise<RecordedVideo> {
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
		recording: { height: stageHeight, now: () => now, width: stageWidth },
	})
	try {
		stage.setClock(() => Math.max(0, now - leadIn))
		await stage.setSong(song)
		stage.setMood('ready')

		const canvas = document.createElement('canvas')
		canvas.width = width
		canvas.height = height
		const context = canvas.getContext('2d')!
		context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-paper').trim()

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
			context.fillRect(0, 0, width, height)
			context.drawImage(stage.canvas, (width - stageWidth) / 2, (height - stageHeight) / 2)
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
