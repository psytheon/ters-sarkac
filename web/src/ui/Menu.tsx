import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

/** Yukarı açılan seçim menüsü. */
export function Menu<T extends string>({ label, value, items, onPick, wide }: { label: string; value: T; items: { id: T; name: string; note?: string }[]; onPick: (id: T) => void; wide?: boolean }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus() } }
    addEventListener('pointerdown', out); addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div className={`menu${wide ? ' wide' : ''}`} ref={box}>
      <button className="menu-btn" aria-expanded={open} aria-label={`${label}: ${items.find((i) => i.id === value)?.name}`} onClick={() => setOpen(!open)}>
        <span>{wide ? items.find((i) => i.id === value)?.name : label}</span><Icon n="up" />
      </button>
      {open && <div className="pop">{items.map((i) => (
        <button key={i.id} aria-pressed={i.id === value} onClick={() => { onPick(i.id); setOpen(false) }}><b>{i.name}</b>{i.note && <small>{i.note}</small>}</button>
      ))}</div>}
    </div>
  )
}
