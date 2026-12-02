import { NextRequest } from "next/server";
import { mediaDraft } from "@/lib/marketing";
import { renderMarketingImage } from "@/lib/marketing-image";
export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get("token") || ""; if (token.length > 4000) throw new Error("Invalid image ticket.");
    const draft = await mediaDraft(token), image = await renderMarketingImage(draft);
    return new Response(new Uint8Array(image), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" } });
  } catch { return new Response("Image preview unavailable or expired.", { status: 404, headers: { "Cache-Control": "no-store" } }); }
}
