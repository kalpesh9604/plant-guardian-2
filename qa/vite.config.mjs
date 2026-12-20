import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  envDir: false,
  plugins: [react()],
  define: { "import.meta.env.VITE_API_URL": JSON.stringify("http://127.0.0.1:5119/api") }
});
