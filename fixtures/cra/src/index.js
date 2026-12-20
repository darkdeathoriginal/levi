import { createRoot } from 'react-dom/client';

// Deliberately unused: a lint warning must not fail the build.
const unused = 1;

createRoot(document.getElementById('root')).render(
  <p>path {window.location.pathname}, label {process.env.REACT_APP_LABEL}</p>,
);
