import {defineConfig} from 'vite';
import vue from '@vitejs/plugin-vue';
export default defineConfig({
  base:process.env.SCOUT_BASE||'./',
  plugins:[vue()],
  server:{host:'127.0.0.1',proxy:{'/api':'http://127.0.0.1:3210'}},
  build:{sourcemap:false,chunkSizeWarningLimit:400,rollupOptions:{output:{manualChunks(id){if(id.includes('node_modules/vue'))return 'vue';}}}},
});
