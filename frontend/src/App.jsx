import { Routes, Route, Link } from 'react-router-dom'
import Catalog from './pages/Catalog.jsx'
import OrderTracking from './pages/OrderTracking.jsx'
import CartPage from './pages/CartPage.jsx'
import NewProductPage from './pages/NewProductPage'
import AdminOrdersPage from './pages/AdminOrdersPage'
import AdminPromotionsPage from './pages/AdminPromotionsPage'

export default function App() {
  return (
    <div style={{maxWidth: 1000, margin: '0 auto', padding: 16}}>
      <header style={{display:'flex', gap:16, alignItems:'center'}}>
        <h2 style={{marginRight:'auto'}}>Prekių valdymo IS</h2>
        <Link to="/">Katalogas</Link>
        <Link to="/cart">Krepšelis</Link>
        <Link to="/track">Užsakymo sekimas</Link>
        <Link to="/admin/new-product">Nauja prekė</Link>
        <Link to="/admin/orders">Užsakymai</Link>
        <a href="/admin/promotions">Akcijų valdymas</a>
      </header>
      <Routes>
        <Route path="/" element={<Catalog />} />
        <Route path="/cart" element={<CartPage />} />
        <Route path="/track" element={<OrderTracking />} />
        <Route path="/admin/new-product" element={<NewProductPage />} />
        <Route path="/admin/orders" element={<AdminOrdersPage />} />
        <Route path="/admin/promotions" element={<AdminPromotionsPage />} />
      </Routes>
    </div>
  )
}
