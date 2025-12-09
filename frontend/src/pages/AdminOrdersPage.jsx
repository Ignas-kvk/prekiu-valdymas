import { useEffect, useState } from 'react'
import { getAdminOrders, updateOrderStatus } from '../services/api'
import { useCallback } from 'react'

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'Visi' },
  { value: 'New', label: 'Naujas' },
  { value: 'Picking', label: 'Ruošiama' },
  { value: 'Shipped', label: 'Siunčiama' },
  { value: 'Delivered', label: 'Baigta' },
  { value: 'Cancelled', label: 'Atšaukta' }
]

const STATUS_LABEL = STATUS_OPTIONS.reduce((map, s) => {
  if (s.value !== 'ALL') map[s.value] = s.label
  return map
}, {})

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState([])
  const [filterStatus, setFilterStatus] = useState('ALL')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [updatingId, setUpdatingId] = useState(null)
  const [statusDraft, setStatusDraft] = useState({}) // id -> new status

 const loadOrders = useCallback(async () => {
  setLoading(true)
  try {
    const data = await getAdminOrders({
      status: filterStatus,
      search: search || undefined
    })
    setOrders(data)
  } catch (e) {
    console.error(e)
    alert('Nepavyko įkelti užsakymų')
  } finally {
    setLoading(false)
  }
}, [filterStatus, search])

useEffect(() => {
  loadOrders()
}, [loadOrders])

  const applyFilters = () => {
    loadOrders()
  }

  const handleStatusChange = (orderId, value) => {
    setStatusDraft(prev => ({ ...prev, [orderId]: value }))
  }

  const saveStatus = async (order) => {
    const newStatus = statusDraft[order.id] || order.status
    if (newStatus === order.status) {
      alert('Statusas nepasikeitė')
      return
    }
    setUpdatingId(order.id)
    try {
      await updateOrderStatus(order.id, newStatus)
      await loadOrders()
      alert('Statusas atnaujintas')
    } catch (e) {
      console.error(e)
      alert('Nepavyko atnaujinti statuso')
    } finally {
      setUpdatingId(null)
    }
  }

  return (
    <div>
      <h3>Užsakymų valdymas</h3>

      <div style={{display:'flex', gap:12, marginBottom:16, flexWrap:'wrap'}}>
        <div>
          <label>
            Statusas:{' '}
            <select
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
            >
              {STATUS_OPTIONS.map(s => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </label>
        </div>
        <div>
          <label>
            Paieška pagal kodą:{' '}
            <input
              placeholder="pvz. ORD-2025-000001"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </label>
        </div>
        <button onClick={applyFilters} disabled={loading}>
          {loading ? 'Kraunama...' : 'Taikyti filtrus'}
        </button>
      </div>

      {orders.length === 0 ? (
        <p>{loading ? 'Kraunama...' : 'Užsakymų nėra.'}</p>
      ) : (
        <table width="100%" style={{borderCollapse:'collapse'}}>
          <thead>
            <tr>
              <th align="left">Kodas</th>
              <th align="left">Klientas</th>
              <th align="left">Suma</th>
              <th align="left">Data</th>
              <th align="left">Statusas</th>
              <th align="left">Eilučių sk.</th>
              <th align="left">Veiksmai</th>
            </tr>
          </thead>
          <tbody>
            {orders.map(o => {
              const currentStatus = statusDraft[o.id] || o.status
              const created = o.created_at
                ? new Date(o.created_at).toLocaleString()
                : ''
              return (
                <tr key={o.id}>
                  <td>{o.external_number}</td>
                  <td>{o.email || '—'}</td>
                  <td>{Number(o.total_amount).toFixed(2)} €</td>
                  <td>{created}</td>
                  <td>
                    <select
                      value={currentStatus}
                      onChange={e => handleStatusChange(o.id, e.target.value)}
                    >
                      {STATUS_OPTIONS
                        .filter(s => s.value !== 'ALL')
                        .map(s => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                    </select>
                  </td>
                  <td align="center">{o.items_count}</td>
                  <td>
                    <button
                      onClick={() => saveStatus(o)}
                      disabled={updatingId === o.id}
                    >
                      {updatingId === o.id ? 'Saugoma...' : 'Išsaugoti statusą'}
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
