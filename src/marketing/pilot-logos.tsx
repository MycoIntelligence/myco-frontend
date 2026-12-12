import {useEffect, useState} from 'react'
import {AnimatePresence, motion, useReducedMotion} from 'motion/react'

const rotatingLogos = [
  {file:'smile', width:38, height:37},
  {file:'inure-ai', width:100, height:22},
  {file:'cred', width:35, height:44},
  {file:'spacex', width:126, height:16},
  {file:'google', width:98, height:33},
  {file:'exl', width:74, height:28},
  {file:'spinny', width:106, height:36},
]

const pinnedLogos = [
  {file:'vorfluc', width:116, height:61, invertDark:false},
  {file:'autmun', width:114, height:33, invertDark:true},
]

const VISIBLE_SLOTS = 7

export function PilotLogos() {
  const [step, setStep] = useState(0)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    if (reduceMotion) return
    const timer = window.setInterval(() => setStep(current => current + 1), 3600)
    return () => window.clearInterval(timer)
  }, [reduceMotion])

  const rotOffset = (step * 2) % rotatingLogos.length
  const pickedRotating = Array.from({length: VISIBLE_SLOTS - pinnedLogos.length}, (_, i) =>
    rotatingLogos[(rotOffset + i) % rotatingLogos.length]
  )

  const vorflucSlot = (1 + step) % VISIBLE_SLOTS
  const autmunSlot = (4 + step) % VISIBLE_SLOTS
  const ordered: Array<{file:string; width:number; height:number; invertDark?:boolean}> = new Array(VISIBLE_SLOTS)
  ordered[vorflucSlot] = pinnedLogos[0]
  ordered[autmunSlot] = pinnedLogos[1]
  let rotIdx = 0
  for (let i = 0; i < VISIBLE_SLOTS; i++) {
    if (!ordered[i]) ordered[i] = pickedRotating[rotIdx++]
  }

  return <section id="pilot-logos" className="pilot-logos" aria-labelledby="pilot-logos-title">
    <h2 id="pilot-logos-title">Trusted by engineers at</h2>
    <span className="sr">Vorflux, Autumn, Inure AI, CRED, SpaceX, Google, EXL, Spinny, and the company represented by the smile mark.</span>
    <div className="pilot-logo-grid" aria-hidden="true">
      {ordered.map(({file,width,height,invertDark},index) => <div className="pilot-logo-cell" key={index}>
        <AnimatePresence initial={false}>
          <motion.img
            key={file}
            src={'/logos/'+file+'.png'}
            alt=""
            width={width}
            height={height}
            decoding="async"
            data-invert-dark={invertDark ? 'true' : undefined}
            style={{width, height:'auto'}}
            initial={{opacity:0, y:4}}
            animate={{opacity:.62, y:0}}
            exit={{opacity:0, y:-4}}
            transition={{duration:.38, delay:index*.035, ease:'easeInOut'}}
          />
        </AnimatePresence>
      </div>)}
    </div>
  </section>
}
