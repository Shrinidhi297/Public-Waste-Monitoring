import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { CitizenReport } from '../../frontend/src/pages/CitizenReport';
import { AdminPortal } from '../../frontend/src/pages/AdminPortal';
import { api } from '../../frontend/src/lib/api';
window.client = api;
const who = location.pathname.slice(1);
api
  .connect(async () => who, who)
  .then((profile) => {
    window.profile = profile;
    createRoot(document.getElementById('root')).render(
      <MemoryRouter>{profile.role === 'admin' ? <AdminPortal /> : <CitizenReport />}</MemoryRouter>,
    );
  });
