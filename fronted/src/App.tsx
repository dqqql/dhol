import { lazy, Suspense } from 'react'

const DesktopApp = lazy(() => import('./desktop/DesktopApp'))
const TableDashboard = lazy(() => import('./table/TableDashboard'))
const AdminDashboard = lazy(() => import('./desktop/admin/AdminDashboard'))

export default function App() {
  const admin = window.location.pathname === '/admin' || new URLSearchParams(window.location.search).get('admin') === '1'
  const table = window.location.pathname === '/table'
  return <Suspense fallback={<main>正在加载…</main>}>{admin ? <AdminDashboard /> : table ? <TableDashboard /> : <DesktopApp />}</Suspense>
}
