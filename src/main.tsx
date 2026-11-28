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

startClockSync(supabase);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/c/:conversationId" element={<Conversation />} />
        <Route path="/track/:flightId" element={<Tracker />} />
        <Route path="/director" element={<Director />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
