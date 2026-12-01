import classNames from "classnames"
import { CSSProperties, PointerEvent, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { MdArrowBackIos, MdArrowForwardIos, MdLock } from "react-icons/md"
import { AudioManager } from "../../audio/AudioManager"
import { useNavBackRef } from "../../hooks"
import { multiRef } from "../../utils/utils"
import Button from "./Button"
import HintsBar from "./HintsBar"
import styles from "../styles/image-viewer.module.scss"

/*
 * Fullscreen image viewer: swipe/arrows/thumbnails navigation,
 * pull across to close, zoom (double tap/click, pinch, ctrl+wheel, +/-).
 *
 * The slides and thumbnails are positioned by the stylesheet from the
 * `--index` and `--count` properties, in a row or in a column. Gestures only
 * set the `--swipe` (along the slides) and `--pull` (across, to close)
 * properties of the track, `--anim`, and the transform of the zoomed image.
 */

export type ViewerSlide = {
	src: string
	thumb: string
	alt?: string
	source?: string
}

type Props = {
	open: boolean
	slides: ViewerSlide[]
	/** slide displayed when the viewer opens */
	index: number
	onClose: VoidFunction
	/** sounds of the back button */
	audio?: AudioManager
}

const SWIPE_THRESHOLD = 30     // px before a drag becomes a swipe or a pull
const PULL_CLOSE_THRESHOLD = 60
const FADE_DURATION = 250      // ms, open/close
const SWIPE_DURATION = 500     // ms, slide change
const ZOOM_DURATION = 500
const MAX_ZOOM_PIXEL_RATIO = 2 // max zoom: 2 image px per css px
const DOUBLE_TAP_DELAY = 400
const KEYBOARD_MOVE = 50       // px, panning a zoomed image with the arrows
const PRELOAD = 3              // slides loaded on each side of the current one

const ARROWS: Record<string, [number, number]> = {
	ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}

const duration = (ms: number) =>
	ms && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms

function scaleZoom(value: number, delta: number, factor = 100, clamp = 2) {
	return value * Math.min(1 + Math.abs(delta / factor), clamp) ** Math.sign(delta)
}

const ImageViewer = (props: Props) => {
	const {open} = props
	const [mounted, setMounted] = useState(open)

	useEffect(() => {
		if (open) {
			setMounted(true)
		} else {
			const timeout = setTimeout(() => setMounted(false), duration(FADE_DURATION))
			return () => clearTimeout(timeout)
		}
	}, [open])

	return mounted && createPortal(<Viewer {...props} />, document.body)
}

export default ImageViewer


const Viewer = ({open, slides, index: initialIndex, onClose, audio}: Props) => {
	const [index, setIndex] = useState(initialIndex)

	const rootRef = useRef<HTMLDialogElement>(null)
	const mainRef = useRef<HTMLDivElement>(null)
	const trackRef = useRef<HTMLDivElement>(null)
	const navBackRef = useNavBackRef(onClose)

	const zoom = useRef({z: 1, x: 0, y: 0, animating: false})
	const gesture = useRef({
		pointers: new Map<number, {x: number, y: number, startX: number, startY: number}>(),
		type: "none" as "none" | "swipe" | "pull",
		vertical: false,
		start: 0,
		offset: 0,
		pinchDistance: 0,
		lastDown: 0,
		anim: "",
	}).current

	useLayoutEffect(() => {
		const dialog = rootRef.current!
		dialog.showModal()
		dialog.focus({preventScroll: true})
		return () => dialog.close()
	}, [])

	//#region DOM updates ----------------------------------------------------
	/** drag offset of the slides, reached with a transition of `ms` */
	const setTrack = (swipe = 0, pull = 0, ms = 0, easing = "ease") => {
		const style = trackRef.current?.style
		style?.setProperty("--swipe", `${Math.round(swipe)}px`)
		style?.setProperty("--pull", `${Math.round(pull)}px`)
		style?.setProperty("--pull-opacity", `${1 - Math.min(Math.abs(pull) / PULL_CLOSE_THRESHOLD, 1) / 2}`)
		const anim = `${duration(ms)}ms ${easing}`
		if (anim != gesture.anim)
			rootRef.current?.style.setProperty("--anim", gesture.anim = anim)
	}

	const currentImage = () =>
		trackRef.current?.children[index]?.querySelector("img") ?? null

	const applyZoom = (animate: boolean) => {
		const img = currentImage()
		if (!img) return
		const {z, x, y} = zoom.current
		img.style.transition = animate
			? `transform ${duration(ZOOM_DURATION)}ms ${zoom.current.animating ? "ease-out" : "ease-in-out"}`
			: "none"
		zoom.current.animating = animate
		img.style.transform = z == 1 && x == 0 && y == 0 ? "" : `scale(${z}) translateX(${x}px) translateY(${y}px)`
	}

	const resetZoom = () => {
		zoom.current = {z: 1, x: 0, y: 0, animating: false}
		applyZoom(false)
	}

	const maxZoom = () => {
		const img = currentImage()
		if (!img?.naturalWidth || !img.offsetWidth) return 1
		return Math.max(img.naturalWidth * MAX_ZOOM_PIXEL_RATIO / img.offsetWidth, 1)
	}

	/** move the zoomed image, keeping it inside the slide */
	const changeOffsets = (dx = 0, dy = 0, targetZoom?: number) => {
		const img = currentImage(), slide = img?.parentElement
		if (!img || !slide) return
		const z = targetZoom ?? zoom.current.z
		const maxX = Math.max((img.offsetWidth * z - slide.clientWidth) / 2 / z, 0)
		const maxY = Math.max((img.offsetHeight * z - slide.clientHeight) / 2 / z, 0)
		const x = zoom.current.x - dx, y = zoom.current.y - dy
		zoom.current.x = Math.min(Math.abs(x), maxX) * Math.sign(x)
		zoom.current.y = Math.min(Math.abs(y), maxY) * Math.sign(y)
	}

	const pan = (dx: number, dy: number) => {
		changeOffsets(dx, dy)
		applyZoom(false)
	}

	/** `cx`,`cy`: zoom center, relative to the center of the viewer */
	const changeZoom = (target: number, rapid: boolean, cx = 0, cy = 0) => {
		const max = maxZoom()
		const z = target + 0.01 < max ? Math.max(target, 1) : max
		const current = zoom.current.z
		changeOffsets(cx * (1 / current - 1 / z), cy * (1 / current - 1 / z), z)
		zoom.current.z = z
		if (z == 1) { zoom.current.x = 0; zoom.current.y = 0 }
		applyZoom(!rapid)
	}

	const centerCoords = (clientX: number, clientY: number) => {
		const rect = mainRef.current!.getBoundingClientRect()
		return [clientX - rect.left - rect.width / 2, clientY - rect.top - rect.height / 2] as const
	}

	const navigate = (target: number, ms = SWIPE_DURATION, easing = "ease-in-out") => {
		const i = Math.min(Math.max(target, 0), slides.length - 1)
		if (i != index) resetZoom()
		setTrack(0, 0, i == index ? ms / 2 : ms, easing)
		setIndex(i)
	}
	//#endregion

	//#region pointer gestures -----------------------------------------------
	const pinch = () => {
		const [a, b] = [...gesture.pointers.values()]
		return {distance: Math.hypot(a.x - b.x, a.y - b.y), center: centerCoords((a.x + b.x) / 2, (a.y + b.y) / 2)}
	}

	const endGesture = (cancelled: boolean) => {
		const {type, offset} = gesture
		const elapsed = performance.now() - gesture.start
		const width = gesture.vertical ? mainRef.current!.clientHeight : mainRef.current!.clientWidth
		gesture.type = "none"
		gesture.offset = 0
		if (type == "swipe") {
			if (!cancelled && (Math.abs(offset) > 0.3 * width || (Math.abs(offset) > 5 && elapsed < SWIPE_DURATION))) {
				// finish the movement at the speed of the swipe
				const expected = SWIPE_DURATION / width * Math.abs(offset)
				const remaining = elapsed < expected
					? SWIPE_DURATION / expected * Math.max(elapsed, expected / 5)
					: SWIPE_DURATION / width * (width - Math.abs(offset))
				navigate(index + (offset > 0 ? -1 : 1), remaining, "ease-out")
			} else {
				setTrack(0, 0, SWIPE_DURATION / 2, "ease-out")
			}
		} else if (type == "pull") {
			if (!cancelled && Math.abs(offset) > PULL_CLOSE_THRESHOLD)
				onClose()
			else
				setTrack(0, 0, FADE_DURATION * 2)
		}
	}

	const onPointerDown = (e: PointerEvent) => {
		if (e.pointerType == "mouse" && e.button != 0) return
		const {pointers} = gesture
		if (pointers.size == 0 && e.timeStamp - gesture.lastDown < DOUBLE_TAP_DELAY && currentImage()?.contains(e.target as Node)) {
			gesture.lastDown = 0
			const z = zoom.current.z, max = maxZoom()
			return changeZoom(z != max ? z * Math.max(max ** (1 / 2), 2) : 1, false, ...centerCoords(e.clientX, e.clientY))
		}
		gesture.lastDown = e.timeStamp
		e.currentTarget.setPointerCapture(e.pointerId)
		if (pointers.size == 0)
			gesture.vertical = getComputedStyle(trackRef.current!).flexDirection == "column"
		pointers.set(e.pointerId, {x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY})
		if (pointers.size == 2) {
			endGesture(true)
			gesture.pinchDistance = pinch().distance
		}
	}

	const onPointerMove = (e: PointerEvent) => {
		const pointer = gesture.pointers.get(e.pointerId)
		if (!pointer) return
		const z = zoom.current.z
		const moveX = e.clientX - pointer.x, moveY = e.clientY - pointer.y
		pointer.x = e.clientX; pointer.y = e.clientY
		const dx = e.clientX - pointer.startX, dy = e.clientY - pointer.startY
		if (Math.hypot(dx, dy) > SWIPE_THRESHOLD)
			gesture.lastDown = 0
		if (gesture.pointers.size == 2) {
			const {distance, center} = pinch()
			changeZoom(scaleZoom(z, distance - gesture.pinchDistance), true, ...center)
			gesture.pinchDistance = distance
			return
		}
		if (z > 1)
			return pan(-moveX / z, -moveY / z)

		const [along, across] = gesture.vertical ? [dy, dx] : [dx, dy]
		if (gesture.type == "swipe") {
			gesture.offset = along
			setTrack(along)
		} else if (gesture.type == "pull") {
			gesture.offset = across
			setTrack(0, across)
		} else {
			const swipe = Math.abs(along) > Math.abs(across) && Math.abs(along) > SWIPE_THRESHOLD
				&& index != (along > 0 ? 0 : slides.length - 1)
			const pull = Math.abs(across) > Math.abs(along) && Math.abs(across) > SWIPE_THRESHOLD
			if (swipe || pull) {
				gesture.type = swipe ? "swipe" : "pull"
				gesture.start = performance.now()
				pointer.startX = e.clientX; pointer.startY = e.clientY
			}
		}
	}

	const onPointerUp = (e: PointerEvent) => {
		const {pointers} = gesture
		if (!pointers.has(e.pointerId)) return
		if (pointers.size == 1) endGesture(e.type == "pointercancel")
		pointers.delete(e.pointerId)
	}
	//#endregion

	//#region wheel, keyboard, resize ----------------------------------------
	const onWheel = useEffectEvent((e: WheelEvent) => {
		if (e.ctrlKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { // trackpad pinch or ctrl+wheel
			e.preventDefault()
			changeZoom(scaleZoom(zoom.current.z, -e.deltaY), true, ...centerCoords(e.clientX, e.clientY))
		} else if (zoom.current.z > 1) {
			e.preventDefault()
			pan(e.deltaX, e.deltaY)
		}
	})

	const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
		const meta = e.ctrlKey || e.metaKey
		const [x, y] = ARROWS[e.key] ?? [0, 0]
		if (e.key in ARROWS && zoom.current.z > 1)
			pan(x * KEYBOARD_MOVE, y * KEYBOARD_MOVE)
		else if (x != 0)
			navigate(index + x)
		else if (e.key == "+" || (meta && e.key == "="))
			changeZoom(zoom.current.z * 2, false)
		else if (e.key == "-" || (meta && e.key == "_"))
			changeZoom(zoom.current.z / 2, false)
		else if (meta && e.key == "0")
			changeZoom(1, false)
		else
			return
		e.preventDefault()
		e.stopImmediatePropagation()
	})

	const onResize = useEffectEvent(() => {
		if (zoom.current.z > 1)
			changeZoom(Math.min(zoom.current.z, maxZoom()), true)
	})

	useEffect(() => {
		const controller = new AbortController()
		const {signal} = controller
		mainRef.current!.addEventListener("wheel", e => onWheel(e), {passive: false, signal})
		// capture on window: before the global arrow navigation (on document)
		window.addEventListener("keydown", e => onKeyDown(e), {capture: true, signal})
		const observer = new ResizeObserver(() => onResize())
		observer.observe(rootRef.current!)
		return () => {
			controller.abort()
			observer.disconnect()
		}
	}, [])
	//#endregion

	return (
		<dialog
			className={classNames(styles.viewer, "image-viewer", {[styles.closing]: !open})}
			style={{"--index": index, "--count": slides.length} as CSSProperties}
			ref={multiRef(rootRef, navBackRef)}
			onCancel={e => { e.preventDefault(); onClose() }}
			tabIndex={-1}
			nav-root={1}
		>
			<div className={styles.main} ref={mainRef}
				onPointerDown={onPointerDown} onPointerMove={onPointerMove}
				onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
			>
				<div className={styles.track} ref={trackRef}>
					{slides.map((slide, i) =>
						<div key={i} className={styles.slide}>
							{Math.abs(i - index) <= PRELOAD && <ViewerImage src={slide.src} alt={slide.alt} />}
							{slide.source && <div className={styles.header}>{slide.source}</div>}
						</div>
					)}
				</div>
			</div>

			{slides.length > 1 &&
				<div className={styles.thumbnails}>
					<div className={styles.thumbnailsTrack}>
						{slides.map((slide, i) =>
							<button key={i}
								className={classNames(styles.thumbnail, {[styles.active]: i == index})}
								onClick={() => navigate(i)}
								tabIndex={-1}
							>
								<ViewerImage src={slide.src && slide.thumb} lazy />
							</button>
						)}
					</div>
					<div className={styles.vignette} />
					<Button onClick={() => navigate(index - 1)} className={classNames(styles.nav, styles.prev)}>
						<MdArrowBackIos />
					</Button>
					<Button onClick={() => navigate(index + 1)} className={classNames(styles.nav, styles.next)}>
						<MdArrowForwardIos />
					</Button>
				</div>
			}

			<HintsBar className={styles.footer} audio={audio} onBack={onClose} />
		</dialog>
	)
}


/** Image with a loading indicator, and the lock icon if it can't be loaded */
const ViewerImage = ({src, alt = "", lazy}: {src: string, alt?: string, lazy?: boolean}) => {
	const [state, setState] = useState<"loading" | "loaded" | "error">("loading")
	if (!src || state == "error")
		return <div><MdLock size={24} /></div>
	return <>
		<img
			src={src}
			alt={alt}
			className={classNames({[styles.loading]: state == "loading"})}
			draggable={false}
			decoding="async"
			loading={lazy ? "lazy" : undefined}
			onLoad={() => setState("loaded")}
			onError={() => setState("error")}
		/>
		{state == "loading" && <LoadingIcon />}
	</>
}

const LoadingIcon = () =>
	<svg className={styles.loadingIcon} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
		{Array.from({length: 8}, (_, i) =>
			<line key={i} x1="12" y1="6.5" x2="12" y2="1.8"
				strokeLinecap="round" strokeWidth="2.6" stroke="currentColor"
				strokeOpacity={(i + 1) / 8} transform={`rotate(${45 * i}, 12, 12)`} />
		)}
	</svg>
