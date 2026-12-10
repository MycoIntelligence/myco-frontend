"use client"

import { useEffect, useRef, useState, type FC } from "react"
import { motion, useSpring } from "motion/react"

interface Position {
  x: number
  y: number
}

export interface SmoothCursorProps {
  cursor?: React.ReactNode
  springConfig?: {
    damping: number
    stiffness: number
    mass: number
    restDelta: number
  }
}

const DESKTOP_POINTER_QUERY = "(any-hover: hover) and (any-pointer: fine)"

function isTrackablePointer(pointerType?: string) {
  return pointerType !== "touch"
}

/** Crisp pointer arrow whose sharp tip aligns pixel-for-pixel at (2, 2) -> click hotspot. */
const DefaultCursorSVG: FC = () => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={26}
      height={28}
      viewBox="0 0 26 28"
      fill="none"
      style={{ display: "block", overflow: "visible" }}
    >
      <defs>
        <filter id="myco-cursor-shadow" x="-30%" y="-30%" width="170%" height="170%">
          <feDropShadow dx="0" dy="1.5" stdDeviation="1.8" floodColor="#091525" floodOpacity="0.34" />
        </filter>
      </defs>
      <g filter="url(#myco-cursor-shadow)">
        <path
          d="M2.5 2.5L9.4 23.2L12.6 14.8L21.2 12.1L2.5 2.5Z"
          fill="#f5faff"
          stroke="#18426a"
          strokeWidth={1.75}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </g>
    </svg>
  )
}

export function SmoothCursor({
  cursor = <DefaultCursorSVG />,
  springConfig = {
    damping: 72,
    stiffness: 2400,
    mass: 0.18,
    restDelta: 0.01,
  },
}: SmoothCursorProps) {
  const lastMousePos = useRef<Position>({ x: 0, y: 0 })
  const latestPos = useRef<Position | null>(null)
  const lastUpdateTime = useRef(0)
  const isVisibleRef = useRef(false)
  const [isEnabled, setIsEnabled] = useState(false)
  const [isVisible, setIsVisible] = useState(false)

  const cursorX = useSpring(0, springConfig)
  const cursorY = useSpring(0, springConfig)
  const rotation = useSpring(0, {
    damping: 32,
    stiffness: 600,
    mass: 0.25,
    restDelta: 0.05,
  })
  const scale = useSpring(1, {
    stiffness: 900,
    damping: 38,
    mass: 0.15,
  })

  useEffect(() => {
    lastUpdateTime.current = performance.now()
  }, [])

  useEffect(() => {
    const mediaQuery = window.matchMedia(DESKTOP_POINTER_QUERY)

    const updateEnabled = () => {
      const nextIsEnabled = mediaQuery.matches
      setIsEnabled(nextIsEnabled)

      if (!nextIsEnabled) {
        isVisibleRef.current = false
        setIsVisible(false)
      }
    }

    updateEnabled()
    mediaQuery.addEventListener("change", updateEnabled)

    return () => {
      mediaQuery.removeEventListener("change", updateEnabled)
    }
  }, [])

  useEffect(() => {
    const root = document.documentElement
    const active = isEnabled && isVisible
    root.toggleAttribute("data-myco-cursor-active", active)
    document.body.style.cursor = active ? "none" : ""

    return () => {
      root.removeAttribute("data-myco-cursor-active")
      document.body.style.cursor = ""
    }
  }, [isEnabled, isVisible])

  useEffect(() => {
    if (!isEnabled) {
      return
    }

    let rafId = 0
    let settleTimeout: ReturnType<typeof setTimeout> | null = null

    const showAt = (pos: Position) => {
      const wasVisible = isVisibleRef.current
      if (!wasVisible) {
        isVisibleRef.current = true
        setIsVisible(true)
        cursorX.jump(pos.x)
        cursorY.jump(pos.y)
        lastMousePos.current = pos
        lastUpdateTime.current = performance.now()
        return
      }

      const now = performance.now()
      const dt = Math.max(now - lastUpdateTime.current, 1)
      const vx = (pos.x - lastMousePos.current.x) / dt
      lastUpdateTime.current = now
      lastMousePos.current = pos

      cursorX.set(pos.x)
      cursorY.set(pos.y)

      // Subtle tilt around the exact arrow tip (hotspot stays locked at pointer coords)
      const lean = Math.max(-7, Math.min(7, vx * 4.5))
      rotation.set(lean)

      if (settleTimeout !== null) {
        clearTimeout(settleTimeout)
      }
      settleTimeout = setTimeout(() => {
        rotation.set(0)
      }, 90)
    }

    const flushLatest = () => {
      rafId = 0
      if (latestPos.current) {
        showAt(latestPos.current)
      }
    }

    const scheduleMove = (clientX: number, clientY: number, pointerType?: string) => {
      if (!isTrackablePointer(pointerType)) {
        return
      }
      latestPos.current = { x: clientX, y: clientY }
      if (!isVisibleRef.current) {
        showAt(latestPos.current)
        return
      }
      if (!rafId) {
        rafId = requestAnimationFrame(flushLatest)
      }
    }

    const handlePointerMove = (e: PointerEvent) => {
      scheduleMove(e.clientX, e.clientY, e.pointerType)
    }

    const handleMouseMove = (e: MouseEvent) => {
      scheduleMove(e.clientX, e.clientY, "mouse")
    }

    const handlePointerDown = (e: PointerEvent) => {
      if (!isTrackablePointer(e.pointerType)) return
      const pos = { x: e.clientX, y: e.clientY }
      latestPos.current = pos
      cursorX.jump(pos.x)
      cursorY.jump(pos.y)
      if (!isVisibleRef.current) {
        isVisibleRef.current = true
        setIsVisible(true)
      }
      rotation.set(0)
      scale.set(0.88)
    }

    const handlePointerUp = (e: PointerEvent) => {
      if (!isTrackablePointer(e.pointerType)) return
      scale.set(1)
    }

    const hideCursor = () => {
      latestPos.current = null
      isVisibleRef.current = false
      setIsVisible(false)
      scale.set(1)
      rotation.set(0)
    }

    window.addEventListener("pointermove", handlePointerMove, { passive: true })
    window.addEventListener("mousemove", handleMouseMove, { passive: true })
    window.addEventListener("pointerdown", handlePointerDown, { passive: true })
    window.addEventListener("pointerup", handlePointerUp, { passive: true })
    document.addEventListener("mouseleave", hideCursor)
    window.addEventListener("blur", hideCursor)

    return () => {
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("pointerdown", handlePointerDown)
      window.removeEventListener("pointerup", handlePointerUp)
      document.removeEventListener("mouseleave", hideCursor)
      window.removeEventListener("blur", hideCursor)
      if (rafId) cancelAnimationFrame(rafId)
      if (settleTimeout !== null) clearTimeout(settleTimeout)
    }
  }, [cursorX, cursorY, rotation, scale, isEnabled])

  if (!isEnabled) {
    return null
  }

  return (
    <motion.div
      data-myco-smooth-cursor
      aria-hidden="true"
      style={{
        position: "fixed",
        left: cursorX,
        top: cursorY,
        translateX: "-2.5px",
        translateY: "-2.5px",
        transformOrigin: "2.5px 2.5px",
        rotate: rotation,
        scale: scale,
        zIndex: 2147483647,
        pointerEvents: "none",
        willChange: "transform",
        opacity: isVisible ? 1 : 0,
      }}
      initial={false}
      animate={{ opacity: isVisible ? 1 : 0 }}
      transition={{
        duration: 0.1,
      }}
    >
      {cursor}
    </motion.div>
  )
}
