import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import './ui/style.css';

if (new URLSearchParams(location.search).has('bench')) {
  import('./bench.ts').then(({ bench }) => {
    const pre = document.createElement('pre');
    document.getElementById('root')!.append(pre);
    bench(s => { pre.textContent += s + '\n'; }).catch(e => { pre.textContent += 'ERROR ' + e.message; });
  });
} else {
  createRoot(document.getElementById('root')!).render(<App />);
}
