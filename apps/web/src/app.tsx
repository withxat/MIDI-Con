import type { ChangeEvent, CSSProperties, DragEvent, ReactNode } from 'react'

import type { Lang, Messages } from './i18n'
import type { SongProblem } from './song/load'
import type { Song } from './song/song'
import type { StageMood } from './stage/stage'

import { useCallback, useEffect, useRef, useState } from 'react'

import { Player } from './audio/player'
import { applyLang, initialLang, messages } from './i18n'
import { instrumentById } from './song/instruments'
import { demoSong, isMidiFile, midiExtensions, SongError, songFromFile } from './song/load'
import { Stage } from './stage/stage'
import { useIdle } from './use-idle'

type Status = 'ended' | 'loading' | 'paused' | 'playing' | 'ready'

/** What the curtain says while it is down. The curtain is up when there is nothing to say. */
type CurtainCue = 'drop' | 'ended' | 'failed' | 'loading' | 'start' | 'switching'

const demo = demoSong()
const chromeIdleDelay = 2500
const noticeDuration = 5000
/** Matches the curtain's transition, so a new song is swapped in only once the curtain is down. */
const curtainCloseTime = 900
/** Lets the new cast walk on behind the curtain before it rises. */
const castEntranceTime = 450
/** Long enough for the performers to take their bows before the curtain comes down. */
const curtainCallDelay = 2600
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

const wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds))

export function App() {
	const stageHostRef = useRef<HTMLDivElement>(null)
	const fileInputRef = useRef<HTMLInputElement>(null)
	const playerRef = useRef<null | Player>(null)
	const songRef = useRef<Song>(demo)
	const curtainRef = useRef<CurtainCue | null>('loading')
	/** Bumped on every new song, so a delayed start for an older song does nothing. */
	const loadTokenRef = useRef(0)
	const dragDepthRef = useRef(0)

	const [lang, setLang] = useState<Lang>(initialLang)
	const [stage, setStage] = useState<null | Stage>(null)
	const [song, setSong] = useState<Song>(demo)
	const [status, setStatus] = useState<Status>('loading')
	const [progress, setProgress] = useState(0)
	const [problem, setProblem] = useState<null | SongProblem>(null)
	const [isDragging, setIsDragging] = useState(false)
	const [failed, setFailed] = useState(false)
	/** Browsers only play sound after a click or key press; until one starts the show, the curtain waits. */
	const [awaitingStart, setAwaitingStart] = useState(true)
	const [switching, setSwitching] = useState(false)
	const [curtainCall, setCurtainCall] = useState(false)

	const t = messages[lang]
	const isIdle = useIdle(chromeIdleDelay)
	const chromeHidden = isIdle && status === 'playing' && !isDragging

	const curtain: CurtainCue | null = failed
		? 'failed'
		: isDragging
			? 'drop'
			: status === 'loading'
				? 'loading'
				: switching
					? 'switching'
					: awaitingStart
						? 'start'
						: curtainCall ? 'ended' : null

	useEffect(() => {
		curtainRef.current = curtain
	})

	useEffect(() => applyLang(lang), [lang])

	useEffect(() => {
		let disposed = false
		let created: null | Stage = null
		const create = (forceWebGL: boolean) => {
			let lost = false
			void Stage.create(stageHostRef.current!, {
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

	// After the last note the cast bows, then the curtain comes down.
	useEffect(() => {
		if (status !== 'ended') {
			return
		}
		const timer = window.setTimeout(setCurtainCall, curtainCallDelay, true)
		return () => {
			window.clearTimeout(timer)
			setCurtainCall(false)
		}
	}, [status])

	useEffect(() => {
		if (!problem) {
			return
		}
		const timer = window.setTimeout(setProblem, noticeDuration, null)
		return () => window.clearTimeout(timer)
	}, [problem])

	// Use the first click or key press to unlock audio, so a file dropped later can play straight away.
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
			setAwaitingStart(false)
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

	/** Brings the curtain down, swaps in the new cast behind it, and raises it on the first note. */
	const openFile = useCallback(async (file: File, curtainIsDown: boolean) => {
		const token = ++loadTokenRef.current
		if (curtainIsDown) {
			// Hold it down while the file is read.
			setSwitching(true)
		}
		let next: Song
		try {
			next = await songFromFile(file)
		}
		catch (error) {
			if (token === loadTokenRef.current) {
				setSwitching(false)
				setProblem(error instanceof SongError ? error.problem : 'unreadable')
			}
			return
		}
		if (token !== loadTokenRef.current) {
			return
		}
		setProblem(null)
		if (!curtainIsDown) {
			setSwitching(true)
			await wait(curtainCloseTime)
			if (token !== loadTokenRef.current) {
				return
			}
		}

		songRef.current = next
		setSong(next)
		const player = playerRef.current
		if (!player) {
			// Still loading: the player picks up `songRef` when it is ready.
			setSwitching(false)
			return
		}
		await Promise.all([player.load(next.midi), wait(castEntranceTime)])
		if (token !== loadTokenRef.current) {
			return
		}
		setStatus('ready')
		const started = await player.play()
		if (token !== loadTokenRef.current) {
			return
		}
		setSwitching(false)
		if (started) {
			setStatus('playing')
			setAwaitingStart(false)
		}
		else {
			setAwaitingStart(true)
		}
	}, [])

	const pickFile = useCallback(() => fileInputRef.current?.click(), [])

	const handleFileInput = useCallback((event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0]
		event.target.value = ''
		if (file) {
			void openFile(file, curtainRef.current !== null)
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
				pickFile()
			}
		}
		window.addEventListener('keydown', onKeyDown)
		return () => window.removeEventListener('keydown', onKeyDown)
	}, [pickFile, seek, togglePlay])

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
				void openFile(file, true)
			}
		},
	}

	const isDemo = song === demo
	const title = isDemo ? t.demo.title : song.title
	const byline = isDemo ? t.demo.byline : song.byline
	const transportAsleep = curtain === 'loading' || curtain === 'start' || curtain === 'failed'

	return (
		<main
			className={`
				relative h-dvh w-screen overflow-hidden bg-paper text-ink select-none
				${chromeHidden ? 'cursor-none' : ''}
			`}
			{...dragHandlers}
		>
			<div aria-hidden="true" className="pointer-events-none absolute inset-0 grain" />

			<div className="relative grid h-full grid-rows-[auto_minmax(0,1fr)]">
				<header className="
					flex items-center justify-between gap-4 px-10 pt-6
					portrait:px-5 portrait:pt-4
				"
				>
					<Wordmark t={t} />
					<div
						className={`
							flex items-center gap-3 transition-opacity duration-700
							${chromeHidden ? 'pointer-events-none opacity-0' : 'opacity-100'}
						`}
						inert={chromeHidden}
					>
						<LanguageSwitch lang={lang} onChange={setLang} t={t} />
						<button className="ticket pr-4.5 text-sm font-semibold" onClick={pickFile} title={t.dropAnywhere} type="button">
							<span className="grid w-(--stub) place-items-center">
								<NoteIcon />
							</span>
							<span className="pl-3.5">
								<span className="portrait:hidden">{t.open}</span>
								<span className="
									hidden
									portrait:inline
								"
								>
									{t.openShort}
								</span>
							</span>
						</button>
					</div>
				</header>

				<div className="theatre">
					{/* `isolate` keeps the glows behind the arch but in front of the page's paper. */}
					<div className="relative isolate [grid-area:arch]">
						<div
							aria-hidden="true"
							className="pointer-events-none absolute inset-[-14%] -z-10 rounded-full bg-[radial-gradient(closest-side,rgb(245_196_208/0.6),transparent)]"
						/>
						{/* Stage light spilling onto the paper while the show is on. */}
						<div
							className={`
								pointer-events-none absolute inset-[-20%] -z-10 bg-[radial-gradient(closest-side,rgb(255_166_120/0.5)_55%,transparent)] transition-opacity duration-1400 ease-out-quint
								${status === 'playing' && curtain === null ? 'opacity-100' : 'opacity-0'}
							`}
							aria-hidden="true"
						/>
						<Sparkle className="
							absolute -top-9 left-1/2 size-4.5 -translate-x-1/2 animate-twinkle text-gold
							portrait:hidden
						"
						/>
						{/* In portrait the arch nearly fills the width, so these move up beside its shoulders. */}
						<Sparkle className="
							absolute top-[13%] -right-7 size-3 animate-twinkle text-gold [animation-delay:-1.4s]
							portrait:top-[2%] portrait:right-2
						"
						/>
						<Sparkle className="
							absolute bottom-[24%] -left-7 size-2.5 animate-twinkle text-gold [animation-delay:-2.4s]
							portrait:top-[7%] portrait:bottom-auto portrait:left-3
						"
						/>
						<div className="arch" data-dropping={isDragging}>
							<div aria-hidden="true" className="absolute inset-0" ref={stageHostRef} />
							<Curtain
								cue={curtain}
								onEncore={() => void play()}
								onPick={pickFile}
								onStart={() => void play()}
								performers={song.performers.length}
								progress={progress}
								t={t}
							/>
						</div>
						<div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-[11%] z-10 flex justify-center px-6">
							{problem
								? (
										<p className="animate-enter rounded-full bg-ink px-4.5 py-2.5 text-[13px] text-paper shadow-[0_14px_30px_-14px_rgb(20_4_10/0.9)]">
											{t.problems[problem]}
										</p>
									)
								: null}
						</div>
					</div>

					<Transport
						asleep={transportAsleep}
						hidden={chromeHidden}
						onSeek={seek}
						onToggle={togglePlay}
						playerRef={playerRef}
						progress={progress}
						song={song}
						status={status}
						t={t}
					/>

					<Programme byline={byline} song={song} stage={stage} status={status} t={t} title={title} />
				</div>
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

function Wordmark({ t }: { t: Messages }) {
	return (
		<div className="flex items-baseline gap-3">
			<p className="font-display text-[1.75rem] leading-none italic">
				Midicon
				<Sparkle className="ml-0.5 inline size-2.5 -translate-y-3 text-rose" />
			</p>
			<p className="
				text-[13px] text-ink/55
				portrait:hidden
			"
			>
				{t.tagline}
			</p>
		</div>
	)
}

function LanguageSwitch({ lang, onChange, t }: { lang: Lang, onChange: (lang: Lang) => void, t: Messages }) {
	const options: Array<[Lang, string]> = [['zh', '中'], ['en', 'EN']]
	return (
		<div aria-label={t.language} className="flex h-9 items-center rounded-full border border-ink/12 bg-paper/70 p-1 text-[13px]" role="group">
			{options.map(([code, label]) => (
				<button
					className={`
						h-7 min-w-8 rounded-full px-2.5 font-medium transition duration-200
						${lang === code
					? 'bg-ink text-paper'
					: `
						text-ink/55
						hover:text-ink
					`}
					`}
					aria-pressed={lang === code}
					key={code}
					lang={code === 'zh' ? 'zh-CN' : 'en'}
					onClick={() => onChange(code)}
					type="button"
				>
					{label}
				</button>
			))}
		</div>
	)
}

/** The velvet curtain over the stage, and what it says while it is down. */
function Curtain({
	cue,
	onEncore,
	onPick,
	onStart,
	performers,
	progress,
	t,
}: {
	cue: CurtainCue | null
	onEncore: () => void
	onPick: () => void
	onStart: () => void
	performers: number
	progress: number
	t: Messages
}) {
	// While the curtain rises, keep showing what it last said, so the words fade with it.
	const [lastCue, setLastCue] = useState(cue)
	if (cue && cue !== lastCue) {
		setLastCue(cue)
	}
	const shown = cue ?? lastCue
	const isUp = cue === null

	return (
		<>
			<div className="curtain" data-open={isUp} data-side="left" />
			<div className="curtain" data-open={isUp} data-side="right" />
			<div
				className={`
					absolute inset-0 z-4 grid place-items-center px-8 pt-[12%] text-center text-champagne transition-opacity
					[text-shadow:0_2px_18px_rgb(40_4_18/0.7)]
					${isUp ? 'pointer-events-none opacity-0 duration-300' : 'opacity-100 delay-300 duration-500'}
				`}
				inert={isUp}
			>
				<div className="max-w-md" key={shown}>
					{shown === 'loading'
						? (
								<div className="animate-enter">
									<p className="font-display text-[clamp(1.6rem,3vw,2.4rem)] leading-tight">{t.curtain.tuning}</p>
									<div className="mx-auto mt-5 h-0.5 w-40 overflow-hidden rounded-full bg-champagne/20">
										<div
											className="h-full origin-left rounded-full bg-champagne transition-transform duration-300"
											style={{ transform: `scaleX(${progress})` }}
										/>
									</div>
									<p className="mt-2.5 text-xs text-champagne/60 tabular-nums">{`${Math.round(progress * 100)}%`}</p>
								</div>
							)
						: null}
					{shown === 'start'
						? (
								<div className="animate-enter">
									<p className="font-display text-[clamp(1.8rem,3.6vw,3rem)] leading-[1.05] text-balance italic">{t.curtain.inPlace(performers)}</p>
									<button
										className="
											mt-7 inline-flex h-12 items-center gap-2.5 rounded-full bg-champagne pr-7 pl-6 text-base
											font-semibold text-velvet shadow-[0_12px_30px_-10px_rgb(20_2_10/0.8)] transition duration-300 ease-spring text-shadow-none
											hover:scale-[1.06]
											active:scale-95
										"
										onClick={onStart}
										type="button"
									>
										<PlayIcon />
										{t.curtain.start}
									</button>
									<p className="mt-4 text-[13px] text-champagne/65">{t.curtain.orDrop}</p>
								</div>
							)
						: null}
					{shown === 'drop'
						? (
								<div className="animate-enter">
									<p className="font-display text-[clamp(2rem,4.4vw,3.8rem)] leading-tight">{t.curtain.drop}</p>
									<p className="mt-3 text-[13px] text-champagne/65">{t.formats}</p>
								</div>
							)
						: null}
					{shown === 'switching'
						? (
								<p className="animate-enter font-display text-[clamp(1.6rem,3vw,2.4rem)] italic">{`${t.curtain.switching}…`}</p>
							)
						: null}
					{shown === 'ended'
						? (
								<div className="animate-enter">
									<p className="font-display text-[clamp(2.4rem,5vw,4.4rem)] leading-none italic">{t.curtain.bravo}</p>
									<div className="mt-7 flex flex-wrap justify-center gap-3">
										<button
											className="
												inline-flex h-11 items-center gap-2 rounded-full bg-champagne px-6 text-[15px] font-semibold text-velvet
												transition duration-300 ease-spring text-shadow-none
												hover:scale-[1.06]
												active:scale-95
											"
											onClick={onEncore}
											type="button"
										>
											<ReplayIcon />
											{t.curtain.encore}
										</button>
										<button
											className="
												inline-flex h-11 items-center rounded-full border border-champagne/45 px-6 text-[15px] font-medium text-champagne
												transition duration-300 ease-spring
												hover:scale-[1.06] hover:border-champagne
												active:scale-95
											"
											onClick={onPick}
											type="button"
										>
											{t.curtain.another}
										</button>
									</div>
								</div>
							)
						: null}
					{shown === 'failed'
						? (
								<div className="animate-enter">
									<p className="font-display text-[clamp(1.8rem,3.4vw,2.8rem)] leading-tight">{t.curtain.failed}</p>
									<button
										className="
											mt-6 inline-flex h-11 items-center rounded-full border border-champagne/45 px-6 text-[15px] font-medium
											text-champagne transition
											hover:border-champagne
										"
										onClick={() => window.location.reload()}
										type="button"
									>
										{t.curtain.reload}
									</button>
								</div>
							)
						: null}
				</div>
			</div>
		</>
	)
}

/** Beyond this many performers, the cast list takes two columns beside the stage. */
const crowdedCast = 7

/** Smaller type for longer titles, so a file name still fits in two or three lines. */
const titleSizes = [
	`
		text-[clamp(2.4rem,4.3vw,4.6rem)]
		portrait:text-[2.4rem]
	`,
	`
		text-[clamp(2rem,3.2vw,3.4rem)]
		portrait:text-[2rem]
	`,
	`
		text-[clamp(1.7rem,2.4vw,2.6rem)]
		portrait:text-[1.6rem]
	`,
]

/** Title, cast and house notes beside the stage, like a printed programme. */
function Programme({
	byline,
	song,
	stage,
	status,
	t,
	title,
}: {
	byline: string
	song: Song
	stage: null | Stage
	status: Status
	t: Messages
	title: string
}) {
	const rowsRef = useRef<Array<HTMLLIElement | null>>([])

	// Each name lights up while its performer plays, read from the stage every frame.
	useEffect(() => {
		if (!stage) {
			return
		}
		let frame = 0
		const tick = () => {
			frame = requestAnimationFrame(tick)
			for (const [index, performer] of song.performers.entries()) {
				rowsRef.current[index]?.style.setProperty('--level', stage.levelOf(performer.category).toFixed(3))
			}
		}
		tick()
		return () => cancelAnimationFrame(frame)
	}, [song, stage])

	return (
		<aside className="
			flex min-h-0 min-w-0 flex-col gap-[clamp(1.25rem,3.6vh,2rem)] py-2 [grid-area:programme]
			portrait:justify-center portrait:gap-5 portrait:py-0
		"
		>
			<div className="animate-enter" key={song.title}>
				<p className="flex items-center gap-2 text-xs font-medium tracking-[0.18em] text-ink/55 uppercase">
					<span
						className={`
							size-1.5 rounded-full
							${status === 'playing' ? 'animate-beat bg-rose' : 'bg-ink/25'}
						`}
						aria-hidden="true"
					/>
					{t.act[status]}
				</p>
				<h1 className={`
					mt-3 line-clamp-3 font-display leading-[0.98] tracking-[-0.02em] text-balance wrap-break-word
					portrait:mt-2 portrait:line-clamp-2
					${titleSizes[title.length > 30 ? 2 : title.length > 14 ? 1 : 0]}
				`}
				>
					{title}
				</h1>
				{byline
					? (
							<p className="
								mt-2 font-display text-xl text-ink/60 italic
								portrait:mt-1 portrait:text-lg
							"
							>
								{byline}
							</p>
						)
					: null}
				<p className="
					mt-4 text-[13px] text-ink/50 tabular-nums
					portrait:mt-2
				"
				>
					{`${t.performers(song.performers.length)} · ${formatTime(song.duration)}`}
				</p>
			</div>

			<div
				className="
					flex items-center gap-3 text-gold
					portrait:hidden
				"
				aria-hidden="true"
			>
				<span className="h-px flex-1 bg-current opacity-45" />
				<Sparkle className="size-2.5" />
				<span className="h-px flex-1 bg-current opacity-45" />
			</div>

			<section className="min-h-0">
				<h2 className="
					mb-3 text-xs font-medium tracking-[0.18em] text-ink/55 uppercase
					portrait:hidden
				"
				>
					{t.cast}
				</h2>
				<ol className={`
					${song.performers.length > crowdedCast ? 'grid grid-cols-2 gap-x-7' : 'flex flex-col'}
					portrait:flex portrait:flex-row portrait:flex-wrap portrait:gap-x-4 portrait:gap-y-1.5
				`}
				>
					{song.performers.map((performer, index) => (
						<li
							className="
								flex cast-row items-center gap-3 py-[clamp(0.2rem,0.75vh,0.4rem)]
								portrait:gap-2 portrait:py-0.5
							"
							ref={(element) => {
								rowsRef.current[index] = element
							}}
							key={performer.category}
							style={{ '--accent': instrumentById[performer.category].accent } as CSSProperties}
						>
							<span className="size-2 shrink-0 rounded-full" data-part="dot" />
							<span
								className="
									text-[15px] font-medium
									portrait:text-sm
								"
								data-part="name"
							>
								{t.instruments[performer.category]}
								{performer.parts > 1
									? <span className="ml-1 text-[11px] text-ink/50 tabular-nums">{`×${performer.parts}`}</span>
									: null}
							</span>
							<span
								className="
									mx-1 h-px flex-1 border-b border-dotted border-ink/25
									portrait:hidden
								"
								aria-hidden="true"
							/>
							<span
								className="
									grid w-4 place-items-center
									portrait:hidden
								"
								aria-hidden="true"
								data-part="note"
							>
								<NoteIcon className="size-3.5" />
							</span>
						</li>
					))}
				</ol>
			</section>

			<div className="
				mt-auto space-y-2 text-xs text-ink/45
				portrait:hidden
			"
			>
				<p className="flex flex-wrap gap-x-4 gap-y-1.5">
					<span>
						<Key>{t.keys.space}</Key>
						{` ${t.keys.play}`}
					</span>
					<span>
						<Key>
							<ArrowIcon direction="left" />
						</Key>
						<Key>
							<ArrowIcon direction="right" />
						</Key>
						{` ${t.keys.skip}`}
					</span>
					<span>
						<Key>O</Key>
						{` ${t.keys.open}`}
					</span>
				</p>
				<p>{t.dropAnywhere}</p>
			</div>
		</aside>
	)
}

/** Play button and seek bar. The time and position update straight from the audio clock, outside React. */
function Transport({
	asleep,
	hidden,
	onSeek,
	onToggle,
	playerRef,
	progress,
	song,
	status,
	t,
}: {
	asleep: boolean
	hidden: boolean
	onSeek: (time: number) => void
	onToggle: () => void
	playerRef: { current: null | Player }
	progress: number
	song: Song
	status: Status
	t: Messages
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
	const label = isLoading
		? t.transport.loading(Math.round(progress * 100))
		: status === 'playing' ? t.transport.pause : status === 'ended' ? t.transport.replay : t.transport.play

	return (
		<div
			className={`
				flex items-center gap-4 transition-opacity duration-700 [grid-area:transport]
				portrait:gap-3
				${hidden ? 'opacity-0' : asleep ? 'opacity-35' : 'opacity-100'}
			`}
			inert={hidden || asleep}
		>
			<button
				className="
					grid size-13 shrink-0 place-items-center rounded-full bg-ink text-paper shadow-[0_12px_24px_-12px_rgb(58_28_41/0.8)] transition duration-300
					ease-spring
					hover:scale-[1.07]
					active:scale-[0.9]
					disabled:cursor-wait
					portrait:size-12
				"
				aria-label={label}
				disabled={isLoading}
				onClick={onToggle}
				title={label}
				type="button"
			>
				{status === 'playing' ? <PauseIcon /> : status === 'ended' ? <ReplayIcon /> : <PlayIcon />}
			</button>
			<span className="w-10 text-right text-[13px] text-ink/70 tabular-nums" ref={timeRef}>0:00</span>
			<input
				onPointerDown={() => {
					scrubbingRef.current = true
				}}
				onPointerUp={() => {
					scrubbingRef.current = false
				}}
				aria-label={t.transport.seek}
				className="scrubber min-w-0 flex-1"
				defaultValue={0}
				max={song.duration}
				min={0}
				onChange={handleSeek}
				ref={seekRef}
				step={0.01}
				type="range"
			/>
			<span className="w-10 text-[13px] text-ink/45 tabular-nums">{formatTime(song.duration)}</span>
		</div>
	)
}

function Key({ children }: { children: ReactNode }) {
	return (
		<kbd className="
			mr-1 inline-grid h-5 min-w-5 place-items-center rounded-md border border-ink/15 bg-paper-deep/70 px-1
			font-sans text-[11px] text-ink/65
		"
		>
			{children}
		</kbd>
	)
}

/**
 * A four-pointed star. Drawn rather than typed, like the other symbols
 * here: none of the Latin fonts has them, and the Chinese font that does
 * would download a slice of itself for each one.
 */
function Sparkle({ className }: { className: string }) {
	return (
		<svg aria-hidden="true" className={className} fill="currentColor" viewBox="0 0 16 16">
			<path d="M8 0c.5 4.2 2.9 7 8 8-5.1 1-7.5 3.8-8 8-.5-4.2-2.9-7-8-8 5.1-1 7.5-3.8 8-8Z" />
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
			<rect height="12" rx="1.2" width="3.5" x="3" y="2" />
			<rect height="12" rx="1.2" width="3.5" x="9.5" y="2" />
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

function NoteIcon({ className = 'size-4' }: { className?: string }) {
	return (
		<svg aria-hidden="true" className={className} fill="currentColor" viewBox="0 0 16 16">
			<path d="M6 12.2a2.3 1.8 0 1 1-1.2-1.6V3.2c0-.4.3-.8.7-.9l6.6-1.5c.5-.1 1 .3 1 .8v8.6a2.3 1.8 0 1 1-1.2-1.6V4.3L6 5.6v6.6Z" />
		</svg>
	)
}

function ArrowIcon({ direction }: { direction: 'left' | 'right' }) {
	return (
		<svg
			className={`
				size-3
				${direction === 'left' ? '' : 'rotate-180'}
			`}
			aria-label={direction === 'left' ? '←' : '→'}
			fill="none"
			role="img"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="1.6"
			viewBox="0 0 12 12"
		>
			<path d="M10 6H2m3-3L2 6l3 3" />
		</svg>
	)
}

function formatTime(seconds: number) {
	const whole = Math.max(0, Math.floor(seconds))
	return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
