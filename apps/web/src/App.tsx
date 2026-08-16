import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { ProtectedRoute } from './components/ProtectedRoute'
import { LoadingSpinner } from './components/ui/LoadingSpinner'
import { Toaster } from 'sonner'

const SignInPage = lazy(() => import('./pages/SignInPage'))
const SignUpPage = lazy(() => import('./pages/SignUpPage'))
const EventsListPage = lazy(() => import('./pages/EventsListPage'))

const queryClient = new QueryClient()

function RootRedirect() {
  const { user, loading } = useAuth()
  if (loading) return <LoadingSpinner fullScreen />
  return <Navigate to={user ? '/events' : '/signin'} replace />
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Toaster position="bottom-right" richColors />
        <BrowserRouter>
          <Suspense fallback={<LoadingSpinner fullScreen />}>
            <Routes>
              {/* Public Auth Routes */}
              <Route path="/signin" element={<SignInPage />} />
              <Route path="/signup" element={<SignUpPage />} />

              {/* Protected Routes */}
              <Route
                path="/events"
                element={
                  <ProtectedRoute>
                    <EventsListPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/events/:id"
                element={
                  <ProtectedRoute>
                    <div className="p-8 text-neutral-100 min-h-screen bg-neutral-950">
                      <h1 className="text-2xl font-bold">Event Space Detail</h1>
                      <p className="text-neutral-400 mt-2">Event detail</p>
                    </div>
                  </ProtectedRoute>
                }
              />

              {/* Default Redirect */}
              <Route path="/" element={<RootRedirect />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}
export default App
