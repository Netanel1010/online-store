import { useEffect, useId, useRef } from 'react'
import { assetUrl } from '@/lib/assets'
import type { ChatTheme } from './useChatTheme'

const SIDES = [-1, 1]
/** Where the eyes look without a pointer: from the corner of the screen towards the page. */
const REST = { x: -0.6, y: 0.4 }
const limit = (value: number) => Math.max(-1, Math.min(1, value))

/** The eyes look at the pointer and blink now and then, unless less motion is asked for. */
function useLivingEyes() {
  const svgRef = useRef<SVGSVGElement>(null)
  const eyesRef = useRef<SVGGElement>(null)
  const irisesRef = useRef<SVGGElement>(null)
  const lidsRef = useRef<SVGGElement>(null)

  useEffect(() => {
    const look = (x: number, y: number) => {
      if (eyesRef.current) eyesRef.current.style.transform = `translate(${x * 13}px, ${-y * 15}px)`
      if (irisesRef.current)
        irisesRef.current.style.transform = `translate(${x * 30}px, ${-y * 33}px)`
    }
    look(REST.x, REST.y)
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

    let frame = 0
    const onMove = (event: PointerEvent) => {
      // A finger is there to scroll, and is gone a moment later.
      if (event.pointerType === 'touch') return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const box = svgRef.current?.getBoundingClientRect()
        if (!box?.width) return
        look(
          limit((event.clientX - box.left - box.width / 2) / 340),
          limit((box.top + box.height / 2 - event.clientY) / 300),
        )
      })
    }
    const onLeave = () => {
      cancelAnimationFrame(frame)
      look(REST.x, REST.y)
    }

    let timer = 0
    const blinkLater = () => {
      timer = window.setTimeout(
        () => {
          lidsRef.current?.animate?.(
            { transform: ['scaleY(1)', 'scaleY(0.04)', 'scaleY(1)'] },
            { duration: 190, easing: 'ease-in-out' },
          )
          blinkLater()
        },
        2500 + Math.random() * 4000,
      )
    }
    blinkLater()

    const page = document.documentElement
    window.addEventListener('pointermove', onMove)
    page.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      window.removeEventListener('pointermove', onMove)
      page.removeEventListener('pointerleave', onLeave)
    }
  }, [])

  return { svgRef, eyesRef, irisesRef, lidsRef }
}

/**
 * The assistant without the 3D library: a picture of the figure, with eyes drawn over its round
 * screen. It is the button in the corner, and the figure in the window until the 3D one is drawn. A
 * light case goes with the dark window and a dark one with the light window.
 */
export function AssistantPicture({ theme, className }: { theme: ChatTheme; className: string }) {
  const id = useId()
  const { svgRef, eyesRef, irisesRef, lidsRef } = useLivingEyes()
  return (
    <span aria-hidden="true" className={`block ${className}`}>
      <img
        src={assetUrl(`images/chat/assistant-${theme}.webp`)}
        alt=""
        width={328}
        height={328}
        className="size-full"
      />
      <svg ref={svgRef} viewBox="0 0 328 328" className="absolute inset-0 size-full">
        <defs>
          <radialGradient id={`${id}white`} cy="0.4" r="0.55">
            <stop offset="0" stopColor="#fff" />
            <stop offset="0.7" stopColor="#e9f1ff" />
            <stop offset="1" stopColor="#93a9cf" />
          </radialGradient>
          <radialGradient id={`${id}iris`} fy="0.67">
            <stop offset="0" stopColor="#7fd0ff" />
            <stop offset="0.55" stopColor="#2b6bff" />
            <stop offset="0.88" stopColor="#1436a8" />
            <stop offset="1" stopColor="#081644" />
          </radialGradient>
          <clipPath id={`${id}eyes`}>
            {SIDES.map((side) => (
              <ellipse key={side} cx={side * 88} rx="71" ry="92" />
            ))}
          </clipPath>
        </defs>
        {/* The middle and the tilt of the screen, as measured in the picture. */}
        <g transform="matrix(0.2744 0.0156 0.0064 0.2928 144 130.3)">
          <g ref={eyesRef} className="transition-transform duration-100 ease-out">
            <g ref={lidsRef}>
              {SIDES.map((side) => (
                <ellipse key={side} cx={side * 88} rx="71" ry="92" fill={`url(#${id}white)`} />
              ))}
              <g clipPath={`url(#${id}eyes)`}>
                <g ref={irisesRef} className="transition-transform duration-100 ease-out">
                  {SIDES.map((side) => (
                    <g key={side} transform={`translate(${side * 84.5})`}>
                      <circle r="50" fill={`url(#${id}iris)`} />
                      <circle r="23" fill="#030611" />
                      <circle cx="-16" cy="-18" r="12" fill="#fff" />
                      <circle cx="18" cy="18" r="5.5" fill="#fff" opacity="0.75" />
                    </g>
                  ))}
                </g>
                {SIDES.map((side) => (
                  <ellipse
                    key={side}
                    cx={side * 88}
                    cy="-97"
                    rx="85"
                    ry="46"
                    fill="#081030"
                    opacity="0.3"
                  />
                ))}
              </g>
            </g>
          </g>
        </g>
      </svg>
    </span>
  )
}
