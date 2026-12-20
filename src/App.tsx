import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { BrandLogo } from './components/common/BrandLogo';
import { FirebaseErrorBoundary } from './components/common/FirebaseErrorBoundary';
import { ToastProvider } from './components/common/ToastProvider';
import { GuruDashboard } from './components/guru/GuruDashboard';
import { LoginView } from './components/LoginView';
import { SiswaDashboard } from './components/siswa/SiswaDashboard';
import { cbtApi, getStoredSessionToken, setStoredSessionToken } from './services/api';
import type { BootstrapPayload } from './types/cbt';

function AppContent() {
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [initializing, setInitializing] = useState(true);

  const loadBootstrap = useCallback(async () => {
    const token = getStoredSessionToken();
    if (!token) {
      setBootstrap(null);
      setInitializing(false);
      return;
    }

    try {
      const data = await cbtApi.bootstrap();
      setBootstrap(data);
    } catch {
      setStoredSessionToken(null);
      setBootstrap(null);
    } finally {
      setInitializing(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  function handleAuthenticated(sessionToken: string, data: BootstrapPayload) {
    setStoredSessionToken(sessionToken);
    setBootstrap(data);
  }

  async function handleLogout() {
    try {
      await cbtApi.logout();
    } catch {
      // Proceed clearing local session even if server already expired
    } finally {
      setStoredSessionToken(null);
      setBootstrap(null);
    }
  }

  if (initializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F7FC] px-4">
        <div className="cbt-card w-full max-w-xs space-y-4 p-8 text-center">
          <div className="flex justify-center">
            <BrandLogo variant="light" />
          </div>
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-slate-200 border-t-[#2563EB]" />
          <p className="text-xs font-medium text-[#64748B]">Memuat ruang kerja CendekiaCBT...</p>
        </div>
      </div>
    );
  }

  if (!bootstrap) {
    return <LoginView onAuthenticated={handleAuthenticated} />;
  }

  switch (bootstrap.user.role) {
    case 'ADMIN':
      return (
        <AdminDashboard
          data={bootstrap}
          onRefresh={loadBootstrap}
          onLogout={() => void handleLogout()}
        />
      );
    case 'GURU':
      return (
        <GuruDashboard
          data={bootstrap}
          onRefresh={loadBootstrap}
          onLogout={() => void handleLogout()}
        />
      );
    case 'SISWA':
      return (
        <SiswaDashboard
          data={bootstrap}
          onRefresh={loadBootstrap}
          onLogout={() => void handleLogout()}
        />
      );
  }
}

export default function App() {
  return (
    <FirebaseErrorBoundary>
      <ToastProvider>
        <AppContent />
      </ToastProvider>
    </FirebaseErrorBoundary>
  );
}
