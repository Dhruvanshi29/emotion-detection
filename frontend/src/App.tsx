import { lazy, Suspense, useEffect, useRef, useState, type ReactElement } from 'react'
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom'
import Icon, { type IconName } from './components/Icon'
import { HelpButton } from './components/HelpLines'
import SampleCheckIn from './components/SampleCheckIn'
import { PageSkeleton } from './components/Skeleton'
import { useAuth } from './lib/auth'
import { useQuery } from '@tanstack/react-query'
import { api } from './lib/api'
import { dismissNotice, finishDelete, useNotice } from './lib/notice'
import { useRealtime } from './lib/realtime'

const LoginPage = lazy(() => import('./pages/Login'))
const RegisterPage = lazy(() => import('./pages/Register'))
const ChatPage = lazy(() => import('./pages/Chat'))
const DashboardPage = lazy(() => import('./pages/Dashboard'))
const JournalPage = lazy(() => import('./pages/Journal'))
const VoicePage = lazy(() => import('./pages/Voice'))
const VideoPage = lazy(() => import('./pages/Video'))
const WellnessPage = lazy(() => import('./pages/Wellness'))
const TherapistsPage = lazy(() => import('./pages/Therapists'))
const TherapistProfilePage = lazy(() => import('./pages/TherapistProfile'))
const RemindersPage = lazy(() => import('./pages/Reminders'))
const MemoryPage = lazy(() => import('./pages/Memory'))
const PrivacyPage = lazy(() => import('./pages/Privacy'))
const ProfilePage = lazy(() => import('./pages/Profile'))
const OnboardingPage = lazy(() => import('./pages/Onboarding'))
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPassword'))
const ResetPasswordPage = lazy(() => import('./pages/ResetPassword'))
const VerifyEmailPage = lazy(() => import('./pages/VerifyEmail'))

const PrivacyPolicyPage = lazy(() => import('./pages/Legal').then((m) => ({ default: m.PrivacyPolicyPage })))
const TermsPage = lazy(() => import('./pages/Legal').then((m) => ({ default: m.TermsPage })))
const ContactPage = lazy(() => import('./pages/Legal').then((m) => ({ default: m.ContactPage })))

type NavItem = { to: string; label: string; icon: IconName; end?: boolean }

const mainNav: NavItem[] = [
  { to: '/dashboard', label: 'Today', icon: 'home', end: true },
  { to: '/chat', label: 'Chat', icon: 'chat' },
  { to: '/journal', label: 'Journal', icon: 'journal' },
  { to: '/wellness', label: 'Wellness', icon: 'wellness' },
  { to: '/therapists', label: 'Find a therapist', icon: 'people' },
]
const moreNav: NavItem[] = [
  { to: '/voice', label: 'Voice reflection', icon: 'mic' },
  { to: '/video', label: 'Face reflection', icon: 'face' },
  { to: '/reminders', label: 'Reminders', icon: 'bell' },
  { to: '/memory', label: 'Memory', icon: 'memory' },
]
const accountNav: NavItem[] = [
  { to: '/profile', label: 'Profile', icon: 'user' },
  { to: '/privacy', label: 'Privacy & safety', icon: 'shield' },
]

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className={`brand ${compact ? 'brand--compact' : ''}`} aria-label="Saaya home">
      <span className="brand-mark" aria-hidden="true"><i /></span>
      {!compact && <span className="brand-name">Saaya</span>}
    </Link>
  )
}

const TITLES: Record<string, string> = {
  '/login': 'Sign in',
  '/register': 'Create account',
  '/forgot-password': 'Reset your password',
  '/reset-password': 'Choose a new password',
  '/verify-email': 'Confirm your email',
  '/onboarding': 'Getting started',
  '/privacy-policy': 'Privacy policy',
  '/terms': 'Terms of use',
  '/contact': 'Contact',
  ...Object.fromEntries([...mainNav, ...moreNav, ...accountNav].map((item) => [item.to, item.label])),
}

/**
 * A new page starts at its top and names the browser tab. Back keeps its place.
 * Returns the name to read aloud, since a screen reader does not notice the change by itself.
 */
function usePageChange() {
  const { pathname } = useLocation()
  const how = useNavigationType()
  const [arrived, setArrived] = useState('')
  const shown = useRef(pathname)
  useEffect(() => {
    const title = TITLES[pathname] ?? (pathname.startsWith('/therapists/') ? 'Find a therapist' : null)
    document.title = title ? `${title} · Saaya` : 'Saaya — room to breathe'
    if (how !== 'POP') window.scrollTo({ top: 0, behavior: 'instant' })
    if (shown.current !== pathname) {
      shown.current = pathname
      setArrived(title ?? 'Saaya home')
      // Tab then carries on from the new page, not from the link that led here.
      document.getElementById('main')?.focus({ preventScroll: true })
    }
    // Only a change of page counts: a filter or an open chat must not jump.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])
  return arrived
}

/** First stop for the Tab key: past the menu, straight to the page. */
function SkipLink() {
  return <a href="#main" className="skip-link">Skip to content</a>
}

function RequireAuth({ children }: { children: ReactElement }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <LoadingScreen />
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />
  return children
}

function LoadingScreen() {
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <span className="brand-mark brand-mark--pulse" aria-hidden="true"><i /></span>
      <p>Making space for you…</p>
    </div>
  )
}

function PublicLayout() {
  const { user } = useAuth()
  return (
    <div className="public-layout">
      <SkipLink />
      <header className="public-header">
        <div className="public-header__inner">
          <Brand />
          <nav className="public-nav" aria-label="Public navigation">
            <a href="/#how-it-helps">How it helps</a>
            <a href="/#privacy">Privacy</a>
            {user ? (
              <Link className="button button--primary button--small" to="/dashboard">Open your space</Link>
            ) : (
              <><Link to="/login">Sign in</Link><Link className="button button--primary button--small" to="/register">Create account</Link></>
            )}
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1}><Suspense fallback={<LoadingScreen />}><Outlet /></Suspense></main>
      <footer className="public-footer">
        <Brand />
        <p>Emotional support for everyday life. Not a replacement for professional care.</p>
        <nav aria-label="Legal and contact"><Link to="/privacy-policy">Privacy policy</Link><Link to="/terms">Terms</Link><Link to="/contact">Contact</Link></nav>
      </footer>
    </div>
  )
}

function NavLinks({ items, collapsed = false }: { items: NavItem[]; collapsed?: boolean }) {
  return items.map((item) => (
    <NavLink key={item.to} to={item.to} end={item.end} title={collapsed ? item.label : undefined} aria-label={collapsed ? item.label : undefined} className={({ isActive }) => `app-nav__link ${isActive ? 'is-active' : ''}`}>
      <Icon name={item.icon} />
      {!collapsed && <span>{item.label}</span>}
    </NavLink>
  ))
}

type NotificationItem = { id: string; title: string; body: string | null }
type NotificationBadge = { unread: number; items: NotificationItem[] }

/** Shows a reminder the moment it arrives, but not ones from before this visit. */
function NotificationToast({ latest, ready }: { latest?: NotificationItem; ready: boolean }) {
  const [shown, setShown] = useState<NotificationItem | null>(null)
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!ready) return
    if (!seen.current) {
      seen.current = new Set(latest ? [latest.id] : [])
      return
    }
    if (!latest || seen.current.has(latest.id)) return
    seen.current.add(latest.id)
    setShown(latest)
  }, [latest, ready])
  useEffect(() => {
    if (!shown) return
    const timer = window.setTimeout(() => setShown(null), 12_000)
    return () => window.clearTimeout(timer)
  }, [shown])
  if (!shown) return null
  return (
    <div className="toast" role="status">
      <Link to="/reminders" onClick={() => setShown(null)}><strong>{shown.title}</strong>{shown.body && <span>{shown.body}</span>}</Link>
      <button type="button" aria-label="Dismiss" onClick={() => setShown(null)}>×</button>
    </div>
  )
}

/** Says that something worked, with Undo where that is possible. */
function NoticeToast() {
  const notice = useNotice()
  return (
    <div role="status">
      {notice && (
        <div className="toast toast--notice">
          <p>{notice.failed ? '' : '✓ '}{notice.text}</p>
          {notice.undo && <button type="button" className="toast__undo" onClick={notice.undo}>Undo</button>}
          <button type="button" aria-label="Dismiss" onClick={dismissNotice}>×</button>
        </div>
      )}
    </div>
  )
}

/** First steps, without the menu to get lost in. Help stays one tap away. */
function OnboardingLayout() {
  return (
    <div className="onboarding-layout">
      <SkipLink />
      <header className="app-header"><Brand /><HelpButton /></header>
      <main id="main" tabIndex={-1} className="app-content"><Suspense fallback={<PageSkeleton />}><Outlet /></Suspense></main>
    </div>
  )
}

function AppShell() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [collapsed, setCollapsed] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const live = useRealtime(user?.id)
  const name = user?.profile?.display_name?.trim() || user?.email?.split('@')[0] || 'friend'
  const initial = name.slice(0, 1).toUpperCase()
  const notifications = useQuery({
    queryKey: ['notifications', 'badge', user?.id],
    enabled: !!user,
    queryFn: async () => (await api.get<NotificationBadge>('/notifications?unread_only=true&limit=1')).data,
    // The live connection updates this at once; polling only covers for it.
    refetchInterval: live ? 300_000 : 30_000,
  })
  const unread = notifications.data?.unread ?? 0
  const closeAccount = () => document.getElementById('account-menu')?.hidePopover()
  const signOut = () => void finishDelete().then(logout).finally(() => navigate('/login'))

  return (
    <div className={`app-shell ${collapsed ? 'app-shell--collapsed' : ''}`}>
      <SkipLink />
      <aside className="app-sidebar">
        <div className="app-sidebar__top">
          <Brand compact={collapsed} />
          <button type="button" className="sidebar-toggle" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}>{collapsed ? '›' : '‹'}</button>
        </div>
        <nav className="app-nav" aria-label="Main navigation">
          <NavLinks items={mainNav} collapsed={collapsed} />
          <details className="app-nav__more" open={moreNav.some((item) => pathname === item.to) || undefined}>
            <summary className="app-nav__link" title={collapsed ? 'More' : undefined} aria-label={collapsed ? 'More' : undefined}><Icon name="more" />{!collapsed && <span>More</span>}</summary>
            <NavLinks items={moreNav} collapsed={collapsed} />
          </details>
        </nav>
      </aside>
      <div className="app-workspace">
        <header className="app-header">
          <div className="app-header__brand"><Brand /></div>
          <div className="app-header__greeting"><p className="app-header__eyebrow">Your private wellbeing space</p><p className="app-header__welcome">Take what you need today, {name}.</p></div>
          <div className="app-header__actions">
            <HelpButton />
            <span className={`live-chip ${live ? 'is-live' : ''}`} role="status" title={live ? 'Changes appear as they happen' : 'Trying to reconnect. Changes may appear late.'}><i aria-hidden="true" />{live ? 'Live' : 'Connecting…'}</span>
            <span className="privacy-chip"><span aria-hidden="true">●</span> Private by design</span>
            <Link to="/reminders" className="icon-button notification-button" aria-label={unread ? `Open reminders, ${unread} unread` : 'Open reminders'}><Icon name="bell" />{unread > 0 && <i />}</Link>
            <button type="button" className="user-avatar" popoverTarget="account-menu" aria-label={`Account menu for ${name}`}>{initial}</button>
            <div id="account-menu" popover="auto" className="options-menu">
              <p className="options-menu__who"><strong>{name}</strong><span>{user?.email}</span></p>
              {accountNav.map((item) => (
                <Link key={item.to} to={item.to} onClick={closeAccount}><Icon name={item.icon} />{item.label}</Link>
              ))}
              <button type="button" onClick={signOut}><Icon name="signOut" />Sign out</button>
            </div>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="app-content"><Suspense fallback={<PageSkeleton />}><Outlet /></Suspense></main>
      </div>
      <NoticeToast />
      <NotificationToast latest={notifications.data?.items[0]} ready={notifications.isSuccess} />
      {moreOpen && (
        <nav id="mobile-more" className="mobile-more" aria-label="More pages" onClick={() => setMoreOpen(false)}>
          <NavLinks items={[mainNav[4], ...moreNav]} />
        </nav>
      )}
      <nav className="mobile-nav" aria-label="Mobile navigation">
        {mainNav.slice(0, 4).map((item) => (
          <NavLink key={item.to} to={item.to} onClick={() => setMoreOpen(false)} className={({ isActive }) => isActive ? 'is-active' : ''}><Icon name={item.icon} /><small>{item.label}</small></NavLink>
        ))}
        <button type="button" aria-expanded={moreOpen} aria-controls="mobile-more" className={moreOpen ? 'is-active' : ''} onClick={() => setMoreOpen((open) => !open)}><Icon name="more" /><small>More</small></button>
      </nav>
    </div>
  )
}

function Home() {
  const { user } = useAuth()
  return (
    <>
      <section className="hero">
        <div className="hero__glow hero__glow--one" /><div className="hero__glow hero__glow--two" />
        <div className="hero__content">
          <span className="eyebrow"><i /> A gentler way to check in</span>
          <h1>Your feelings deserve<br /><em>room to breathe.</em></h1>
          <p>Saaya brings reflection, emotional insights, and grounded support into one calm, private space—available whenever you need it.</p>
          <div className="hero__actions">
            <Link className="button button--primary button--large" to={user ? '/dashboard' : '/register'}>{user ? 'Return to your space' : 'Create account'} <span>→</span></Link>
            <Link className="button button--ghost button--large" to={user ? '/journal' : '/login'}>{user ? 'Open your journal' : 'Sign in'}</Link>
          </div>
          <div className="hero__trust"><span>⌾ Your data stays under your control</span><span>◇ Designed with emotional safety in mind</span></div>
        </div>
        <div className="hero-visual">
          <div className="hero-visual__orbit hero-visual__orbit--outer" /><div className="hero-visual__orbit hero-visual__orbit--inner" />
          <SampleCheckIn signedIn={!!user} />
        </div>
      </section>
      <section className="approach" id="how-it-helps">
        <div className="section-heading"><span className="eyebrow"><i /> Support that meets you here</span><h2>One space. Many ways<br />to understand yourself.</h2></div>
        <div className="approach-grid">
          <article className="feature-card feature-card--sage"><span className="feature-card__number">01</span><i className="feature-card__icon">◌</i><h3>Talk it through</h3><p>A thoughtful AI companion for reflection—not diagnosis. Share at your own pace, without judgment.</p><Link to="/chat">Meet your companion <span>→</span></Link></article>
          <article className="feature-card feature-card--sand"><span className="feature-card__number">02</span><i className="feature-card__icon">✎</i><h3>Notice your patterns</h3><p>Journal freely and see gentle themes emerge across your moods, words, and daily rhythms.</p><Link to="/journal">Explore journaling <span>→</span></Link></article>
          <article className="feature-card feature-card--coral"><span className="feature-card__number">03</span><i className="feature-card__icon">◇</i><h3>Find what helps</h3><p>Small, evidence-informed practices matched to the way you are feeling in this moment.</p><Link to="/wellness">View wellness tools <span>→</span></Link></article>
        </div>
      </section>
      <section className="privacy-story" id="privacy">
        <div className="privacy-story__mark"><span className="brand-mark brand-mark--large"><i /></span></div>
        <div><span className="eyebrow eyebrow--light"><i /> Privacy is part of care</span><h2>What you share is yours.</h2><p>Emotional wellbeing is deeply personal. Saaya gives you clear consent controls, transparent activity history, and the ability to export or delete your data.</p></div>
        <div className="privacy-list"><span><i>✓</i>Granular camera, microphone, and memory controls</span><span><i>✓</i>No hidden use of your private reflections</span><span><i>✓</i>Export or delete your information at any time</span></div>
      </section>
      <section className="final-cta"><span className="eyebrow"><i /> Start where you are</span><h2>You do not have to have<br />the words yet.</h2><p>A quiet place to begin is enough.</p><Link className="button button--primary button--large" to={user ? '/dashboard' : '/register'}>{user ? 'Return to your space' : 'Create account'} <span>→</span></Link></section>
    </>
  )
}

function NotFound() {
  return <div className="not-found"><span className="brand-mark brand-mark--large"><i /></span><p className="eyebrow">A small pause</p><h1>This path wandered off.</h1><p>The space you were looking for is not here, but your Saaya home is close by.</p><Link className="button button--primary" to="/dashboard">Return to today</Link></div>
}

export default function App() {
  const arrived = usePageChange()
  return (
    <>
    <p role="status" className="sr-only">{arrived}</p>
    <Suspense fallback={<LoadingScreen />}>
      <Routes>
        <Route element={<PublicLayout />}><Route path="/" element={<Home />} /><Route path="/login" element={<LoginPage />} /><Route path="/register" element={<RegisterPage />} /><Route path="/forgot-password" element={<ForgotPasswordPage />} /><Route path="/reset-password" element={<ResetPasswordPage />} /><Route path="/verify-email" element={<VerifyEmailPage />} /><Route path="/privacy-policy" element={<PrivacyPolicyPage />} /><Route path="/terms" element={<TermsPage />} /><Route path="/contact" element={<ContactPage />} /></Route>
        <Route element={<RequireAuth><OnboardingLayout /></RequireAuth>}><Route path="/onboarding" element={<OnboardingPage />} /></Route>
        <Route element={<RequireAuth><AppShell /></RequireAuth>}>
          <Route path="/dashboard" element={<DashboardPage />} /><Route path="/chat" element={<ChatPage />} /><Route path="/journal" element={<JournalPage />} /><Route path="/voice" element={<VoicePage />} /><Route path="/video" element={<VideoPage />} /><Route path="/wellness" element={<WellnessPage />} /><Route path="/therapists" element={<TherapistsPage />} /><Route path="/therapists/:slug" element={<TherapistProfilePage />} /><Route path="/reminders" element={<RemindersPage />} /><Route path="/memory" element={<MemoryPage />} /><Route path="/privacy" element={<PrivacyPage />} /><Route path="/profile" element={<ProfilePage />} /><Route path="*" element={<NotFound />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
    </>
  )
}
