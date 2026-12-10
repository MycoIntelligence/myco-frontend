/** Give the top-level SmoothCursor pointer coordinates from a local embedded section. */
export function connectSmoothCursor(frame: HTMLIFrameElement, doc: Document) {
  const host = frame.ownerDocument.defaultView!
  const root = doc.documentElement
  const hostRoot = frame.ownerDocument.documentElement

  function syncCursor() {
    const active =
      hostRoot.hasAttribute('data-myco-cursor-active') ||
      frame.ownerDocument.body.style.cursor === 'none'
    root.toggleAttribute('data-smooth-cursor', active)
  }

  function forwardMove(event: PointerEvent) {
    if (event.pointerType === 'touch') return
    syncCursor()
    const bounds = frame.getBoundingClientRect()
    host.dispatchEvent(new PointerEvent('pointermove', {
      clientX: bounds.left + event.clientX,
      clientY: bounds.top + event.clientY,
      pointerType: event.pointerType,
      isPrimary: event.isPrimary,
    }))
  }

  function forwardDown(event: PointerEvent) {
    if (event.pointerType === 'touch') return
    const bounds = frame.getBoundingClientRect()
    host.dispatchEvent(new PointerEvent('pointerdown', {
      clientX: bounds.left + event.clientX,
      clientY: bounds.top + event.clientY,
      pointerType: event.pointerType,
      isPrimary: event.isPrimary,
    }))
  }

  function forwardUp(event: PointerEvent) {
    if (event.pointerType === 'touch') return
    const bounds = frame.getBoundingClientRect()
    host.dispatchEvent(new PointerEvent('pointerup', {
      clientX: bounds.left + event.clientX,
      clientY: bounds.top + event.clientY,
      pointerType: event.pointerType,
      isPrimary: event.isPrimary,
    }))
  }

  const preference = new MutationObserver(syncCursor)
  preference.observe(hostRoot, {attributes:true,attributeFilter:['data-myco-cursor-active']})
  syncCursor()
  doc.addEventListener('pointermove',forwardMove,{passive:true})
  doc.addEventListener('pointerdown',forwardDown,{passive:true})
  doc.addEventListener('pointerup',forwardUp,{passive:true})
  return () => {
    preference.disconnect()
    doc.removeEventListener('pointermove',forwardMove)
    doc.removeEventListener('pointerdown',forwardDown)
    doc.removeEventListener('pointerup',forwardUp)
    root.removeAttribute('data-smooth-cursor')
  }
}
