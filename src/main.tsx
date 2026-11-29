import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useParams } from 'react-router-dom';
import './index.css';
import { startClockSync } from './clock';
import { supabase } from './api/supabase';
import Home from './pages/Home';
import Conversation from './pages/Conversation';
import Tracker from './pages/Tracker';
import Director from './pages/Director';
import SessionGate from './app/SessionGate';
import Inbox from './pages/Inbox';
import NewChat from './pages/NewChat';
import Pigeons from './pages/Pigeons';
import NotFound from './pages/NotFound';
import SecretsIndex from './pages/secrets/Index';
import SecretsUsers from './pages/secrets/Users';
import SecretsKit from './pages/secrets/Kit';
import Shell, { ToastProvider } from './ui/Shell';
import LettersLayout from './ui/LettersLayout';
import TooltipLayer from './ui/Tooltip';

startClockSync(supabase);

function StaffToasts() {
  return (
    <ToastProvider>
      <Outlet />
    </ToastProvider>
  );
}

function ChatRedirect() {
  const { conversationId = '' } = useParams();
  return <Navigate to={`/chat/${conversationId}`} replace />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipLayer />
    <BrowserRouter>
      <Routes>
        <Route
          element={
            <SessionGate>
              <ToastProvider>
                <Shell />
              </ToastProvider>
            </SessionGate>
          }
        >
          <Route element={<LettersLayout />}>
            <Route path="/inbox" element={<Inbox />} />
            <Route path="/new" element={<NewChat />} />
            <Route path="/chat/:id" element={<Conversation />} />
          </Route>
          <Route path="/sky" element={<Home />} />
          <Route path="/loft" element={<Pigeons />} />
        </Route>
        <Route path="/" element={<Navigate to="/inbox" replace />} />
        <Route path="/c/:conversationId" element={<ChatRedirect />} />
        <Route path="/pigeons" element={<Navigate to="/loft" replace />} />
        <Route path="/track/:flightId" element={<Tracker />} />
        <Route element={<StaffToasts />}>
          <Route path="/secrets" element={<SecretsIndex />} />
          <Route path="/secrets/director" element={<Director />} />
          <Route path="/secrets/users" element={<SecretsUsers />} />
          <Route path="/secrets/kit" element={<SecretsKit />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
