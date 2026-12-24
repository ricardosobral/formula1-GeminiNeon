import { defineConfig } from 'vite';

/**
 * Development only: answers /api/designer with the same code the hosted function runs (api/designer.js), so the
 * Team designer can be tried on this machine. It needs GEMINI_API_KEY in the environment the dev server was
 * started from; without one it says the designer is not switched on. No sign-in is asked for on this machine.
 */
function designerDevApi() {
  return {
    name: 'designer-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/designer', (req, res) => {
        const send = (status, json) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(json));
        };
        if (req.method !== 'POST') return send(405, { error: 'method' });
        let raw = '';
        req.on('data', (c) => { raw += c; if (raw.length > 1_300_000) req.destroy(); });
        req.on('end', async () => {
          try {
            const { designerReply } = await server.ssrLoadModule('/api/designer.js');
            const out = await designerReply(JSON.parse(raw || '{}'), { devOpen: true });
            send(out.status, out.json);
          } catch (e) {
            send(500, { error: 'dev', message: String(e?.message || e) });
          }
        });
      });
      server.middlewares.use('/api/radio', (req, res) => {
        const send = (status, json) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(json));
        };
        if (req.method !== 'POST') return send(405, { error: 'method' });
        let raw = '';
        req.on('data', (c) => { raw += c; if (raw.length > 4096) req.destroy(); });
        req.on('end', async () => {
          try {
            const { radioReply } = await server.ssrLoadModule('/api/radio.js');
            const out = await radioReply(JSON.parse(raw || '{}'), { devOpen: true });
            send(out.status, out.json);
          } catch (e) {
            send(500, { error: 'dev', message: String(e?.message || e) });
          }
        });
      });
    },
  };
}

// Stamp once per build (or dev server start), never from the player's clock.
const buildTime = new Date().toISOString().slice(0, 16);
const buildVersion = buildTime.replace(/[-:]/g, '').replace('T', '.');

export default defineConfig({
  plugins: [designerDevApi(), {
    name: 'game-build-version',
    transformIndexHtml(html) {
      return html.replaceAll('__GAME_BUILD__', buildVersion);
    },
  }],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'esnext',
    sourcemap: false,
    rollupOptions: {
      // (the car studio is also the Garage's design studio, so it ships with the game)
      input: { main: 'index.html', studio: 'car-studio.html' },
      output: {
        manualChunks(id) {
          if (/node_modules\/three\/(build\/three\.(webgpu|tsl)|examples\/jsm\/tsl\/)/.test(id)) return 'vendor-webgpu';
          if (id.includes('node_modules/three')) return 'vendor-three';
          if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) return 'vendor-firebase';
        },
      },
    },
  },
});
