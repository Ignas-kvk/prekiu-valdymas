import { useEffect, useState } from 'react'
import { createOrder, getEffectivePrices } from '../services/api'

export default function CartPage() {
  const [cart, setCart] = useState([])
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [priceInfo, setPriceInfo] = useState({}) // product_id -> { base, effective }

  useEffect(() => {
    const saved = JSON.parse(localStorage.getItem('cart') || '[]')
    setCart(saved)

    // Užkraunam kainas (bazines ir su akcija)
    getEffectivePrices()
      .then(rows => {
        const map = {}
        rows.forEach(r => {
          map[r.product_id] = {
            base: Number(r.base_price),
            effective: Number(r.effective_price)
          }
        })
        setPriceInfo(map)
      })
      .catch(err => {
        console.error('getEffectivePrices error:', err)
      })
  }, [])

  const saveCart = (items) => {
    setCart(items)
    localStorage.setItem('cart', JSON.stringify(items))
  }

  const removeItem = (index) => {
    const updated = cart.filter((_, i) => i !== index)
    saveCart(updated)
  }

  // Bendras mokėtinas pagal KAINĄ SU AKCIJA
  const total = cart.reduce((s, x) => {
    const info = priceInfo[x.product_id] || {}
    const eff = Number(info.effective ?? x.price)
    const qty = Number(x.qty) || 1
    return s + eff * qty
  }, 0)

  const submit = async () => {
    if (!email) {
      alert('Įveskite el. paštą')
      return
    }
    if (!cart.length) {
      alert('Krepšelis tuščias')
      return
    }

    setLoading(true)
    try {
      const payload = {
        client: { email },
        items: cart.map(x => ({
          product_id: x.product_id,
          qty: Number(x.qty) || 1
        }))
      }

      const res = await createOrder(payload)

      if (!res || !res.success) {
        console.error('createOrder response:', res)
        alert('Nepavyko sukurti užsakymo')
        return
      }

      alert(`Užsakymas sukurtas: ${res.external_number}`)
      localStorage.removeItem('cart')
      setCart([])
      setEmail('')
    } catch (err) {
      console.error('submit error:', err)
      alert('Įvyko klaida pateikiant užsakymą')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div>
      <h3>Krepšelis</h3>

      {cart.length === 0 ? (
        <p>Tuščia</p>
      ) : (
        <>
          <table width="100%" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th align="left">Prekė</th>
                <th>SKU</th>
                <th>Kiekis</th>
                <th>Kaina be akcijos</th>
                <th>Kaina su akcija</th>
                <th>Veiksmai</th>
              </tr>
            </thead>
            <tbody>
              {cart.map((x, i) => {
                const qty = Number(x.qty) || 1
                const info = priceInfo[x.product_id] || {}
                const base = Number(info.base ?? x.price)
                const eff = Number(info.effective ?? x.price)

                return (
                  <tr key={i}>
                    <td>{x.name}</td>
                    <td align="center">{x.sku}</td>
                    <td align="center">{qty}</td>
                    <td align="right">
                      {Number.isFinite(base) ? base.toFixed(2) : '—'} €
                    </td>
                    <td align="right">
                      {Number.isFinite(eff) ? eff.toFixed(2) : '—'} €
                    </td>
                    <td align="center">
                      <button onClick={() => removeItem(i)}>
                        Šalinti
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <div style={{ textAlign: 'right', marginTop: 12 }}>
            Iš viso (su akcijomis): <b>{total.toFixed(2)} €</b>
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <input
              placeholder="Jūsų el. paštas"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
            <button onClick={submit} disabled={loading}>
              {loading ? 'Pateikiama...' : 'Pateikti užsakymą'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
