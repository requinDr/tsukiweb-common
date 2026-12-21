export default class Timer {
	private time: number
	private timestamp: number
	private callback: ()=> void
	private timeout: NodeJS.Timeout | 0 // setTimeout ref. underlying type is number
	private loop: boolean

	constructor(time_ms: number, callback: ()=> void, loop=false) {
		this.time = time_ms
		this.timeout = 0
		this.timestamp = 0
		this.loop = loop
		this.callback = callback
	}

	get delay() {
		return this.time
	}
	set delay(value: number) {
		this.time = value
		if (this.started) {
			this.pause()
			this.start()
		}
	}

	get started() {
		return this.timeout != 0
	}

	start() {
		this.timestamp = Date.now()
		if (this.loop) {
			if (this.timeout) clearInterval(this.timeout)
			this.timeout = setInterval(this.callback, this.time)
		} else {
			if (this.timeout) clearTimeout(this.timeout)
			this.timeout = setTimeout(this.callback, this.time)
		}
	}

	stop() {
		if (this.timeout) {
			if (this.loop)
				clearInterval(this.timeout as NodeJS.Timeout)
			else
				clearTimeout(this.timeout as NodeJS.Timeout)
			this.timeout = 0
		}
	}

	pause() {
		if (this.timeout) {
			if (this.loop) {
				clearInterval(this.timeout as NodeJS.Timeout)
			} else {
				clearTimeout(this.timeout as NodeJS.Timeout)
				const elapsed_time = Date.now() - (this.timestamp as number)
				this.time -= elapsed_time
			}
			//does not set timeout = 0: allow skip() to work when timer is paused
		}
	}

	skip() {
		if (this.timeout) {
			if (!this.loop) {
				clearTimeout(this.timeout as NodeJS.Timeout)
				this.timeout = 0
			}
			queueMicrotask(this.callback) // calls callback as soon as the processor is free
		}
	}
}

export function asyncDelay(ms: number) : Promise<void> {
	return new Promise((resolve)=> setTimeout(resolve, ms))
}