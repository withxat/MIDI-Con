import type { BasicMIDI } from 'spessasynth_core'

import type { InstrumentCategory } from './instruments'

import { categorize, instruments } from './instruments'

export interface Note {
	end: number
	pitch: number
	start: number
	/** 0-1 */
	velocity: number
}

export interface Performer {
	category: InstrumentCategory
	/** The MIDI channels this performer plays, counting a second port's channels from 16. */
	channels: number[]
	/** Sorted by start time. */
	notes: Note[]
}

export interface Song {
	/** Musical position in quarter notes at a time in seconds, following the tempo map. */
	beatAt: (seconds: number) => number
	byline: string
	duration: number
	midi: BasicMIDI
	performers: Performer[]
	title: string
}

interface TempoSegment {
	beats: number
	seconds: number
	secondsPerBeat: number
}

const noteOff = 0x80
const noteOn = 0x90
const programChange = 0xC0
const setTempo = 0x51
const drumChannel = 9
/** Drum hits are often written with no length; give them enough to light up. */
const minDrumLength = 0.12

/**
 * Reads a MIDI sequence into performers, using the same parser and timeline
 * the sequencer plays from, so what the stage shows lines up with what plays.
 * Unlike `BasicMIDI.getNoteTimes`, it keeps multi-port channels apart and
 * follows program changes, so a channel that switches instruments mid-song
 * hands its notes to the right performer.
 */
export function readSong(midi: BasicMIDI, title: string, byline = ''): Song {
	const { portChannelOffsetMap, timeDivision, timeline, tracks } = midi
	const notesByCategory = new Map<InstrumentCategory, Note[]>()
	const channelsByCategory = new Map<InstrumentCategory, Set<number>>()
	const programs = new Map<number, number>()
	const sounding = new Map<number, Note[]>()
	const tempo: TempoSegment[] = [{ beats: 0, seconds: 0, secondsPerBeat: 0.5 }]

	let seconds = 0
	let lastTick = 0
	let secondsPerTick = 0.5 / timeDivision

	for (const entry of timeline) {
		const track = tracks[entry.tr]!
		const event = track.events[entry.ev]!
		seconds += (event.ticks - lastTick) * secondsPerTick
		lastTick = event.ticks

		const { data, statusByte } = event
		if (statusByte === setTempo) {
			const secondsPerBeat = ((data[0]! << 16) | (data[1]! << 8) | data[2]!) / 1_000_000
			secondsPerTick = secondsPerBeat / timeDivision
			tempo.push({ beats: event.ticks / timeDivision, seconds, secondsPerBeat })
			continue
		}
		if (statusByte < noteOff || statusByte >= 0xF0) {
			continue
		}

		const kind = statusByte & 0xF0
		const portChannel = statusByte & 0x0F
		const channel = portChannel + (portChannelOffsetMap[track.port] ?? 0)

		if (kind === programChange) {
			programs.set(channel, data[0]!)
		}
		else if (kind === noteOn && data[1]! > 0) {
			const category = categorize(programs.get(channel) ?? 0, portChannel)
			const note: Note = { end: seconds, pitch: data[0]!, start: seconds, velocity: data[1]! / 127 }
			push(notesByCategory, category, note)
			let channels = channelsByCategory.get(category)
			if (!channels) {
				channels = new Set()
				channelsByCategory.set(category, channels)
			}
			channels.add(channel)
			push(sounding, channel * 128 + note.pitch, note)
		}
		else if (kind === noteOff || kind === noteOn) {
			const note = sounding.get(channel * 128 + data[0]!)?.shift()
			if (note) {
				note.end = portChannel === drumChannel ? Math.max(seconds, note.start + minDrumLength) : seconds
			}
		}
	}

	for (const notes of sounding.values()) {
		for (const note of notes) {
			note.end = Math.max(seconds, note.start + minDrumLength)
		}
	}

	const performers: Performer[] = []
	let lastEnd = 0
	for (const instrument of instruments) {
		const notes = notesByCategory.get(instrument.id)
		if (!notes) {
			continue
		}
		for (const note of notes) {
			lastEnd = Math.max(lastEnd, note.end)
		}
		performers.push({ category: instrument.id, channels: [...channelsByCategory.get(instrument.id)!], notes })
	}

	tempo.sort((a, b) => a.seconds - b.seconds)

	return {
		beatAt(time) {
			let segment = tempo[0]!
			for (const next of tempo) {
				if (next.seconds > time) {
					break
				}
				segment = next
			}
			return segment.beats + (time - segment.seconds) / segment.secondsPerBeat
		},
		byline,
		duration: Math.max(midi.duration, lastEnd),
		midi,
		performers,
		title,
	}
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
	const list = map.get(key)
	if (list) {
		list.push(value)
	}
	else {
		map.set(key, [value])
	}
}

/** A time as the page shows it, such as 3:07. */
export function formatTime(seconds: number) {
	const whole = Math.max(0, Math.floor(seconds))
	return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
