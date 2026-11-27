import type { Node, Texture, UniformNode } from 'three/webgpu'

import type { Performer, Song } from '../song/song'

import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { clamp, color, dot, float, Fn, length, Loop, mix, pass, smoothstep, texture, uniform, uniformArray, uv, vec2, vec3, vec4 } from 'three/tsl'
import { Color, Mesh, MeshBasicNodeMaterial, OrthographicCamera, PlaneGeometry, RenderPipeline, Scene, SRGBColorSpace, TextureLoader, Vector4, WebGPURenderer } from 'three/webgpu'

import { instrumentById } from '../song/instruments'
import { performerLabel } from '../song/song'
import { getArtwork } from './artwork'
import { lamps, layoutStage } from './layout'
import { NoteParticles } from './notes'

type FloatInput = Node<'float'> | number

export type StageMood = 'empty' | 'ended' | 'paused' | 'playing' | 'ready'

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

const imageWidth = 1402
const imageHeight = 1122
/** World units: the backdrop is one unit tall and centred on the origin. */
const stageAspect = imageWidth / imageHeight
const slotCount = 16
const idleSlot = slotCount - 1
const tungsten = new Color(1, 0.84, 0.64)
const springStep = 1 / 120

/** Image area that must stay on screen, so performers and lamps are never cropped. */
const framing = {
	landscape: { u: [0.06, 0.94], v: [0.08, 0.9] },
	portrait: { u: [0.13, 0.87], v: [0.09, 0.9] },
} as const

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
	label: HTMLElement
	lamp: { u: number, v: number }
	lastEmit: number
	leaving: boolean
	light: number
	mesh: Mesh
	performer: Performer
	presence: number
	row: 'back' | 'front'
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
export class Stage {
	private actors: Actor[] = []
	private readonly camera = new OrthographicCamera()
	private clock: () => number = () => 0
	private readonly house = uniform(0)
	private readonly labels: HTMLElement
	private lastFrame = performance.now()
	private lastTime = 0
	private readonly lampSlots = Array.from({ length: slotCount }, () => new Vector4())
	private mood: StageMood = 'empty'
	private readonly notes = new NoteParticles()
	private readonly pipeline: RenderPipeline
	private readonly renderer: WebGPURenderer
	private readonly resizeObserver: ResizeObserver
	private readonly scene = new Scene()
	private song: null | Song = null
	private readonly spotSlots = Array.from({ length: slotCount }, () => new Vector4())
	private view = { height: 1, pixelsPerUnit: 1, width: 1, x: 0, y: 0 }
	private zoom = 1

	private constructor(renderer: WebGPURenderer, backdrop: Texture, labels: HTMLElement) {
		this.renderer = renderer
		this.labels = labels
		this.camera.position.z = 10
		this.scene.add(this.createBackdrop(backdrop), this.notes.object)

		const scenePass = pass(this.scene, this.camera)
		const color = scenePass.getTextureNode('output')
		this.pipeline = new RenderPipeline(renderer)
		this.pipeline.outputNode = color.add(bloom(color, 0.45, 0.4, 0.72))

		const container = renderer.domElement.parentElement!
		this.resizeObserver = new ResizeObserver(() => this.resize(container.clientWidth, container.clientHeight))
		this.resizeObserver.observe(container)
		this.resize(container.clientWidth, container.clientHeight)
		void renderer.setAnimationLoop(() => this.frame())
	}

	/**
	 * Adds a canvas to `container` and renders into it, with WebGPU where the
	 * browser has it and WebGL 2 otherwise. Performer names go into `labels`.
	 * `onLost` is called if the GPU device is lost later (a driver reset or a
	 * GPU process crash), after which this stage draws nothing.
	 */
	static async create(container: HTMLElement, labels: HTMLElement, { forceWebGL = false, onLost }: { forceWebGL?: boolean, onLost: () => void }) {
		const canvas = document.createElement('canvas')
		canvas.style.display = 'block'
		canvas.style.width = '100%'
		canvas.style.height = '100%'
		container.append(canvas)
		const renderer = new WebGPURenderer({ antialias: true, canvas, forceWebGL })
		renderer.onDeviceLost = onLost
		renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
		renderer.setClearColor(0x050304)
		const [backdrop] = await Promise.all([loadTexture('/stage.webp'), renderer.init()])
		canvas.dataset.backend = 'isWebGPUBackend' in renderer.backend ? 'webgpu' : 'webgl2'
		return new Stage(renderer, backdrop, labels)
	}

	/** Downloads the artwork for a song's performers ahead of `setSong`. */
	static preload(song: Song) {
		return Promise.all(song.performers.map(performer => loadTexture(getArtwork(performer.category).src)))
	}

	setClock(clock: () => number) {
		this.clock = clock
	}

	setMood(mood: StageMood) {
		if (mood === this.mood) {
			return
		}
		const now = performance.now() / 1000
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
		const now = performance.now() / 1000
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

			const label = document.createElement('span')
			label.textContent = performerLabel(performer)
			label.style.setProperty('--accent', instrumentById[performer.category].accent)
			this.labels.append(label)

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
				label,
				lamp,
				lastEmit: -Infinity,
				leaving: false,
				light: 0,
				mesh,
				performer,
				presence: 0,
				row: placement.row,
				seed: Math.random() * Math.PI * 2,
				u: placement.u,
				v: placement.v,
				velocity: 0,
				width,
			} satisfies Actor
		})

		// Walk on from the back row forwards, a beat apart.
		const entranceOrder = [...arrivals].sort((a, b) => a.v - b.v || a.u - b.u)
		const start = Math.max(now, performance.now() / 1000) + (this.actors.length > 0 ? 0.35 : 0.1)
		for (const [index, actor] of entranceOrder.entries()) {
			actor.enterAt = start + index * 0.09
		}
		this.actors.push(...arrivals)
	}

	dispose() {
		// Also stops a `setSong` that is still loading artwork from adding performers.
		this.song = null
		this.resizeObserver.disconnect()
		void this.renderer.setAnimationLoop(null)
		this.pipeline.dispose()
		this.renderer.dispose()
		this.renderer.domElement.remove()
		for (const actor of this.actors) {
			actor.label.remove()
		}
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
			const light = vec3(house).add(warm.mul(pool.mul(1.7)))
			const lit = texture(map, st).rgb.mul(light).mul(shadow).add(warm.mul(haze.mul(0.3)))
			// Dissolve the painting's edges into the dark around it.
			const edge = smoothstep(0, 0.06, st.x).mul(falloff(0.94, 1, st.x)).mul(smoothstep(0, 0.05, st.y)).mul(falloff(0.95, 1, st.y))
			return lit.mul(edge)
		})

		const material = new MeshBasicNodeMaterial({ depthWrite: false })
		material.colorNode = shade()
		const mesh = new Mesh(new PlaneGeometry(stageAspect, 1), material)
		mesh.renderOrder = -1
		return mesh
	}

	private frame() {
		const nowMs = performance.now()
		// Fades use the real elapsed time, so a slow frame rate never slows the lighting down.
		const dt = (nowMs - this.lastFrame) / 1000
		const now = nowMs / 1000
		this.lastFrame = nowMs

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
				actor.label.remove()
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
			actor.brightness.value = (0.5 + this.house.value * 0.6 + Math.min(1, lit) * 0.35) * actor.presence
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
		this.placeLabels()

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

	private placeLabels() {
		const { height, pixelsPerUnit, width, x, y } = this.view
		const scale = pixelsPerUnit * this.zoom
		for (const actor of this.actors) {
			const left = ((actor.u - 0.5) * stageAspect - x) * scale + width / 2
			const above = actor.row === 'back'
			const anchor = 0.5 - actor.v + (above ? actor.height * 1.02 : 0)
			const top = (y - anchor) * scale + height / 2
			actor.label.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px) translate(-50%, ${above ? 'calc(-100% - 0.25rem)' : '0.55rem'})`
			// Labels brighten while their performer plays.
			actor.label.style.opacity = actor.leaving ? '0' : (actor.presence * (0.6 + 0.4 * Math.min(1, actor.light * 1.5))).toFixed(2)
		}
	}

	private resize(width: number, height: number) {
		if (width === 0 || height === 0) {
			return
		}
		this.renderer.setSize(width, height, false)
		const frame = width >= height ? framing.landscape : framing.portrait
		const frameWidth = (frame.u[1] - frame.u[0]) * stageAspect
		const frameHeight = frame.v[1] - frame.v[0]
		// Fill the screen with the painting where possible, but never crop the framed area.
		const cover = Math.max(width / stageAspect, height)
		const pixelsPerUnit = Math.min(cover, width / frameWidth, height / frameHeight)
		const viewWidth = width / pixelsPerUnit
		const viewHeight = height / pixelsPerUnit

		let x = ((frame.u[0] + frame.u[1]) / 2 - 0.5) * stageAspect
		let y = 0.5 - (frame.v[0] + frame.v[1]) / 2
		if (viewWidth < stageAspect) {
			x = Math.min(stageAspect / 2 - viewWidth / 2, Math.max(-stageAspect / 2 + viewWidth / 2, x))
		}
		if (viewHeight < 1) {
			y = Math.min(0.5 - viewHeight / 2, Math.max(-0.5 + viewHeight / 2, y))
		}
		else if (width < height) {
			// Tall screens: lift the stage a little, so it sits midway between the header and the title below it.
			y = -(viewHeight - 1) * 0.16
		}

		this.view = { height, pixelsPerUnit, width, x, y }
		this.camera.left = x - viewWidth / 2
		this.camera.right = x + viewWidth / 2
		this.camera.top = y + viewHeight / 2
		this.camera.bottom = y - viewHeight / 2
		this.camera.updateProjectionMatrix()
	}
}
