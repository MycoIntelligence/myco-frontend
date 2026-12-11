'use client'

import {useEffect, useState} from 'react'

export function RotatingHeadline({variants}: {variants: readonly string[]}) {
  const [index, setIndex] = useState(0)

  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)')
    let timer: ReturnType<typeof setInterval> | undefined
    function update() {
      clearInterval(timer)
      if (!preference.matches && variants.length > 1) {
        timer = setInterval(() => setIndex((i) => (i + 1) % variants.length), 2480)
      }
    }
    update()
    preference.addEventListener('change', update)
    return () => {
      clearInterval(timer)
      preference.removeEventListener('change', update)
    }
  }, [variants])

  return (
    <span className="rotate" aria-hidden="true">
      <span key={index}>{variants[index]}</span>
    </span>
  )
}
