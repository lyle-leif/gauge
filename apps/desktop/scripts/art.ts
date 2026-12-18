// Turns apps/desktop/art/chameleon.webp into one picture per mood: npx tsx apps/desktop/scripts/art.ts
import { writeFileSync } from 'node:fs'
import sharp from 'sharp'

const SOURCE = 'apps/desktop/art/chameleon.webp'
// square around the animal, in source pixels
const CROP = { left: 96, top: 105, width: 1060, height: 1060 }
// pupil and its yellow ring are erased here; the component draws them so the eye can move
const EYE = { x: 968.7, y: 492.3, r: 25 }

// hue the body moves to, how much of the original hue spread is kept, and how strong the color is
const moods = {
  ok: null,
  warn: { hue: 42, spread: 0.3, saturation: 1 },
  hot: { hue: 7, spread: 0.3, saturation: 1 },
  unknown: { hue: 172, spread: 0.3, saturation: 0.35 }
}

function recolor(data: Buffer, { hue, spread, saturation }: NonNullable<(typeof moods)['warn']>) {
  const out = Buffer.from(data)
  for (let i = 0; i < out.length; i += 4) {
    const r = out[i]! / 255
    const g = out[i + 1]! / 255
    const b = out[i + 2]! / 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const d = max - min
    if (d === 0) continue
    const h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4)
    const l = (max + min) / 2
    const s = d / (1 - Math.abs(2 * l - 1))
    // only the skin: yellow through teal. The tan crest and the outline stay.
    if (h < 40 || h > 215 || s < 0.3) continue
    const c = (1 - Math.abs(2 * l - 1)) * Math.min(1, s * saturation)
    const next = (((hue + (h - 100) * spread) % 360) + 360) % 360
    const x = c * (1 - Math.abs(((next / 60) % 2) - 1))
    const rgb = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(next / 60)]!
    rgb.forEach((v, k) => (out[i + k] = Math.round((v + l - c / 2) * 255)))
  }
  return out
}

async function main() {
  const { data, info } = await sharp(SOURCE).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const clean = Buffer.from(data)
  for (let y = Math.floor(EYE.y - EYE.r); y <= EYE.y + EYE.r; y++) {
    for (let x = Math.floor(EYE.x - EYE.r); x <= EYE.x + EYE.r; x++) {
      const distance = Math.hypot(x - EYE.x, y - EYE.y)
      if (distance > EYE.r) continue
      // fill with the iris just outside, mirrored inward along the same direction
      const reach = (2 * EYE.r - distance + 1) / (distance || 1)
      const sx = Math.round(EYE.x + (distance ? (x - EYE.x) * reach : EYE.r))
      const sy = Math.round(EYE.y + (y - EYE.y) * reach)
      data.copy(clean, (y * info.width + x) * 4, (sy * info.width + sx) * 4, (sy * info.width + sx) * 4 + 4)
    }
  }

  const lines: string[] = []
  for (const [mood, tint] of Object.entries(moods)) {
    const pixels = tint ? recolor(clean, tint) : clean
    const cut = await sharp(pixels, { raw: info }).extract(CROP).png().toBuffer()
    const webp = await sharp(cut).resize(320, 320).webp({ quality: 85 }).toBuffer()
    lines.push(`  ${mood}: 'data:image/webp;base64,${webp.toString('base64')}'`)
  }
  writeFileSync(
    'packages/shared/src/chameleon-art.ts',
    `// Made by apps/desktop/scripts/art.ts. Do not edit.\nexport const art = {\n${lines.join(',\n')}\n}\n`
  )
}

void main()
