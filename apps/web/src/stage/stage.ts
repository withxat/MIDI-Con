import type { Node, Texture, UniformNode } from 'three/webgpu'

import type { InstrumentCategory } from '../song/instruments'
import type { Performer, Song } from '../song/song'
import type { StageMood, StageView } from './view'

import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { clamp, color, dot, float, Fn, length, Loop, mix, pass, smoothstep, texture, uniform, uniformArray, uv, vec2, vec3, vec4 } from 'three/tsl'
import { Color, Mesh, MeshBasicNodeMaterial, OrthographicCamera, PlaneGeometry, RenderPipeline, Scene, SRGBColorSpace, TextureLoader, Vector4, WebGPURenderer } from 'three/webgpu'

import { instrumentById } from '../song/instruments'
import { getArtwork } from './artwork'
import { lamps, layoutStage, stageAspect } from './layout'
import { NoteParticles } from './notes'
import { currentSet, sets } from './sets'

type FloatInput = Node<'float'> | number

interface Lighting {
	/** Light on the whole stage. */
	house: number
	/** The lone spotlight on an empty stage. */
	idle: number
	/** How much each performer lights up when they play. */
	playGain: number
	/** Light every performer keeps between notes. */
	standby: number
}

const lighting: Record<StageMood, Lighting> = {
	empty: { house: 0.05, idle: 1, playGain: 0, standby: 0 },
	ended: { house: 0.2, idle: 0, playGain: 0, standby: 0.6 },
	paused: { house: 0.28, idle: 0, playGain: 0.7, standby: 0.3 },
	playing: { house: 0.36, idle: 0, playGain: 1, standby: 0.14 },
	ready: { house: 0.24, idle: 0, playGain: 0, standby: 0.5 },
}

const slotCount = 16
const idleSlot = slotCount - 1
const tungsten = new Color(1, 0.84, 0.64)
const springStep = 1 / 120
const setName = currentSet()
const set = sets[setName]

/**
 * The part of the painting to keep in view: the lamps, and every place a
 * performer can stand. The page sizes the stage's window close to this
 * shape, so little else is cropped.
 */
const focus = { u: [0.08, 0.92], v: [0.05, 0.9] } as const

/**
 * Draws frames for a video instead of the live stage: at a fixed size in
 * pixels, only when `renderFrame` asks for one, and at the video's time.
 */
export interface Recording {
	height: number
	/** The video's time in seconds, which entrances, bows, and fades follow instead of the wall clock. */
	now: () => number
	width: number
}

interface Actor {
	accent: Color
	bounce: number
	bounceVelocity: number
	bowAt: number
	brightness: UniformNode<'float', number>
	cursor: number
	enterAt: number
	fade: UniformNode<'float', number>
	/** Sprite height in world units. */
	height: number
	heldUntil: number
	lamp: { u: number, v: number }
	lastEmit: number
	leaving: boolean
	light: number
	mesh: Mesh
	performer: Performer
	presence: number
	seed: number
	u: number
	v: number
	velocity: number
	width: number
}

const textureLoader = new TextureLoader()
const textures = new Map<string, Promise<Texture>>()

function loadTexture(src: string) {
	let promise = textures.get(src)
	if (!promise) {
		promise = textureLoader.loadAsync(src).then((map) => {
			map.colorSpace = SRGBColorSpace
			map.anisotropy = 4
			return map
		})
		textures.set(src, promise)
	}
	return promise
}

/**
 * The theatre: a painted stage lit by a shader, performers drawn as sprites,
 * and notes that float up from them. The audio clock drives everything; each
 * frame reads the time and works out who is playing from the parsed notes,
 * so nothing per-frame goes through React.
 */
export class Stage implements StageView {
	private actors: Actor[] = []
	private readonly camera = new OrthographicCamera()
	private clock: () => number = () => 0
	private readonly house = uniform(0)
	/** `now` at the last frame. */
	private lastFrame: number
	private lastTime = 0
	private readonly lampSlots = Array.from({ length: slotCount }, () => new Vector4())
	private mood: StageMood = 'empty'
	private readonly notes = new NoteParticles()
	/** The time in seconds that entrances, bows, and fades follow: the wall clock, or a recording's own. */
	private readonly now: () => number
	private readonly pipeline: RenderPipeline
	private readonly renderer: WebGPURenderer
	private readonly resizeObserver?: ResizeObserver
	private readonly scene = new Scene()
	private song: null | Song = null
	private readonly spotSlots = Array.from({ length: slotCount }, () => new Vector4())
	private zoom = 1

	private constructor(renderer: WebGPURenderer, backdrop: Texture, recording: Recording | undefined) {
		this.renderer = renderer
		this.now = recording?.now ?? (() => performance.now() / 1000)
		this.lastFrame = this.now()
		this.camera.position.z = 10
		this.scene.add(this.createBackdrop(backdrop), this.notes.object)

		const scenePass = pass(this.scene, this.camera)
		const color = scenePass.getTextureNode('output')
		this.pipeline = new RenderPipeline(renderer)
		this.pipeline.outputNode = color.add(bloom(color, 0.45 * set.bloom, 0.4, 0.72))

		if (recording) {
			this.resize(recording.width, recording.height)
			return
		}
		const container = renderer.domElement.parentElement!
		this.resizeObserver = new ResizeObserver(() => this.resize(container.clientWidth, container.clientHeight))
		this.resizeObserver.observe(container)
		this.resize(container.clientWidth, container.clientHeight)
		void renderer.setAnimationLoop(() => this.frame())
	}

	/**
	 * Adds a canvas to `container` and renders into it, with WebGPU where the
	 * browser has it and WebGL 2 otherwise.
	 * `onLost` is called if the GPU device is lost later (a driver reset or a
	 * GPU process crash), after which this stage draws nothing.
	 * With `recording`, the canvas still fills `container`, as a preview.
	 */
	static async create(container: HTMLElement, { forceWebGL = false, onLost, recording }: { forceWebGL?: boolean, onLost: () => void, recording?: Recording }) {
		const canvas = document.createElement('canvas')
		canvas.style.display = 'block'
		canvas.style.width = '100%'
		canvas.style.height = '100%'
		container.append(canvas)
		const renderer = new WebGPURenderer({ antialias: true, canvas, forceWebGL })
		renderer.onDeviceLost = onLost
		renderer.setPixelRatio(recording ? 1 : Math.min(window.devicePixelRatio, 2))
		renderer.setClearColor(0x1A0B12)
		const [backdrop] = await Promise.all([loadTexture(`/sets/${setName}.webp`), renderer.init()])
		canvas.dataset.backend = 'isWebGPUBackend' in renderer.backend ? 'webgpu' : 'webgl2'
		return new Stage(renderer, backdrop, recording)
	}

	/** What the stage draws into. A recording reads its frames from here. */
	get canvas() {
		return this.renderer.domElement
	}

	/** Downloads the artwork for a song's performers ahead of `setSong`. */
	static preload(song: Song) {
		return Promise.all(song.performers.map(performer => loadTexture(getArtwork(performer.category).src)))
	}

	/** How brightly a performer is lit by their own playing, 0-1, or 0 when they aren't on stage. */
	levelOf(category: InstrumentCategory) {
		const actor = this.actors.find(candidate => !candidate.leaving && candidate.performer.category === category)
		return actor ? actor.light * actor.presence : 0
	}

	/** Draws a recording's next frame, at the time its `now` gives. Read the canvas before the task ends. */
	renderFrame() {
		// The render pipeline draws the scene once per three.js frame, and only the animation loop starts a new
		// frame. A recording has no loop, so it starts its own, through a private API: check recordings after
		// upgrading three.
		(this.renderer as unknown as { _nodes: { nodeFrame: { update: () => void } } })._nodes.nodeFrame.update()
		this.frame()
	}

	setClock(clock: () => number) {
		this.clock = clock
	}

	setMood(mood: StageMood) {
		if (mood === this.mood) {
			return
		}
		const now = this.now()
		if (mood === 'ended') {
			// Curtain call: one hop each, from one end of the line to the other.
			const byPosition = [...this.actors].sort((a, b) => a.u - b.u)
			for (const [index, actor] of byPosition.entries()) {
				actor.bowAt = now + 0.35 + index * 0.11
			}
		}
		this.mood = mood
	}

	async setSong(song: null | Song) {
		const now = this.now()
		for (const actor of this.actors) {
			actor.leaving = true
		}
		this.song = song
		this.lastTime = 0
		this.notes.clear()
		if (!song) {
			return
		}

		const maps = await Stage.preload(song)
		if (this.song !== song) {
			return
		}
		const placements = layoutStage(song.performers.map(performer => performer.category))
		const arrivals = song.performers.map((performer, index) => {
			const placement = placements[index]!
			const artwork = getArtwork(performer.category)
			const height = placement.height * artwork.size
			const width = height * artwork.aspect
			const brightness = uniform(0)
			const fade = uniform(0)
			const map = texture(maps[index]!)
			const material = new MeshBasicNodeMaterial({ depthWrite: false, transparent: true })
			material.colorNode = vec4(map.rgb.mul(brightness), map.a.mul(fade))

			const geometry = new PlaneGeometry(width, height)
			// Pivot at the feet, so hops and sways move the performer the way a body moves.
			geometry.translate(0, height / 2, 0)
			const mesh = new Mesh(geometry, material)
			mesh.position.set((placement.u - 0.5) * stageAspect, 0.5 - placement.v, placement.v)
			mesh.renderOrder = Math.round(placement.v * 1000)
			this.scene.add(mesh)

			const lamp = lamps.reduce((best, candidate) =>
				Math.abs(candidate.u - placement.u) < Math.abs(best.u - placement.u) ? candidate : best)

			return {
				accent: new Color(instrumentById[performer.category].accent),
				bounce: 0,
				bounceVelocity: 0,
				bowAt: Infinity,
				brightness,
				cursor: 0,
				enterAt: 0,
				fade,
				height,
				heldUntil: -Infinity,
				lamp,
				lastEmit: -Infinity,
				leaving: false,
				light: 0,
				mesh,
				performer,
				presence: 0,
				seed: Math.random() * Math.PI * 2,
				u: placement.u,
				v: placement.v,
				velocity: 0,
				width,
			} satisfies Actor
		})

		// Walk on from the back row forwards, a beat apart.
		const entranceOrder = [...arrivals].sort((a, b) => a.v - b.v || a.u - b.u)
		const start = Math.max(now, this.now()) + (this.actors.length > 0 ? 0.35 : 0.1)
		for (const [index, actor] of entranceOrder.entries()) {
			actor.enterAt = start + index * 0.09
		}
		// A new cast can walk on in the middle of the song; the next frame finds their place in it, so they
		// don't react to every note they missed.
		this.lastTime = 0
		this.actors.push(...arrivals)
	}

	dispose() {
		// Also stops a `setSong` that is still loading artwork from adding performers.
		this.song = null
		this.resizeObserver?.disconnect()
		void this.renderer.setAnimationLoop(null)
		this.pipeline.dispose()
		this.renderer.dispose()
		this.renderer.domElement.remove()
	}

	/** The backdrop, lit by a shader: house light, a pool and a beam for each performer, and their shadows. */
	private createBackdrop(map: Texture) {
		const spots = uniformArray<'vec4'>(this.spotSlots, 'vec4')
		const beams = uniformArray<'vec4'>(this.lampSlots, 'vec4')
		const house = this.house

		/** 1 inside `inner`, 0 beyond `outer`, smooth in between. */
		const falloff = (inner: FloatInput, outer: FloatInput, x: Node<'float'>) => smoothstep(inner, outer, x).oneMinus()

		const shade = Fn(() => {
			const st = uv()
			// Image units, y downwards, one unit to the image height, so circles stay round.
			const p = vec2(st.x.mul(stageAspect), st.y.oneMinus())
			const pool = float(0).toVar()
			const haze = float(0).toVar()
			const shadow = float(1).toVar()

			Loop(slotCount, ({ i }) => {
				// spot: feet x, feet y, pool radius, light. beam: lamp x, lamp y, presence, light.
				const spot = spots.element(i)
				const beam = beams.element(i)
				const feet = spot.xy
				const radius = spot.z

				const poolDistance = length(p.sub(feet.sub(vec2(0, radius.mul(0.05)))).div(vec2(radius, radius.mul(0.32))))
				const poolFalloff = falloff(0, 1, poolDistance)
				pool.addAssign(poolFalloff.mul(poolFalloff).mul(spot.w))

				const shadowDistance = length(p.sub(feet).div(vec2(radius.mul(0.46), radius.mul(0.085))))
				shadow.mulAssign(float(1).sub(falloff(0.1, 1, shadowDistance).mul(beam.z).mul(float(0.5).add(spot.w.mul(0.25)))))

				const axis = feet.sub(beam.xy)
				const along = clamp(dot(p.sub(beam.xy), axis).div(dot(axis, axis)), 0, 1)
				const offAxis = length(p.sub(beam.xy).sub(axis.mul(along)))
				const width = mix(0.01, radius.mul(0.85), along)
				const cone = falloff(width.mul(0.1), width, offAxis).mul(mix(1, 0.3, along))
				const lens = falloff(0, 0.045, length(p.sub(beam.xy)))
				haze.addAssign(cone.mul(0.55).add(lens.mul(2.2)).mul(beam.w))
			})

			const warm = color(tungsten)
			const light = vec3(house.mul(1 - set.ambient).add(set.ambient)).add(warm.mul(pool.mul(1.7 * set.pool)))
			return texture(map, st).rgb.mul(light).mul(shadow).add(warm.mul(haze.mul(0.3 * set.haze)))
		})

		const material = new MeshBasicNodeMaterial({ depthWrite: false })
		material.colorNode = shade()
		const mesh = new Mesh(new PlaneGeometry(stageAspect, 1), material)
		mesh.renderOrder = -1
		return mesh
	}

	private frame() {
		const now = this.now()
		// Fades use the time since the last frame, so a slow frame rate never slows the lighting down.
		const dt = now - this.lastFrame
		this.lastFrame = now

		const target = lighting[this.mood]
		const ease = (value: number, goal: number, seconds: number) => value + (goal - value) * (1 - Math.exp(-dt / seconds))
		this.house.value = ease(this.house.value, target.house, 0.6)

		const song = this.song
		const time = song ? this.clock() : 0
		const playing = this.mood === 'playing'
		const jumped = time < this.lastTime - 0.05 || time > this.lastTime + 0.5
		const beat = song ? song.beatAt(time) : 0

		this.actors = this.actors.filter((actor) => {
			if (actor.leaving && actor.presence <= 0.001) {
				actor.mesh.removeFromParent()
				actor.mesh.geometry.dispose()
				;(actor.mesh.material as MeshBasicNodeMaterial).dispose()
				return false
			}
			return true
		})

		for (const [index, actor] of this.actors.entries()) {
			const entered = !actor.leaving && now >= actor.enterAt
			actor.presence = ease(actor.presence, entered ? 1 : 0, actor.leaving ? 0.12 : 0.22)

			if (!actor.leaving && song) {
				this.follow(actor, time, jumped, playing, now)
			}
			const sounding = time < actor.heldUntil
			actor.light = sounding && playing
				? ease(actor.light, 0.45 + 0.55 * actor.velocity, 0.03)
				: ease(actor.light, 0, this.mood === 'paused' ? 0.8 : 0.4)

			if (now >= actor.bowAt) {
				actor.bowAt = Infinity
				actor.bounceVelocity += 3.2
			}
			// A damped spring: each note kicks it, and it settles back to the floor.
			// Integrated in small steps, so the spring stays stable however long the frame took.
			for (let left = Math.min(dt, 0.25); left > 0; left -= springStep) {
				const step = Math.min(left, springStep)
				actor.bounceVelocity += (-170 * actor.bounce - 13 * actor.bounceVelocity) * step
				actor.bounce += actor.bounceVelocity * step
			}

			const lift = Math.max(0, actor.bounce) * actor.height * 0.3
			const stretch = 1 + Math.max(-0.06, Math.min(0.08, actor.bounceVelocity * 0.03))
			const breath = 1 + 0.008 * Math.sin(now * 2.2 + actor.seed)
			const sway = Math.sin(beat * Math.PI + actor.seed) * 0.035 * Math.min(1, actor.light * 1.6)
			const rise = (1 - actor.presence) * -0.02

			actor.mesh.position.y = 0.5 - actor.v + lift + rise
			actor.mesh.scale.set(1 / Math.sqrt(stretch), stretch * breath, 1)
			actor.mesh.rotation.z = sway

			const lit = target.standby + actor.light * target.playGain
			// Kept just above 1 at most, so a performer in full light glows a little without washing out.
			const houseLight = set.ambient + this.house.value * (1 - set.ambient)
			actor.brightness.value = Math.min(1.07, 0.5 + houseLight * 0.6 + Math.min(1, lit) * 0.35) * actor.presence
			actor.fade.value = actor.presence

			const spot = this.spotSlots[index]
			const beam = this.lampSlots[index]
			if (spot && beam && index < idleSlot) {
				const x = actor.u * stageAspect
				spot.set(x, actor.v, actor.width * 0.62, lit * actor.presence)
				beam.set(actor.lamp.u * stageAspect, actor.lamp.v, actor.presence, actor.light * target.playGain * actor.presence)
			}
		}
		for (let index = Math.min(this.actors.length, idleSlot); index < idleSlot; index += 1) {
			this.spotSlots[index]!.w = 0
			this.lampSlots[index]!.set(0, 0, 0, 0)
		}

		const idleSpot = this.spotSlots[idleSlot]!
		const idleBeam = this.lampSlots[idleSlot]!
		const idle = ease(idleSpot.w, target.idle, 0.5)
		idleSpot.set(0.5 * stageAspect, 0.745, 0.17, idle)
		idleBeam.set(0.5 * stageAspect, lamps[2]!.v, 0, idle * 0.8)

		this.lastTime = time
		this.notes.update(now)

		// A slow push in over the song, eased back out when it ends.
		const progress = song && (playing || this.mood === 'paused') ? Math.min(1, time / song.duration) : 0
		this.zoom = ease(this.zoom, 1 + progress * 0.06, 1.2)
		this.camera.zoom = this.zoom
		this.camera.updateProjectionMatrix()

		this.pipeline.render()
	}

	/** Advances one performer through its notes up to `time`, reacting to the ones that just started. */
	private follow(actor: Actor, time: number, jumped: boolean, playing: boolean, now: number) {
		const { notes } = actor.performer
		if (jumped || !playing) {
			// Notes starting exactly now stay ahead of the cursor, so they still play when playback starts.
			let low = 0
			let high = notes.length
			while (low < high) {
				const mid = (low + high) >> 1
				if (notes[mid]!.start < time) {
					low = mid + 1
				}
				else {
					high = mid
				}
			}
			actor.cursor = low
			actor.heldUntil = -Infinity
			for (let index = Math.max(0, low - 48); index < low; index += 1) {
				actor.heldUntil = Math.max(actor.heldUntil, notes[index]!.end)
			}
			return
		}
		while (actor.cursor < notes.length && notes[actor.cursor]!.start <= time) {
			const note = notes[actor.cursor]!
			actor.cursor += 1
			actor.heldUntil = Math.max(actor.heldUntil, note.end)
			actor.velocity = note.velocity
			if (time - note.start > 0.2) {
				continue
			}
			actor.bounceVelocity = Math.min(2.6, actor.bounceVelocity + 0.6 + note.velocity * 1.3)
			if (now - actor.lastEmit > 0.17) {
				actor.lastEmit = now
				const x = (actor.u - 0.5) * stageAspect + (Math.random() - 0.5) * actor.width * 0.5
				this.notes.emit(x, 0.5 - actor.v + actor.height * 0.92, actor.accent, now, note.velocity)
			}
		}
	}

	private resize(width: number, height: number) {
		if (width === 0 || height === 0) {
			return
		}
		this.renderer.setSize(width, height, false)
		const focusWidth = (focus.u[1] - focus.u[0]) * stageAspect
		const focusHeight = focus.v[1] - focus.v[0]
		// Fit the focus area, but always fill the window with painting: its edge is never shown.
		const pixelsPerUnit = Math.max(Math.min(width / focusWidth, height / focusHeight), width / stageAspect, height)
		const viewWidth = width / pixelsPerUnit
		const viewHeight = height / pixelsPerUnit
		const keepInside = (centre: number, view: number, size: number) => Math.min(size / 2 - view / 2, Math.max(view / 2 - size / 2, centre))
		const x = keepInside(((focus.u[0] + focus.u[1]) / 2 - 0.5) * stageAspect, viewWidth, stageAspect)
		const y = keepInside(0.5 - (focus.v[0] + focus.v[1]) / 2, viewHeight, 1)

		this.camera.left = x - viewWidth / 2
		this.camera.right = x + viewWidth / 2
		this.camera.top = y + viewHeight / 2
		this.camera.bottom = y - viewHeight / 2
		this.camera.updateProjectionMatrix()
	}
}
