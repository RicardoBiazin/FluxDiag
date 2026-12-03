import { test } from 'vitest'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), 'utf-8')
const BEACON = 'https://static.cloudflareinsights.com/beacon.min.js'
const TOKEN = '9827500e5b8f441c91e1b4961b74c5dc'

const csp = () => ler('../netlify.toml').match(/Content-Security-Policy = "([^"]+)"/)?.[1] ?? ''
const diretivas = () =>
  new Map(csp().split(';').map((d) => d.trim().split(/\s+/)).map(([nome, ...v]) => [nome, v] as const))

test('CSP: script só do próprio site e do beacon; nada de eval nem script inline', () => {
  const d = diretivas()
  assert.deepEqual(d.get('script-src'), ["'self'", 'https://static.cloudflareinsights.com'])
  assert.deepEqual(d.get('connect-src'), ["'self'", 'https://cloudflareinsights.com'])
  assert.equal(d.get('object-src')?.join(' '), "'none'")
  assert.equal(d.get('frame-ancestors')?.join(' '), "'none'")
  assert.ok(!csp().includes('unsafe-eval'))
  assert.ok(!d.get('script-src')!.includes("'unsafe-inline'"))
  // O PDF dos slides escreve um <style> num iframe: sem isto a impressão sai sem estilo.
  assert.ok(d.get('style-src')!.includes("'unsafe-inline'"))
  const externas = csp().match(/https?:\/\/[^\s;]+/g) ?? []
  assert.deepEqual(externas.sort(), ['https://cloudflareinsights.com', 'https://static.cloudflareinsights.com'])
})

test('landing /sobre/: indexável, canônica, beacon único e sem script embutido', () => {
  const html = ler('../public/sobre/index.html')
  assert.match(html, /<meta name="robots" content="index, follow">/)
  assert.match(html, /<link rel="canonical" href="https:\/\/fluxdiag\.biazin\.com\.br\/sobre\/">/)
  const tags = [...html.matchAll(/<script\b[^>]*beacon\.min\.js[^>]*><\/script>/g)].map((m) => m[0])
  assert.equal(tags.length, 1)
  assert.match(tags[0], /\bdefer\b/)
  assert.ok(tags[0].includes(`src="${BEACON}"`))
  assert.deepEqual(JSON.parse(tags[0].match(/data-cf-beacon='([^']+)'/)![1]), { token: TOKEN })
  const externos = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/g)].map((m) => m[1]).filter((s) => /^(https?:)?\/\//.test(s))
  assert.deepEqual(externos, [BEACON])
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)(?![^>]*type=["']application\/ld\+json["'])[^>]*>/)
  assert.doesNotMatch(html, /\son[a-z]+=["']/i)
  // O JSON-LD precisa ser JSON válido.
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]
  const grafo = JSON.parse(ld)['@graph']
  assert.deepEqual(grafo.map((g: { '@type': string }) => g['@type']), ['WebApplication', 'FAQPage'])
})

test('landing /sobre/: og:image absoluta aponta para um PNG 1200x630 que existe e o portão libera', () => {
  const html = ler('../public/sobre/index.html')
  const meta = (atributo: string, nome: string) =>
    html.match(new RegExp(`<meta ${atributo}="${nome}" content="([^"]*)">`))?.[1]
  const url = meta('property', 'og:image')
  assert.equal(url, 'https://fluxdiag.biazin.com.br/sobre/og.png')
  assert.equal(meta('name', 'twitter:image'), url)
  assert.equal(meta('name', 'twitter:card'), 'summary_large_image')
  assert.equal(meta('property', 'og:image:width'), '1200')
  assert.equal(meta('property', 'og:image:height'), '630')
  assert.ok((meta('property', 'og:image:alt') ?? '').length > 10)
  assert.equal(meta('property', 'og:url'), 'https://fluxdiag.biazin.com.br/sobre/')
  assert.equal(meta('property', 'og:type'), 'website')
  assert.ok(meta('property', 'og:title') && meta('property', 'og:description'))
  const png = readFileSync(new URL('../public' + new URL(url!).pathname, import.meta.url))
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  assert.equal(png.readUInt32BE(16), 1200)
  assert.equal(png.readUInt32BE(20), 630)
  assert.ok(png.length < 300 * 1024, `og.png com ${png.length} bytes`)
  assert.ok(ler('../netlify/edge-functions/portao.ts').includes(String.raw`sobre\/og\.png`))
})

test('o app não carrega o beacon (o editor fica sem rastreamento, e o desktop também)', () => {
  assert.doesNotMatch(ler('../index.html'), /cloudflareinsights/i)
})

test('portão não mexe no beacon e libera só os arquivos exatos da landing', () => {
  const portao = ler('../netlify/edge-functions/portao.ts')
  assert.doesNotMatch(portao, /cloudflareinsights/i)
  assert.ok(portao.includes(String.raw`sobre\/index`))
})

test('robots.txt barra tudo menos a landing; sitemap só lista a landing', () => {
  const robots = ler('../public/robots.txt')
  assert.match(robots, /User-agent: \*\r?\nAllow: \/sobre\/\r?\nAllow: \/llms\.txt\r?\nAllow: \/sitemap\.xml\r?\nDisallow: \/\r?\n/)
  assert.match(robots, /Sitemap: https:\/\/fluxdiag\.biazin\.com\.br\/sitemap\.xml/)
  const mapa = ler('../public/sitemap.xml')
  assert.deepEqual([...mapa.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), ['https://fluxdiag.biazin.com.br/sobre/'])
})
