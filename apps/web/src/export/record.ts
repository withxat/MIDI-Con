import type { Song } from '../song/song'
import type { Caption } from '../stage/view'
import type { Format } from './formats'

import { AudioBufferSource, BufferTarget, canEncodeAudio, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, StreamTarget } from 'mediabunny'
import { WorkletSynthesizer } from 'spessasynth_lib'
import workletUrl from 'spessasynth_lib/dist/spessasynth_processor.min.js?url'

import { downloadSoundFont } from '../audio/player'
import { Stage } from '../stage/stage'
import { createComposer } from './compose'
import { audioBitrate, ExportError, formats, leadIn, maxMemoryDuration, tail, videoBitrate } from './formats'

const fps = 30
const sampleRate = 48_000
/** Frames drawn between chances for the page to paint the preview and answer the cancel button. */
const framesPerTask = 4
/** The finished video waits here, in the site's private storage, until the next export replaces it. */
const fileName = 'export.mp4'

export interface RecordedVideo {
	file: Blob
	videoCodec: string
}

export interface RecordOptions {
	/** The title and byline to print, in the language of the cast list. */
	caption: Caption
	format: Format
	/** How much of the video is done, 0-1, a few times a second. */
	onProgress: (fraction: number) => void
	/** Where the frames show as they are drawn. */
	preview: HTMLElement
	signal: AbortSignal
}

/**
 * Records a song as an MP4, 1920 × 1080 or 1080 × 1920, in the page: the
 * sound is synthesized offline with the same SoundFont the page plays, and
 * the stage draws one frame at each 1/30 s of the video's time, so a slow
 * machine takes longer but makes the same video. Each frame lays the page
 * out around the stage (see `createComposer`).
 *
 * The file is written to disk as it is encoded, in the origin private file
 * system, so a long piece never sits in memory whole. Where a browser can't
 * write there, it is kept in memory, up to `maxMemoryDuration`.
 *
 * Rejects with an `ExportError` it can name, with `signal`'s reason once
 * aborted, or with whatever else went wrong.
 */
export async function recordVideo(song: Song, { caption, format, onProgress, preview, signal }: RecordOptions): Promise<RecordedVideo> {
	const { arch, height, width } = formats[format]
	const videoCodec = await getFirstEncodableVideoCodec(['avc', 'vp9'], { height, width })
	if (!videoCodec || !(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate }))) {
		throw new ExportError('unsupported')
	}
	const storage = await openStorage()
	if (!storage && song.duration > maxMemoryDuration) {
		throw new ExportError('tooLong')
	}

	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	canvas.style.cssText = 'display: block; width: 100%; height: 100%'

	const duration = leadIn + song.duration + tail
	const frames = Math.ceil(duration * fps)
	const target = storage ? new StreamTarget(storage.writable, { chunked: true }) : new BufferTarget()
	// On disk, room for the index is kept at the front, so the file can play before it has fully downloaded.
	const output = new Output({ format: new Mp4OutputFormat({ fastStart: storage ? 'reserve' : 'in-memory' }), target })
	const video = new CanvasSource(canvas, { bitrate: videoBitrate, codec: videoCodec })
	const audio = new AudioBufferSource({ bitrate: audioBitrate, codec: 'aac' })
	output.addVideoTrack(video, { frameRate: fps, maximumPacketCount: frames })
	// An AAC packet holds 1024 samples, about 21 ms; one every 10 ms leaves room to spare.
	output.addAudioTrack(audio, { maximumPacketCount: Math.ceil(duration * 100) })

	let stage: Stage | undefined
	try {
		await output.start()
		const sound = await renderSound(song)
		signal.throwIfAborted()

		let now = 0
		let lost = false
		// The preview shows the whole frame, so the stage draws off the page.
		stage = await Stage.create(document.createElement('div'), {
			forceWebGL: true,
			onLost: () => {
				lost = true
			},
			recording: { height: arch.height, now: () => now, width: arch.width },
		})
		stage.setClock(() => Math.max(0, now - leadIn))
		await stage.setSong(song)
		stage.setMood('ready')
		const compose = await createComposer(canvas, format, song, caption)
		preview.append(canvas)

		await audio.add(new AudioBuffer({ length: leadIn * sampleRate, numberOfChannels: 2, sampleRate }))
		let soundAdded = 0
		for (let frame = 0; frame < frames; frame += 1) {
			if (frame % framesPerTask === 0) {
				await nextTask()
				signal.throwIfAborted()
				if (frame % fps === 0) {
					onProgress(frame / frames)
				}
			}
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
			compose(stage.canvas, { levels: song.performers.map(performer => stage!.levelOf(performer.category)), songTime, time: now })
			await video.add(now, 1 / fps)
		}
		if (soundAdded < sound.length) {
			await audio.add(slice(sound, soundAdded, sound.length))
		}
		await output.finalize()
		onProgress(1)

		return {
			file: target instanceof BufferTarget ? new Blob([target.buffer!], { type: output.format.mimeType }) : await storage!.handle.getFile(),
			videoCodec,
		}
	}
	catch (error) {
		await output.cancel()
		await storage?.directory.removeEntry(fileName).catch(() => {})
		throw (error as Error | undefined)?.name === 'QuotaExceededError' ? new ExportError('space') : error
	}
	finally {
		stage?.dispose()
		canvas.remove()
	}
}

/** A file to write the video into, or null where the browser can't: Safari before 26, or Firefox in a private window. */
async function openStorage() {
	try {
		const directory = await navigator.storage.getDirectory()
		const handle = await directory.getFileHandle(fileName, { create: true })
		return { directory, handle, writable: await handle.createWritable() }
	}
	catch {
		return null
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

/** Waits for a new task, so the page can paint and handle input. A message, unlike a timer, isn't slowed in a hidden tab. */
function nextTask() {
	return new Promise<void>((resolve) => {
		const channel = new MessageChannel()
		channel.port1.onmessage = () => resolve()
		channel.port2.postMessage(null)
	})
}
