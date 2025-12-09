import axios from 'axios'
const api = axios.create({ baseURL: import.meta.env.VITE_API_URL })

export const getProducts = () => api.get('/products').then(r => r.data)
export const getEffectivePrices = () => api.get('/effective-prices').then(r=>r.data).catch(()=>[])
export const createOrder = (payload) => api.post('/orders', payload).then(r=>r.data)
export const trackOrder = (number, email) => api.get('/orders/track', { params: { number, email }}).then(r=>r.data)
export async function createProductWithPrice(payload) {
  // payload: { sku, name, description, base_price, valid_from? }
  const { data } = await api.post('/admin/products', payload);
  return data;
}
export async function getAdminProducts() {
  const { data } = await api.get('/admin/products');
  return data;
}

export async function updateProduct(id, payload) {
  const { data } = await api.put(`/admin/products/${id}`, payload);
  return data;
}

export async function deleteProduct(id) {
  const { data } = await api.delete(`/admin/products/${id}`);
  return data;
}
export async function getAdminOrders(params = {}) {
  const { data } = await api.get('/admin/orders', { params });
  return data;
}

export async function updateOrderStatus(id, status) {
  const { data } = await api.put(`/admin/orders/${id}/status`, { status });
  return data;
}

export async function getAdminPromotions() {
  const { data } = await api.get('/admin/promotions');
  return data;
}

export async function createPromotion(payload) {
  // payload: { name, type, value, starts_at?, ends_at?, product_ids? }
  const { data } = await api.post('/admin/promotions', payload);
  return data;
}

export async function deletePromotion(id) {
  const { data } = await api.delete(`/admin/promotions/${id}`);
  return data;
}



export default api
