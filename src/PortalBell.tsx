/*
  The portal's own bell (KPI 0354; the user, 17 Dec: "add a bell here for common notifications, ie kpi manager approved
  etc dont show here"). HR's and SW Admin's messages to everybody, new modules, birthday wishes: whatever belongs to no
  one module. Each module keeps its own bell. A press opens the link; the cross clears it.
*/
import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, CheckCircle2, MessageSquare, X } from 'lucide-react'
import { supabase } from './lib/supabase'

interface Msg { id: string; title: string; body: string; url: string | null; created_at: string; unread: boolean; image?: string | null }

export default function PortalBell() {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [open, setOpen] = useState(false)
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const box = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('my_app_messages', { p_app: 'portal' })
    if (Array.isArray(data)) setMsgs(data as Msg[])
  }, [])
  useEffect(() => {
    void load()
    const t = window.setInterval(() => { if (!document.hidden) void load() }, 60_000)
    return () => window.clearInterval(t)
  }, [load])

  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [open])

  const unread = msgs.filter(m => m.unread).length
  const toggle = () => {
    if (!open) {
      setFresh(new Set(msgs.filter(m => m.unread).map(m => m.id)))
      if (unread > 0) void supabase.rpc('mark_app_messages_read', { p_app: 'portal' }).then(() => load())
    }
    setOpen(o => !o)
  }
  const clear = async (id: string) => {
    setMsgs(ms => ms.filter(m => m.id !== id))
    await supabase.rpc('dismiss_message', { p_id: id })
  }
  const go = (m: Msg) => {
    setOpen(false)
    if (m.url && m.url !== '/' && m.url !== window.location.pathname) window.location.href = m.url
  }

  return (
    <div ref={box} className="pbell">
      <button type="button" className="icon-btn pbell-btn" onClick={toggle} aria-label="Notifications" title="Notifications" aria-expanded={open}>
        <Bell size={17} />
        {unread > 0 && <span className="pbell-n">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="pbell-box" role="dialog" aria-label="Notifications">
          <div className="pbell-head"><b>Notifications</b><span>{msgs.length === 0 ? 'All clear' : `${msgs.length} ${msgs.length === 1 ? 'item' : 'items'}`}</span></div>
          {msgs.length === 0 ? (
            <div className="pbell-empty"><CheckCircle2 size={22} /><p>Nothing new</p></div>
          ) : (
            <ul className="pbell-list">
              {msgs.map(m => (
                <li key={m.id}>
                  <button type="button" className="pbell-go" onClick={() => go(m)}>
                    <MessageSquare size={16} className="pbell-ic" />
                    <span>
                      <b>{m.title}</b>
                      {m.body && <em>{m.body}</em>}
                      {m.image && <img src={m.image} alt="" loading="lazy" />}
                      <small>{new Date(m.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small>
                    </span>
                  </button>
                  <span className="pbell-side">
                    {fresh.has(m.id) && <i aria-label="New" />}
                    <button type="button" onClick={() => void clear(m.id)} aria-label="Clear" title="Clear"><X size={14} /></button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
