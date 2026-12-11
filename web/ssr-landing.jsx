// Server-side render of the logged-out homepage, so search engines and link previews see real
// content instead of an empty <div id="root">. Built by `npm run build` into dist-ssr/ and rendered
// once at server start with the live pricing config.
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Landing from './pages/Landing.jsx';

export function renderLanding(config) {
  return renderToString(
    <MemoryRouter initialEntries={['/']}>
      <Landing config={config} />
    </MemoryRouter>,
  );
}
