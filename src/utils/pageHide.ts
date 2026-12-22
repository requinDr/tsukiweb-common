import Timer from "./timer";

const IS_SAFARI_16 = ()=>
    typeof safari === 'object' &&
    safari.pushNotification &&
    !CSS.supports("contain-intrinsic-size", "100px") // added in iOS 17.0


const forSafari = (IS_SAFARI_16() ? (()=>{
    // use timer to periodically check for document visibility (every 200ms)

    const listeners: ((this: Document, evt: Event)=>void)[] = []    
    let lastState = document.hidden
    const callback = ()=> {
        const hidden = document.hidden
        if (hidden != lastState) {
            lastState = hidden
            const event = new Event("visibilitychange")
            listeners.forEach(f=>f.call(document, event))
            if (hidden)
                timer.stop()
            else
                timer.start()
        }
        if (hidden)
            requestAnimationFrame(callback)
    }
    const timer = new Timer(200, callback, true)
    const add = (f: (this: Document, evt: Event)=>void)=> {
        if (listeners.length == 0) {
            if (document.hidden)
                requestAnimationFrame(callback)
            else
                timer.start()
        }
        listeners.push(f)
    }
    const remove = (f: (this: Document, evt: Event)=>void)=> {
        const i = listeners.indexOf(f)
        if (i < 0)
            return
        listeners.splice(i, 1)
        if (listeners.length == 0)
            timer.stop()
    }
    return { listeners, add, remove }
})() : undefined)

export function addOnPageVisibilityChange(callback: (this: Document, evt: Event)=>void) {
    
    if (forSafari)
        forSafari.add(callback)
    else
        document.addEventListener("visibilitychange", callback)
}

export function removeOnPageVisibilityChange(callback: (this: Document, evt: Event)=>void) {
    
    if (forSafari)
        forSafari.remove(callback)
    else
        document.removeEventListener("visibilitychange", callback)
}