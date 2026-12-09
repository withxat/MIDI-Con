import type { ChangeEvent, CSSProperties, DragEvent, ReactNode } from 'react'

import type { ExportProblem, Format } from './export/formats'
import type { Lang, Messages } from './i18n'
import type { InstrumentCategory } from './song/instruments'
import type { PieceId } from './song/library'
import type { SongProblem } from './song/load'
import type { Song } from './song/song'
import type { CastId } from './stage/artwork'
import type { OwnCastProblem } from './stage/own-cast'
import type { StageMood, StageView } from './stage/view'
import type { StyleId } from './stagings'

import ChevronDown from 'kubai-icons-react/icons/chevron-down'
import Clapperboard from 'kubai-icons-react/icons/clapperboard'
import FolderOpen from 'kubai-icons-react/icons/folder-open'
import Music from 'kubai-icons-react/icons/music'
import Play from 'kubai-icons-react/icons/play'
import RotateCcw from 'kubai-icons-react/icons/rotate-ccw'
import Theater from 'kubai-icons-react/icons/theater'
import LineCheck from 'kubai-icons-react/line/icons/check'
import LineCopy from 'kubai-icons-react/line/icons/copy'
import LineDownload from 'kubai-icons-react/line/icons/download'
import LinePause from 'kubai-icons-react/line/icons/pause'
import LinePlay from 'kubai-icons-react/line/icons/play'
import LinePlus from 'kubai-icons-react/line/icons/plus'
import LineRotateCcw from 'kubai-icons-react/line/icons/rotate-ccw'
import LineTrash from 'kubai-icons-react/line/icons/trash'
import LineUserPen from 'kubai-icons-react/line/icons/user-pen'
import LineUserPlus from 'kubai-icons-react/line/icons/user-plus'
import LineX from 'kubai-icons-react/line/icons/x'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { track, trackFile, trackPlay, trackPlaying } from './analytics'
import { Player } from './audio/player'
import { estimateMegabytes, ExportError, formats, leadIn, tail } from './export/formats'
import { applyLang, initialLang, messages } from './i18n'
import { instrumentById } from './song/instruments'
import { loadPiece, openingSong, pieceIds, pieceOf } from './song/library'
import { isMidiFile, midiExtensions, SongError, songFromFile } from './song/load'
import { formatTime } from './song/song'
import { castIds, currentCast, faceOf, housePicture, selectCast } from './stage/artwork'
import { deleteOwnCast, OwnCastError, ownCastOrder, ownPicture, ownPictureCount, putOwnPicture, removeOwnPicture } from './stage/own-cast'
import { currentSet } from './stage/sets'
import { initialStyle, rememberStyle, stagings, styleIds } from './stagings'
import { useIdle } from './use-idle'

type Status = 'ended' | 'loading' | 'paused' | 'playing' | 'ready'

/** What the curtain says while it is down. The curtain is up when there is nothing to say. */
type CurtainCue = 'drop' | 'ended' | 'failed' | 'loading' | 'start' | 'switching'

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
	const songRef = useRef<Song>(openingSong)
	const curtainRef = useRef<CurtainCue | null>('loading')
	/** Bumped on every new song, so a delayed start for an older song does nothing. */
	const loadTokenRef = useRef(0)
	const dragDepthRef = useRef(0)
	/** The transport's controls, for a stage style that has its own: a crank, a paper roll. */
	const transportRef = useRef({ seek: (_time: number) => {}, toggle: () => {} })

	const [lang, setLang] = useState<Lang>(initialLang)
	const [style, setStyle] = useState<StyleId>(initialStyle)
	const [cast, setCast] = useState<CastId>(currentCast)
	const [stage, setStage] = useState<null | StageView>(null)
	const [song, setSong] = useState<Song>(openingSong)
	const [status, setStatus] = useState<Status>('loading')
	const [progress, setProgress] = useState(0)
	const [problem, setProblem] = useState<null | SongProblem>(null)
	const [isDragging, setIsDragging] = useState(false)
	const [failed, setFailed] = useState(false)
	/** Browsers only play sound after a click or key press; until one starts the show, the curtain waits. */
	const [awaitingStart, setAwaitingStart] = useState(true)
	const [switching, setSwitching] = useState(false)
	const [curtainCall, setCurtainCall] = useState(false)
	const [playbillOpen, setPlaybillOpen] = useState(false)
	const [exportOpen, setExportOpen] = useState(false)
	const [ownOpen, setOwnOpen] = useState(false)
	/** Bumped whenever the reader's own pictures change, so the stage and the switch show them. */
	const [ownVersion, setOwnVersion] = useState(0)

	const t = messages[lang]
	const isIdle = useIdle(chromeIdleDelay)
	const dialogOpen = playbillOpen || exportOpen || ownOpen
	const chromeHidden = isIdle && status === 'playing' && !isDragging && !dialogOpen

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
		let created: null | StageView = null
		const cleanup = () => {
			disposed = true
			created?.dispose()
			setStage(null)
		}

		if (style !== 'spotlight') {
			// Like the three.js stage, a style downloads only when it is chosen.
			void Promise.all([import('./stagings/dom-stage'), stagings[style]()]).then(([{ DomStage }, factory]) => {
				if (disposed) {
					return
				}
				created = new DomStage(stageHostRef.current!, style, factory, {
					player: () => playerRef.current,
					seek: time => transportRef.current.seek(time),
					set: currentSet(),
					toggle: () => transportRef.current.toggle(),
				})
				created.setClock(() => playerRef.current?.currentTime ?? 0)
				setStage(created)
			})
			return cleanup
		}

		const create = (forceWebGL: boolean) => {
			let lost = false
			// The stage is most of the page's code (three.js), so it downloads on its own while the page
			// paints and the instruments load. The curtain is down until then, so nobody sees it arrive.
			void import('./stage/stage').then(({ Stage }) => Stage.create(stageHostRef.current!, {
				forceWebGL,
				// A lost WebGPU device never comes back; start over on WebGL 2, which every browser here has.
				onLost: () => {
					lost = true
					track('fail', { kind: 'gpu' })
					if (!disposed && !forceWebGL) {
						created?.dispose()
						created = null
						setStage(null)
						create(true)
					}
				},
			})).then((value) => {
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
		return cleanup
	}, [style])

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
				track('fail', { kind: 'player' })
			}
		})
		return () => {
			cancelled = true
			progressListeners.delete(setProgress)
		}
	}, [])

	// A new cast takes over the song on stage, as do new pictures for the reader's own while it is on.
	const castOnStage = cast === 'mine' ? `mine:${ownVersion}` : cast
	useEffect(() => {
		void stage?.setSong(song)
	}, [stage, song, castOnStage])

	useEffect(() => {
		const mood: StageMood = isDragging ? 'empty' : status === 'loading' ? 'ready' : status
		stage?.setMood(mood)
	}, [stage, status, isDragging])

	useEffect(() => {
		trackPlaying(status === 'playing')
		if (status === 'ended') {
			track('end', { piece: pieceOf(songRef.current) ?? 'file' })
		}
	}, [status])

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
			if (status !== 'paused') {
				trackPlay()
			}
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

	useEffect(() => {
		transportRef.current = { seek, toggle: togglePlay }
	})

	/** Brings the curtain down, swaps in the new cast behind it, and raises it on the first note. */
	const openSong = useCallback(async (arriving: Promise<Song>, curtainIsDown: boolean) => {
		const token = ++loadTokenRef.current
		if (curtainIsDown) {
			// Hold it down while the song is read.
			setSwitching(true)
		}
		let next: Song
		try {
			next = await arriving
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
			trackPlay()
			setStatus('playing')
			setAwaitingStart(false)
		}
		else {
			setAwaitingStart(true)
		}
	}, [])

	const openPlaybill = useCallback(() => setPlaybillOpen(true), [])
	const closePlaybill = useCallback(() => setPlaybillOpen(false), [])

	const openExport = useCallback(() => {
		track('export_open', { piece: pieceOf(songRef.current) ?? 'file', seconds: Math.round(songRef.current.duration / 10) * 10 })
		setExportOpen(true)
	}, [])
	const closeExport = useCallback(() => setExportOpen(false), [])
	/** The music stops while a video is filmed, so the two don't fight over the machine. */
	const pauseForExport = useCallback(() => {
		if (status === 'playing') {
			pause()
		}
	}, [pause, status])

	const pickFile = useCallback(() => {
		setPlaybillOpen(false)
		fileInputRef.current?.click()
	}, [])

	const pickPiece = useCallback((id: PieceId) => {
		setPlaybillOpen(false)
		track('piece', { piece: id })
		void openSong(loadPiece(id), curtainRef.current !== null)
	}, [openSong])

	const openFile = useCallback((file: File, curtainIsDown: boolean) => {
		const arriving = songFromFile(file)
		trackFile(file, arriving)
		void openSong(arriving, curtainIsDown)
	}, [openSong])

	const handleFileInput = useCallback((event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0]
		event.target.value = ''
		if (file) {
			openFile(file, curtainRef.current !== null)
		}
	}, [openFile])

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			// A dialog has the keyboard to itself while it is open, and a stage style's control keeps the keys it handled.
			if (dialogOpen || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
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
				openPlaybill()
			}
		}
		window.addEventListener('keydown', onKeyDown)
		return () => window.removeEventListener('keydown', onKeyDown)
	}, [dialogOpen, openPlaybill, seek, togglePlay])

	const dragHandlers = {
		onDragEnter: (event: DragEvent) => {
			if (exportOpen || ownOpen || !event.dataTransfer.types.includes('Files')) {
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
			// A video being filmed keeps its song, and a picture missing its box isn't a song; the drop is still taken,
			// so the browser doesn't open the file instead.
			if (exportOpen || ownOpen) {
				return
			}
			const files = [...event.dataTransfer.files]
			const file = files.find(isMidiFile) ?? files[0]
			if (file) {
				setPlaybillOpen(false)
				openFile(file, true)
			}
		},
	}

	const piece = pieceOf(song)
	const title = piece ? t.pieces[piece].title : song.title
	const byline = piece ? t.pieces[piece].byline : song.byline
	const transportAsleep = curtain === 'loading' || curtain === 'start' || curtain === 'failed'

	useEffect(() => {
		stage?.setCaption?.({ byline, lang, title })
	}, [stage, byline, lang, title])

	const chooseStyle = useCallback((next: StyleId) => {
		if (next !== style) {
			track('style', { from: style, to: next })
		}
		rememberStyle(next)
		setStyle(next)
		// A `?style=` link chose the first one; keep the address saying what is on stage.
		const url = new URL(location.href)
		if (url.searchParams.has('style')) {
			url.searchParams.set('style', next)
			history.replaceState(null, '', url)
		}
	}, [style])

	const chooseCast = useCallback((next: CastId) => {
		if (next === cast) {
			return
		}
		track('cast', { from: cast, to: next })
		selectCast(next)
		setCast(next)
		const url = new URL(location.href)
		if (url.searchParams.has('cast')) {
			url.searchParams.set('cast', next)
			history.replaceState(null, '', url)
		}
	}, [cast])

	const openOwn = useCallback(() => {
		track('own_open', { pictures: ownPictureCount() })
		setOwnOpen(true)
	}, [])
	const closeOwn = useCallback(() => setOwnOpen(false), [])
	const changeOwn = useCallback(() => {
		setOwnVersion(version => version + 1)
		// The reader's cast left the switch with its last picture.
		if (cast === 'mine' && ownPictureCount() === 0) {
			chooseCast('cape')
		}
	}, [cast, chooseCast])
	const stageOwn = useCallback(() => {
		track('own_stage', { pictures: ownPictureCount() })
		chooseCast('mine')
		setOwnOpen(false)
	}, [chooseCast])

	return (
		<main
			className={`
				relative h-dvh w-screen overflow-hidden bg-paper text-ink select-none
				${chromeHidden ? 'cursor-none' : ''}
			`}
			{...dragHandlers}
		>
			<div aria-hidden="true" className="pointer-events-none absolute inset-0 grain" />

			<div className="relative grid h-full grid-rows-[auto_minmax(0,1fr)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
				{/* Above the theatre, so the style menu opens over the stage and the programme. */}
				<header className="
					relative z-20 flex items-center justify-between gap-4 px-10 pt-6
					compact:gap-2 compact:px-4 compact:pt-3
				"
				>
					<Wordmark t={t} />
					<div
						className={`
							flex items-center gap-3 transition-opacity duration-700
							compact:gap-2
							${chromeHidden ? 'pointer-events-none opacity-0' : 'opacity-100'}
						`}
						inert={chromeHidden}
					>
						{/* Not on a phone yet: filming a video needs a desktop browser's encoders and memory. */}
						<button
							className="
								flex h-9 items-center gap-1.5 rounded-full border border-ink/12 bg-paper/70 pr-3.5 pl-3
								text-[13px] font-medium transition-colors duration-200
								hover:border-ink/25
								pointer-coarse:h-11
								compact:hidden
							"
							onClick={openExport}
							type="button"
							data-kubai-trigger
						>
							<Clapperboard size={16} trigger="parent" />
							{t.export.open}
						</button>
						{/* On a phone the header has no room; the programme carries it instead. */}
						<StyleSwitch className="compact:hidden" onChange={chooseStyle} style={style} t={t} />
						<LanguageSwitch lang={lang} onChange={setLang} t={t} />
						<GitHubLink className="compact:hidden" t={t} />
						<button
							className="
								ticket pr-4.5 text-sm font-semibold
								max-[359px]:pr-0
							"
							aria-label={t.open}
							onClick={openPlaybill}
							title={t.dropAnywhere}
							type="button"
							data-kubai-trigger
						>
							<span className="grid w-(--stub) place-items-center">
								<Music size={16} trigger="parent" />
							</span>
							<span className="
								pl-3.5
								max-[359px]:hidden
							"
							>
								<span className="compact:hidden">{t.open}</span>
								<span className="
									hidden
									compact:inline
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
					<div className="arch-cell">
						<div className="relative isolate">
							<div
								aria-hidden="true"
								className="pointer-events-none absolute inset-[-14%] -z-10 rounded-full bg-[radial-gradient(closest-side,var(--glow-rest),transparent)]"
							/>
							{/* Stage light spilling onto the paper while the show is on. */}
							<div
								className={`
									pointer-events-none absolute inset-[-20%] -z-10 bg-[radial-gradient(closest-side,var(--glow-play)_55%,transparent)] transition-opacity duration-1400 ease-out-quint
									${status === 'playing' && curtain === null ? 'opacity-100' : 'opacity-0'}
								`}
								aria-hidden="true"
							/>
							<Sparkle className="
								absolute -top-9 left-1/2 size-4.5 -translate-x-1/2 animate-twinkle text-gold
								compact:hidden
							"
							/>
							{/* In portrait the arch nearly fills the width, so these move up beside its shoulders. */}
							<Sparkle className="
								absolute top-[13%] -right-7 size-3 animate-twinkle text-gold [animation-delay:-1.4s]
								compact:top-[2%] compact:right-2
							"
							/>
							<Sparkle className="
								absolute bottom-[24%] -left-7 size-2.5 animate-twinkle text-gold [animation-delay:-2.4s]
								compact:top-[7%] compact:bottom-auto compact:left-3
							"
							/>
							<div className="arch" data-dropping={isDragging}>
								<div aria-hidden={style === 'spotlight' || undefined} className="absolute inset-0" ref={stageHostRef} />
								<Curtain
									cue={curtain}
									onEncore={() => void play()}
									onPick={openPlaybill}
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

					<Programme
						byline={byline}
						cast={cast}
						onCast={chooseCast}
						onOwn={openOwn}
						onStyle={chooseStyle}
						song={song}
						stage={stage}
						status={status}
						style={style}
						t={t}
						title={title}
					/>
				</div>
			</div>

			<Playbill current={piece} onClose={closePlaybill} onOwn={pickFile} onPick={pickPiece} open={playbillOpen} t={t} />
			<ExportDialog
				byline={byline}
				lang={lang}
				onClose={closeExport}
				onStart={pauseForExport}
				open={exportOpen}
				song={song}
				style={style}
				t={t}
				title={title}
			/>
			<OwnCastDialog onChange={changeOwn} onClose={closeOwn} onStage={stageOwn} open={ownOpen} t={t} />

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
				compact:hidden
			"
			>
				{t.tagline}
			</p>
		</div>
	)
}

/** A menu of the ways to draw the stage. The choice is kept for the next visit. */
function StyleSwitch({ className = '', onChange, style, t }: { className?: string, onChange: (style: StyleId) => void, style: StyleId, t: Messages }) {
	const [open, setOpen] = useState(false)
	const rootRef = useRef<HTMLDivElement>(null)
	const menuRef = useRef<HTMLDivElement>(null)

	// The menu opens on whichever side of the button has more room, and stops short of the window's edge. What
	// doesn't fit scrolls, starting with the current style in view.
	useLayoutEffect(() => {
		const menu = menuRef.current
		if (!open || !menu) {
			return
		}
		const button = rootRef.current!.getBoundingClientRect()
		const roomBelow = window.innerHeight - button.bottom
		const above = button.top > roomBelow
		menu.toggleAttribute('data-above', above)
		menu.style.maxHeight = `calc(${above ? button.top : roomBelow}px - 1.25rem - env(safe-area-inset-${above ? 'top' : 'bottom'}))`
		const current = menu.querySelector<HTMLElement>('[aria-checked="true"]')
		if (current) {
			menu.scrollTop = Math.max(0, current.offsetTop + current.offsetHeight + 6 - menu.clientHeight)
		}
	}, [open])

	useEffect(() => {
		if (!open) {
			return
		}
		const onPointerDown = (event: PointerEvent) => {
			if (!rootRef.current?.contains(event.target as Node)) {
				setOpen(false)
			}
		}
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setOpen(false)
			}
		}
		window.addEventListener('pointerdown', onPointerDown)
		window.addEventListener('keydown', onKeyDown)
		return () => {
			window.removeEventListener('pointerdown', onPointerDown)
			window.removeEventListener('keydown', onKeyDown)
		}
	}, [open])

	return (
		<div
			className={`
				relative
				${className}
			`}
			ref={rootRef}
		>
			<button
				className="
					flex h-9 items-center gap-1.5 rounded-full border border-ink/12 bg-paper/70 pr-2.5 pl-3
					text-[13px] font-medium transition-colors duration-200
					hover:border-ink/25
					pointer-coarse:h-11
				"
				aria-expanded={open}
				aria-haspopup="menu"
				aria-label={`${t.style}: ${t.styles[style].name}`}
				onClick={() => setOpen(value => !value)}
				type="button"
				data-kubai-trigger
			>
				<Theater size={16} trigger="parent" />
				<span>{t.styles[style].name}</span>
				<ChevronDown
					className={`
						text-ink/50 transition-transform duration-300
						${open ? 'rotate-180' : ''}
					`}
					size={14}
				/>
			</button>
			{open
				? (
						<div
							className="
								absolute top-full right-0 z-30 mt-2 w-[min(19rem,calc(100vw-2rem))] animate-enter overflow-y-auto overscroll-contain rounded-2xl
								bg-paper p-1.5 shadow-[0_30px_60px_-28px_rgb(var(--frame-shadow)/0.75)] outline outline-gold/60
								data-above:top-auto data-above:bottom-full data-above:mt-0 data-above:mb-2
							"
							aria-label={t.style}
							ref={menuRef}
							role="menu"
						>
							<p className="px-3 pt-2 pb-1.5 text-[11px] font-medium tracking-[0.18em] text-ink/50 uppercase">{t.style}</p>
							{styleIds.map(id => (
								<button
									className={`
										flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors duration-150
										${id === style
									? 'bg-ink/8'
									: 'hover:bg-ink/5'}
									`}
									onClick={() => {
										onChange(id)
										setOpen(false)
									}}
									aria-checked={id === style}
									key={id}
									role="menuitemradio"
									type="button"
								>
									<span
										className={`
											mt-1.5 size-1.5 shrink-0 rounded-full
											${id === style ? 'bg-rose' : 'bg-ink/15'}
										`}
										aria-hidden="true"
									/>
									<span className="flex min-w-0 flex-col">
										<span className="text-sm font-medium">{t.styles[id].name}</span>
										<span className="text-xs text-ink/55">{t.styles[id].hint}</span>
									</span>
								</button>
							))}
						</div>
					)
				: null}
		</div>
	)
}

/**
 * The casts side by side, each as its face, then a button that makes or
 * changes the reader's own. A phone's programme has room for one face only:
 * the cast on stage, which brings on the next cast when tapped, with that
 * button under it. The choice is kept for the next visit.
 */
function CastSwitch({ cast, className = '', onChange, onOwn, single = false, t }: {
	cast: CastId
	className?: string
	onChange: (cast: CastId) => void
	onOwn: () => void
	single?: boolean
	t: Messages
}) {
	const casts = castIds()
	const ownLabel = casts.includes('mine') ? t.own.edit : t.own.add
	const own = (
		<button
			className={`
				grid shrink-0 place-items-center rounded-full border border-dashed border-ink/30 text-ink/60 transition-colors duration-200
				hover:border-ink/55 hover:text-ink
				${single
			? `
				size-9
				pointer-coarse:size-11
			`
			: `
				size-8
				pointer-coarse:size-9
			`}
			`}
			aria-label={ownLabel}
			onClick={onOwn}
			title={ownLabel}
			type="button"
		>
			{casts.includes('mine') ? <LineUserPen size={16} /> : <LineUserPlus size={16} />}
		</button>
	)
	if (single) {
		const next = casts[(casts.indexOf(cast) + 1) % casts.length]!
		return (
			<div className={`
				shrink-0 flex-col gap-2
				${className}
			`}
			>
				<button
					className="
						size-9 shrink-0 overflow-hidden rounded-full border border-ink/12 bg-paper
						pointer-coarse:size-11
					"
					aria-label={`${t.castPick}: ${t.casts[cast]}`}
					onClick={() => onChange(next)}
					title={t.casts[cast]}
					type="button"
				>
					<img alt="" className="size-full object-cover" draggable={false} src={faceOf(cast)} />
				</button>
				{own}
			</div>
		)
	}
	return (
		<div aria-label={t.castPick} className="flex shrink-0 items-center gap-1.5" role="group">
			{casts.map(id => (
				<button
					className={`
						size-8 shrink-0 overflow-hidden rounded-full bg-paper transition duration-200
						pointer-coarse:size-9
						${id === cast
					? 'outline-2 outline-offset-1 outline-rose'
					: `
						opacity-55 outline outline-ink/12
						hover:opacity-100
					`}
					`}
					aria-label={t.casts[id]}
					aria-pressed={id === cast}
					key={id}
					onClick={() => onChange(id)}
					title={t.casts[id]}
					type="button"
				>
					<img alt="" className="size-full object-cover" draggable={false} src={faceOf(id)} />
				</button>
			))}
			{own}
		</div>
	)
}

/** The source code on GitHub, as a round button the size of the language switch. */
function GitHubLink({ className = '', t }: { className?: string, t: Messages }) {
	return (
		<a
			className={`
				grid size-9 shrink-0 place-items-center rounded-full border border-ink/12 bg-paper/70 text-ink/70 transition-colors
				duration-200
				hover:border-ink/25 hover:text-ink
				pointer-coarse:size-11
				${className}
			`}
			aria-label={t.github}
			href="https://github.com/withxat/MIDI-Con"
			rel="noopener"
			target="_blank"
			title={t.github}
		>
			{/* GitHub's mark (Octicons, MIT). */}
			<svg aria-hidden="true" className="size-4" fill="currentColor" viewBox="0 0 16 16">
				<path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
			</svg>
		</a>
	)
}

function LanguageSwitch({ lang, onChange, t }: { lang: Lang, onChange: (lang: Lang) => void, t: Messages }) {
	const options: Array<[Lang, string]> = [['zh', '中'], ['en', 'EN']]
	return (
		<div
			className="
				flex h-9 items-center rounded-full border border-ink/12 bg-paper/70 p-1 text-[13px]
				pointer-coarse:h-11
			"
			aria-label={t.language}
			role="group"
		>
			{options.map(([code, label]) => (
				<button
					className={`
						h-7 min-w-8 rounded-full px-2.5 font-medium transition duration-200
						pointer-coarse:h-9 pointer-coarse:min-w-10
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
					absolute inset-0 z-4 grid place-items-center px-[min(2rem,6cqw)] pt-[10cqh] text-center text-champagne transition-opacity
					[text-shadow:0_2px_18px_rgb(40_4_18/0.7)]
					${isUp ? 'pointer-events-none opacity-0 duration-300' : 'opacity-100 delay-300 duration-500'}
				`}
				inert={isUp}
			>
				<div className="max-w-md" key={shown}>
					{shown === 'loading'
						? (
								<div className="animate-enter">
									<p className="font-display text-[clamp(1.2rem,6.5cqw,2.4rem)] leading-tight">{t.curtain.tuning}</p>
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
									<p className="font-display text-[clamp(1.25rem,7.6cqw,3rem)] leading-[1.05] text-balance italic">{t.curtain.inPlace(performers)}</p>
									<button
										className="
											mt-[clamp(0.75rem,6cqh,1.75rem)] inline-flex h-12 items-center gap-2.5 rounded-full bg-champagne pr-7 pl-6 text-base
											font-semibold text-velvet shadow-[0_12px_30px_-10px_rgb(20_2_10/0.8)] transition duration-300 ease-spring text-shadow-none
											hover:scale-[1.06]
											active:scale-95
										"
										onClick={onStart}
										type="button"
									>
										<Play size={16} trigger="parent" />
										{t.curtain.start}
									</button>
									<p className="mt-[clamp(0.5rem,3.5cqh,1rem)] text-[13px] text-champagne/65">
										<span className="pointer-coarse:hidden">{t.curtain.orDrop}</span>
										<span className="
											hidden
											pointer-coarse:inline
										"
										>
											{t.curtain.orPick}
										</span>
									</p>
								</div>
							)
						: null}
					{shown === 'drop'
						? (
								<div className="animate-enter">
									<p className="font-display text-[clamp(1.4rem,9cqw,3.8rem)] leading-tight">{t.curtain.drop}</p>
									<p className="mt-3 text-[13px] text-champagne/65">{t.formats}</p>
								</div>
							)
						: null}
					{shown === 'switching'
						? (
								<p className="animate-enter font-display text-[clamp(1.2rem,6.5cqw,2.4rem)] italic">{`${t.curtain.switching}…`}</p>
							)
						: null}
					{shown === 'ended'
						? (
								<div className="animate-enter">
									<p className="font-display text-[clamp(1.6rem,10cqw,4.4rem)] leading-none italic">{t.curtain.bravo}</p>
									<div className="mt-[clamp(0.75rem,6cqh,1.75rem)] flex flex-wrap justify-center gap-3">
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
											<RotateCcw size={16} trigger="parent" />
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
									<p className="font-display text-[clamp(1.2rem,7cqw,2.8rem)] leading-tight">{t.curtain.failed}</p>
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

/** The house repertoire on a printed bill, with a way in for the audience's own file. */
function Playbill({
	current,
	onClose,
	onOwn,
	onPick,
	open,
	t,
}: {
	current: PieceId | undefined
	onClose: () => void
	onOwn: () => void
	onPick: (id: PieceId) => void
	open: boolean
	t: Messages
}) {
	const dialogRef = useRef<HTMLDialogElement>(null)

	useEffect(() => {
		const dialog = dialogRef.current!
		if (open && !dialog.open) {
			dialog.showModal()
			// Start on the bill itself, not on its close button.
			dialog.focus()
		}
		else if (!open && dialog.open) {
			dialog.close()
		}
	}, [open])

	return (
		<dialog
			aria-labelledby="playbill-heading"
			className="playbill"
			// Only the backdrop is the dialog itself; everything printed on the bill is inside it.
			onClick={event => event.target === event.currentTarget && onClose()}
			onClose={onClose}
			ref={dialogRef}
			tabIndex={-1}
		>
			<div className="flex min-h-0 flex-1 flex-col">
				<header className="
					flex items-center justify-between gap-4 pt-5 pr-4 pb-3 pl-6
					low:pt-3 low:pb-1
				"
				>
					<h2 className="flex items-center gap-2.5 font-display text-[1.35rem] leading-none italic" id="playbill-heading">
						<Sparkle className="size-2.5 text-gold" />
						{t.playbill.heading}
					</h2>
					<button
						className="
							grid size-10 place-items-center rounded-full text-ink/55 transition
							hover:bg-ink/8 hover:text-ink
						"
						aria-label={t.playbill.close}
						onClick={onClose}
						type="button"
					>
						<LineX size={18} />
					</button>
				</header>
				<ol className="
					min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-2
					low:grid low:grid-cols-2 low:content-start low:gap-x-2
				"
				>
					{pieceIds.map((id, index) => (
						<PlaybillPiece current={id === current} id={id} key={id} number={index + 1} onPick={onPick} show={open} t={t} />
					))}
				</ol>
				<footer className="
					border-t border-dashed border-ink/20 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]
					low:py-2.5
				"
				>
					<button
						className="
							flex w-full items-center gap-3.5 rounded-2xl bg-rose px-4 py-3 text-left text-paper
							transition duration-300 ease-spring
							hover:scale-[1.02]
							active:scale-[0.98]
						"
						onClick={onOwn}
						type="button"
						data-kubai-trigger
					>
						<FolderOpen size={22} trigger="parent" />
						<span>
							<span className="block text-[15px] font-semibold">{t.playbill.own}</span>
							<span className="
								block text-xs opacity-80
								low:hidden
							"
							>
								{t.playbill.ownHint}
							</span>
						</span>
					</button>
				</footer>
			</div>
		</dialog>
	)
}

type Filming
	= | { fraction: number, phase: 'filming', remaining: null | number }
		| { megabytes: number, phase: 'done', time: number, url: string, videoCodec: string }
		| { phase: 'choosing' }
		| { phase: 'failed', problem: ExportProblem }

/** Below this share of the video, too little is done to say how long the rest will take. */
const estimateFrom = 0.05

/**
 * Films the song on the Spotlight stage as an MP4, in the page, and hands
 * it over to download. The filming code downloads only when it starts.
 */
function ExportDialog({
	byline,
	lang,
	onClose,
	onStart,
	open,
	song,
	style,
	t,
	title,
}: {
	byline: string
	lang: Lang
	onClose: () => void
	onStart: () => void
	open: boolean
	song: Song
	style: StyleId
	t: Messages
	title: string
}) {
	const dialogRef = useRef<HTMLDialogElement>(null)
	const previewRef = useRef<HTMLDivElement>(null)
	const controllerRef = useRef<AbortController | null>(null)
	const [format, setFormat] = useState<Format>('landscape')
	const [filming, setFilming] = useState<Filming>({ phase: 'choosing' })
	const busy = filming.phase === 'filming'

	useEffect(() => {
		const dialog = dialogRef.current!
		if (open && !dialog.open) {
			dialog.showModal()
			dialog.focus()
		}
		else if (!open && dialog.open) {
			dialog.close()
		}
	}, [open])

	// A finished video's link lives until the dialog moves on. Its file stays on disk until the next one replaces it,
	// since deleting it could cut short a download still copying it.
	useEffect(() => {
		if (filming.phase !== 'done') {
			return
		}
		const { url } = filming
		return () => URL.revokeObjectURL(url)
	}, [filming])

	const close = () => {
		controllerRef.current?.abort()
		setFilming({ phase: 'choosing' })
		onClose()
	}

	const start = async () => {
		const controller = new AbortController()
		controllerRef.current = controller
		const piece = pieceOf(song) ?? 'file'
		const seconds = Math.round(song.duration / 10) * 10
		const started = performance.now()
		const elapsed = () => Math.round((performance.now() - started) / 100) / 10
		track('export_start', { format, piece, seconds })
		onStart()
		setFilming({ fraction: 0, phase: 'filming', remaining: null })
		try {
			const { recordVideo } = await import('./export/record')
			const video = await recordVideo(song, {
				caption: { byline, lang, title },
				format,
				onProgress: (fraction) => {
					const remaining = fraction < estimateFrom ? null : elapsed() * (1 - fraction) / fraction
					setFilming({ fraction, phase: 'filming', remaining })
				},
				preview: previewRef.current!,
				signal: controller.signal,
			})
			const megabytes = Math.round(video.file.size / 100_000) / 10
			track('export_done', { codec: video.videoCodec, format, mb: megabytes, piece, render: elapsed(), seconds })
			setFilming({ megabytes, phase: 'done', time: elapsed(), url: URL.createObjectURL(video.file), videoCodec: video.videoCodec })
		}
		catch (error) {
			const problem = controller.signal.aborted ? 'cancel' : error instanceof ExportError ? error.problem : 'failed'
			track('export_fail', { format, piece, problem, render: elapsed(), seconds })
			if (problem === 'cancel') {
				setFilming({ phase: 'choosing' })
			}
			else {
				setFilming({ phase: 'failed', problem })
			}
		}
		finally {
			controllerRef.current = null
		}
	}

	const { height, width } = formats[format]
	const frame = format === 'landscape' ? 'aspect-video w-full' : 'mx-auto aspect-[9/16] h-[min(22rem,42dvh)]'

	return (
		<dialog
			onCancel={(event) => {
				// Escape stops a video only through Cancel; a browser may still close the dialog, which stops it too.
				if (busy) {
					event.preventDefault()
				}
			}}
			aria-labelledby="export-heading"
			className="playbill [--card-height:46rem] [--card-width:34rem]"
			onClick={event => event.target === event.currentTarget && !busy && close()}
			onClose={close}
			ref={dialogRef}
			tabIndex={-1}
		>
			<div className="flex min-h-0 flex-1 flex-col">
				<header className="flex items-center justify-between gap-4 pt-5 pr-4 pb-3 pl-6">
					<h2 className="flex items-center gap-2.5 font-display text-[1.35rem] leading-none italic" id="export-heading">
						<Sparkle className="size-2.5 text-gold" />
						{t.export.heading}
					</h2>
					<button
						className={`
							grid size-10 place-items-center rounded-full text-ink/55 transition
							hover:bg-ink/8 hover:text-ink
							${busy ? 'invisible' : ''}
						`}
						aria-label={t.export.close}
						onClick={close}
						type="button"
					>
						<LineX size={18} />
					</button>
				</header>

				<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6">
					<p className="truncate font-display text-[1.15rem] leading-tight">{title}</p>
					<p className="mt-1 text-[13px] text-ink/55 tabular-nums">
						{t.export.size(formatTime(leadIn + song.duration + tail), estimateMegabytes(song.duration))}
					</p>

					{filming.phase === 'choosing'
						? (
								<>
									<fieldset className="mt-5 grid grid-cols-2 gap-3">
										<legend className="mb-2.5 text-[11px] font-medium tracking-[0.18em] text-ink/50 uppercase">{t.export.format}</legend>
										{(['landscape', 'portrait'] as const).map(id => (
											<label
												className="
													flex cursor-pointer items-center gap-3.5 rounded-2xl border border-ink/12 px-4 py-3.5 transition-colors
													duration-200
													hover:border-ink/25
													has-checked:border-rose has-checked:bg-rose/6
													has-focus-visible:outline-[1.5px] has-focus-visible:outline-offset-3 has-focus-visible:outline-rose
												"
												key={id}
											>
												<input
													checked={format === id}
													className="sr-only"
													name="format"
													onChange={() => setFormat(id)}
													type="radio"
													value={id}
												/>
												<span
													className={`
														shrink-0 rounded-[3px] border-[1.5px] border-current text-ink/55
														${id === 'landscape' ? 'h-5 w-9' : 'h-9 w-5'}
													`}
													aria-hidden="true"
												/>
												<span className="flex min-w-0 flex-col">
													<span className="text-[15px] font-semibold">
														{t.export.formats[id].name}
														<span className="ml-1.5 text-xs font-medium text-ink/50 tabular-nums">{`${formats[id].width} × ${formats[id].height}`}</span>
													</span>
													<span className="truncate text-xs text-ink/55">{t.export.formats[id].for}</span>
												</span>
											</label>
										))}
									</fieldset>
									<button
										className="
											mt-5 flex h-12 w-full items-center justify-center gap-2.5 rounded-full bg-rose text-[15px]
											font-semibold text-paper transition duration-300 ease-spring
											hover:scale-[1.02]
											active:scale-[0.98]
										"
										onClick={() => void start()}
										type="button"
										data-kubai-trigger
									>
										<Clapperboard size={18} trigger="parent" />
										{t.export.start}
									</button>
									<p className="mt-3 text-center text-xs text-ink/50">
										{style === 'spotlight' ? t.export.local : `${t.export.spotlight} ${t.export.local}`}
									</p>
								</>
							)
						: null}

					{/* Always here, so the filming can draw into it the moment it starts. */}
					<div
						className={`
							mt-5 overflow-hidden rounded-xl bg-paper-deep
							${frame}
						`}
						aria-label={`${width} × ${height}`}
						hidden={!busy}
						ref={previewRef}
						role="img"
					/>

					{filming.phase === 'filming'
						? (
								<>
									<div className="mt-4 h-[3px] overflow-hidden rounded-full bg-ink/14">
										<div
											className="h-full origin-left rounded-full bg-rose transition-transform duration-300"
											style={{ transform: `scaleX(${filming.fraction})` }}
										/>
									</div>
									<p aria-live="polite" className="mt-2 flex justify-between text-[13px] text-ink/60 tabular-nums">
										<span>{filming.fraction === 0 ? t.export.preparing : `${Math.round(filming.fraction * 100)}%`}</span>
										<span>{filming.remaining === null ? '' : t.export.remaining(formatTime(Math.ceil(filming.remaining)))}</span>
									</p>
									<p className="mt-4 text-xs text-ink/50">{t.export.keepOpen}</p>
									<button
										className="
											mt-4 flex h-11 w-full items-center justify-center rounded-full border border-ink/20 text-[15px]
											font-medium transition-colors duration-200
											hover:border-ink/40
										"
										onClick={() => controllerRef.current?.abort()}
										type="button"
									>
										{t.export.cancel}
									</button>
								</>
							)
						: null}

					{filming.phase === 'done'
						? (
								<>
									<video
										className={`
											mt-5 rounded-xl bg-paper-deep
											${frame}
										`}
										src={filming.url}
										controls
									/>
									<p className="mt-2 text-[13px] text-ink/55 tabular-nums">{t.export.done(filming.megabytes, formatTime(Math.ceil(filming.time)))}</p>
									{filming.videoCodec === 'avc' ? null : <p className="mt-2 text-xs text-rose">{t.export.vp9}</p>}
									<a
										className="
											mt-5 flex h-12 w-full items-center justify-center gap-2.5 rounded-full bg-rose text-[15px]
											font-semibold text-paper transition duration-300 ease-spring
											hover:scale-[1.02]
											active:scale-[0.98]
										"
										download={`${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Midicon'} (${format === 'landscape' ? '16x9' : '9x16'}).mp4`}
										href={filming.url}
										data-kubai-trigger
									>
										{/* The layered icon is a disc, which hides its arrow on the rose button; the line icon is the bare glyph. */}
										<LineDownload size={18} strokeWidth={2.25} trigger="parent" />
										{t.export.download}
									</a>
									<button
										className="
											mt-3 flex h-11 w-full items-center justify-center rounded-full border border-ink/20 text-[15px]
											font-medium transition-colors duration-200
											hover:border-ink/40
										"
										onClick={() => setFilming({ phase: 'choosing' })}
										type="button"
									>
										{t.export.again}
									</button>
								</>
							)
						: null}

					{filming.phase === 'failed'
						? (
								<>
									<p className="mt-5 rounded-2xl bg-ink/6 px-4 py-3.5 text-sm" role="alert">{t.export.problems[filming.problem]}</p>
									<button
										className="
											mt-4 flex h-11 w-full items-center justify-center rounded-full border border-ink/20 text-[15px]
											font-medium transition-colors duration-200
											hover:border-ink/40
										"
										onClick={() => setFilming({ phase: 'choosing' })}
										type="button"
									>
										{t.export.retry}
									</button>
								</>
							)
						: null}
				</div>
			</div>
		</dialog>
	)
}

type Prompt = 'character' | 'instrument'

/** How long a copy button says it copied. */
const copiedTime = 2000
/** How long the delete button waits for its second tap. */
const confirmTime = 4000

/**
 * The house picture of one instrument as a PNG on white, for the reader to
 * give their image tool as a pose to copy. Some tools can't read WebP, and
 * some turn a transparent backdrop black.
 */
async function downloadReference(category: InstrumentCategory) {
	const image = new Image()
	image.src = housePicture(category)
	await image.decode()
	const canvas = document.createElement('canvas')
	canvas.width = image.naturalWidth
	canvas.height = image.naturalHeight
	const context = canvas.getContext('2d')!
	context.fillStyle = '#fff'
	context.fillRect(0, 0, canvas.width, canvas.height)
	context.drawImage(image, 0, 0)
	const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
	if (!blob) {
		return
	}
	const link = document.createElement('a')
	link.href = URL.createObjectURL(blob)
	link.download = `midicon-${category}.png`
	link.click()
	setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

/**
 * The reader's own cast: the prompts to draw it with their own image tool,
 * and a box per instrument to put each picture in. The pictures stay in
 * this browser (see stage/own-cast.ts).
 */
function OwnCastDialog({ onChange, onClose, onStage, open, t }: {
	onChange: () => void
	onClose: () => void
	onStage: () => void
	open: boolean
	t: Messages
}) {
	const dialogRef = useRef<HTMLDialogElement>(null)
	const inputRef = useRef<HTMLInputElement>(null)
	/** The instrument the file picker was opened for. */
	const pickingRef = useRef<InstrumentCategory>('choir')
	const [working, setWorking] = useState<ReadonlySet<InstrumentCategory>>(() => new Set())
	const [problem, setProblem] = useState<null | { category: InstrumentCategory, problem: OwnCastProblem }>(null)
	const [copied, setCopied] = useState<null | Prompt>(null)
	/** Deleting the whole cast takes a second tap, while the button asks for it. */
	const [confirming, setConfirming] = useState(false)
	const count = ownPictureCount()

	useEffect(() => {
		const dialog = dialogRef.current!
		if (open && !dialog.open) {
			setProblem(null)
			dialog.showModal()
			dialog.focus()
		}
		else if (!open && dialog.open) {
			dialog.close()
		}
	}, [open])

	useEffect(() => {
		if (!copied) {
			return
		}
		const timer = setTimeout(setCopied, copiedTime, null)
		return () => clearTimeout(timer)
	}, [copied])

	useEffect(() => {
		if (!confirming) {
			return
		}
		const timer = setTimeout(setConfirming, confirmTime, false)
		return () => clearTimeout(timer)
	}, [confirming])

	const copy = (prompt: Prompt) => {
		const text = prompt === 'character' ? t.own.characterPrompt : t.own.instrumentPrompt
		track('own_copy', { prompt })
		navigator.clipboard.writeText(text).then(() => setCopied(prompt), () => {})
	}

	const put = async (category: InstrumentCategory, file: File) => {
		setProblem(null)
		setWorking(current => new Set(current).add(category))
		const kb = Math.ceil(file.size / 1024)
		try {
			await putOwnPicture(category, file)
			track('own_upload', { instrument: category, kb, result: 'ok' })
			onChange()
		}
		catch (error) {
			const problem = error instanceof OwnCastError ? error.problem : 'unreadable'
			track('own_upload', { instrument: category, kb, result: problem })
			setProblem({ category, problem })
		}
		finally {
			setWorking((current) => {
				const next = new Set(current)
				next.delete(category)
				return next
			})
		}
	}

	const remove = (category: InstrumentCategory) => {
		setProblem(null)
		removeOwnPicture(category).then(onChange, (error: unknown) => {
			setProblem({ category, problem: error instanceof OwnCastError ? error.problem : 'storage' })
		})
	}

	const deleteAll = () => {
		if (!confirming) {
			setConfirming(true)
			return
		}
		setConfirming(false)
		track('own_delete', { pictures: count })
		setProblem(null)
		deleteOwnCast().then(onChange, () => setProblem({ category: 'choir', problem: 'storage' }))
	}

	const prompts: { hint: string, id: Prompt, step: string }[] = [
		{ hint: t.own.step1Hint, id: 'character', step: t.own.step1 },
		{ hint: t.own.step2Hint, id: 'instrument', step: t.own.step2 },
	]

	return (
		<dialog
			aria-labelledby="own-heading"
			className="playbill [--card-height:52rem] [--card-width:40rem]"
			onClick={event => event.target === event.currentTarget && onClose()}
			onClose={onClose}
			ref={dialogRef}
			tabIndex={-1}
		>
			<div className="flex min-h-0 flex-1 flex-col">
				<header className="flex items-center justify-between gap-4 pt-5 pr-4 pb-3 pl-6">
					<h2 className="flex items-center gap-2.5 font-display text-[1.35rem] leading-none italic" id="own-heading">
						<Sparkle className="size-2.5 text-gold" />
						{t.own.heading}
					</h2>
					<button
						className="
							grid size-10 place-items-center rounded-full text-ink/55 transition
							hover:bg-ink/8 hover:text-ink
						"
						aria-label={t.own.close}
						onClick={onClose}
						type="button"
					>
						<LineX size={18} />
					</button>
				</header>

				<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-5">
					<p className="text-[13px] leading-relaxed text-ink/65">{t.own.intro}</p>

					<ol className="mt-5 space-y-6">
						{prompts.map(({ hint, id, step }, index) => (
							<li key={id}>
								<h3 className="flex items-baseline gap-2 text-[15px] font-semibold">
									<span className="font-display text-gold italic">{index + 1}</span>
									{step}
								</h3>
								<p className="mt-1 text-xs/relaxed text-ink/55">{hint}</p>
								<div className="mt-2.5 rounded-2xl border border-ink/12 bg-ink/3 p-3.5">
									<p className="text-[13px] leading-relaxed select-text">{id === 'character' ? t.own.characterPrompt : t.own.instrumentPrompt}</p>
									<button
										className="
											mt-3 flex h-9 items-center gap-1.5 rounded-full border border-ink/15 bg-paper pr-3.5
											pl-3 text-[13px] font-medium transition-colors duration-200
											hover:border-ink/35
											pointer-coarse:h-11
										"
										onClick={() => copy(id)}
										type="button"
									>
										{copied === id ? <LineCheck size={15} /> : <LineCopy size={15} />}
										<span aria-live="polite">{copied === id ? t.own.copied : t.own.copy}</span>
									</button>
								</div>
							</li>
						))}

						<li>
							<h3 className="flex items-baseline gap-2 text-[15px] font-semibold">
								<span className="font-display text-gold italic">3</span>
								{t.own.step3}
							</h3>
							<p className="mt-1 text-xs/relaxed text-ink/55">{t.own.step3Hint}</p>
							<ul className="
								mt-3 grid grid-cols-3 gap-x-3 gap-y-4
								min-[480px]:grid-cols-4
							"
							>
								{ownCastOrder.map((category) => {
									const name = t.instruments[category]
									const picture = ownPicture(category)
									const busy = working.has(category)
									return (
										<li className="min-w-0" key={category}>
											<button
												className={`
													relative grid aspect-4/5 w-full place-items-center overflow-hidden rounded-xl border transition-colors duration-200
													${picture
											? 'border-ink/12 bg-paper-deep'
											: `
												border-dashed border-ink/25
												hover:border-rose
											`}
												`}
												onClick={() => {
													pickingRef.current = category
													inputRef.current!.click()
												}}
												onDragOver={(event) => {
													if (event.dataTransfer.types.includes('Files')) {
														event.preventDefault()
														event.dataTransfer.dropEffect = 'copy'
													}
												}}
												onDrop={(event) => {
													event.preventDefault()
													event.stopPropagation()
													const file = event.dataTransfer.files[0]
													if (file) {
														void put(category, file)
													}
												}}
												aria-label={t.own.choose(name)}
												type="button"
											>
												<img
													className={`
														absolute inset-0 size-full object-contain p-1.5
														${picture ? '' : 'opacity-25 grayscale'}
													`}
													alt=""
													draggable={false}
													src={picture?.src ?? housePicture(category)}
												/>
												{busy
													? <span className="relative rounded-full bg-paper/90 px-2.5 py-1 text-[11px] font-medium">{t.own.working}</span>
													: picture
														? null
														: (
																<span className="relative grid size-8 place-items-center rounded-full bg-paper text-ink/70 shadow-sm">
																	<LinePlus size={16} />
																</span>
															)}
											</button>
											<div className="mt-1 flex items-center justify-between gap-1">
												<span className="truncate text-[13px] font-medium">{name}</span>
												<span className="flex shrink-0">
													<button
														className="
															grid size-7 place-items-center rounded-full text-ink/50 transition-colors
															hover:bg-ink/8 hover:text-ink
															pointer-coarse:size-9
														"
														aria-label={t.own.reference(name)}
														onClick={() => void downloadReference(category)}
														title={t.own.reference(name)}
														type="button"
													>
														<LineDownload size={14} />
													</button>
													{picture
														? (
																<button
																	className="
																		grid size-7 place-items-center rounded-full text-ink/50 transition-colors
																		hover:bg-ink/8 hover:text-ink
																		pointer-coarse:size-9
																	"
																	aria-label={t.own.remove(name)}
																	onClick={() => remove(category)}
																	title={t.own.remove(name)}
																	type="button"
																>
																	<LineTrash size={14} />
																</button>
															)
														: null}
												</span>
											</div>
										</li>
									)
								})}
							</ul>
							{problem
								? (
										<p className="mt-4 rounded-2xl bg-ink/6 px-4 py-3 text-sm" role="alert">
											{`${t.instruments[problem.category]}: ${t.own.problems[problem.problem]}`}
										</p>
									)
								: null}
						</li>
					</ol>
				</div>

				<footer className="flex items-center gap-3 border-t border-dashed border-ink/20 px-6 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
					<p className="text-[13px] text-ink/55 tabular-nums">{t.own.count(count, ownCastOrder.length)}</p>
					{count > 0
						? (
								<button
									className="
										text-[13px] text-ink/55 underline decoration-ink/25 underline-offset-3 transition-colors
										hover:text-rose
									"
									onClick={deleteAll}
									type="button"
								>
									{confirming ? t.own.confirmDelete : t.own.delete}
								</button>
							)
						: null}
					<button
						className="
							ml-auto flex h-11 items-center rounded-full bg-rose px-5 text-[15px] font-semibold text-paper
							transition duration-300 ease-spring
							enabled:hover:scale-[1.02]
							enabled:active:scale-[0.98]
							disabled:opacity-40
						"
						disabled={count === 0 || working.size > 0}
						onClick={onStage}
						type="button"
					>
						{t.own.stage}
					</button>
				</footer>
			</div>

			<input
				onChange={(event) => {
					const file = event.target.files?.[0]
					event.target.value = ''
					if (file) {
						void put(pickingRef.current, file)
					}
				}}
				accept="image/png,image/jpeg,image/webp"
				className="hidden"
				ref={inputRef}
				type="file"
			/>
		</dialog>
	)
}

/** One line of the playbill. Its cast and length come from the piece itself, read once the bill is opened. */
function PlaybillPiece({
	current,
	id,
	number,
	onPick,
	show,
	t,
}: {
	current: boolean
	id: PieceId
	number: number
	onPick: (id: PieceId) => void
	show: boolean
	t: Messages
}) {
	const [song, setSong] = useState<null | Song>(null)

	useEffect(() => {
		if (!show) {
			return
		}
		let cancelled = false
		// A piece that didn't download says so when it is picked; its line just stays bare.
		loadPiece(id).then(loaded => !cancelled && setSong(loaded), () => {})
		return () => {
			cancelled = true
		}
	}, [id, show])

	return (
		<li>
			<button
				className="
					group flex w-full items-center gap-3.5 rounded-2xl px-3 py-2.5 text-left transition
					hover:bg-ink/6
				"
				aria-current={current || undefined}
				onClick={() => onPick(id)}
				type="button"
			>
				<span
					className={`
						w-6 shrink-0 text-center font-display text-lg italic
						${current ? 'text-rose' : 'text-gold'}
					`}
					aria-hidden="true"
				>
					{number}
				</span>
				<span className="min-w-0 flex-1">
					<span className="block truncate font-display text-[1.15rem] leading-tight">{t.pieces[id].title}</span>
					<span className="mt-0.5 flex items-center gap-2 text-[13px] text-ink/55">
						<span className="truncate">{t.pieces[id].byline}</span>
						{current
							? (
									<span className="flex shrink-0 items-center gap-1.5 font-medium text-rose">
										<span aria-hidden="true" className="size-1.5 animate-beat rounded-full bg-rose" />
										{t.playbill.nowOn}
									</span>
								)
							: null}
					</span>
				</span>
				<span
					className={`
						flex shrink-0 flex-col items-end gap-1.5 transition-opacity duration-500
						${song ? 'opacity-100' : 'opacity-0'}
					`}
				>
					<span className="text-[13px] text-ink/55 tabular-nums">{song ? formatTime(song.duration) : '0:00'}</span>
					<span aria-label={song ? t.performers(song.performers.length) : undefined} className="flex gap-1" role="img">
						{song?.performers.map(performer => (
							<span
								className="size-1.5 rounded-full cast-dot"
								key={performer.category}
								style={{ '--accent': instrumentById[performer.category].accent } as CSSProperties}
							/>
						))}
					</span>
				</span>
			</button>
		</li>
	)
}

/** Beyond this many performers, the cast list takes two columns beside the stage. */
const crowdedCast = 7

/** Smaller type for longer titles, so a file name still fits in two or three lines. */
const titleSizes = [
	`
		text-[clamp(2.4rem,4.3vw,4.6rem)]
		compact:text-[2.4rem]
	`,
	`
		text-[clamp(2rem,3.2vw,3.4rem)]
		compact:text-[2rem]
	`,
	`
		text-[clamp(1.7rem,2.4vw,2.6rem)]
		compact:text-[1.6rem]
	`,
]

/** Title, cast and house notes beside the stage, like a printed programme. */
function Programme({
	byline,
	cast,
	onCast,
	onOwn,
	onStyle,
	song,
	stage,
	status,
	style,
	t,
	title,
}: {
	byline: string
	cast: CastId
	onCast: (cast: CastId) => void
	onOwn: () => void
	onStyle: (style: StyleId) => void
	song: Song
	stage: null | StageView
	status: Status
	style: StyleId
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
			compact:justify-center compact:gap-5 compact:py-0
		"
		>
			{/*
				Its entrance makes this a layer of its own, which would keep the style menu opening from here under the
				header. Only a phone opens the menu here; elsewhere the header's own menu has to cover this.
			*/}
			<div
				className="
					shrink-0 animate-enter
					compact:relative compact:z-30
				"
				key={song.title}
			>
				<div className="flex items-center justify-between gap-3">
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
					<div className="
						hidden items-center gap-2
						compact:flex
					"
					>
						<GitHubLink t={t} />
						<StyleSwitch onChange={onStyle} style={style} t={t} />
					</div>
				</div>
				<h1 className={`
					mt-3 line-clamp-3 font-display leading-[0.98] tracking-[-0.02em] text-balance wrap-break-word
					compact:mt-2 compact:line-clamp-2
					${titleSizes[title.length > 30 ? 2 : title.length > 14 ? 1 : 0]}
				`}
				>
					{title}
				</h1>
				{byline
					? (
							<p className="
								mt-2 font-display text-xl text-ink/60 italic
								compact:mt-1 compact:text-lg
							"
							>
								{byline}
							</p>
						)
					: null}
				<p className="
					mt-4 text-[13px] text-ink/50 tabular-nums
					compact:mt-2
				"
				>
					{`${t.performers(song.performers.length)} · ${formatTime(song.duration)}`}
				</p>
			</div>

			<div
				className="
					flex items-center gap-3 text-gold
					compact:hidden
				"
				aria-hidden="true"
			>
				<span className="h-px flex-1 bg-current opacity-45" />
				<Sparkle className="size-2.5" />
				<span className="h-px flex-1 bg-current opacity-45" />
			</div>

			<section className="
				min-h-0
				compact:flex compact:flex-col
			"
			>
				<div className="
					mb-3 flex items-center justify-between gap-3
					compact:hidden
				"
				>
					<h2 className="text-xs font-medium tracking-[0.18em] text-ink/55 uppercase">{t.cast}</h2>
					<CastSwitch cast={cast} onChange={onCast} onOwn={onOwn} t={t} />
				</div>
				{/* On a phone the heading is hidden, and the cast's face leads its names instead. */}
				<div className="compact:flex compact:min-h-0 compact:gap-3">
					<CastSwitch
						className="
							relative z-10 hidden self-start
							compact:flex
						"
						cast={cast}
						onChange={onCast}
						onOwn={onOwn}
						t={t}
						single
					/>
					<ol className={`
						${song.performers.length > crowdedCast ? 'grid grid-cols-2 gap-x-7' : 'flex flex-col'}
						compact:-m-4 compact:flex compact:min-h-0 compact:min-w-0 compact:flex-1 compact:flex-row compact:flex-wrap compact:gap-x-4 compact:gap-y-1.5 compact:overflow-y-auto
						compact:mask-b-from-[calc(100%-1rem)] compact:p-4
					`}
					>
						{song.performers.map((performer, index) => (
							<li
								className="
									flex cast-row items-center gap-3 py-[clamp(0.2rem,0.75vh,0.4rem)]
									compact:gap-2 compact:py-0.5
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
										compact:text-sm
									"
									data-part="name"
								>
									{t.instruments[performer.category]}
									{performer.channels.length > 1
										? <span className="ml-1 text-[11px] text-ink/50 tabular-nums">{`×${performer.channels.length}`}</span>
										: null}
								</span>
								<span
									className="
										mx-1 h-px flex-1 border-b border-dotted border-ink/25
										compact:hidden
									"
									aria-hidden="true"
								/>
								<span
									className="
										grid w-4 place-items-center
										compact:hidden
									"
									aria-hidden="true"
									data-part="note"
								>
									<NoteIcon className="size-3.5" />
								</span>
							</li>
						))}
					</ol>
				</div>
			</section>

			<div className="
				mt-auto space-y-2 text-xs text-ink/45
				pointer-coarse:hidden
				compact:hidden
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
				compact:gap-3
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
					compact:size-12
				"
				aria-label={label}
				disabled={isLoading}
				onClick={onToggle}
				title={label}
				type="button"
			>
				{/* Kubai's layered play and pause are discs, which vanish on this round button; its line icons are bare glyphs. */}
				{status === 'playing'
					? <LinePause size={16} trigger="parent" variant="fill" />
					: status === 'ended'
						? <LineRotateCcw size={16} strokeWidth={2.5} trigger="parent" />
						: <LinePlay className="ml-0.5" size={16} trigger="parent" variant="fill" />}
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
