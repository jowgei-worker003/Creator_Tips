import { useCallback, useEffect, useState } from 'react';
import { AuthProvider } from './context/AuthContext.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { CreatorPublicPage } from './pages/CreatorPublicPage.tsx';
import { AdminConsolePage } from './pages/AdminConsolePage.tsx';
import { PaymentCallbackPage } from './pages/PaymentCallbackPage.tsx';
import { PolicyPage } from './pages/PolicyPage.tsx';

function getCurrentPath(): string {
  return window.location.pathname.replace(/\/+$/, '') || '/';
}

function AppRouter() {
  const [pathname, setPathname] = useState<string>(getCurrentPath);

  useEffect(() => {
    const onPopState = () => setPathname(getCurrentPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    const target = nextPath.startsWith('/') ? nextPath : `/${nextPath}`;
    if (target !== window.location.pathname + window.location.search) {
      window.history.pushState({}, '', target);
    }
    setPathname(target.split('?')[0].replace(/\/+$/, '') || '/');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  if (pathname === '/') {
    return <HomePage onNavigate={navigate} />;
  }

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return <AdminConsolePage onNavigate={navigate} />;
  }

  if (pathname === '/payment/callback') {
    return <PaymentCallbackPage onNavigate={navigate} />;
  }

  if (pathname === '/policy' || pathname === '/refund-policy') {
    return <PolicyPage onNavigate={navigate} />;
  }

  // Dynamic individual creator page: domain.com/:slug (e.g. /sarah, /sierra, /amara)
  const slug = pathname.slice(1).split('/')[0];
  return <CreatorPublicPage slug={slug} onNavigate={navigate} />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
