
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const target = 'http://localhost:8000';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    proxy: {
      '/ws': { target, ws: true },
      '/sse': target,
      '/send': target,
      '/ack': target,
      '/users': target,
      '/config': target,
      '/metrics': target,
      '/stats': target,
      '/login': target,
      '/register': target,
      '/keys': target,
      '/history': target
    }
  }
});
