import type { ExportProblem, Format } from './export/formats'
import type { InstrumentCategory } from './song/instruments'
import type { PieceId } from './song/library'
import type { SongProblem } from './song/load'
import type { CastId } from './stage/artwork'
import type { OwnCastProblem } from './stage/own-cast'
import type { StyleId } from './stagings'

export type Lang = 'en' | 'zh'

/** What the programme says the show is doing. */
export type Act = 'ended' | 'loading' | 'paused' | 'playing' | 'ready'

const en = {
	act: {
		ended: 'Curtain call',
		loading: 'Tuning up',
		paused: 'Intermission',
		playing: 'Now playing',
		ready: 'Up next',
	} satisfies Record<Act, string>,
	cast: 'The cast',
	castPick: 'Choose the cast',
	casts: {
		cape: 'Pink hair, black cape',
		hoodie: 'Silver hair, yellow hoodie',
		mine: 'Your own cast',
	} satisfies Record<CastId, string>,
	curtain: {
		another: 'Another song',
		bravo: 'Bravo!',
		drop: 'Let go to start the show',
		encore: 'Encore',
		failed: 'The instruments never arrived',
		inPlace: (count: number) => (count === 1 ? 'The soloist is in place' : `${count} performers in place`),
		orDrop: 'or drop your own MIDI anywhere',
		orPick: 'or tap Pieces to play something else',
		reload: 'Reload',
		start: 'Start the show',
		switching: 'Changing the set',
		tuning: 'Tuning up',
	},
	dropAnywhere: 'Drop a MIDI anywhere on the page',
	export: {
		again: 'Make another',
		cancel: 'Cancel',
		close: 'Close',
		done: (megabytes: number, time: string) => `${megabytes} MB, made in ${time}`,
		download: 'Download',
		format: 'Shape',
		formats: {
			landscape: { for: 'Bilibili, YouTube', name: 'Landscape' },
			portrait: { for: 'Douyin, TikTok, Shorts', name: 'Portrait' },
		} satisfies Record<Format, { for: string, name: string }>,
		heading: 'Make a video',
		keepOpen: 'Keep this tab open until it’s done.',
		local: 'Made in your browser; nothing is uploaded.',
		open: 'Make a video',
		preparing: 'Tuning up…',
		problems: {
			failed: 'Something went wrong while filming.',
			space: 'There isn’t enough free disk space for this video.',
			tooLong: 'This browser can only film pieces up to 5 minutes long.',
			unsupported: 'This browser can’t make MP4 video. Try a recent Chrome, Edge, or Safari.',
		} satisfies Record<ExportProblem, string>,
		remaining: (time: string) => `About ${time} left`,
		retry: 'Try again',
		size: (time: string, megabytes: number) => `${time} of video, about ${megabytes} MB`,
		spotlight: 'Videos are filmed on the Spotlight stage.',
		start: 'Start filming',
		vp9: 'This browser could only make VP9 video, which some sites won’t take.',
	},
	formats: '.mid · .midi · .kar · .rmi',
	github: 'Source code on GitHub',
	instruments: {
		bass: 'Bass',
		brass: 'Brass',
		choir: 'Voices',
		ethnic: 'World',
		flute: 'Flute',
		guitar: 'Guitar',
		mallet: 'Mallets',
		organ: 'Organ',
		percussion: 'Drums',
		piano: 'Piano',
		reed: 'Reeds',
		strings: 'Strings',
		synth: 'Synth',
	} satisfies Record<InstrumentCategory, string>,
	keys: { open: 'pieces', play: 'play', skip: 'skip', space: 'Space' },
	language: 'Language',
	open: 'Choose a piece',
	openShort: 'Pieces',
	own: {
		add: 'Make your own cast',
		characterPrompt: 'Draw a full-body, front-facing chibi anime character: [describe your character, or work from the attached picture]. About two and a half heads tall, a big head on a small body, bold clean dark outlines, flat colours with soft shading, a lively expression, standing straight with arms relaxed at the sides, nothing cropped, on a transparent background.',
		choose: (instrument: string) => `Add a picture for ${instrument}`,
		close: 'Close',
		confirmDelete: 'Tap again to delete',
		copied: 'Copied',
		copy: 'Copy',
		count: (count: number, total: number) => `${count}/${total}`,
		delete: 'Delete',
		edit: 'Change your own cast',
		heading: 'Your own cast',
		instrumentPrompt: 'The first picture is my character and the second is a pose reference. Draw the character from the first picture playing exactly as in the second: the same pose, instrument, angle, and framing, in the same style and proportions. Only the character and the instrument, nothing cropped, on a transparent background.',
		intro: 'Draw your character with an AI image tool that takes pictures, such as ChatGPT or Gemini, then put the pictures here. They stay in this browser and are never uploaded. Clearing the browser’s data deletes them, so keep your own copies.',
		problems: {
			empty: 'Nothing was left once the backdrop was removed.',
			storage: 'This browser couldn’t keep the picture. A private window or a full disk can stop it.',
			unreadable: 'That picture couldn’t be read. Try a PNG, JPEG, or WebP.',
		} satisfies Record<OwnCastProblem, string>,
		reference: (instrument: string) => `Download the ${instrument} reference`,
		remove: (instrument: string) => `Remove the ${instrument} picture`,
		stage: 'Put on stage',
		step1: 'Draw your character',
		step1Hint: 'Replace the part in brackets, or attach a picture to work from.',
		step2: 'Draw them playing each instrument',
		step2Hint: 'For each instrument, start a new chat and send two pictures: first your character from step 1, then that instrument’s reference, downloaded from its box below. Send this prompt with them.',
		step3: 'Put each picture in its box',
		step3Hint: 'The Voices picture also gives your cast its face, and an instrument left empty is played by the house cast. A plain backdrop is removed for you.',
		working: 'Cutting out…',
	},
	pageDescription: 'Play any MIDI file online for free. Drop a .mid and a chibi ensemble performs it on a spotlit stage, with real SoundFont sound. Nothing is uploaded.',
	pageTitle: 'Midicon: play MIDI files online in a pocket theatre',
	performers: (count: number) => (count === 1 ? '1 performer' : `${count} performers`),
	pieces: {
		anitrasDance: { byline: 'Edvard Grieg', title: 'Anitra’s Dance' },
		aveMaria: { byline: 'Bach & Gounod', title: 'Ave Maria' },
		canon: { byline: 'Johann Pachelbel', title: 'Canon in D' },
		diesIrae: { byline: 'Wolfgang Amadeus Mozart', title: 'Dies irae' },
		hallelujah: { byline: 'George Frideric Handel', title: 'Hallelujah Chorus' },
		queenOfTheNight: { byline: 'Wolfgang Amadeus Mozart', title: 'Queen of the Night' },
		symphony5: { byline: 'Ludwig van Beethoven', title: 'Symphony No. 5' },
		theEntertainer: { byline: 'Scott Joplin', title: 'The Entertainer' },
	} satisfies Record<PieceId, { byline: string, title: string }>,
	playbill: {
		close: 'Close',
		heading: 'Tonight’s programme',
		nowOn: 'On stage',
		own: 'Open your own MIDI',
		ownHint: 'Any .mid file; it never leaves your device',
	},
	problems: {
		empty: 'That MIDI file has no notes to play.',
		notMidi: 'That isn’t a MIDI file. Try a .mid or .midi.',
		tooLarge: 'That file is over 8 MB, too large for a MIDI file.',
		unavailable: 'That piece didn’t download. Check your connection and try again.',
		unreadable: 'That file couldn’t be read as MIDI.',
	} satisfies Record<SongProblem, string>,
	style: 'Stage style',
	styles: {
		blocking: { hint: 'Drag a performer forward to bring her up', name: 'Blocking' },
		lanes: { hint: 'Each part’s notes on a line of its own', name: 'Lanes' },
		musicbox: { hint: 'The song on a punched paper roll', name: 'Music box' },
		paper: { hint: 'Paper cut-outs on a toy theatre', name: 'Paper theatre' },
		poster: { hint: 'The song as a printed poster', name: 'Poster' },
		premiere: { hint: 'Entrances, close-ups, and credits', name: 'Premiere' },
		spotlight: { hint: 'Lamps follow whoever is playing', name: 'Spotlight' },
		tiles: { hint: 'Whoever plays takes up the room', name: 'Collage' },
	} satisfies Record<StyleId, { hint: string, name: string }>,
	tagline: 'a pocket MIDI theatre',
	transport: {
		loading: (percent: number) => `Loading instruments, ${percent}%`,
		pause: 'Pause',
		play: 'Play',
		replay: 'Play again',
		seek: 'Seek',
	},
}

export type Messages = typeof en

const zh: Messages = {
	act: {
		ended: '谢幕',
		loading: '调音中',
		paused: '中场休息',
		playing: '正在上演',
		ready: '即将开演',
	},
	cast: '演出阵容',
	castPick: '选一套演员',
	casts: {
		cape: '粉发斗篷',
		hoodie: '银发卫衣',
		mine: '你的角色',
	},
	curtain: {
		another: '换一首',
		bravo: '谢谢聆听',
		drop: '松手，开演',
		encore: '再来一遍',
		failed: '乐器没能送到',
		inPlace: count => (count === 1 ? '独奏者已就位' : `${count} 位乐手已就位`),
		orDrop: '也可以把你的 MIDI 拖进来',
		orPick: '也可以点右上角的「选曲」，换一首听听',
		reload: '刷新试试',
		start: '开演',
		switching: '换场中',
		tuning: '乐手们正在调音',
	},
	dropAnywhere: '把 MIDI 拖到页面任意位置',
	export: {
		again: '再导出一个',
		cancel: '取消',
		close: '关闭',
		done: (megabytes, time) => `${megabytes} MB，用时 ${time}`,
		download: '下载视频',
		format: '画面比例',
		formats: {
			landscape: { for: 'B 站、YouTube', name: '横屏' },
			portrait: { for: '抖音、快手、视频号', name: '竖屏' },
		},
		heading: '导出视频',
		keepOpen: '导出完成前，请别关掉这个页面。',
		local: '全程在你的浏览器里完成，不会上传。',
		open: '导出视频',
		preparing: '乐手们正在调音…',
		problems: {
			failed: '录制时出了点问题。',
			space: '磁盘空间不够放下这个视频。',
			tooLong: '这个浏览器只能导出 5 分钟以内的曲子。',
			unsupported: '这个浏览器做不了 MP4 视频，换个新版的 Chrome、Edge 或 Safari 试试。',
		},
		remaining: time => `还剩约 ${time}`,
		retry: '再试一次',
		size: (time, megabytes) => `视频 ${time}，约 ${megabytes} MB`,
		spotlight: '视频统一用「聚光灯」舞台录制。',
		start: '开始导出',
		vp9: '这个浏览器只能编出 VP9 视频，有些平台可能不收。',
	},
	formats: '.mid · .midi · .kar · .rmi',
	github: 'GitHub 上的源代码',
	instruments: {
		bass: '贝斯',
		brass: '铜管',
		choir: '人声',
		ethnic: '民乐',
		flute: '长笛',
		guitar: '吉他',
		mallet: '木琴',
		organ: '管风琴',
		percussion: '鼓',
		piano: '钢琴',
		reed: '簧管',
		strings: '弦乐',
		synth: '合成器',
	},
	keys: { open: '选曲', play: '播放', skip: '快退快进', space: '空格' },
	language: '语言',
	open: '选一首曲子',
	openShort: '选曲',
	own: {
		add: '做一套自己的角色',
		characterPrompt: '画一个 Q 版动漫角色的全身正面立绘：[描述你的角色，或者参考附上的图片]。约 2.5 头身，大头小身子，粗而干净的深色描边，平涂上色配柔和阴影，表情生动，站姿端正，双手自然垂在身侧，完整不裁切，透明背景。',
		choose: instrument => `给${instrument}放一张图`,
		close: '关闭',
		confirmDelete: '再点一次，全部删除',
		copied: '已复制',
		copy: '复制',
		count: (count, total) => `已放 ${count}/${total} 张`,
		delete: '全部删除',
		edit: '修改你的角色',
		heading: '你的角色',
		instrumentPrompt: '第 1 张图是我的角色，第 2 张图是姿势参考。画第 1 张图里的角色，完全照第 2 张图的姿势、乐器、角度和构图来演奏，画风和比例也和第 2 张图一致。画面里只有角色和乐器，完整不裁切，透明背景。',
		intro: '用 ChatGPT、豆包、即梦这类能看图的 AI 画图工具画出你的角色，再把图放进来。图片只存在这个浏览器里，不会上传；清理浏览器数据时会一起删掉，原图记得自己留一份。',
		problems: {
			empty: '去掉背景后什么都没剩下。',
			storage: '浏览器没能存下这张图，可能是无痕模式或空间不够。',
			unreadable: '这张图读不出来，换成 PNG、JPEG 或 WebP 试试。',
		},
		reference: instrument => `下载${instrument}的参考图`,
		remove: instrument => `去掉${instrument}的图`,
		stage: '让角色上台',
		step1: '画出你的角色',
		step1Hint: '把方括号里的内容换成你的角色，或者附上一张参考图。',
		step2: '让角色演奏每件乐器',
		step2Hint: '每件乐器开一个新对话，发两张图：第 1 张是上一步画好的角色，第 2 张是这件乐器的参考图（在下面对应的格子里下载），再配上这段提示词。',
		step3: '把图放进对应的格子',
		step3Hint: '人声那张也会用作角色头像，空着的乐器由默认角色上台。不是透明背景也没关系，纯色背景会自动去掉。',
		working: '抠图中…',
	},
	pageDescription: '免费在线播放 MIDI 文件：拖入一个 .mid，一支小乐团就在聚光灯下为你演奏，用真实的 SoundFont 发声。文件只在你的浏览器里读取，不会上传。',
	pageTitle: 'Midicon · MIDI 小剧场：在线播放 MIDI 文件',
	performers: count => `${count} 位乐手`,
	pieces: {
		anitrasDance: { byline: '格里格', title: '安妮特拉之舞' },
		aveMaria: { byline: '巴赫 / 古诺', title: '圣母颂' },
		canon: { byline: '帕赫贝尔', title: 'D 大调卡农' },
		diesIrae: { byline: '莫扎特', title: '震怒之日' },
		hallelujah: { byline: '亨德尔', title: '哈利路亚' },
		queenOfTheNight: { byline: '莫扎特', title: '夜后咏叹调' },
		symphony5: { byline: '贝多芬', title: '命运交响曲' },
		theEntertainer: { byline: '乔普林', title: '演艺人' },
	},
	playbill: {
		close: '关闭',
		heading: '今晚的节目单',
		nowOn: '正在台上',
		own: '打开你自己的 MIDI',
		ownHint: '任意 .mid 文件，不会离开你的设备',
	},
	problems: {
		empty: '这个 MIDI 里没有能演奏的音符。',
		notMidi: '这不是 MIDI 文件，试试 .mid 或 .midi。',
		tooLarge: '文件超过 8 MB，对 MIDI 来说太大了。',
		unavailable: '这首曲子没下载下来，检查一下网络再试。',
		unreadable: '这个文件没法当作 MIDI 读取。',
	},
	style: '舞台样式',
	styles: {
		blocking: { hint: '把乐手拖到台前，她就更响', name: '走位' },
		lanes: { hint: '每个声部的音符各走一条线', name: '谱线' },
		musicbox: { hint: '曲子打在一卷纸带上', name: '八音盒' },
		paper: { hint: '纸剪的小人站在玩具剧场里', name: '纸上剧场' },
		poster: { hint: '把曲子印成一张海报', name: '海报' },
		premiere: { hint: '登场、特写和片尾字幕', name: '首映' },
		spotlight: { hint: '灯光跟着正在演奏的人', name: '聚光灯' },
		tiles: { hint: '谁在演奏，谁就占满舞台', name: '拼贴' },
	},
	tagline: 'MIDI 小剧场',
	transport: {
		loading: percent => `正在加载乐器，${percent}%`,
		pause: '暂停',
		play: '播放',
		replay: '重播',
		seek: '进度',
	},
}

export const messages: Record<Lang, Messages> = { en, zh }

const storageKey = 'midicon:lang'

/** `?lang=zh` or `?lang=en` from a link or a search result, else the reader's earlier choice, else their browser's first language. */
export function initialLang(): Lang {
	const asked = new URLSearchParams(location.search).get('lang')
	if (asked === 'en' || asked === 'zh') {
		return asked
	}
	const saved = localStorage.getItem(storageKey)
	if (saved === 'en' || saved === 'zh') {
		return saved
	}
	return (navigator.languages[0] ?? navigator.language).toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

/** The address search engines list for each language; `?lang=zh` is the Chinese page (see the hreflang links in index.html). */
export function canonicalUrl(lang: Lang) {
	return lang === 'zh' ? 'https://midi.xat.sh/?lang=zh' : 'https://midi.xat.sh/'
}

export function applyLang(lang: Lang) {
	localStorage.setItem(storageKey, lang)
	document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
	document.title = messages[lang].pageTitle
	document.querySelector('meta[name="description"]')?.setAttribute('content', messages[lang].pageDescription)
	// Set here rather than in index.html: the one HTML file serves both languages, and each needs its own.
	let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
	if (!canonical) {
		canonical = document.createElement('link')
		canonical.rel = 'canonical'
		document.head.append(canonical)
	}
	canonical.href = canonicalUrl(lang)
	// A `?lang=` link chose the first one; keep the address saying what the page is in.
	const url = new URL(location.href)
	if (url.searchParams.has('lang') && url.searchParams.get('lang') !== lang) {
		url.searchParams.set('lang', lang)
		history.replaceState(null, '', url)
	}
}
