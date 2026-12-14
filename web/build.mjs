import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";

const result = await build({
  entryPoints: ["web/app.jsx"],
  bundle: true,
  minify: true,
  write: false,
  outdir: "dist",
  target: "chrome105",
  loader: { ".woff2": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"' },
});
const asset = (ext) =>
  result.outputFiles.find((file) => file.path.endsWith(ext)).text;
const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<title>Yume VoiceChanger</title><style>${asset(".css")}</style>
<body><div id="root"></div><script>${asset(".js").replaceAll("</script", "<\\/script")}</script></body></html>`;
if (Buffer.byteLength(html) > 2_000_000) throw Error("WebView2 HTML limit");
await mkdir("dist", { recursive: true });
await writeFile("dist/index.html", html);
console.log("WebView2 bundle:", Buffer.byteLength(html), "bytes");
