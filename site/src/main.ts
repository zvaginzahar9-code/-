/**
 * Entry: the stylesheet and the tower drawing of the first screen (./hero/poster), nothing else.
 *
 * The rest of the page — GSAP, smooth scrolling, the sections, the 3D tower — is ./app, a chunk of
 * its own that the build puts into <link rel="modulepreload"> (vite.config.ts), so it downloads
 * alongside this one. The drawing does not wait for it: it starts drawing itself together with the
 * title, as soon as the page appears.
 */
import './styles/main.css';
import './hero/poster';

document.documentElement.classList.remove('no-js');
import('./app');
