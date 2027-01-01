import React, { Suspense, lazy, useEffect, useState } from 'react';
import { clearResume, readResume, saveResume } from './lib/resume';
import { scrollAppToTop } from './lib/shell';
import { isSupabaseConfigured } from './lib/supabase';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ArrowLeft } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { RovaMapsProvider } from './context/MapsContext';
import { RovaAppProvider, useRovaApp } from './context/RovaAppContext';
import { AccountSectionId } from './components/account/accountTypes';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RoleOnboarding } from './components/RoleOnboardingModal';
import { FloatingBottomNav } from './components/InterfaceExplorerBar';
import type { PrimaryTab } from './components/InterfaceExplorerBar';
import { DeliveryComposerSheet } from './components/DeliveryComposerSheet';
import { RideComposerSheet } from './components/RideComposerSheet';
import { LiveTrackingWindow } from './components/LiveTrackingWindow';
import { LiveNotificationBanner } from './components/LiveNotificationBanner';
import { RovaSplashScreen } from './components/RovaSplashScreen';
import { SupportSheet } from './components/UtilitySheets';
import { AuthSheet } from './components/AuthSheet';
import { ToastBanner } from './components/ToastBanner';

const DriverSpace = lazy(() => import('./pages/DriverSpace').then((m) => ({ default: m.DriverSpace })));
const VehicleReviews = lazy(() => import('./components/VehicleReviews').then((m) => ({ default: m.VehicleReviews })));
const RovaHomeView = lazy(() => import('./pages/RovaHomeView').then((m) => ({ default: m.RovaHomeView })));
const RidesView = lazy(() => import('./pages/RidesView').then((m) => ({ default: m.RidesView })));
const RovaAccountView = lazy(() => import('./pages/RovaAccountView').then((m) => ({ default: m.RovaAccountView })));

const DriverWorkspace = lazy(() =>
  import('./pages/DriverWorkspace').then((m) => ({ default: m.DriverWorkspace }))
);
const OperationsCenter = lazy(() =>
  import('./pages/OperationsCenter').then((m) => ({ default: m.OperationsCenter }))
);

type SecondaryWorkspace = 'none' | 'driver' | 'operations';

function readUrlState(): {
  tab: PrimaryTab;
  workspace: SecondaryWorkspace;
  trackToken: string;
} {
  try {
    const params = new URLSearchParams(window.location.search);
    const track = params.get('track')?.trim() || '';
    if (track) {
      // Open tracking directly inside the unified fixed window on top of the main app
      return { tab: 'home', workspace: 'none', trackToken: track };
    }
    const ws = params.get('workspace');
    if (ws === 'driver' || ws === 'operations') {
      return { tab: 'account', workspace: ws, trackToken: '' };
    }
    const tabParam = params.get('tab');
    const tab: PrimaryTab =
      tabParam === 'account'
        ? 'account'
        : tabParam === 'rides' || tabParam === 'shipments' || tabParam === 'activity'
        ? 'rides'
        : 'home';
    return { tab, workspace: 'none', trackToken: '' };
  } catch {
    return { tab: 'home', workspace: 'none', trackToken: '' };
  }
}

function pushUrlState(tab: PrimaryTab, workspace: SecondaryWorkspace, trackToken: string) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('tab');
    url.searchParams.delete('workspace');
    url.searchParams.delete('track');
    if (trackToken) {
      url.searchParams.set('track', trackToken);
    } else if (workspace !== 'none') {
      url.searchParams.set('workspace', workspace);
    } else if (tab !== 'home') {
      url.searchParams.set('tab', tab);
    }
    window.history.pushState({}, '', url.toString());
  } catch {
    // Ignore in restricted iframe contexts
  }
}

function RovaApplicationShell({
  authSheetOpen,
  openAuthSheet,
  closeAuthSheet,
}: {
  authSheetOpen: boolean;
  openAuthSheet: () => void;
  closeAuthSheet: () => void;
}) {
  const { firebaseUser, profile, loading, authError, isAdmin, completeOnboarding, logout } =
    useAuth();
  const { t } = useLanguage();
  const {
    activeDeliveries,
    selectedDelivery,
    openShipmentDetail,
    closeShipmentDetail,
    toast,
    dismissToast,
  } = useRovaApp();

  const initial = readUrlState();
  const [activeTab, setActiveTab] = useState<PrimaryTab>(initial.tab);
  const [workspace, setWorkspace] = useState<SecondaryWorkspace>(initial.workspace);
  const [trackingToken, setTrackingToken] = useState<string>(initial.trackToken);
  const [pendingAccountSection, setPendingAccountSection] = useState<AccountSectionId | null>(null);

  // Sync browser Back / Forward cleanly without page reload
  useEffect(() => {
    const onPopState = () => {
      const state = readUrlState();
      setActiveTab(state.tab);
      setWorkspace(state.workspace);
      setTrackingToken(state.trackToken);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Retour de connexion d'un chauffeur : directement dans son espace.
  useEffect(() => {
    const resume = readResume();
    if (!firebaseUser || !profile || !resume || !('workspace' in resume)) return;
    clearResume();
    setWorkspace('driver');
  }, [firebaseUser, profile]);

  const navigateTab = (next: PrimaryTab, accountSection?: string) => {
    setWorkspace('none');
    setActiveTab(next);
    if (next === 'account' && accountSection) {
      setPendingAccountSection(accountSection as AccountSectionId);
    }
    pushUrlState(next, 'none', '');
    scrollAppToTop();
  };

  const openWorkspace = (ws: 'driver' | 'operations' | 'tracking') => {
    if (ws === 'tracking') {
      // No second tracking page — open fixed tracking window directly over current view
      setWorkspace('none');
      if (activeDeliveries[0]) {
        openShipmentDetail(activeDeliveries[0].id);
      }
      return;
    }
    setWorkspace(ws);
    setTrackingToken('');
    pushUrlState(activeTab, ws, '');
    scrollAppToTop();
  };

  const openTrackingTokenOverlay = (token: string) => {
    const clean = token.trim();
    if (!clean) return;
    closeShipmentDetail();
    setTrackingToken(clean);
    pushUrlState(activeTab, workspace, clean);
  };

  const closeUnifiedTracking = () => {
    closeShipmentDetail();
    if (trackingToken) {
      setTrackingToken('');
      pushUrlState(activeTab, workspace, '');
    }
  };

  const returnToMainApp = () => {
    setWorkspace('none');
    setTrackingToken('');
    pushUrlState(activeTab, 'none', '');
    scrollAppToTop();
  };

  // First-time signed-in user onboarding (skip if viewing a shared tracking link)
  if (!loading && firebaseUser && !profile && !trackingToken) {
    return (
      <>
        <RovaSplashScreen ready={!loading} />
        <RoleOnboarding
          email={firebaseUser.email || ''}
          initialName={firebaseUser.displayName || ''}
          canSelectAdmin={isAdmin}
          onComplete={completeOnboarding}
          onSignOut={logout}
        />
      </>
    );
  }

  // Dedicated secondary workspaces (Driver App & Operations Center)
  if (workspace !== 'none') {
    return (
      <div className="min-h-full bg-white text-[var(--rova-ink)] flex flex-col">
        <div aria-hidden="true" className="rova-status-strip" />
        <RovaSplashScreen ready={!loading} />

        {workspace === 'operations' && (
          <div className="sticky top-[var(--safe-top)] mt-[var(--safe-top)] z-40 bg-white/95 backdrop-blur-md border-b border-[var(--rova-border)] px-4 py-2.5 flex items-center justify-between">
            <button
              type="button"
              onClick={returnToMainApp}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--rova-surface)] hover:bg-[var(--rova-accent)] hover:text-white text-xs font-semibold text-[var(--rova-ink)] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t('Retour à Rovia', 'Back to Rovia')}
            </button>
            <span className="text-xs font-medium text-[var(--rova-muted)]">
              {t('Centre d’Opérations', 'Operations Center')}
            </span>
          </div>
        )}

        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center py-20 text-xs text-[var(--rova-muted)]">
              {t('Chargement de l’interface...', 'Loading interface...')}
            </div>
          }
        >
          {workspace === 'driver' && isSupabaseConfigured() && <DriverSpace onBack={returnToMainApp} onSignIn={() => { saveResume({ workspace: 'driver' }); openAuthSheet(); }} />}
          {workspace === 'operations' && isSupabaseConfigured() && isAdmin && (
            <div className="max-w-5xl w-full mx-auto px-5 pt-7 pb-4"><VehicleReviews /></div>
          )}
          {workspace === 'driver' && !isSupabaseConfigured() && (
            <DriverWorkspace
              onRequestSignIn={openAuthSheet}
              onBackToClient={returnToMainApp}
              onOpenTrackingToken={openTrackingTokenOverlay}
            />
          )}
          {workspace === 'operations' && (
            <OperationsCenter
              onOpenTracking={openTrackingTokenOverlay}
              onRequestSignIn={openAuthSheet}
            />
          )}
        </Suspense>

        <LiveTrackingWindow
          delivery={selectedDelivery}
          trackingToken={trackingToken}
          onClose={closeUnifiedTracking}
          onLookupToken={openTrackingTokenOverlay}
          onSwitchToToken={openTrackingTokenOverlay}
        />
        <AuthSheet open={authSheetOpen} onClose={closeAuthSheet} />
        <ToastBanner toast={toast} onDismiss={dismissToast} />
      </div>
    );
  }

  return (
    <div className="min-h-full bg-white text-[var(--rova-ink)] flex flex-col">
      {/* Branded Splash Screen with current Rovia. logo */}
      <RovaSplashScreen ready={!loading} />
      <div aria-hidden="true" className="rova-status-strip" />

      {/* Interactive Live Notification Banner — tapping opens the fixed tracking window */}
      <LiveNotificationBanner
        onOpenDelivery={(deliveryId) => {
          setTrackingToken('');
          openShipmentDetail(deliveryId);
        }}
      />

      {authError && (
        <div className="bg-[var(--rova-accent)] text-white text-xs px-4 py-2.5 text-center">
          {t('Connexion interrompue :', 'Sign-in could not be completed:')} {authError}
        </div>
      )}

      {/* Continuous Animated Main Content Area */}
      <main className={activeTab === 'home' ? 'flex-1' : 'flex-1 pb-[calc(6.5rem+var(--safe-bottom))]'}>
        <Suspense
          fallback={
            <div className="min-h-[50vh] flex items-center justify-center text-xs text-neutral-500">
              {t('Chargement de votre espace...', 'Loading your workspace...')}
            </div>
          }
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'home' && <RovaHomeView onNavigateTab={navigateTab} />}
              {activeTab === 'rides' && <RidesView />}
              {activeTab === 'account' && (
                <RovaAccountView
                  onOpenWorkspace={openWorkspace}
                  initialSection={pendingAccountSection}
                  onConsumeInitialSection={() => setPendingAccountSection(null)}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </Suspense>
      </main>

      {/* Floating Glassmorphism 4-Tab Bottom Navigation Bar */}
      <FloatingBottomNav
        active={activeTab}
        onSelect={navigateTab}
        activeShipmentsBadge={activeDeliveries.length}
      />

      {/* Contextual Bottom Sheets & Unified Fixed Live Tracking Window */}
      <RideComposerSheet />
      <DeliveryComposerSheet />
      <LiveTrackingWindow
        delivery={selectedDelivery}
        trackingToken={trackingToken}
        onClose={closeUnifiedTracking}
        onLookupToken={openTrackingTokenOverlay}
        onSwitchToToken={openTrackingTokenOverlay}
      />
      <SupportSheet />
      <AuthSheet open={authSheetOpen} onClose={closeAuthSheet} />

      {/* Subtle Floating Toast Feedback */}
      <ToastBanner toast={toast} onDismiss={dismissToast} />
    </div>
  );
}

function AppWithStore() {
  const [authSheetOpen, setAuthSheetOpen] = useState(false);

  const openAuthSheet = async () => {
    setAuthSheetOpen(true);
  };

  return (
    <RovaAppProvider onSignIn={openAuthSheet}>
      <RovaApplicationShell
        authSheetOpen={authSheetOpen}
        openAuthSheet={() => setAuthSheetOpen(true)}
        closeAuthSheet={() => setAuthSheetOpen(false)}
      />
    </RovaAppProvider>
  );
}

export default function App() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <LanguageProvider>
          <RovaMapsProvider>
            {mapsQuotaExceeded && (
              <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
                <span>
                  Google Maps Platform quota reached. If you are the app owner, visit{' '}
                  <a
                    href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-semibold text-amber-950 hover:text-amber-800"
                  >
                    maps developer site
                  </a>{' '}
                  for instructions to update your account.
                </span>
              </div>
            )}
            <div className="rova-shell">
              <div className="rova-scroll">
                <AuthProvider>
                  <AppWithStore />
                </AuthProvider>
              </div>
            </div>
          </RovaMapsProvider>
        </LanguageProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
