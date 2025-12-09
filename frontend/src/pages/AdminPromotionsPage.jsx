import { useEffect, useState } from 'react'
import { getAdminProducts, getAdminPromotions, createPromotion, deletePromotion } from '../services/api'

const PROMO_TYPES = [
  { value: 'PERCENT', label: 'Procentinė nuolaida (%)' },
  { value: 'FIXED', label: 'Fiksuota suma (€)' }
]

export default function AdminPromotionsPage() {
  const [products, setProducts] = useState([])
  const [promotions, setPromotions] = useState([])

  // formos laukeliai
  const [name, setName] = useState('')
  const [type, setType] = useState('PERCENT')
  const [value, setValue] = useState('')
  const [startsAt, setStartsAt] = useState('')
  const [endsAt, setEndsAt] = useState('')
  const [selectedProductIds, setSelectedProductIds] = useState([])

  const [loading, setLoading] = useState(false)

  const productMap = products.reduce((acc, p) => {
    acc[p.id] = p
    return acc
  }, {})

  const loadData = async () => {
    try {
      const [prod, promos] = await Promise.all([
        getAdminProducts(),
        getAdminPromotions()
      ])
      setProducts(prod)
      setPromotions(promos)
    } catch (e) {
      console.error(e)
      alert('Nepavyko užkrauti duomenų apie prekes/akcijas')
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const toggleProduct = (id) => {
    setSelectedProductIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    )
  }

  const resetForm = () => {
    setName('')
    setType('PERCENT')
    setValue('')
    setStartsAt('')
    setEndsAt('')
    setSelectedProductIds([])
  }

  const submit = async () => {
    if (!name || !type || value === '') {
      alert('Užpildykite pavadinimą, tipą ir nuolaidos dydį')
      return
    }

    const numVal = Number(value)
    if (!Number.isFinite(numVal) || numVal < 0) {
      alert('Nuolaidos reikšmė turi būti teigiamas skaičius')
      return
    }

    setLoading(true)
    try {
      const payload = {
        name,
        type,
        value: numVal,
        starts_at: startsAt || undefined,
        ends_at: endsAt || undefined,
        product_ids: selectedProductIds
      }
      const res = await createPromotion(payload)
      if (!res?.success) {
        alert('Nepavyko sukurti akcijos')
        return
      }
      alert('Akcija sukurta')
      resetForm()
      await loadData()
    } catch (e) {
      console.error(e)
      alert('Įvyko klaida kuriant akciją')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div>
      <h3>Akcijų valdymas</h3>

      {/* Naujos akcijos forma */}
      <div style={{display:'flex', flexDirection:'column', gap:8, maxWidth:500, padding:12, border:'1px solid #ddd', borderRadius:8, marginBottom:24}}>
        <h4>Nauja akcija</h4>

        <label>
          Pavadinimas:<br />
          <input value={name} onChange={e=>setName(e.target.value)} />
        </label>

        <label>
          Tipas:<br />
          <select value={type} onChange={e=>setType(e.target.value)}>
            {PROMO_TYPES.map(t => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </label>

        <label>
          Nuolaidos dydis:<br />
          <input
            type="number"
            step="0.01"
            value={value}
            onChange={e=>setValue(e.target.value)}
          />
        </label>

        <label>
          Galioja nuo (nebūtina):<br />
          <input
            type="datetime-local"
            value={startsAt}
            onChange={e=>setStartsAt(e.target.value)}
          />
        </label>

        <label>
          Galioja iki (nebūtina):<br />
          <input
            type="datetime-local"
            value={endsAt}
            onChange={e=>setEndsAt(e.target.value)}
          />
        </label>

        <div>
          <div style={{marginBottom:4}}>Taikoma prekėms:</div>
          {products.length === 0 ? (
            <i>Dar nėra prekių.</i>
          ) : (
            <div style={{maxHeight:160, overflowY:'auto', border:'1px solid #eee', padding:8, borderRadius:4}}>
              {products.map(p => (
                <label key={p.id} style={{display:'block'}}>
                  <input
                    type="checkbox"
                    checked={selectedProductIds.includes(p.id)}
                    onChange={() => toggleProduct(p.id)}
                  />{' '}
                  {p.name} (SKU: {p.sku})
                </label>
              ))}
            </div>
          )}
        </div>

        <div style={{display:'flex', gap:8, marginTop:8}}>
          <button onClick={submit} disabled={loading}>
            {loading ? 'Saugoma...' : 'Sukurti akciją'}
          </button>
          <button type="button" onClick={resetForm}>
            Išvalyti formą
          </button>
        </div>
      </div>

      {/* Esamų akcijų sąrašas */}
      <h4>Esamos akcijos</h4>
      {promotions.length === 0 ? (
        <p>Akcijų nėra.</p>
      ) : (
        <table width="100%" style={{borderCollapse:'collapse'}}>
          <thead>
            <tr>
              <th align="left">ID</th>
              <th align="left">Pavadinimas</th>
              <th align="left">Tipas</th>
              <th align="left">Reikšmė</th>
              <th align="left">Laikotarpis</th>
              <th align="left">Aktyvi</th>
              <th align="left">Prekės</th>
            </tr>
          </thead>
          <tbody>
            {promotions.map(pr => {
              const valStr = pr.type === 'PERCENT'
                ? `${Number(pr.value).toFixed(2)} %`
                : `${Number(pr.value).toFixed(2)} €`

              const periodStr = [
                pr.starts_at ? new Date(pr.starts_at).toLocaleString() : null,
                pr.ends_at ? new Date(pr.ends_at).toLocaleString() : null
              ].filter(Boolean).join(' – ')

              const productNames = (pr.product_ids || [])
                .map(id => productMap[id]?.name || `#${id}`)
                .join(', ')

return (
  <tr key={pr.id}>
    <td>{pr.id}</td>
    <td>{pr.name}</td>
    <td>{pr.type}</td>
    <td>{valStr}</td>
    <td>{periodStr || 'Nenurodytas'}</td>
    <td>{pr.active ? 'Taip' : 'Ne'}</td>
    <td>{productNames || 'Nepriskirta'}</td>
    <td>
      <button
        style={{ background:'red', color:'white' }}
        onClick={async () => {
          if (!confirm('Ar tikrai ištrinti šią akciją?')) return;
          try {
            await deletePromotion(pr.id);
            alert('Akcija ištrinta');
            await loadData();
          } catch (e) {
            console.error(e);
            alert('Nepavyko ištrinti akcijos');
          }
        }}
      >
        Ištrinti
      </button>
    </td>
  </tr>
)

            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
