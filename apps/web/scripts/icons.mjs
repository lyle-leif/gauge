// Renders the phone app's icons and iPhone startup images from public/logo.svg. Run: node apps/web/scripts/icons.mjs
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const svg = readFileSync(join(pub, 'logo.svg'))

/** The logo on its dark tile, optionally scaled down so a circular or rounded crop never cuts the eye. */
async function render(size, { scale = 1, round = 0 } = {}) {
  const inner = Math.round(size * scale)
  const art = await sharp(svg, { density: 384 }).resize(inner, inner).png().toBuffer()
  const base = sharp({ create: { width: size, height: size, channels: 4, background: '#0b1a0e' } })
  let image = await base.composite([{ input: art, gravity: 'centre' }]).png().toBuffer()
  if (round) {
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${round}"/></svg>`)
    image = await sharp(image).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer()
  }
  return image
}

const out = async (name, size, options) => sharp(await render(size, options)).toFile(join(pub, name))

await out('icon-192.png', 192, { round: Math.round(192 * 0.22) })
await out('icon-512.png', 512, { round: Math.round(512 * 0.22) })
// full bleed, eye inside the central 80%: Android masks it to a circle or squircle
await out('icon-maskable-512.png', 512, { scale: 0.8 })
// iOS rounds the corners itself and turns transparency black, so it must be a full square
await out('apple-touch-icon.png', 180)
await out('favicon.png', 48, { round: 11 })

// logo and name laid out like .splash in app/globals.css, so the page takes over without a jump
mkdirSync(join(pub, 'splash'), { recursive: true })
for (const { width, height, scale } of JSON.parse(readFileSync(join(pub, '..', 'lib', 'splash-sizes.json'), 'utf8'))) {
  const [w, h, tile] = [width * scale, height * scale, 112 * scale]
  const top = Math.round(h / 2 - 78 * scale)
  const name = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><text x="50%" y="${top + 149 * scale}" text-anchor="middle" font-family="Segoe UI, Helvetica, sans-serif" font-weight="600" font-size="${22 * scale}" fill="#ededed">Gauge</text></svg>`
  )
  await sharp({ create: { width: w, height: h, channels: 3, background: '#000000' } })
    .composite([{ input: await render(tile, { round: Math.round(tile * 0.22) }), left: Math.round((w - tile) / 2), top }, { input: name }])
    .png({ palette: true })
    .toFile(join(pub, 'splash', `${w}x${h}.png`))
}
console.log('icons and startup images written to', pub)
