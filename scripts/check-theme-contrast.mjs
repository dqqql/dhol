import { readFile } from 'node:fs/promises'
import { transform } from 'esbuild'

const source = await readFile(new URL('../fronted/src/desktop/theme.ts', import.meta.url), 'utf8')
const { code } = await transform(source, { loader: 'ts', format: 'esm' })
const { presets, contrastRatio } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)

let failures = 0
for (const [name, palette] of Object.entries(presets)) {
  for (const role of ['hope', 'fear', 'hp', 'stress', 'armor', 'ally', 'enemy']) {
    for (const surface of ['card', 'panel', 'bg']) {
      const ratio = contrastRatio(palette[role], palette[surface])
      console.log(`${name.padEnd(10)} ${role.padEnd(7)} / ${surface.padEnd(5)} ${ratio.toFixed(2)}:1`)
      if (ratio < 4.5) failures++
    }
  }
}
if (failures) {
  console.error(`${failures} semantic color combinations fall below 4.5:1`)
  process.exitCode = 1
}
