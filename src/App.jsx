import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import Layout from './components/Layout';
import Login from './pages/Login';
import Users from './pages/Users';
import UserDetail from './pages/UserDetail';
import Admins from './pages/Admins';
import BlockedWords from './pages/BlockedWords';
import AuditLog from './pages/AuditLog';
import Account from './pages/Account';
import DeleteAccount from './pages/DeleteAccount';
import Dashboard from './pages/Dashboard';
import DeletionRequests from './pages/DeletionRequests';
import Referrals from './pages/Referrals';
import AcceptInvite from './pages/AcceptInvite';
import SparksSettings from './pages/SparksSettings';
import News from './pages/News';
import Feedback from './pages/Feedback';
import DailySpin from './pages/DailySpin';
import Streak from './pages/Streak';
import Donate from './pages/Donate';
import Music from './pages/Music';
import DressUp from './pages/DressUp';
import ThakorjiShangar from './pages/ThakorjiShangar';
import Questions from './pages/Questions';
import QuizGroups from './pages/QuizGroups';
import QuizSettings from './pages/QuizSettings';
import Puzzles from './pages/Puzzles';
import SanatanPdfs from './pages/SanatanPdfs';

export default function App() {
  const { admin, ready, isFull } = useAuth();
  const { pathname } = useLocation();
  // Public page for app users: no admin login, no admin menus.
  if (pathname === '/delete-account') return <DeleteAccount />;
  if (pathname === '/delete-account/confirmed') return <DeleteAccount confirmed />;
  // Invite link from the email: works logged in or out, never uses the admin session.
  if (pathname === '/accept-invite') return <AcceptInvite />;
  if (!ready) return <p className="center muted">Loading…</p>;
  if (!admin) return <Login />;
  // Content Editors only see their dashboard, News & Updates, Music, Dress Up, Questions, Quiz groups, Puzzles, Sanatan PDFs and the blocked-words list (backend enforces this too).
  const home = '/dashboard';
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Navigate to={home} replace />} />
        <Route path="/dashboard" element={<Dashboard />} />
        {isFull && <>
          <Route path="/users" element={<Users />} />
          <Route path="/deletion-requests" element={<DeletionRequests />} />
          <Route path="/users/:id" element={<UserDetail />} />
          <Route path="/referrals" element={<Referrals />} />
          <Route path="/admins" element={<Admins />} />
          <Route path="/audit-log" element={<AuditLog />} />
          <Route path="/sparks-settings" element={<SparksSettings />} />
          <Route path="/daily-spin" element={<DailySpin />} />
          <Route path="/streak" element={<Streak />} />
          <Route path="/feedback" element={<Feedback />} />
          <Route path="/donate" element={<Donate />} />
        </>}
        <Route path="/news" element={<News />} />
        <Route path="/music" element={<Music />} />
        <Route path="/dressup" element={<DressUp />} />
        <Route path="/dressup/thakorji-shangar" element={<ThakorjiShangar />} />
        <Route path="/questions" element={<Questions />} />
        <Route path="/quiz-groups" element={<QuizGroups />} />
        <Route path="/quiz-settings" element={<QuizSettings />} />
        <Route path="/puzzles" element={<Puzzles />} />
        <Route path="/sanatan-pdfs" element={<SanatanPdfs />} />
        <Route path="/blocked-words" element={<BlockedWords />} />
        <Route path="/account" element={<Account />} />
        <Route path="*" element={<Navigate to={home} replace />} />
      </Route>
    </Routes>
  );
}
