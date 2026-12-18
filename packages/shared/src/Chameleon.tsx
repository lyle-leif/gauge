import { art } from './chameleon-art'
import type { Mood } from './format'

/**
 * The picture changes color with the mood; `look` turns the eye toward a point.
 * `flip` mirrors it to face left (the art faces right).
 */
export function Chameleon({
  mood,
  look = { x: 0, y: 0 },
  flip = false,
  size = 72
}: {
  mood: Mood
  look?: { x: number; y: number }
  flip?: boolean
  size?: number
}) {
  // the mirror also flips the eye, so mirror its horizontal offset back to keep it on the cursor
  const dx = (flip ? -look.x : look.x) * 1.3
  const dy = look.y * 1.3
  return (
    <svg className={`chameleon mood-${mood}`} width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="Gauge chameleon">
      <g className="facing" style={{ transform: flip ? 'scaleX(-1)' : 'scaleX(1)' }}>
        <g className="body">
          <image href={art[mood]} width="100" height="100" />
          <g className="eye">
            {/* the pupil glides to its new spot; the blink scales the group around it */}
            <g className="pupil" style={{ transform: `translate(${dx}px, ${dy}px)` }}>
              <circle cx="82.33" cy="36.5" r="2.3" fill="var(--iris)" />
              <circle cx="82.33" cy="36.5" r="1.75" fill="#0c1c0c" />
              <circle cx="82.03" cy="35.7" r="0.6" fill="#fff" />
            </g>
          </g>
        </g>
      </g>
    </svg>
  )
}
