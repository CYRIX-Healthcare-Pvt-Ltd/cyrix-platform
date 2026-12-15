/*
  Cyrix Meet — demo for the test logins (the user, 15 Dec: "make a demo for test logins, make test module as Cyrix
  meet"). One-to-one voice and video calls in the browser (WebRTC): Supabase Realtime only introduces the two phones
  and rings; voice and video then go straight phone to phone, so there is no meeting server and no per-minute bill.
  Starts as a voice call; the camera button turns video on (back camera first, to show a machine). No relay (TURN)
  server yet, so a network that blocks direct calls will not connect — fine for a demo.
*/
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Mic, MicOff, Phone, PhoneOff, SwitchCamera, Video, VideoOff } from 'lucide-react'
import { supabase } from './lib/supabase'
import type { RealtimeChannel } from '@supabase/supabase-js'
import './meet.css'

import { MEET_TEST } from './meetTest'
type Peer = { ecode: string; name: string; busy: boolean; inMeet?: boolean }
type Msg = { to: string; from: string; name: string; type: 'ring' | 'accept' | 'decline' | 'busy' | 'offer' | 'answer' | 'ice' | 'end' | 'cam'; data?: unknown }
type Stage = { kind: 'idle' } | { kind: 'calling'; peer: Peer } | { kind: 'ringing'; peer: Peer } | { kind: 'live'; peer: Peer; since: number } | { kind: 'note'; text: string }

/** Why the phone gave no microphone, in plain words. */
const micWhy = (e: unknown) => {
  const n = (e as { name?: string })?.name ?? ''
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Microphone is blocked for this site. Tap the lock by the address (or ⋮ → Site settings) → Microphone and Camera → Allow, then reload.'
  if (n === 'NotReadableError' || n === 'AbortError') return 'The microphone is in use by another app (a call, WhatsApp, recorder). Close it and try again.'
  if (n === 'NotFoundError') return 'No microphone found on this device.'
  if (!window.isSecureContext || !navigator.mediaDevices) return 'This browser cannot make calls here. Open app.cyrix.in in Chrome or Safari.'
  return `Could not start the microphone (${n || 'unknown'}).`
}

const ICE0: RTCConfiguration = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] }

export default function Meet() {
  const [me, setMe] = useState<{ ecode: string; name: string } | null>(null)
  const [denied, setDenied] = useState(false)
  const [peers, setPeers] = useState<Peer[]>([])
  const [team, setTeam] = useState<{ ecode: string; name: string }[]>([])
  const [q, setQ] = useState('')
  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  const [mic, setMic] = useState(true)
  const [cam, setCam] = useState(false)
  const [back, setBack] = useState(true)
  const [now, setNow] = useState(Date.now())
  const [net, setNet] = useState('')
  const [peerCam, setPeerCam] = useState({ on: false, front: false })
  const remoteS = useRef<MediaStream | null>(null)
  const ice = useRef<RTCConfiguration>(ICE0)
  const ch = useRef<RealtimeChannel | null>(null)
  const pc = useRef<RTCPeerConnection | null>(null)
  const local = useRef<MediaStream | null>(null)
  const pendingIce = useRef<RTCIceCandidateInit[]>([])
  const stageRef = useRef<Stage>(stage)
  const answered = useRef(false)
  const answerRef = useRef<() => Promise<void>>(async () => {})
  const localV = useRef<HTMLVideoElement>(null)
  const remoteV = useRef<HTMLVideoElement>(null)
  const remoteA = useRef<HTMLAudioElement>(null)
  stageRef.current = stage

  useEffect(() => {
    if (localV.current && local.current && localV.current.srcObject !== local.current) localV.current.srcObject = local.current
    if (remoteS.current) {
      if (remoteV.current && remoteV.current.srcObject !== remoteS.current) remoteV.current.srcObject = remoteS.current
      if (remoteA.current && remoteA.current.srcObject !== remoteS.current) { remoteA.current.srcObject = remoteS.current; void remoteA.current.play().catch(() => {}) }
    }
  })
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  // Who am I: the e-code from the sign-in address, the name from employees.
  useEffect(() => {
    void (async () => {
      const { data } = await supabase.auth.getUser()
      const ecode = (data.user?.email ?? '').split('@')[0].toUpperCase()
      if (!MEET_TEST.includes(ecode)) { setDenied(true); return }
      const e = await supabase.from('employees').select('full_name').eq('ecode', ecode).maybeSingle()
      // The relay for phones on 4G (push meet_ice); without it, only the free direct path.
      void supabase.functions.invoke('push', { body: { action: 'meet_ice' } }).then(r => {
        const l = (r.data as { iceServers?: RTCIceServer[] } | null)?.iceServers
        if (l?.length) ice.current = { iceServers: l }
      }, () => {})
      setMe({ ecode, name: (e.data?.full_name as string | undefined)?.trim() || ecode })
      const all = await supabase.from('employees').select('ecode, full_name').in('ecode', MEET_TEST)
      setTeam(MEET_TEST.filter(c => c !== ecode).map(c => ({ ecode: c, name: ((all.data ?? []).find(r => r.ecode === c)?.full_name as string | undefined)?.trim() || c })))
    })()
  }, [])

  const send = (m: Omit<Msg, 'from' | 'name'>) => { if (me) void ch.current?.send({ type: 'broadcast', event: 'm', payload: { ...m, from: me.ecode, name: me.name } }) }

  const stopAll = () => {
    pc.current?.close(); pc.current = null
    local.current?.getTracks().forEach(t => t.stop()); local.current = null
    pendingIce.current = []
    remoteS.current = null
    setNet('')
    setPeerCam({ on: false, front: false })
    setMic(true); setCam(false); setBack(true)
  }

  const media = async () => {
    const audio = { echoCancellation: true, noiseSuppression: true }
    let s: MediaStream
    // Camera busy or refused: the call still goes on, voice only.
    try { s = await navigator.mediaDevices.getUserMedia({ audio, video: { facingMode: 'environment', width: { ideal: 640 } } }) } catch { s = await navigator.mediaDevices.getUserMedia({ audio }) }
    s.getVideoTracks().forEach(t => { t.enabled = false })
    local.current = s
    if (localV.current) localV.current.srcObject = s
    return s
  }

  const makePc = (peer: string) => {
    const p = new RTCPeerConnection(ice.current)
    p.onicecandidate = e => { if (e.candidate) send({ to: peer, type: 'ice', data: e.candidate.toJSON() }) }
    p.ontrack = e => {
      const [s] = e.streams
      remoteS.current = s
      if (remoteV.current) remoteV.current.srcObject = s
      if (remoteA.current) { remoteA.current.srcObject = s; void remoteA.current.play().catch(() => {}) }
    }
    setNet('Connecting…')
    p.onconnectionstatechange = () => {
      const c = p.connectionState
      setNet(c === 'connected' ? '' : c === 'connecting' || c === 'new' ? 'Connecting…' : c === 'disconnected' ? 'Reconnecting…' : '')
      if (c === 'failed') hang('Could not connect. This network blocks direct calls; try both on Wi-Fi.')
    }
    local.current?.getTracks().forEach(t => p.addTrack(t, local.current!))
    pc.current = p
    return p
  }

  const hang = (text = 'Call ended', tell = true) => {
    const st = stageRef.current
    if (tell && (st.kind === 'live' || st.kind === 'calling' || st.kind === 'ringing')) send({ to: st.peer.ecode, type: st.kind === 'ringing' ? 'decline' : 'end' })
    stopAll()
    setStage({ kind: 'note', text })
  }

  // The lobby: who is on this page now, and the call messages addressed to me.
  useEffect(() => {
    if (!me) return
    const c = supabase.channel('cyrix-meet-demo', { config: { presence: { key: me.ecode }, broadcast: { self: false } } })
    c.on('presence', { event: 'sync' }, () => {
      const st = c.presenceState<{ name: string; busy: boolean; where?: string }>()
      setPeers(Object.entries(st).filter(([k]) => k !== me.ecode).map(([k, v]) => ({ ecode: k, name: v[0]?.name ?? k, busy: v.some(x => x.busy), inMeet: v.some(x => x.where === 'meet') })))
    })
    c.on('broadcast', { event: 'm' }, async ({ payload }) => {
      const m = payload as Msg
      if (m.to !== me.ecode) return
      const st = stageRef.current
      const peer = { ecode: m.from, name: m.name, busy: false }
      try {
        if (m.type === 'ring') {
          if (st.kind === 'live' || st.kind === 'calling' || st.kind === 'ringing') { send({ to: m.from, type: 'busy' }); return }
          setStage({ kind: 'ringing', peer })
        } else if (m.type === 'decline') { stopAll(); setStage({ kind: 'note', text: `${m.name} declined the call` })
        } else if (m.type === 'busy') { stopAll(); setStage({ kind: 'note', text: `${m.name} is busy on another call` })
        } else if (m.type === 'end') { stopAll(); setStage({ kind: 'note', text: `${m.name} ended the call` })
        } else if (m.type === 'accept' && st.kind === 'calling') {
          const p = makePc(m.from)
          await p.setLocalDescription(await p.createOffer())
          send({ to: m.from, type: 'offer', data: p.localDescription })
          setStage({ kind: 'live', peer: st.peer, since: Date.now() })
        } else if (m.type === 'offer') {
          const p = pc.current ?? makePc(m.from)
          await p.setRemoteDescription(m.data as RTCSessionDescriptionInit)
          for (const i of pendingIce.current.splice(0)) await p.addIceCandidate(i)
          await p.setLocalDescription(await p.createAnswer())
          send({ to: m.from, type: 'answer', data: p.localDescription })
        } else if (m.type === 'answer') {
          await pc.current?.setRemoteDescription(m.data as RTCSessionDescriptionInit)
          for (const i of pendingIce.current.splice(0)) await pc.current?.addIceCandidate(i)
        } else if (m.type === 'cam') { setPeerCam(m.data as { on: boolean; front: boolean })
        } else if (m.type === 'ice') {
          const i = m.data as RTCIceCandidateInit
          if (pc.current?.remoteDescription) await pc.current.addIceCandidate(i); else pendingIce.current.push(i)
        }
      } catch { hang('The call could not connect.') }
    })
    c.subscribe(s => {
      if (s !== 'SUBSCRIBED') return
      void c.track({ name: me.name, busy: false, where: 'meet' })
      // Answered from the portal pop-up: pick the call up here at once.
      const u = new URL(window.location.href); const from = u.searchParams.get('answer')
      if (from && !answered.current) {
        answered.current = true
        window.history.replaceState(null, '', '/meet')
        setStage({ kind: 'ringing', peer: { ecode: from, name: u.searchParams.get('name') || from, busy: false } })
        setTimeout(() => void answerRef.current(), 0)
      }
    })
    ch.current = c
    return () => { void c.unsubscribe(); ch.current = null; stopAll() }
  }, [me]) // eslint-disable-line react-hooks/exhaustive-deps

  // Busy shows to the others while I am in a call.
  useEffect(() => {
    if (!me || !ch.current) return
    void ch.current.track({ name: me.name, where: 'meet', busy: stage.kind === 'live' || stage.kind === 'calling' || stage.kind === 'ringing' })
  }, [stage.kind, me])

  const call = async (peer: Peer) => {
    try { await media() } catch (e) { setStage({ kind: 'note', text: micWhy(e) }); return }
    setStage({ kind: 'calling', peer })
    send({ to: peer.ecode, type: 'ring' })
    // Not on Meet: a notification too, for a locked phone or another app (push meet_ring).
    if (!peer.inMeet) void supabase.functions.invoke('push', { body: { action: 'meet_ring', to: peer.ecode } }).catch(() => {})
  }
  const answer = async () => {
    const st = stageRef.current
    if (st.kind !== 'ringing') return
    try { await media() } catch (e) { send({ to: st.peer.ecode, type: 'decline' }); setStage({ kind: 'note', text: micWhy(e) }); return }
    makePc(st.peer.ecode)
    setStage({ kind: 'live', peer: st.peer, since: Date.now() })
    send({ to: st.peer.ecode, type: 'accept' })
  }

  answerRef.current = answer
  const toggleMic = () => { local.current?.getAudioTracks().forEach(t => { t.enabled = !mic }); setMic(!mic) }
  // The other side mirrors a front camera the way the sender sees it (the user, 15 Dec: "in opposite person my face is opposite").
  const tellCam = (on: boolean, front: boolean) => { const st = stageRef.current; if (st.kind === 'live') send({ to: st.peer.ecode, type: 'cam', data: { on, front } }) }
  const toggleCam = () => { local.current?.getVideoTracks().forEach(t => { t.enabled = !cam }); setCam(!cam); tellCam(!cam, !back) }
  const flip = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: back ? 'user' : 'environment', width: { ideal: 640 } } })
      const nt = s.getVideoTracks()[0]; nt.enabled = cam
      const old = local.current?.getVideoTracks()[0]
      await pc.current?.getSenders().find(x => x.track?.kind === 'video')?.replaceTrack(nt)
      if (old) { local.current?.removeTrack(old); old.stop() }
      local.current?.addTrack(nt)
      if (localV.current) localV.current.srcObject = local.current
      setBack(!back)
      tellCam(cam, back)
    } catch { /* keep the camera that works */ }
  }

  const mmss = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
  const inCall = stage.kind === 'live' || stage.kind === 'calling'

  if (denied) return <div className="meet-wrap"><p className="meet-muted">Cyrix Meet is in testing.</p><a className="meet-link" href="/">Back to the portal</a></div>
  return (
    <div className="meet-wrap">
      <header className="meet-head">
        <a href="/" aria-label="Back to the portal" className="meet-icon"><ArrowLeft size={20} /></a>
        <h1>Cyrix Meet</h1>
        <span className="meet-pill">Test</span>
      </header>

      {inCall || stage.kind === 'ringing' ? (
        <section className="meet-call">
          <video ref={remoteV} autoPlay playsInline muted className={`meet-remote${peerCam.front ? ' mirror' : ''}${peerCam.on ? '' : ' hide'}`} />
          {!peerCam.on && <span className="meet-avatar" aria-hidden="true">{stage.peer.name.split(/\s+/).filter(w => /^[A-Za-z]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'}</span>}
          <audio ref={remoteA} autoPlay />
          <div className="meet-over">
            <p className="meet-name">{stage.peer.name} <span>{stage.peer.ecode}</span></p>
            <p className="meet-state">{stage.kind === 'live' ? (net || mmss(now - stage.since)) : stage.kind === 'calling' ? 'Ringing…' : 'is calling you'}</p>
          </div>
          <video ref={localV} autoPlay playsInline muted className={`meet-local${cam ? '' : ' off'}${back ? '' : ' mirror'}`} />
          <div className="meet-bar">
            {stage.kind === 'ringing' ? (
              <>
                <CallBtn tone="red" label="Decline" onClick={() => hang('Call declined')}><PhoneOff size={28} /></CallBtn>
                <CallBtn tone="green" label="Answer" onClick={() => void answer()}><Phone size={28} /></CallBtn>
              </>
            ) : (
              <>
                <CallBtn tone={mic ? 'grey' : 'white'} label={mic ? 'Mute' : 'Unmute'} onClick={toggleMic}>{mic ? <Mic size={26} /> : <MicOff size={26} />}</CallBtn>
                <CallBtn tone={cam ? 'white' : 'grey'} label={cam ? 'Video off' : 'Video'} onClick={toggleCam}>{cam ? <Video size={26} /> : <VideoOff size={26} />}</CallBtn>
                {cam && <CallBtn tone="grey" label="Flip" onClick={() => void flip()}><SwitchCamera size={26} /></CallBtn>}
                <CallBtn tone="red" label="End" onClick={() => hang()}><PhoneOff size={28} /></CallBtn>
              </>
            )}
          </div>
        </section>
      ) : (
        <section>
          {stage.kind === 'note' && <p className="meet-note" role="status">{stage.text}</p>}
          <input className="meet-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search name or E-code" />
          <p className="meet-sub">People · {team.length}</p>
          <ul className="meet-list">
            {team
              .map(t => ({ ...t, on: peers.find(p => p.ecode === t.ecode) }))
              .filter(t => !q.trim() || `${t.name} ${t.ecode}`.toLowerCase().includes(q.trim().toLowerCase()))
              .sort((x, y) => Number(!!y.on) - Number(!!x.on) || x.name.localeCompare(y.name))
              .map(t => (
              <li key={t.ecode}>
                <span className={`meet-dot${!t.on ? ' off' : t.on.busy ? ' busy' : t.on.inMeet ? '' : ' away'}`} aria-hidden="true" />
                <span className="meet-who">{t.name} <span>{t.ecode}</span><small>{!t.on ? 'Offline' : t.on.busy ? 'On a call' : t.on.inMeet ? 'In Meet' : 'Signed in'}</small></span>
                {t.on?.busy ? null : (
                  <button type="button" className="meet-callbtn" onClick={() => void call(t.on ?? { ecode: t.ecode, name: t.name, busy: false })}><Video size={16} /> Call</button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/**
 * On every portal page for the test logins: shows the person as "Signed in" to the others, and pops up
 * an incoming call. Answer opens Cyrix Meet, which picks the call up at once.
 */
export function MeetPresence({ ecode, name }: { ecode: string; name: string }) {
  const [ring, setRing] = useState<{ ecode: string; name: string } | null>(null)
  const ch = useRef<RealtimeChannel | null>(null)
  useEffect(() => {
    if (!MEET_TEST.includes(ecode)) return
    const c = supabase.channel('cyrix-meet-demo', { config: { presence: { key: ecode }, broadcast: { self: false } } })
    c.on('broadcast', { event: 'm' }, ({ payload }) => {
      const m = payload as Msg
      if (m.to !== ecode) return
      if (m.type === 'ring') setRing({ ecode: m.from, name: m.name })
      if (m.type === 'end' || m.type === 'decline') setRing(r => (r?.ecode === m.from ? null : r))
    })
    c.subscribe(s => { if (s === 'SUBSCRIBED') void c.track({ name, busy: false, where: 'portal' }) })
    ch.current = c
    return () => { void c.unsubscribe(); ch.current = null }
  }, [ecode, name])
  if (!ring) return null
  const decline = () => { void ch.current?.send({ type: 'broadcast', event: 'm', payload: { to: ring.ecode, from: ecode, name, type: 'decline' } }); setRing(null) }
  return (
    <div className="meet-ring" role="alertdialog" aria-label="Incoming call">
      <span className="meet-who">{ring.name} <span>{ring.ecode}</span><small>is calling you</small></span>
      <button type="button" className="flex h-12 w-12 items-center justify-center rounded-full meet-red" onClick={decline} aria-label="Decline"><PhoneOff size={20} /></button>
      <a className="flex h-12 w-12 items-center justify-center rounded-full meet-green" href={`/meet?answer=${encodeURIComponent(ring.ecode)}&name=${encodeURIComponent(ring.name)}`} aria-label="Answer"><Phone size={20} /></a>
    </div>
  )
}

/** A round call button with its word under it, like a phone's own call screen. */
function CallBtn({ tone, label, onClick, children }: { tone: 'grey' | 'white' | 'red' | 'green'; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="meet-cb" onClick={onClick} aria-label={label}>
      <span className={`meet-cb-o meet-${tone}`}>{children}</span>
      <span className="meet-cb-l">{label}</span>
    </button>
  )
}
