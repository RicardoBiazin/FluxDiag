// Fumaça do site publicado (ou de um preview): confere o portão anti-robô e abre o
// editor de verdade num Chromium, resolvendo o desafio, sem violação de CSP.
//
//   node scripts/fumaca.mjs                       -> https://fluxdiag.biazin.com.br
//   node scripts/fumaca.mjs --url=https://x.exemplo
//
// O fetch do Node sempre manda `sec-fetch-mode: cors`, e o portão responde 403 em vez da
// página do desafio; por isso as checagens de "navegação" usam https.get, que não manda.
import https from 'node:https'
import http from 'node:http'
import { chromium } from '@playwright/test'

const arg = process.argv.find((a) => a.startsWith('--url='))
const BASE = (arg ? arg.slice(6) : 'https://fluxdiag.biazin.com.br').replace(/\/$/, '')
const UA_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36'

let falhas = 0
function confere(ok, msg) {
  console.log(`${ok ? 'OK    ' : 'FALHOU'} ${msg}`)
  if (!ok) falhas++
}

function pega(caminho, cabecalhos = {}) {
  const url = new URL(BASE + caminho)
  const lib = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    lib
      .get(url, { headers: { 'user-agent': UA_CHROME, ...cabecalhos } }, (res) => {
        let corpo = ''
        res.setEncoding('utf8')
        res.on('data', (d) => (corpo += d))
        res.on('end', () => resolve({ status: res.statusCode, h: res.headers, corpo }))
      })
      .on('error', reject)
  })
}

// 1. Sem cookie: o app está atrás do portão; a landing e os arquivos de busca estão livres.
let r = await pega('/', { accept: 'text/html' })
confere(r.status === 200 && /Verificando que você não é um robô/.test(r.corpo), 'GET / sem cookie mostra o desafio')
confere(/noindex/.test(r.h['x-robots-tag'] ?? ''), '  ...com X-Robots-Tag noindex')
r = await pega('/', { 'user-agent': 'Googlebot/2.1', accept: 'text/html' })
confere(/Verificando/.test(r.corpo) && /noindex/.test(r.h['x-robots-tag'] ?? ''), 'Googlebot em / também recebe o desafio (app não indexa)')
r = await pega('/assets/qualquer.js', { 'sec-fetch-mode': 'cors' })
confere(r.status === 403, 'arquivo do app sem cookie: 403')
r = await pega('/sobre/', { accept: 'text/html' })
confere(r.status === 200 && /Fluxogramas e diagramas online/.test(r.corpo), '/sobre/ abre sem cookie')
confere(!r.h['x-robots-tag'], '  ...e sem noindex (indexável)')
for (const livre of ['/robots.txt', '/sitemap.xml', '/llms.txt', '/favicon.svg', '/favicon.ico', '/sobre/sobre.css']) {
  r = await pega(livre)
  confere(r.status === 200 && !r.h['x-robots-tag'], `${livre} livre (200, sem noindex)`)
}
r = await pega('/sobre/outra.html', { accept: 'text/html' })
confere(/Verificando/.test(r.corpo), '/sobre/outra.html continua barrado')
r = await pega('/robots.txt')
confere(/Disallow: \//.test(r.corpo) && /Allow: \/sobre\//.test(r.corpo), 'robots.txt barra tudo menos /sobre/')
for (const h of ['content-security-policy', 'x-content-type-options', 'strict-transport-security']) {
  r = await pega('/sobre/', { accept: 'text/html' })
  confere(BASE.startsWith('http://') || !!r.h[h], `cabeçalho ${h} presente`)
}

// 2. Navegador de verdade: resolve o desafio, abre o editor, exporta, sem erro de CSP.
const browser = await chromium.launch()
try {
  const ctx = await browser.newContext({ userAgent: UA_CHROME, viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const erros = []
  page.on('pageerror', (e) => erros.push(e.message))
  page.on('console', (m) => m.type() === 'error' && erros.push(m.text()))
  const t0 = Date.now()
  await page.goto(BASE + '/')
  await page.getByTestId('canvas').waitFor({ timeout: 120_000 })
  confere(true, `desafio resolvido e editor aberto em ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  const cookies = await ctx.cookies()
  const passe = cookies.find((c) => c.name === 'fd_passe')
  confere(!!passe && passe.httpOnly && (BASE.startsWith('http://') || passe.secure), 'cookie fd_passe HttpOnly e Secure')
  confere((await page.locator('[data-testid=canvas] g.node').count()) > 10, 'o exemplo carregou com formas')
  for (const label of ['Vetor SVG', 'Imagem PNG']) {
    await page.getByTestId('export').click()
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: label }).click()])
    confere(!!(await dl.path()), `exportou ${dl.suggestedFilename()}`)
  }
  await page.getByTestId('export').click()
  await page.getByRole('button', { name: /Slides em PDF/ }).click()
  await page.waitForTimeout(800)
  await page.getByTestId('present').click()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await page.reload()
  await page.getByTestId('canvas').waitFor()
  confere(true, 'recarregar mantém o acesso (cookie vale)')
  // Beacon do Cloudflare não roda no editor (só na landing).
  confere(!(await page.content()).includes('cloudflareinsights'), 'editor sem beacon de analytics')
  // Mesmo cookie com outro User-Agent volta ao desafio.
  const outro = await pega('/', { accept: 'text/html', 'user-agent': 'Robo/1.0', cookie: `fd_passe=${passe.value}` })
  confere(/Verificando/.test(outro.corpo), 'cookie roubado em outro navegador (User-Agent) não passa')
  confere(erros.length === 0, `sem erros de console/CSP${erros.length ? ': ' + erros.join(' | ') : ''}`)
  // Landing no navegador, sem cookie.
  const limpo = await browser.newContext({ userAgent: UA_CHROME })
  const p2 = await limpo.newPage()
  const erros2 = []
  p2.on('console', (m) => m.type() === 'error' && erros2.push(m.text()))
  await p2.goto(BASE + '/sobre/')
  confere((await p2.title()).includes('FluxDiag'), 'landing /sobre/ abre no navegador')
  await p2.waitForLoadState('networkidle')
  confere(erros2.length === 0, `landing sem erros de console/CSP${erros2.length ? ': ' + erros2.join(' | ') : ''}`)
} finally {
  await browser.close()
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.')
process.exit(falhas ? 1 : 0)
