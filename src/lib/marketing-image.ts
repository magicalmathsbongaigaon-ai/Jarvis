import sharp from "sharp";
import type { MarketingDraft } from "./marketing";
function xml(value: string) { return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]!); }
function lines(value: string, width: number) {
  const output: string[] = []; let line = "";
  for (const word of value.split(/\s+/).flatMap((item) => item.match(new RegExp(`.{1,${width}}`, "gu")) || [])) { if (`${line} ${word}`.trim().length > width && line) { output.push(line); line = ""; } line = `${line} ${word}`.trim(); }
  if (line) output.push(line); return output;
}
export function marketingSvg(draft: MarketingDraft) {
  const gaming = /game|gaming|ps5/i.test(draft.brand.name + draft.brand.instructions);
  const heading = lines(draft.title.toUpperCase(), 19).slice(0, 4);
  const subtitle = lines(draft.subtitle, 40).slice(0, 3);
  const booking = draft.brand.bookingUrl ? draft.brand.bookingUrl.replace(/^https:\/\//, "").replace(/\/$/, "") : "Follow us for your next gaming session";
  const text = (values: string[], x: number, y: number, step: number) => values.map((value, index) => `<tspan x="${x}" y="${y + index * step}">${xml(value)}</tspan>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">
  <defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#020711"/><stop offset=".6" stop-color="#071d44"/><stop offset="1" stop-color="#020810"/></linearGradient><radialGradient id="halo"><stop stop-color="#00bfff" stop-opacity=".3"/><stop offset="1" stop-color="#00bfff" stop-opacity="0"/></radialGradient><pattern id="grid" width="60" height="60" patternUnits="userSpaceOnUse"><path d="M60 0H0V60" fill="none" stroke="#20cfff" stroke-opacity=".08"/></pattern></defs>
  <rect width="1080" height="1080" fill="url(#bg)"/><rect width="1080" height="1080" fill="url(#grid)"/><circle cx="805" cy="550" r="430" fill="url(#halo)"/>
  <path d="M70 170V70H1010V170M70 910V1010H1010V910" fill="none" stroke="#20d9ff" stroke-width="3"/><path d="M70 70H240M840 1010H1010" stroke="#20d9ff" stroke-width="12"/>
  <g font-family="DejaVu Sans,Arial,sans-serif"><text x="106" y="130" fill="#51e2ff" font-size="28" letter-spacing="5">${xml(draft.brand.name.toUpperCase().slice(0, 38))}</text><text x="106" y="175" fill="#8daaca" font-size="20">@${xml(draft.brand.username)} · ${xml(draft.brand.address.slice(0, 38))}</text>
  <text fill="#effcff" font-size="74" font-weight="bold">${text(heading, 100, 300, 87)}</text>
  <g transform="translate(670 540) scale(.7) rotate(-12)" opacity="${gaming ? 1 : 0}"><circle cx="120" cy="80" r="205" fill="none" stroke="#16cfff" stroke-opacity=".2" stroke-width="2"/><path d="M20 0C-22 0-35 30-50 82L-70 150Q-80 190-45 190Q-25 190 15 137H220Q260 190 282 190Q318 190 306 150L285 82Q270 0 225 0Z" fill="#06162c" stroke="#27d9ff" stroke-width="6"/><path d="M30 52H54V78H80V102H54V128H30V102H4V78H30Z" fill="#42dfff"/><circle cx="233" cy="63" r="10" fill="#42dfff"/><circle cx="257" cy="88" r="10" fill="#5d87ff"/><circle cx="209" cy="88" r="10" fill="#a8f2ff"/><circle cx="233" cy="113" r="10" fill="#42dfff"/><rect x="90" y="27" width="70" height="42" rx="8" fill="#10385c" stroke="#329bc3"/></g>
  ${!gaming ? `<circle cx="870" cy="620" r="100" fill="none" stroke="#20d9ff" stroke-width="3"/><circle cx="870" cy="620" r="82" fill="none" stroke="#20d9ff" stroke-width="8" stroke-dasharray="70 16"/>` : ""}
  <text fill="#b8d5ed" font-size="27">${text(subtitle, 106, 730, 38)}</text>
  <rect x="102" y="870" width="460" height="62" rx="8" fill="#20d9ff"/><text x="127" y="911" fill="#021323" font-size="26" font-weight="bold">${draft.brand.bookingUrl ? (gaming ? "BOOK YOUR GAMING SEAT" : "DISCOVER MORE ONLINE") : "FOLLOW FOR MORE"}</text>
  <text x="106" y="973" fill="#9bd7f5" font-size="20">${xml(booking.slice(0, 75))}</text></g></svg>`;
}
export async function renderMarketingImage(draft: MarketingDraft) { return sharp(Buffer.from(marketingSvg(draft))).jpeg({ quality: 90 }).toBuffer(); }
