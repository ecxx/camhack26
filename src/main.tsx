import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Outlet, Route, Routes } from 'react-router-dom';
import './index.css';
import { startClockSync } from './clock';
import { supabase } from './api/supabase';
import Home from './pages/Home';
import Conversation from './pages/Conversation';
import Tracker from './pages/Tracker';
import Director from './pages/Director';
import SessionGate from './app/SessionGate';
import ChatPreview from './pages/ChatPreview';

startClockSync(supabase);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route
          element={
            <SessionGate>
              <Outlet />
            </SessionGate>
          }
        >
          <Route path="/" element={<Home />} />
          <Route path="/c/:conversationId" element={<Conversation />} />
        </Route>
        <Route path="/track/:flightId" element={<Tracker />} />
        <Route path="/director" element={<Director />} />
        <Route path="/preview" element={<ChatPreview />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
