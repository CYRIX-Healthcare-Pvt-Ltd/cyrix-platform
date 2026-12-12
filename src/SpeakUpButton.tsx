/**
 * Speak Up in the portal's top bar. The red dot shows only when a case saved on this device has a reply
 * waiting; the check runs only if somebody chose to remember a case here, and loads the Speak Up code only then.
 */
import { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { listRemembered } from './lib/speakup/remember'

export default function SpeakUpButton() {
  const [dot, setDot] = useState(false)
  useEffect(() => {
    if (listRemembered().length === 0) return
    let alive = true
    void import('./SpeakUp').then(m => m.hasUnreadReply()).then(v => { if (alive) setDot(v) }).catch(() => {})
    return () => { alive = false }
  }, [])
  return (
    <a className="icon-btn" href="/speak-up" style={{ position: 'relative' }} title="Speak Up">
      <ShieldCheck size={17} />
      {dot && <span className="su-dot" aria-label="A reply is waiting" />}
      <span className="sr">Speak Up</span>
    </a>
  )
}
