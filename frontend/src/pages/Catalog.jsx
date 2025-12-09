import { useEffect, useState } from 'react'
import { getProducts, getEffectivePrices } from '../services/api'

export default function Catalog() {
  const [items, setItems] = useState([])
  const [priceInfo, setPriceInfo] = useState({}) // id -> info object

  useEffect(() => {
    getProducts().then(setItems)
    getEffectivePrices().then(rows => {
      const map = {}
      rows.forEach(r => {
        map[r.product_id] = {
          base: Number(r.base_price),
          effective: Number(r.effective_price),
          promoName: r.promo_name,
          promoType: r.promo_type,
          promoValue: r.promo_value
        }
      })
      setPriceInfo(map)
    })
  }, [])

  const addToCart = (p) => {
    const info = priceInfo[p.id] || {}
    const effective = info.effective ?? 0

    const cart = JSON.parse(localStorage.getItem('cart') || '[]')
    const exists = cart.find(x => x.product_id === p.id)

    if (exists) exists.qty += 1
    else cart.push({
      product_id: p.id,
      name: p.name,
      sku: p.sku,
      qty: 1,
      price: effective
    })

    localStorage.setItem('cart', JSON.stringify(cart))
    alert('Įdėta į krepšelį')
  }

  return (
    <div>
      <h3>Katalogas</h3>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(240px,1fr))',
        gap: 16
      }}>
        {items.map(p => {
          const info = priceInfo[p.id] || {}
          const base = info.base
          const eff = info.effective
          const hasPromo = eff < base

          return (
            <div key={p.id} style={{
              border: '1px solid #ddd',
              borderRadius: 8,
              padding: 12
            }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>{p.name}</div>
              <div>SKU: {p.sku}</div>

              <div style={{ margin: '8px 0' }}>
                {hasPromo ? (
                  <>
                    <div style={{ color: 'red', fontWeight: 600 }}>
                      Akcija! {info.promoName}
                    </div>
                    <div>
                      <span style={{ textDecoration: 'line-through', opacity: 0.6 }}>
                        {base.toFixed(2)} €
                      </span>
                    </div>
                    <div>
                      <b>{eff.toFixed(2)} €</b>
                    </div>
                  </>
                ) : (
                  <b>{base ? base.toFixed(2) : '—'} €</b>
                )}
              </div>

              <button onClick={() => addToCart(p)}>Į krepšelį</button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
