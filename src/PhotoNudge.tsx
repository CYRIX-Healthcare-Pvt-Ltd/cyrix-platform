import { useRef, useState } from 'react'
import { Camera, X } from 'lucide-react'
import { supabase } from './lib/supabase'
import { fileToAvatar } from './lib/avatar'
import { local } from './lib/storage'

/**
 * A quiet ask, on the portal home, for somebody with no photo to add one (the user, 2 Dec: approved as a
 * follow-up to the org chart, where 134 of 1,217 people had a face). Same path as the profile card's camera:
 * fileToAvatar, then set_my_avatar (KPI 0037). "Later" hides it on this device for 14 days.
 */
const KEY = 'cyra.photoNudge.hiddenUntil'
const LATER_DAYS = 14

function hidden() {
  try { return Number(local.getItem(KEY) ?? 0) > Date.now() } catch { return false }
}

export default function PhotoNudge({ onAvatar }: { onAvatar: (url: string) => void }) {
  const [gone, setGone] = useState(hidden)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const pick = useRef<HTMLInputElement>(null)
  if (gone) return null

  const later = () => {
    try { local.setItem(KEY, String(Date.now() + LATER_DAYS * 86_400_000)) } catch { /* fine */ }
    setGone(true)
  }
  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy(true); setErr(null)
    try {
      const url = await fileToAvatar(file)
      const { error } = await supabase.rpc('set_my_avatar', { p_data: url })
      if (error) throw new Error(error.message)
      onAvatar(url)
    } catch (e) { setErr(e instanceof Error ? e.message : 'The photo could not be saved.') }
    finally { setBusy(false); if (pick.current) pick.current.value = '' }
  }

  return (
    <div className="photo-nudge" role="note">
      <span className="photo-nudge-icon"><Camera size={18} /></span>
      <span className="photo-nudge-text">
        <b>Add your photo</b>
        <span>{err ?? 'So colleagues can put a face to your name across Cyra.'}</span>
      </span>
      <input ref={pick} type="file" accept="image/*" hidden onChange={e => void upload(e.target.files?.[0])} />
      <button className="photo-nudge-go" disabled={busy} onClick={() => pick.current?.click()}>{busy ? 'Saving…' : 'Add photo'}</button>
      <button className="icon-btn" onClick={later} aria-label="Later"><X size={16} /></button>
    </div>
  )
}
