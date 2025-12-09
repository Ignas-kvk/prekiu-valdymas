import { useEffect, useState } from 'react'
import {
  createProductWithPrice,
  getAdminProducts,
  updateProduct,
  deleteProduct
} from '../services/api'

export default function NewProductPage() {
  const [sku, setSku] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [validFrom, setValidFrom] = useState('')
  const [loading, setLoading] = useState(false)

  const [products, setProducts] = useState([])
  const [editingId, setEditingId] = useState(null)

  const loadProducts = async () => {
    const list = await getAdminProducts()
    setProducts(list)
  }

  useEffect(() => {
    loadProducts()
  }, [])

  const resetForm = () => {
    setSku('')
    setName('')
    setDescription('')
    setPrice('')
    setValidFrom('')
    setEditingId(null)
  }

  const submit = async () => {
    if (!sku || !name || (!price && !editingId)) {
      alert('Užpildykite SKU, pavadinimą ir kainą (kainą privaloma nurodyti kuriant naują prekę)')
      return
    }

    setLoading(true)
    try {
      if (editingId) {
        // atnaujinam esamą prekę
        const payload = {
          sku,
          name,
          description,
          base_price: price !== '' ? Number(price) : undefined
        }
        await updateProduct(editingId, payload)
        alert('Prekė atnaujinta')
      } else {
        // kuriam naują prekę
        const payload = {
          sku,
          name,
          description,
          base_price: Number(price),
          valid_from: validFrom || undefined
        }
        const res = await createProductWithPrice(payload)
        if (!res?.success) {
          alert('Nepavyko sukurti prekės')
          return
        }
        alert(`Prekė sukurta (ID: ${res.product_id})`)
      }
      await loadProducts()
      resetForm()
    } catch (e) {
      console.error(e)
      alert('Įvyko klaida saugant prekę')
    } finally {
      setLoading(false)
    }
  }

  const startEdit = (p) => {
    setEditingId(p.id)
    setSku(p.sku)
    setName(p.name)
    setDescription(p.description || '')
    setPrice(p.effective_price != null ? String(p.effective_price) : '')
    setValidFrom('')
  }

  const handleDelete = async (id) => {
    if (!window.confirm('Ar tikrai ištrinti šią prekę?')) return
    try {
      const res = await deleteProduct(id)
      if (!res?.success) {
        alert(res?.error || 'Nepavyko ištrinti prekės')
        return
      }
      await loadProducts()
      if (editingId === id) resetForm()
    } catch (e) {
      console.error(e)
      alert('Nepavyko ištrinti prekės (galbūt ji jau naudota užsakymuose)')
    }
  }

  return (
    <div>
      <h3>{editingId ? 'Redaguoti prekę' : 'Nauja prekė'}</h3>
      <div style={{display:'flex', flexDirection:'column', gap:8, maxWidth:400}}>
        <label>
          SKU:<br />
          <input value={sku} onChange={e=>setSku(e.target.value)} />
        </label>
        <label>
          Pavadinimas:<br />
          <input value={name} onChange={e=>setName(e.target.value)} />
        </label>
        <label>
          Aprašymas (nebūtina):<br />
          <textarea value={description} onChange={e=>setDescription(e.target.value)} />
        </label>
        <label>
          Kaina (EUR):<br />
          <input
            type="number"
            step="0.01"
            value={price}
            onChange={e=>setPrice(e.target.value)}
          />
        </label>
        {!editingId && (
          <label>
            Galioja nuo (nebūtina):<br />
            <input
              type="datetime-local"
              value={validFrom}
              onChange={e=>setValidFrom(e.target.value)}
            />
          </label>
        )}
        <div style={{display:'flex', gap:8, marginTop:8}}>
          <button onClick={submit} disabled={loading}>
            {loading ? 'Saugoma...' : (editingId ? 'Išsaugoti pakeitimus' : 'Sukurti prekę')}
          </button>
          {editingId && (
            <button type="button" onClick={resetForm}>
              Atšaukti redagavimą
            </button>
          )}
        </div>
      </div>

      <hr style={{margin:'24px 0'}} />

      <h3>Prekių sąrašas</h3>
      {products.length === 0 ? (
        <p>Dar nėra prekių.</p>
      ) : (
        <table width="100%" style={{borderCollapse:'collapse'}}>
          <thead>
            <tr>
              <th align="left">ID</th>
              <th align="left">SKU</th>
              <th align="left">Pavadinimas</th>
              <th align="left">Kaina (EUR)</th>
              <th align="left">Veiksmai</th>
            </tr>
          </thead>
          <tbody>
            {products.map(p => (
              <tr key={p.id}>
                <td>{p.id}</td>
                <td>{p.sku}</td>
                <td>{p.name}</td>
                <td>{p.effective_price != null ? Number(p.effective_price).toFixed(2) : '—'}</td>
                <td>
                  <button onClick={() => startEdit(p)}>Redaguoti</button>{' '}
                  <button onClick={() => handleDelete(p.id)}>Ištrinti</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
