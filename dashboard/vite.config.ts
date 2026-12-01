import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// Identificador único de cada build. Vai embutido no app (__VERSAO_APP__) e publicado em
// /version.json; o app compara os dois e recarrega sozinho quando sai uma versão nova.
const VERSAO_APP = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function arquivoVersao(): Plugin {
  return {
    name: 'semad-arquivo-versao',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ versao: VERSAO_APP }) });
    },
  };
}

export default defineConfig({
  plugins: [react(), arquivoVersao()],
  define: { __VERSAO_APP__: JSON.stringify(VERSAO_APP) },
  server: {
    port: 5173,
    // Em desenvolvimento, encaminha /api para a API local (mesma origem → cookie de sessão funciona).
    proxy: { '/api': { target: process.env.VITE_PROXY_API ?? 'http://localhost:3000', changeOrigin: false } },
  },
  build: {
    chunkSizeWarningLimit: 1200,
  },
});
