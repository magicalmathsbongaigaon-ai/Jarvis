"use client";

import { useEffect, useRef, useState } from "react";
import { TopHudNav } from "@/components/TopHudNav";
import { ExternalLaunchLinks } from "@/components/ExternalLaunchLinks";

const apps = [
  ["WhatsApp", "https://www.whatsapp.com/"], ["YouTube", "https://www.youtube.com/"],
  ["Instagram", "https://www.instagram.com/"], ["Maps", "https://www.google.com/maps"],
  ["Spotify", "https://open.spotify.com/"], ["Telegram", "https://t.me/"],
];

export default function DevicePage() {
  const [files, setFiles] = useState<File[]>([]);
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState("");
  const previewGeneration = useRef(0);
  useEffect(() => () => { previewGeneration.current++; }, []);
  async function readFile(file: File) {
    const generation = ++previewGeneration.current;
    setSelected(file.name); setPreview(""); setNotice("");
    if (file.size > 1_000_000) { setNotice("Preview supports text files up to 1 MB."); return; }
    if (!/\.(txt|md|csv|json|log)$/i.test(file.name)) { setNotice("This file is selected. Text preview supports TXT, MD, CSV, JSON and LOG files."); return; }
    try { const text = await file.text(); if (generation === previewGeneration.current) setPreview(text); }
    catch { if (generation === previewGeneration.current) setNotice("The file could not be read. Choose it again."); }
  }
  return <div className="min-h-screen"><TopHudNav /><main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
    <section className="space-y-3 rounded-2xl border border-sky-500/30 bg-[var(--surface-panel)] p-5">
      <h1 className="font-mono text-xl text-cyan-100">DEVICE CONTROL</h1>
      <p className="text-sm leading-relaxed text-sky-200">Open supported apps, or choose files from this device. You control which files Jarvis can read. Files in this panel stay on this device and are not sent to AI.</p>
      <p className="text-xs leading-relaxed text-sky-300">Voice commands in Core: “Open WhatsApp”, “Open YouTube”, “Open Instagram”, “Open Maps”. On mobile, tap the Open app link to launch the installed app. The operating system decides which links an app can handle.</p>
      <div className="grid gap-3 sm:grid-cols-2">{apps.map(([name, url]) => <article key={name} className="space-y-2 rounded-xl border border-sky-500/20 p-3"><h2 className="text-sm text-cyan-100">{name}</h2><ExternalLaunchLinks url={url} label={name} /></article>)}</div>
    </section>
    <section className="space-y-4 rounded-2xl border border-sky-500/30 bg-[var(--surface-panel)] p-5">
      <h2 className="text-lg text-cyan-100">Your selected files</h2>
      <label className="block space-y-2 text-sm text-sky-200"><span>Choose files to grant read access</span><input type="file" multiple className="block w-full text-xs" onChange={(event) => { previewGeneration.current++; setFiles(Array.from(event.target.files || [])); setPreview(""); setSelected(""); setNotice(""); }} /></label>
      <input aria-label="Search selected filenames" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search selected filenames" className="w-full rounded-xl border border-sky-500/30 bg-[var(--surface-base)] p-3 text-sm" />
      <ul className="space-y-2">{files.filter((file) => file.name.toLowerCase().includes(query.toLowerCase())).map((file, index) => <li key={`${file.name}-${index}`}><button className="hud-control max-w-full break-all text-left" onClick={() => void readFile(file)}>{file.name} · {Math.ceil(file.size / 1024)} KB</button></li>)}</ul>
      {!files.length && <p className="text-xs text-sky-300">No files shared. Use the chooser to select documents from Downloads or another location available on your device.</p>}
      {selected && <p className="break-all text-sm text-cyan-100">{selected}</p>}
      {notice && <p role="status" className="text-sm text-amber-200">{notice}</p>}
      {preview && <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[var(--surface-base)] p-4 text-xs text-sky-100">{preview}</pre>}
      {!!files.length && <button className="hud-control" onClick={() => { previewGeneration.current++; setFiles([]); setPreview(""); setSelected(""); setNotice(""); }}>Clear shared files</button>}
    </section>
    <section className="space-y-2 rounded-2xl border border-sky-500/20 p-5 text-sm leading-relaxed text-sky-200"><h2 className="text-lg text-cyan-100">System permissions</h2><p>This web app has no unrestricted device access. Android and Windows system controls require a separately installed native companion with permissions. iPhone actions require supported Shortcuts or app integrations. Those companions are not connected in this version.</p><p>Volume, installed-app discovery, background control and searching unselected files are unavailable here. Consequential changes must always be reviewed and approved.</p></section>
  </main></div>;
}
