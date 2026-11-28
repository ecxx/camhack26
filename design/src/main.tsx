import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './styles.css';
import Shell, { ToastProvider } from './ui/Shell';
import LettersLayout from './ui/LettersLayout';
import Gallery from './screens/Gallery';
import Onboarding from './screens/Onboarding';
import Inbox from './screens/Inbox';
import Chat from './screens/Chat';
import NewLetter from './screens/NewLetter';
import Sky from './screens/Sky';
import Loft from './screens/Loft';
import Tracker from './screens/Tracker';
import Director from './screens/Director';
import Kit from './screens/Kit';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <Routes>
          <Route path="/" element={<Gallery />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/track/:flightId" element={<Tracker />} />
          <Route path="/director" element={<Director />} />
          <Route element={<Shell />}>
            <Route element={<LettersLayout />}>
              <Route path="/inbox" element={<Inbox />} />
              <Route path="/new" element={<NewLetter />} />
              <Route path="/chat/:id" element={<Chat />} />
            </Route>
            <Route path="/sky" element={<Sky />} />
            <Route path="/loft" element={<Loft />} />
            <Route path="/kit" element={<Kit />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
