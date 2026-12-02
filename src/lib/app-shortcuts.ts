// Official HTTPS links and fixed Android packages; never execute model-provided schemes.
export const APP_SHORTCUTS = [
  { name: "YouTube", aliases: ["youtube", "you tube"], webUrl: "https://www.youtube.com/", hosts: ["youtube.com", "m.youtube.com", "youtu.be"], packageId: "com.google.android.youtube" },
  { name: "Instagram", aliases: ["instagram", "insta"], webUrl: "https://www.instagram.com/", hosts: ["instagram.com"], packageId: "com.instagram.android" },
  { name: "WhatsApp", aliases: ["whatsapp", "whats app"], webUrl: "https://www.whatsapp.com/", hosts: ["whatsapp.com", "web.whatsapp.com", "wa.me"], packageId: "com.whatsapp" },
  { name: "Spotify", aliases: ["spotify"], webUrl: "https://open.spotify.com/", hosts: ["open.spotify.com"], packageId: "com.spotify.music" },
  { name: "Telegram", aliases: ["telegram"], webUrl: "https://t.me/", hosts: ["t.me"], packageId: "org.telegram.messenger" },
  { name: "Google Maps", aliases: ["maps", "google maps"], webUrl: "https://www.google.com/maps", hosts: ["maps.google.com"], packageId: "com.google.android.apps.maps" },
  { name: "Gmail", aliases: ["gmail", "google mail"], webUrl: "https://mail.google.com/", hosts: ["mail.google.com"], packageId: "com.google.android.gm" },
  { name: "Google Drive", aliases: ["drive", "google drive"], webUrl: "https://drive.google.com/", hosts: ["drive.google.com"], packageId: "com.google.android.apps.docs" },
  { name: "Google Calendar", aliases: ["calendar", "google calendar"], webUrl: "https://calendar.google.com/", hosts: ["calendar.google.com"], packageId: "com.google.android.calendar" },
  { name: "Facebook", aliases: ["facebook", "fb"], webUrl: "https://www.facebook.com/", hosts: ["facebook.com", "m.facebook.com"], packageId: "com.facebook.katana" },
  { name: "Snapchat", aliases: ["snapchat", "snap chat"], webUrl: "https://www.snapchat.com/", hosts: ["snapchat.com"], packageId: "com.snapchat.android" },
  { name: "Netflix", aliases: ["netflix"], webUrl: "https://www.netflix.com/", hosts: ["netflix.com"], packageId: "com.netflix.mediaclient" },
  { name: "Swiggy", aliases: ["swiggy"], webUrl: "https://www.swiggy.com/", hosts: ["swiggy.com"], packageId: "in.swiggy.android" },
  { name: "Zomato", aliases: ["zomato"], webUrl: "https://www.zomato.com/", hosts: ["zomato.com"], packageId: "com.application.zomato" },
  { name: "Amazon", aliases: ["amazon", "amazon shopping"], webUrl: "https://www.amazon.in/", hosts: ["amazon.in"], packageId: "in.amazon.mShop.android.shopping" },
];
export function findAppShortcut(name: string) { const key = name.toLowerCase().trim(); return APP_SHORTCUTS.find((app) => app.aliases.includes(key)); }
