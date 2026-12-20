import { createRoot } from 'react-dom/client';

createRoot(document.getElementById('root')).render(
  <p>path {location.pathname}, label {import.meta.env.VITE_LABEL}</p>,
);
