import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './index.css';
import { startClockSync } from './clock';
import { supabase } from './api/supabase';
import Home from './pages/Home';
import Conversation from './pages/Conversation';
import Tracker from './pages/Tracker';
import Director from './pages/Director';
import SessionGate from './app/SessionGate';
import ChatPreview from './pages/ChatPreview';
import AppShell from './app/AppShell';
import Inbox from './pages/Inbox';
import NewChat from './pages/NewChat';
import Pigeons from './pages/Pigeons';

startClockSync(supabase);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route
          element={
            <SessionGate>
              <AppShell />
            </SessionGate>
          }
        >
          <Route path="/" element={<Home />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/new" element={<NewChat />} />
          <Route path="/pigeons" element={<Pigeons />} />
          <Route path="/c/:conversationId" element={<Conversation />} />
        </Route>
        <Route path="/track/:flightId" element={<Tracker />} />
        <Route path="/director" element={<Director />} />
        <Route path="/preview" element={<ChatPreview />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
