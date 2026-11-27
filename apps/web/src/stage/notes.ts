import { texture } from 'three/tsl'
import { AdditiveBlending, CanvasTexture, Color, InstancedMesh, MeshBasicNodeMaterial, Object3D, PlaneGeometry, SRGBColorSpace } from 'three/webgpu'

const black = new Color(0)
const glyphs = ['♪', '♫']
const capacity = 48
const lifetime = 1.9

interface Particle {
	born: number
	color: Color | null
	drift: number
	size: number
	x: number
	y: number
}

/**
 * Notes that float up from a performer as they play, drawn as additive light
 * so they glow in the stage's darkness. One instanced mesh per glyph keeps
 * the whole effect at two draw calls.
 */
export class NoteParticles {
	readonly object = new Object3D()
	private readonly dummy = new Object3D()
	private readonly meshes: InstancedMesh[]
	private next = 0
	private readonly particles: Particle[]

	constructor() {
		const geometry = new PlaneGeometry(1, 1)
		this.meshes = glyphs.map((glyph) => {
			const material = new MeshBasicNodeMaterial({ blending: AdditiveBlending, depthWrite: false, transparent: true })
			material.colorNode = texture(drawGlyph(glyph))
			const mesh = new InstancedMesh(geometry, material, capacity / glyphs.length)
			for (let slot = 0; slot < mesh.count; slot += 1) {
				mesh.setColorAt(slot, black)
			}
			mesh.frustumCulled = false
			mesh.renderOrder = 10_000
			this.object.add(mesh)
			return mesh
		})
		this.particles = Array.from({ length: capacity }, () => ({ born: -Infinity, color: null, drift: 0, size: 0, x: 0, y: 0 }))
	}

	emit(x: number, y: number, color: Color, now: number, strength: number) {
		const particle = this.particles[this.next]!
		this.next = (this.next + 1) % capacity
		particle.born = now
		particle.color = color
		particle.drift = Math.random() * Math.PI * 2
		particle.size = 0.034 + 0.02 * strength
		particle.x = x + (Math.random() - 0.5) * 0.05
		particle.y = y
	}

	update(now: number) {
		for (const [index, particle] of this.particles.entries()) {
			const mesh = this.meshes[index % glyphs.length]!
			const slot = Math.floor(index / glyphs.length)
			const age = (now - particle.born) / lifetime
			if (age < 0 || age >= 1 || !particle.color) {
				this.dummy.scale.setScalar(0)
				this.dummy.updateMatrix()
				mesh.setMatrixAt(slot, this.dummy.matrix)
				continue
			}
			const rise = 1 - (1 - age) ** 2
			this.dummy.position.set(
				particle.x + Math.sin(particle.drift + age * 5) * 0.012,
				particle.y + rise * 0.11,
				0,
			)
			this.dummy.rotation.z = Math.sin(particle.drift + age * 4) * 0.35
			this.dummy.scale.setScalar(particle.size * (0.7 + 0.3 * Math.min(1, age * 6)))
			this.dummy.updateMatrix()
			mesh.setMatrixAt(slot, this.dummy.matrix)
			// Additive blending: fading the colour towards black fades the glyph out.
			const fade = Math.min(1, age * 8) * (1 - age) ** 1.4
			mesh.instanceColor!.setXYZ(slot, particle.color.r * fade, particle.color.g * fade, particle.color.b * fade)
		}
		for (const mesh of this.meshes) {
			mesh.instanceMatrix.needsUpdate = true
			if (mesh.instanceColor) {
				mesh.instanceColor.needsUpdate = true
			}
		}
	}

	clear() {
		for (const particle of this.particles) {
			particle.born = -Infinity
		}
	}
}

function drawGlyph(glyph: string) {
	const canvas = document.createElement('canvas')
	canvas.width = 128
	canvas.height = 128
	const context = canvas.getContext('2d')!
	context.fillStyle = '#fff'
	context.textAlign = 'center'
	context.textBaseline = 'middle'
	context.font = '96px "Apple Symbols", "Segoe UI Symbol", "Noto Music", "DejaVu Sans", serif'
	context.shadowColor = 'rgba(255, 255, 255, 0.85)'
	context.shadowBlur = 14
	context.fillText(glyph, 64, 70)
	const map = new CanvasTexture(canvas)
	map.colorSpace = SRGBColorSpace
	return map
}
