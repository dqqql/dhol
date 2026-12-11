import { useEffect, useEffectEvent, useRef, useState } from 'react'

export function useModalDialog(mapOpen = false) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.open = true
    }
    return () => {
      if (!dialog.open) return
      if (typeof dialog.close === 'function') dialog.close()
      else dialog.open = false
    }
  }, [])

  useEffect(() => {
    if (!mapOpen) return
    const frame = requestAnimationFrame(() => {
      const dialog = dialogRef.current
      if (!dialog || typeof dialog.showModal !== 'function') return
      if (dialog.open) dialog.close()
      dialog.showModal()
    })
    return () => cancelAnimationFrame(frame)
  }, [mapOpen])

  return dialogRef
}

export function useTimedModalDialog(createdAt: string, mapOpen: boolean, onExpire: () => void, durationSec = 20) {
  const dialogRef = useModalDialog(mapOpen)
  const expire = useEffectEvent(onExpire)
  const expiredDeadline = useRef<number | null>(null)
  const [remaining, setRemaining] = useState(durationSec)

  useEffect(() => {
    const deadline = Date.parse(createdAt) + durationSec * 1000
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setRemaining(seconds)
      if (seconds === 0 && expiredDeadline.current !== deadline) {
        expiredDeadline.current = deadline
        expire()
      }
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [createdAt, durationSec])

  return { dialogRef, remaining }
}
