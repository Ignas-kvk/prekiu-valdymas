import { useState } from 'react'
import { trackOrder } from '../services/api'

export default function OrderTracking() {
  const [number, setNumber] = useState('')
  const [email, setEmail] = useState('')
  const [data, setData] = useState(null)

  const search = async () => {
    try {
      const r = await trackOrder(number, email)
      setData(r || {})
    } catch {
      alert('Nerasta')
      setData(null)
    }
  }

  return (
    <div>
      <h3>Užsakymo sekimas</h3>
      <div style={{display:'flex', gap:8, marginBottom:12}}>
        <input placeholder="ORD-2025-000001" value={number} onChange={e=>setNumber(e.target.value)} />
        <input placeholder="el. paštas" value={email} onChange={e=>setEmail(e.target.value)} />
        <button onClick={search}>Ieškoti</button>
      </div>
      {data && (
        <div style={{border:'1px solid #ddd', borderRadius:8, padding:12}}>
          <div><b>Užsakymas:</b> {data.external_number}</div>
          <div><b>Būsena:</b> {data.status}</div>
          {data.timeline && (
            <>
              <div style={{marginTop:8}}><b>Istorija:</b></div>
              <ul>
                {data.timeline.map((h,i)=>(
                  <li key={i}>{new Date(h.changed_at).toLocaleString()} – {h.status} {h.note?`(${h.note})`:''}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  )
}
