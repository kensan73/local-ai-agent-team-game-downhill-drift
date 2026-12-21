// Probe: does a relative import from /src/ resolve against /src/?
import { CONFIG } from './config.js';
window.__t1 = 'OK engine=' + (CONFIG && CONFIG.name ? CONFIG.name : 'loaded');