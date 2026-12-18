// Draws every icon from the chameleon artwork: npx tsx apps/desktop/scripts/icons.tsx
import { resolve } from 'node:path'
import sharp from 'sharp'

async function icon(path: string, size: number, background?: string) {
  const inner = Math.round(size * (background ? 0.72 : 1))
  const chameleon = await sharp('apps/desktop/art/chameleon.webp')
    .trim()
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()
  await sharp({ create: { width: size, height: size, channels: 4, background: background ?? { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: chameleon }])
    .png()
    .toFile(resolve(path))
}

async function main() {
  await icon('apps/desktop/resources/icon.png', 512)
  await icon('apps/desktop/resources/tray.png', 32)
  await icon('apps/web/public/icon-192.png', 192, '#000000')
  await icon('apps/web/public/icon-512.png', 512, '#000000')
  await icon('apps/web/public/apple-touch-icon.png', 180, '#000000')
}

void main()
