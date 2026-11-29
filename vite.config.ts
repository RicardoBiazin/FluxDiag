import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

// O `vite preview` usa os MESMOS cabeçalhos do netlify.toml, para o e2e pegar violação de CSP
// antes do deploy (ex.: o <style> do PDF dos slides).
const netlify = readFileSync(new URL('./netlify.toml', import.meta.url), 'utf8')
const cabecalho = (nome: string) => new RegExp(`${nome} = "([^"]+)"`).exec(netlify)?.[1] ?? ''

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 5180 },
  preview: {
    port: 5181,
    strictPort: true,
    headers: {
      'Content-Security-Policy': cabecalho('Content-Security-Policy'),
      'Permissions-Policy': cabecalho('Permissions-Policy'),
      'X-Content-Type-Options': 'nosniff',
    },
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
})
