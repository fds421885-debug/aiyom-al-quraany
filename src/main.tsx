import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

window.gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

const origConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  const joined = args.map((a) => String(a ?? '')).join(' ');
  const lower = joined.toLowerCase();
  if (joined.includes('OverQuotaMapError') || joined.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
  if (
    joined.includes('QuotaExceededError') ||
    joined.includes('OVER_QUERY_LIMIT') ||
    lower.includes('quota exceeded') ||
    lower.includes('free quota')
  ) {
    window.dispatchEvent(
      new CustomEvent('platform-quota-exceeded', {
        detail: { reason: 'console_quota', message: joined },
      })
    );
  }
  origConsoleError(...args);
};

createRoot(document.getElementById('root')!).render(<App />);
