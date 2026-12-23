import { createHash } from 'node:crypto'

// Only derived numbers are embedded. Titles, prompts and uploaded markup never enter the SVG.
export function sleeve(seed: string) {
  const digest = createHash('sha256').update(seed).digest()
  const hue = digest[0]! * 360 / 255
  const y = 132 + digest[1]! % 120
  const curves = Array.from({ length: 44 }, (_, i) =>
    '<path d="M-10 ' + (300 + i * 5) + ' C180 ' + (70 + i * 9) + ' 300 ' + (590 - i * 7) + ' 540 ' + (202 + i * 6) + '"/>').join('')
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs><linearGradient id="sky" x2="0.25" y2="1">
      <stop stop-color="hsl(${hue},42%,14%)"/><stop offset=".64" stop-color="hsl(${hue + 30},60%,50%)"/>
      <stop offset="1" stop-color="hsl(${hue + 110},90%,74%)"/></linearGradient></defs>
    <rect width="512" height="512" fill="url(#sky)"/>
    <circle cx="${160 + digest[2]! % 200}" cy="${y}" r="90" fill="#ffecbc"/>
    <g stroke="white" stroke-width="1.4" opacity=".62" fill="none">${curves}</g></svg>`)
}

