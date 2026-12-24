import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/authStore';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Projects from './pages/Projects';
import ProjectDetail from './pages/ProjectDetail';
import Customers from './pages/Customers';
import CustomerDetail from './pages/CustomerDetail';
import Checklist from './pages/Checklist';
import Tickets from './pages/Tickets';
import Users from './pages/Users';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import Credentials from './pages/Credentials';
import CredentialsByCustomer from './pages/CredentialsByCustomer';
import { Suspense, lazy } from 'react';

// pages lourdes chargées à la demande (3D, graphiques)
const Agents = lazy(() => import('./pages/Agents'));
const AgentDetail = lazy(() => import('./pages/AgentDetail'));
const Monitoring = lazy(() => import('./pages/Monitoring'));
const Stats = lazy(() => import('./pages/Stats'));
const DailyCheck = lazy(() => import('./pages/DailyCheck'));
const Social = lazy(() => import('./pages/Social'));
const Deliverables = lazy(() => import('./pages/Deliverables'));
const page = (el: JSX.Element) => <Suspense fallback={<div className="p-6 text-sm text-gray-500">Chargement…</div>}>{el}</Suspense>;
import Layout from './components/Layout';
import PrivateRoute from './components/PrivateRoute';

function App() {
  const { user } = useAuthStore();

  return (
    <Router>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" /> : <Login />} />
        <Route
          path="/"
          element={
            <PrivateRoute>
              <Layout />
            </PrivateRoute>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="agents" element={page(<Agents />)} />
          <Route path="agents/:id" element={page(<AgentDetail />)} />
          <Route path="monitoring" element={page(<Monitoring />)} />
          <Route path="stats" element={page(<Stats />)} />
          <Route path="check-du-matin" element={page(<DailyCheck />)} />
          <Route path="social" element={page(<Social />)} />
          <Route path="livrables" element={page(<Deliverables />)} />
          <Route path="projects" element={<Projects />} />
          <Route path="projects/:id" element={<ProjectDetail />} />
          <Route path="customers" element={<Customers />} />
          <Route path="customers/:id" element={<CustomerDetail />} />
          <Route path="checklist" element={<Checklist />} />
          <Route path="tickets" element={<Tickets />} />
          <Route path="reports" element={<Reports />} />
          <Route path="credentials" element={<Credentials />} />
          <Route path="credentials/:customerId" element={<CredentialsByCustomer />} />
          <Route path="settings" element={<Settings />} />
          <Route path="users" element={<Users />} />
        </Route>
      </Routes>
    </Router>
  );
}

export default App;


