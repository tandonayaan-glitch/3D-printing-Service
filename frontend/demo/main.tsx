// Demo build: the real interface with an in-browser stand-in for the server and printer.
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App';
import '../src/index.css';
import camera from './camera.jpg?inline';
import './mock';

(window as { demoCameraImage?: string }).demoCameraImage = camera;
createRoot(document.getElementById('root')!).render(<MemoryRouter><App /></MemoryRouter>);
