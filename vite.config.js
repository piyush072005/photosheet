import { defineConfig } from 'vite'

// Keep the production build portable between the local preview and Pages.
export default defineConfig({base:'./',build:{license:true}})
