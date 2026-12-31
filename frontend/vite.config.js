export default {
  server: { allowedHosts: [".app.github.dev"], proxy: { "/api": "http://127.0.0.1:5000" } },
  preview: { proxy: { "/api": "http://127.0.0.1:5000" } },
  esbuild: { jsx: "automatic" },
};
