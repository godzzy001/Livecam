import { fileURLToPath } from "node:url";

// Multi-page build: the public site (index.html) and the unlinked admin
// console (admin.html, served at /admin). Both are single-file pages that
// load Tailwind/Font Awesome from CDNs — no bundling of vendor code.
export default {
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        admin: fileURLToPath(new URL("./admin.html", import.meta.url)),
      },
    },
  },
};
