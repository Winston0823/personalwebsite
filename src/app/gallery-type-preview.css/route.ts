import { readFile } from "node:fs/promises";
import path from "node:path";

// A designer can try private font downloads on localhost. The public gallery
// ships the web-licensed faces in gallery-type.css.
const previews = [
  { family: "Nevera", file: "Nevera-Regular.otf" },
  { family: "Paceon", file: "Paceon.ttf" },
  { family: "Distrampler", file: "distrampler/Distrampler.otf" },
  { family: "Hecta Ahera", file: "hecta-ahera/HectaAheraItalic-woY1Z.ttf", style: "italic", weight: 600 },
] as const;

export async function GET(request: Request) {
  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
  const host = request.headers.get("host") ?? "";
  const headers = { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-store" };
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)) return new Response("", { headers });
  const faces = await Promise.all(previews.map(async face => {
    const file = path.join(process.cwd(), "qa", "font-previews", face.file);
    try {
      const data = await readFile(file, "base64");
      const mime = face.file.endsWith(".otf") ? "font/otf" : "font/ttf";
      const style = "style" in face ? face.style : "normal";
      const weight = "weight" in face ? face.weight : 400;
      return `@font-face { font-family: "${face.family}"; font-style: ${style}; font-weight: ${weight}; font-display: swap; src: url("data:${mime};base64,${data}"); }`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw error;
    }
  }));
  return new Response(faces.join("\n"), { headers });
}
