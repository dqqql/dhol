import { describe, expect, it } from 'vitest'
import { validAppRelease } from '../app-release'

const release = { id: 'candidate-one', origin: 'https://12345678.screenol.pages.dev', entry: '/assets/app.js', styles: ['/assets/app.css'], assets: ['/assets/app.js', '/assets/app.css'], builtAt: '2030-01-01T00:00:00Z', featuresEnabled: true }
describe('release manifests', () => {
  it('accepts only immutable trusted origins and complete traversal-free asset inventories', () => {
    expect(validAppRelease(release)).toBe(true)
    for (const patch of [{ origin: 'https://evil.example' }, { origin: 'https://main.screenol.pages.dev' }, { origin: 'https://screenol.pages.dev' },
      { entry: '/assets/../admin.js' }, { entry: '/assets/missing.js' }, { assets: ['/assets/app.js'] }, { builtAt: 'invalid' }, { id: '../escape' }, { artifactId: 1234567 }]) {
      expect(validAppRelease({ ...release, ...patch }), JSON.stringify(patch)).toBe(false)
    }
  })
})
