import type { ChangeEvent, DragEvent } from 'react'

import type { Song } from './song/song'
import type { StageMood } from './stage/stage'

import { useCallback, useEffect, useRef, useState } from 'react'

import { Player } from './audio/player'
import { demoSong, isMidiFile, midiExtensions, songFromFile } from './song/load'
import { Stage } from './stage/stage'
import { useIdle } from './use-idle'

type Status = 'ended' | 'loading' | 'paused' | 'playing' | 'ready'

const demo = demoSong()
const chromeIdleDelay = 2500
const noticeDuration = 5000
/** Lets the new cast walk on before the first note. */
const entranceDelay = 650
const seekStep = 5

const progressListeners = new Set<(fraction: number) => void>()
let playerPromise: Promise<Player> | undefined

/** One player for the page, shared across React's development double mount. */
function getPlayer() {
	playerPromise ??= Player.create((fraction) => {
		for (const listener of progressListeners) {
			listener(fraction)
		}
	})
	return playerPromise
}

export function App() {
	const stageHostRef = useRef<HTMLDivElement>(null)
	const labelsRef = useRef<HTMLDivElement>(null)
	const fileInputRef = useRef<HTMLInputElement>(null)
	const playerRef = useRef<null | Player>(null)
	const songRef = useRef<Song>(demo)
	/** Bumped on every new song, so a delayed start for an older song does nothing. */
	const loadTokenRef = useRef(0)
	const dragDepthRef = useRef(0)

	const [stage, setStage] = useState<null | Stage>(null)
	const [song, setSong] = useState<Song>(demo)
	const [status, setStatus] = useState<Status>('loading')
	const [progress, setProgress] = useState(0)
	const [notice, setNotice] = useState<null | string>(null)
	const [isDragging, setIsDragging] = useState(false)
	const [failed, setFailed] = useState(false)

	const isIdle = useIdle(chromeIdleDelay)
	const chromeHidden = isIdle && status === 'playing' && !isDragging

	useEffect(() => {
		let disposed = false
		let created: null | Stage = null
		const create = (forceWebGL: boolean) => {
			let lost = false
			void Stage.create(stageHostRef.current!, labelsRef.current!, {
				forceWebGL,
				// A lost WebGPU device never comes back; start over on WebGL 2, which every browser here has.
				onLost: () => {
					lost = true
					if (!disposed && !forceWebGL) {
						created?.dispose()
						created = null
						setStage(null)
						create(true)
					}
				},
			}).then((value) => {
				if (disposed || lost) {
					value.dispose()
					return
				}
				created = value
				value.setClock(() => playerRef.current?.currentTime ?? 0)
				setStage(value)
			})
		}
		create(false)
		return () => {
			disposed = true
			created?.dispose()
		}
	}, [])

	useEffect(() => {
		let cancelled = false
		progressListeners.add(setProgress)
		getPlayer().then(async (player) => {
			if (cancelled) {
				return
			}
			playerRef.current = player
			player.onEnded(() => setStatus('ended'))
			await player.load(songRef.current.midi)
			if (!cancelled) {
				setStatus('ready')
			}
		}).catch(() => {
			if (!cancelled) {
				setFailed(true)
			}
		})
		return () => {
			cancelled = true
			progressListeners.delete(setProgress)
		}
	}, [])

	useEffect(() => {
		void stage?.setSong(song)
	}, [stage, song])

	useEffect(() => {
		const mood: StageMood = isDragging ? 'empty' : status === 'loading' ? 'ready' : status
		stage?.setMood(mood)
	}, [stage, status, isDragging])

	useEffect(() => {
		if (!notice) {
			return
		}
		const timer = window.setTimeout(setNotice, noticeDuration, null)
		return () => window.clearTimeout(timer)
	}, [notice])

	// Browsers only start audio after a click or key press; use the first one, so a later drop can play.
	useEffect(() => {
		const unlock = () => playerRef.current?.unlock()
		window.addEventListener('pointerdown', unlock)
		window.addEventListener('keydown', unlock)
		return () => {
			window.removeEventListener('pointerdown', unlock)
			window.removeEventListener('keydown', unlock)
		}
	}, [])

	const play = useCallback(async () => {
		const player = playerRef.current
		if (!player) {
			return
		}
		if (status === 'ended') {
			player.seek(0)
		}
		if (await player.play()) {
			setStatus('playing')
		}
	}, [status])

	const pause = useCallback(() => {
		playerRef.current?.pause()
		setStatus('paused')
	}, [])

	const togglePlay = useCallback(() => {
		if (status === 'playing') {
			pause()
		}
		else {
			void play()
		}
	}, [pause, play, status])

	const seek = useCallback((time: number) => {
		const player = playerRef.current
		if (!player) {
			return
		}
		player.seek(Math.min(songRef.current.duration, Math.max(0, time)))
		if (status === 'ended') {
			setStatus('paused')
		}
	}, [status])

	const openFile = useCallback(async (file: File) => {
		let next: Song
		try {
			next = await songFromFile(file)
		}
		catch (error) {
			setNotice(error instanceof Error ? error.message : 'That file couldn’t be opened.')
			return
		}
		const token = ++loadTokenRef.current
		songRef.current = next
		setSong(next)
		const player = playerRef.current
		if (!player) {
			return
		}
		setStatus('ready')
		await Promise.all([player.load(next.midi), new Promise(resolve => setTimeout(resolve, entranceDelay))])
		if (token !== loadTokenRef.current) {
			return
		}
		if (await player.play()) {
			setStatus('playing')
		}
		else {
			setNotice('Press play to hear it. Your browser waits for a click before playing sound.')
		}
	}, [])

	const handleFileInput = useCallback((event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0]
		event.target.value = ''
		if (file) {
			void openFile(file)
		}
	}, [openFile])

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.metaKey || event.ctrlKey || event.altKey) {
				return
			}
			const target = event.target as HTMLElement
			if (event.key === ' ' && target.tagName !== 'BUTTON') {
				event.preventDefault()
				togglePlay()
			}
			else if (target.tagName === 'INPUT') {
				// The seek bar handles its own arrow keys.
			}
			else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
				event.preventDefault()
				const direction = event.key === 'ArrowLeft' ? -1 : 1
				seek((playerRef.current?.currentTime ?? 0) + direction * seekStep)
			}
			else if (event.key === 'o') {
				fileInputRef.current?.click()
			}
		}
		window.addEventListener('keydown', onKeyDown)
		return () => window.removeEventListener('keydown', onKeyDown)
	}, [seek, togglePlay])

	const dragHandlers = {
		onDragEnter: (event: DragEvent) => {
			if (!event.dataTransfer.types.includes('Files')) {
				return
			}
			event.preventDefault()
			dragDepthRef.current += 1
			setIsDragging(true)
		},
		onDragLeave: () => {
			dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
			if (dragDepthRef.current === 0) {
				setIsDragging(false)
			}
		},
		onDragOver: (event: DragEvent) => {
			if (event.dataTransfer.types.includes('Files')) {
				event.preventDefault()
				event.dataTransfer.dropEffect = 'copy'
			}
		},
		onDrop: (event: DragEvent) => {
			event.preventDefault()
			dragDepthRef.current = 0
			setIsDragging(false)
			const files = [...event.dataTransfer.files]
			const file = files.find(isMidiFile) ?? files[0]
			if (file) {
				void openFile(file)
			}
		},
	}

	return (
		<main
			className={`
				relative h-dvh w-screen overflow-hidden bg-ink text-ivory select-none
				${chromeHidden ? 'cursor-none' : ''}
			`}
			{...dragHandlers}
		>
			<div aria-hidden="true" className="absolute inset-0" ref={stageHostRef} />
			<div
				className={`
					pointer-events-none absolute inset-0 transition-opacity duration-700
					${chromeHidden || isDragging ? 'opacity-0' : 'opacity-100'}
					[&>span]:absolute [&>span]:top-0 [&>span]:left-0 [&>span]:flex [&>span]:items-center [&>span]:gap-1.5 [&>span]:text-[10px] [&>span]:font-medium [&>span]:tracking-[0.16em] [&>span]:whitespace-nowrap
					[&>span]:text-ivory [&>span]:uppercase [&>span]:[text-shadow:0_1px_8px_rgb(0_0_0/0.9)]
					[&>span]:before:size-1 [&>span]:before:rounded-full [&>span]:before:bg-(--accent) [&>span]:before:content-['']
				`}
				aria-hidden="true"
				ref={labelsRef}
			/>
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,transparent_45%,rgb(5_3_4/0.75)_100%)]"
			/>
			<div aria-hidden="true" className="pointer-events-none absolute inset-0 grain" />

			<div
				className={`
					absolute inset-0 transition-opacity duration-700
					${chromeHidden ? 'pointer-events-none opacity-0' : 'opacity-100'}
				`}
				inert={chromeHidden}
			>
				<header className="
					absolute inset-x-0 top-0 flex items-start justify-between gap-6 bg-linear-to-b from-ink/70 to-transparent
					px-8 pt-6 pb-16
					portrait:px-5 portrait:pt-4 portrait:pb-6
				"
				>
					<div className="
						animate-enter
						portrait:hidden
					"
					>
						<SongTitle song={song} />
					</div>
					<p className="
						hidden font-display text-2xl italic
						portrait:block
					"
					>
						Midicon
					</p>
					<div className="flex flex-col items-end gap-2">
						<button
							className="
								inline-flex h-9 items-center gap-2 rounded-full border border-ivory/20 bg-ink/40 px-4 text-[13px]
								text-ivory/90 backdrop-blur-md transition duration-200 ease-out
								hover:border-ivory/45 hover:bg-ivory/10 hover:text-ivory
								active:scale-[0.97]
							"
							onClick={() => fileInputRef.current?.click()}
							type="button"
						>
							<OpenIcon />
							Open MIDI
						</button>
						<p className="
							text-[12px] text-ivory/45
							portrait:hidden
						"
						>
							or drop one anywhere
						</p>
					</div>
				</header>

				<footer className="
					absolute inset-x-0 bottom-0 bg-linear-to-t from-ink/85 via-ink/50 to-transparent px-8 pt-20 pb-7
					portrait:px-5 portrait:pt-10 portrait:pb-6
				"
				>
					<div className="
						mb-5 hidden animate-enter
						portrait:block
					"
					>
						<SongTitle song={song} />
					</div>
					<Transport
						failed={failed}
						onSeek={seek}
						onToggle={togglePlay}
						playerRef={playerRef}
						progress={progress}
						song={song}
						status={status}
					/>
				</footer>
			</div>

			{isDragging
				? (
						<div className="pointer-events-none absolute inset-0 grid place-items-center bg-ink/30 transition-opacity">
							<div className="animate-enter text-center">
								<p className="
									font-display text-6xl italic
									portrait:text-5xl
								"
								>
									Drop to perform
								</p>
								<p className="mt-3 text-sm text-ivory/60">{`${midiExtensions.join(', ')} files`}</p>
							</div>
						</div>
					)
				: null}

			<div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-20 flex justify-center px-6">
				{notice
					? (
							<p className="animate-enter rounded-full border border-ivory/15 bg-ink/80 px-4 py-2 text-[13px] text-ivory/90 backdrop-blur-md">
								{notice}
							</p>
						)
					: null}
			</div>

			<input
				accept={[...midiExtensions, 'audio/midi', 'audio/x-midi'].join(',')}
				className="hidden"
				onChange={handleFileInput}
				ref={fileInputRef}
				type="file"
			/>
		</main>
	)
}

function SongTitle({ song }: { song: Song }) {
	return (
		<div className="max-w-[min(34rem,70vw)]" key={song.title}>
			<p className="text-[11px] font-medium tracking-[0.2em] text-ivory/55 uppercase">
				{`${song.performers.length} ${song.performers.length === 1 ? 'performer' : 'performers'} · ${formatTime(song.duration)}`}
			</p>
			<h1 className="
				mt-1.5 font-display text-[3.4rem] leading-[0.95] text-balance
				portrait:text-[2.6rem]
			"
			>
				{song.title}
			</h1>
			{song.byline
				? <p className="mt-1 font-display text-xl text-ivory/60 italic">{song.byline}</p>
				: null}
		</div>
	)
}

/** Play button and seek bar. The time and position update straight from the audio clock, outside React. */
function Transport({
	failed,
	onSeek,
	onToggle,
	playerRef,
	progress,
	song,
	status,
}: {
	failed: boolean
	onSeek: (time: number) => void
	onToggle: () => void
	playerRef: { current: null | Player }
	progress: number
	song: Song
	status: Status
}) {
	const seekRef = useRef<HTMLInputElement>(null)
	const timeRef = useRef<HTMLSpanElement>(null)
	const scrubbingRef = useRef(false)

	useEffect(() => {
		let frame = 0
		let shown = -1
		const tick = () => {
			frame = requestAnimationFrame(tick)
			const time = Math.min(song.duration, playerRef.current?.currentTime ?? 0)
			if (scrubbingRef.current || Math.abs(time - shown) < 0.02) {
				return
			}
			shown = time
			const input = seekRef.current!
			input.value = String(time)
			input.style.setProperty('--progress', String(time / song.duration))
			timeRef.current!.textContent = formatTime(time)
		}
		tick()
		return () => cancelAnimationFrame(frame)
	}, [playerRef, song])

	const handleSeek = (event: ChangeEvent<HTMLInputElement>) => {
		const time = Number(event.target.value)
		event.target.style.setProperty('--progress', String(time / song.duration))
		timeRef.current!.textContent = formatTime(time)
		onSeek(time)
	}

	const isLoading = status === 'loading'
	const label = failed
		? 'Sound could not load'
		: isLoading
			? `Loading instruments, ${Math.round(progress * 100)}%`
			: status === 'playing' ? 'Pause' : status === 'ended' ? 'Play again' : 'Play'

	return (
		<div className="
			mx-auto flex max-w-3xl items-center gap-4
			portrait:gap-3
		"
		>
			<button
				className={`
					relative grid size-12 shrink-0 place-items-center rounded-full bg-ivory text-ink transition duration-200
					ease-out
					hover:scale-[1.05]
					active:scale-95
					disabled:cursor-wait disabled:bg-ivory/15 disabled:text-ivory/70
					disabled:hover:scale-100
					${status === 'ready' ? 'shadow-[0_0_0_6px_rgb(246_239_227/0.12),0_0_40px_rgb(240_196_110/0.35)]' : ''}
				`}
				aria-label={label}
				disabled={isLoading || failed}
				onClick={onToggle}
				title={label}
				type="button"
			>
				{isLoading && !failed ? <ProgressRing fraction={progress} /> : null}
				{status === 'playing' ? <PauseIcon /> : status === 'ended' ? <ReplayIcon /> : <PlayIcon />}
			</button>
			<span className="w-10 text-right text-[12px] text-ivory/70 tabular-nums" ref={timeRef}>0:00</span>
			<input
				onPointerDown={() => {
					scrubbingRef.current = true
				}}
				onPointerUp={() => {
					scrubbingRef.current = false
				}}
				aria-label="Seek"
				className="scrubber min-w-0 flex-1"
				defaultValue={0}
				max={song.duration}
				min={0}
				onChange={handleSeek}
				ref={seekRef}
				step={0.01}
				type="range"
			/>
			<span className="w-10 text-[12px] text-ivory/45 tabular-nums">{formatTime(song.duration)}</span>
		</div>
	)
}

function ProgressRing({ fraction }: { fraction: number }) {
	const circumference = 2 * Math.PI * 23
	return (
		<svg aria-hidden="true" className="absolute inset-0 -rotate-90" viewBox="0 0 48 48">
			<circle cx="24" cy="24" fill="none" r="23" stroke="rgb(246 239 227 / 0.15)" strokeWidth="1.5" />
			<circle
				className="transition-[stroke-dashoffset] duration-300"
				cx="24"
				cy="24"
				fill="none"
				r="23"
				stroke="var(--color-gold)"
				strokeDasharray={circumference}
				strokeDashoffset={circumference * (1 - fraction)}
				strokeLinecap="round"
				strokeWidth="1.5"
			/>
		</svg>
	)
}

function PlayIcon() {
	return (
		<svg aria-hidden="true" className="ml-0.5 size-4" fill="currentColor" viewBox="0 0 16 16">
			<path d="M4 2.6v10.8c0 .6.6.9 1.1.6l8.6-5.4a.7.7 0 0 0 0-1.2L5.1 2c-.5-.3-1.1 0-1.1.6Z" />
		</svg>
	)
}

function PauseIcon() {
	return (
		<svg aria-hidden="true" className="size-4" fill="currentColor" viewBox="0 0 16 16">
			<rect height="12" rx="1" width="3.5" x="3" y="2" />
			<rect height="12" rx="1" width="3.5" x="9.5" y="2" />
		</svg>
	)
}

function ReplayIcon() {
	return (
		<svg aria-hidden="true" className="size-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 16 16">
			<path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9" />
			<path d="M2.5 2.5v3h3" />
		</svg>
	)
}

function OpenIcon() {
	return (
		<svg aria-hidden="true" className="size-3.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" viewBox="0 0 16 16">
			<path d="M8 11V2.5M4.5 6 8 2.5 11.5 6" />
			<path d="M2.5 10.5v2a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-2" />
		</svg>
	)
}

function formatTime(seconds: number) {
	const whole = Math.max(0, Math.floor(seconds))
	return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
