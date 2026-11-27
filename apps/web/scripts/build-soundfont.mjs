/**
 * Builds the self-hosted SoundFont, `src/audio/a320u.sf3gz`, from the
 * original A320U.sf2 (Milton Paredes, GPL-2.0). Every sample is re-encoded as
 * Ogg Vorbis, which makes an SF3. Each of its 733 Vorbis streams carries the
 * same ~3 KB codebook header, so gzip then takes the file from 4.3 MB to
 * 1.4 MB; the player gunzips it with `DecompressionStream`. Needs ffmpeg with
 * libvorbis on PATH. Run with `pnpm --filter web soundfont`.
 */
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

import { BasicSoundBank, SoundBankLoader } from 'spessasynth_core'

/** The pinned copy signal (ryohey/signal) ships as "Signal Factory Sound". */
const sourceUrl = 'https://cdn.jsdelivr.net/gh/ryohey/signal@4569a31/public/A320U.sf2'
const target = fileURLToPath(new URL('../src/audio/a320u.sf3gz', import.meta.url))
/** libvorbis VBR quality, -1 to 10. */
const quality = Number(process.env.VORBIS_QUALITY ?? 5)

function encodeVorbis(audioData, sampleRate) {
	return new Promise((resolve, reject) => {
		const ffmpeg = spawn('ffmpeg', [
			'-loglevel',
			'error',
			'-f',
			'f32le',
			'-ar',
			String(sampleRate),
			'-ac',
			'1',
			'-i',
			'pipe:0',
			'-c:a',
			'libvorbis',
			'-q:a',
			String(quality),
			'-f',
			'ogg',
			'pipe:1',
		])
		const chunks = []
		const errors = []
		ffmpeg.stdout.on('data', chunk => chunks.push(chunk))
		ffmpeg.stderr.on('data', chunk => errors.push(chunk))
		ffmpeg.on('error', reject)
		ffmpeg.on('close', (code) => {
			if (code === 0) {
				resolve(new Uint8Array(Buffer.concat(chunks)))
			}
			else {
				reject(new Error(`ffmpeg exited with ${code}: ${Buffer.concat(errors).toString()}`))
			}
		})
		ffmpeg.stdin.end(Buffer.from(audioData.buffer, audioData.byteOffset, audioData.byteLength))
	})
}

const response = await fetch(sourceUrl)
if (!response.ok) {
	throw new Error(`Download failed (${response.status})`)
}
const original = await response.arrayBuffer()

await BasicSoundBank.ready
const bank = SoundBankLoader.fromArrayBuffer(original)
await bank.setSampleFormat({ compressionFunction: encodeVorbis, format: 'compressed', rejectOnFailure: true })
const sf3 = bank.writeSF2()
const gzipped = gzipSync(new Uint8Array(sf3), { level: 9 })
await writeFile(target, gzipped)

const megabytes = bytes => `${(bytes / 1024 / 1024).toFixed(2)} MB`
console.log(`${megabytes(original.byteLength)} SF2 → ${megabytes(sf3.byteLength)} SF3 at quality ${quality} → ${megabytes(gzipped.byteLength)} gzipped: ${path.relative(process.cwd(), target)}`)
