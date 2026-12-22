import { useEffect } from "react"
import { addOnPageVisibilityChange, removeOnPageVisibilityChange } from "../utils/pageHide";

/**
 * Activates a screen wake lock while `active` is true.
 * Automatically re-acquires the lock after the page becomes visible again.
 */
export function useWakeLock(active: boolean): void {

	useEffect(() => {
		if (!active || !navigator.wakeLock) return

		let isCancelled = false
		let isRequesting = false
		let sentinel: WakeLockSentinel | null = null

		const acquire = async () => {
			if (sentinel || isRequesting || document.hidden) {
				return
			}
			isRequesting = true

			try {
				sentinel = await navigator.wakeLock.request('screen')
				if (isCancelled) {
					sentinel.release()
					sentinel = null
					return
				}
				sentinel.addEventListener("release", () => {
					sentinel = null
				})
			} catch {
				// Failed acquisition (e.g. low battery policy, document not active)
			} finally {
				isRequesting = false
			}
		}

		const onVisibilityChange = () => {
			if (!document.hidden) {
				acquire()
			}
		}

		acquire()
		addOnPageVisibilityChange(onVisibilityChange)

		return () => {
			isCancelled = true
			removeOnPageVisibilityChange(onVisibilityChange)
			
			if (sentinel) {
				sentinel.release()
				sentinel = null
			}
		}
	}, [active])
}
